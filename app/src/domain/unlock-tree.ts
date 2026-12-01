import { isGoaled } from './summary';
import type { Blocker, LockStatus, SlotLock, SlotRow } from '@/api/types';

export type UnlockTreeNodeKind = 'slotlock' | 'start' | 'unlocked' | 'partial' | 'locked';

export interface OpenUnlockCopy {
  finderSlotId: number;
  finderName: string;
  locationName: string;
  sphere: number;
}

export interface AdminUnlock {
  lockerName: string;
  foundBySlotId: number | null;
  foundByName: string | null;
  foundAt: string | null;
}

export interface MissingSender {
  slotId: number;
  name: string;
  lockStatus: LockStatus;
}

export interface UnlockTreeNode {
  id: number;
  name: string;
  game: string;
  discordName: string | null;
  kind: UnlockTreeNodeKind;
  lockStatus: LockStatus;
  goaled: boolean;
  unlockTime: string | null;
  otherSenderIds: number[];
  alternativeFinderIds: number[];
  openUnlocks: OpenUnlockCopy[];
  adminUnlocks: AdminUnlock[];
  adminLink: boolean;
  missingSender: MissingSender | null;
  children: UnlockTreeNode[];
}

export interface UnlockForest {
  roots: UnlockTreeNode[];
  lockedSlotCount: number;
}

function completingLock(locks: SlotLock[]): SlotLock | undefined {
  const unlocked = locks.filter((lock) => lock.unlocked);
  return unlocked.reduce<SlotLock | undefined>((latest, lock) => {
    if (!latest) {
      return lock;
    }
    const latestTime = latest.unlockTime ? new Date(latest.unlockTime).getTime() : -Infinity;
    const lockTime = lock.unlockTime ? new Date(lock.unlockTime).getTime() : -Infinity;
    return lockTime > latestTime ? lock : latest;
  }, undefined);
}

function foundCopy(lock: SlotLock) {
  return lock.laterUnlocks.find((later) => later.senderSlotId !== null);
}

function effectiveSenderId(lock: SlotLock): number | null {
  return lock.adminSent ? (foundCopy(lock)?.senderSlotId ?? null) : lock.senderSlotId;
}

function nodeKind(slot: SlotRow): UnlockTreeNodeKind | undefined {
  if (slot.isSelectedSlotLock) {
    return 'slotlock';
  }
  switch (slot.lockStatus) {
    case 'start_slot':
      return 'start';
    case 'unlocked':
      return 'unlocked';
    case 'partially_unlocked':
      return 'partial';
    default:
      return undefined;
  }
}

function sortTree(nodes: UnlockTreeNode[]): UnlockTreeNode[] {
  return nodes
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((node) => ({ ...node, children: sortTree(node.children) }));
}

function startSlotRoot(slots: SlotRow[], defaultRootId: number | undefined): (slot: SlotRow) => number | undefined {
  const countsByUser = new Map<string, Map<number, number>>();
  for (const slot of slots) {
    if (slot.discordUserId === null) {
      continue;
    }
    const counts = countsByUser.get(slot.discordUserId) ?? new Map<number, number>();
    for (const lock of slot.locks) {
      counts.set(lock.lockerSlotId, (counts.get(lock.lockerSlotId) ?? 0) + 1);
    }
    countsByUser.set(slot.discordUserId, counts);
  }
  return (slot) => {
    const counts = slot.discordUserId === null ? undefined : countsByUser.get(slot.discordUserId);
    const best = [...(counts ?? [])].reduce<[number, number] | undefined>(
      (current, entry) => (current === undefined || entry[1] > current[1] ? entry : current),
      undefined,
    );
    return best?.[0] ?? defaultRootId;
  };
}

function compareCopies(a: Blocker, b: Blocker, nameOf: (id: number) => string): number {
  return a.sphere - b.sphere || nameOf(a.finderSlotId).localeCompare(nameOf(b.finderSlotId));
}

interface ForecastPlacement {
  parentId: number;
  alternativeFinderIds: number[];
}

function forecastPlacements(
  slots: SlotRow[],
  blockers: Blocker[],
  placedIds: Set<number>,
): Map<number, ForecastPlacement> {
  const nameOf = (id: number) => slots.find((slot) => slot.id === id)?.name ?? '';
  const copiesByPair = new Map<string, Blocker[]>();
  for (const blocker of blockers) {
    const key = `${blocker.lockedSlotId}:${blocker.lockerSlotId}`;
    copiesByPair.set(key, [...(copiesByPair.get(key) ?? []), blocker]);
  }
  const waiting = slots
    .filter((slot) => slot.lockStatus === 'locked' && !placedIds.has(slot.id))
    .map((slot) => ({
      slot,
      openPairs: slot.locks
        .filter((lock) => !lock.unlocked)
        .map((lock) => copiesByPair.get(`${slot.id}:${lock.lockerSlotId}`) ?? []),
    }))
    .filter(({ openPairs }) => openPairs.length > 0 && openPairs.every((copies) => copies.length > 0));
  const rounds = new Map<number, number>([...placedIds].map((id) => [id, 0]));
  let round = 0;
  let progress = true;
  while (progress) {
    round += 1;
    const reached = waiting.filter(
      ({ slot, openPairs }) =>
        !rounds.has(slot.id) &&
        openPairs.every((copies) =>
          copies.some((copy) => rounds.has(copy.finderSlotId) && copy.finderSlotId !== slot.id),
        ),
    );
    for (const { slot } of reached) {
      rounds.set(slot.id, round);
    }
    progress = reached.length > 0;
  }

  const lastNeeded = (slotId: number, openPairs: Blocker[][], strict: boolean): Blocker =>
    openPairs
      .map(
        (copies) =>
          copies
            .filter((copy) => {
              const finderRound = rounds.get(copy.finderSlotId);
              return (
                finderRound !== undefined &&
                copy.finderSlotId !== slotId &&
                (!strict || finderRound < (rounds.get(slotId) ?? 0))
              );
            })
            .sort((a, b) => compareCopies(a, b, nameOf))[0] as Blocker,
      )
      .reduce((last, copy) => (compareCopies(copy, last, nameOf) > 0 ? copy : last));

  const placed = waiting.filter(({ slot }) => rounds.has(slot.id));
  const parentIds = new Map(placed.map(({ slot, openPairs }) => [slot.id, lastNeeded(slot.id, openPairs, false)]));
  const strictIds = new Set<number>();
  const cycleMember = (): number | undefined => {
    for (const startId of parentIds.keys()) {
      const seen = new Set<number>();
      let current: number | undefined = startId;
      while (current !== undefined && parentIds.has(current)) {
        if (seen.has(current)) {
          return current;
        }
        seen.add(current);
        current = parentIds.get(current)?.finderSlotId;
      }
    }
    return undefined;
  };
  for (let member = cycleMember(); member !== undefined; member = cycleMember()) {
    let current = member;
    while (strictIds.has(current)) {
      current = parentIds.get(current)?.finderSlotId as number;
    }
    const entry = placed.find(({ slot }) => slot.id === current);
    if (!entry) {
      break;
    }
    strictIds.add(current);
    parentIds.set(current, lastNeeded(current, entry.openPairs, true));
  }

  const placements = new Map<number, ForecastPlacement>();
  for (const { slot, openPairs } of placed) {
    const parent = parentIds.get(slot.id) as Blocker;
    const alternativeFinderIds = [...new Set(openPairs.flat().map((copy) => copy.finderSlotId))].filter(
      (finderId) => finderId !== parent.finderSlotId && finderId !== slot.id,
    );
    placements.set(slot.id, { parentId: parent.finderSlotId, alternativeFinderIds });
  }
  return placements;
}

export function forestLinkKinds(roots: UnlockTreeNode[]): { admin: boolean; missingSender: boolean } {
  const result = { admin: false, missingSender: false };
  const visit = (node: UnlockTreeNode) => {
    result.admin ||= node.adminLink;
    result.missingSender ||= node.missingSender !== null;
    node.children.forEach(visit);
  };
  roots.forEach(visit);
  return result;
}

export function buildUnlockForest(slots: SlotRow[], blockers?: Blocker[]): UnlockForest {
  const lockers = slots.filter((slot) => slot.isSelectedSlotLock).sort((a, b) => a.position - b.position);
  const defaultRootId = lockers[0]?.id;
  const rootOfStartSlot = startSlotRoot(slots, defaultRootId);
  const nodes = new Map<number, UnlockTreeNode>();
  const parentIds = new Map<number, number>();
  const otherSenders = new Map<number, number[]>();
  const lockerIds = new Map<number, number>();
  const slotById = new Map(slots.map((slot) => [slot.id, slot]));

  for (const slot of slots) {
    const kind = nodeKind(slot);
    if (!kind) {
      continue;
    }
    nodes.set(slot.id, {
      id: slot.id,
      name: slot.name,
      game: slot.game,
      discordName: slot.discordName,
      kind,
      lockStatus: slot.lockStatus,
      goaled: isGoaled(slot),
      unlockTime: slot.unlockTime,
      otherSenderIds: [],
      alternativeFinderIds: [],
      openUnlocks: [],
      adminUnlocks: slot.locks
        .filter((lock) => lock.unlocked && lock.adminSent)
        .map((lock) => {
          const found = foundCopy(lock);
          return {
            lockerName: lock.lockerName,
            foundBySlotId: found?.senderSlotId ?? null,
            foundByName: found?.senderSlotId == null ? null : (slotById.get(found.senderSlotId)?.name ?? null),
            foundAt: found?.firstSeenAt ?? null,
          };
        }),
      adminLink: false,
      missingSender: null,
      children: [],
    });
    const startRootId = kind === 'start' ? rootOfStartSlot(slot) : undefined;
    if (startRootId !== undefined) {
      parentIds.set(slot.id, startRootId);
    }
    if (kind === 'unlocked' || kind === 'partial') {
      const lock = completingLock(slot.locks);
      const senderId = lock ? effectiveSenderId(lock) : null;
      const parentId = senderId ?? lock?.lockerSlotId ?? defaultRootId;
      if (parentId !== undefined) {
        parentIds.set(slot.id, parentId);
      }
      if (lock) {
        lockerIds.set(slot.id, lock.lockerSlotId);
      }
      const node = nodes.get(slot.id);
      if (node && lock?.adminSent && senderId === null) {
        node.adminLink = true;
      }
      otherSenders.set(
        slot.id,
        slot.locks
          .filter((other) => other.unlocked && other !== lock)
          .map((other) => effectiveSenderId(other) ?? other.lockerSlotId),
      );
    }
  }

  const alternativeFinders = new Map<number, number[]>();
  if (blockers) {
    const placements = forecastPlacements(slots, blockers, new Set(nodes.keys()));
    for (const slot of slots) {
      const placement = placements.get(slot.id);
      if (!placement) {
        continue;
      }
      nodes.set(slot.id, {
        id: slot.id,
        name: slot.name,
        game: slot.game,
        discordName: slot.discordName,
        kind: 'locked',
        lockStatus: slot.lockStatus,
        goaled: false,
        unlockTime: null,
        otherSenderIds: [],
        alternativeFinderIds: [],
        openUnlocks: [],
        adminUnlocks: [],
        adminLink: false,
        missingSender: null,
        children: [],
      });
      parentIds.set(slot.id, placement.parentId);
      alternativeFinders.set(slot.id, placement.alternativeFinderIds);
    }
    const nameOf = (id: number) => slots.find((slot) => slot.id === id)?.name ?? `#${id}`;
    for (const blocker of blockers) {
      const node = nodes.get(blocker.lockedSlotId);
      if (!node) {
        continue;
      }
      node.openUnlocks.push({
        finderSlotId: blocker.finderSlotId,
        finderName: nameOf(blocker.finderSlotId),
        locationName: blocker.locationName,
        sphere: blocker.sphere,
      });
      if (node.kind === 'partial') {
        alternativeFinders.set(node.id, [...(alternativeFinders.get(node.id) ?? []), blocker.finderSlotId]);
      }
    }
  }

  const leadsToCycle = (childId: number, parentId: number): boolean => {
    let current: number | undefined = parentId;
    const seen = new Set<number>();
    while (current !== undefined && !seen.has(current)) {
      if (current === childId) {
        return true;
      }
      seen.add(current);
      current = parentIds.get(current);
    }
    return false;
  };

  for (const node of nodes.values()) {
    const parentId = parentIds.get(node.id);
    node.otherSenderIds = [...new Set(otherSenders.get(node.id) ?? [])].filter(
      (senderId) => senderId !== parentId && senderId !== node.id && nodes.has(senderId),
    );
    node.alternativeFinderIds = [...new Set(alternativeFinders.get(node.id) ?? [])].filter(
      (finderId) => finderId !== parentId && finderId !== node.id && nodes.has(finderId),
    );
    node.openUnlocks.sort((a, b) => a.sphere - b.sphere || a.finderName.localeCompare(b.finderName));
  }

  const roots: UnlockTreeNode[] = [];
  for (const node of nodes.values()) {
    const parentId = parentIds.get(node.id);
    const parent = parentId === undefined ? undefined : nodes.get(parentId);
    if (parent && parentId !== undefined && !leadsToCycle(node.id, parentId)) {
      parent.children.push(node);
    } else if (node.kind === 'slotlock') {
      roots.push(node);
    } else {
      const missing = parentId === undefined || nodes.has(parentId) ? undefined : slotById.get(parentId);
      if (missing) {
        node.missingSender = { slotId: missing.id, name: missing.name, lockStatus: missing.lockStatus };
      }
      const lockerId = lockerIds.get(node.id);
      const locker = missing && lockerId !== undefined ? nodes.get(lockerId) : undefined;
      if (locker && locker !== node && !leadsToCycle(node.id, locker.id)) {
        parentIds.set(node.id, locker.id);
        locker.children.push(node);
        continue;
      }
      parentIds.delete(node.id);
      const root = defaultRootId === undefined ? undefined : nodes.get(defaultRootId);
      if (root && root !== node) {
        root.children.push(node);
      } else {
        roots.push(node);
      }
    }
  }

  return {
    roots: sortTree(roots),
    lockedSlotCount: slots.filter((slot) => slot.lockStatus === 'locked' && !nodes.has(slot.id)).length,
  };
}
