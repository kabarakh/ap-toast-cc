import { describe, expect, it } from 'vite-plus/test';

import { buildUnlockForest, type UnlockTreeNode } from '../unlock-tree';
import { slotRow } from './fixtures';
import type { Blocker, SlotLock } from '@/api/types';

const lock = (lockerSlotId: number, senderSlotId: number | null, unlockTime: string | null): SlotLock => ({
  lockerSlotId,
  lockerName: 'Locker',
  unlocked: true,
  senderSlotId,
  senderName: null,
  unlockTime,
  timeSource: unlockTime ? 'sync' : 'unknown',
  laterUnlocks: [],
});

const names = (nodes: UnlockTreeNode[]): unknown[] =>
  nodes.map((node) => (node.children.length > 0 ? [node.name, names(node.children)] : node.name));

describe('buildUnlockForest', () => {
  const slots = [
    slotRow({ id: 1, name: 'Locker', isSlotLock: true, isSelectedSlotLock: true }),
    slotRow({ id: 2, name: 'Start', lockStatus: 'start_slot', completionStatus: 'goal' }),
    slotRow({ id: 3, name: 'B', lockStatus: 'unlocked', locks: [lock(1, 2, '2026-10-20T10:00:00Z')] }),
    slotRow({ id: 4, name: 'C', lockStatus: 'unlocked', locks: [lock(1, 3, null)] }),
    slotRow({ id: 5, name: 'D', lockStatus: 'unlocked', locks: [lock(1, null, null)] }),
    slotRow({ id: 6, name: 'E', lockStatus: 'locked' }),
  ];

  it('builds the tree from the senders of the unlock items', () => {
    const forest = buildUnlockForest(slots);
    expect(names(forest.roots)).toEqual([['Locker', ['D', ['Start', [['B', ['C']]]]]]]);
    expect(forest.lockedSlotCount).toBe(1);
  });

  it('marks goaled slots and the node kinds', () => {
    const root = buildUnlockForest(slots).roots[0];
    const start = root?.children.find((node) => node.name === 'Start');
    expect(root?.kind).toBe('slotlock');
    expect(start).toMatchObject({ kind: 'start', goaled: true });
  });

  it('uses the sender of the last necessary unlock item', () => {
    const forest = buildUnlockForest([
      ...slots.slice(0, 3),
      slotRow({
        id: 7,
        name: 'F',
        lockStatus: 'unlocked',
        locks: [lock(1, 2, '2026-10-20T10:00:00Z'), lock(8, 3, '2026-10-21T10:00:00Z')],
      }),
    ]);
    expect(names(forest.roots)).toEqual([['Locker', [['Start', [['B', ['F']]]]]]]);
    const f = forest.roots[0]?.children[0]?.children[0]?.children[0];
    expect(f).toMatchObject({ name: 'F', otherSenderIds: [2] });
  });

  it('puts a start slot below the SlotLock slot that locks the other slots of its player', () => {
    const forest = buildUnlockForest([
      slotRow({ id: 1, name: 'Locker A', isSlotLock: true, isSelectedSlotLock: true }),
      slotRow({ id: 2, name: 'Locker B', isSlotLock: true, isSelectedSlotLock: true }),
      slotRow({ id: 3, name: 'A1', discordUserId: 'a', lockStatus: 'start_slot' }),
      slotRow({ id: 4, name: 'A2', discordUserId: 'a', lockStatus: 'unlocked', locks: [lock(1, 5, null)] }),
      slotRow({ id: 5, name: 'B1', discordUserId: 'b', lockStatus: 'start_slot' }),
      slotRow({
        id: 6,
        name: 'B2',
        discordUserId: 'b',
        lockStatus: 'locked',
        locks: [{ ...lock(2, null, null), unlocked: false }],
      }),
      slotRow({ id: 7, name: 'C1', discordUserId: null, lockStatus: 'start_slot' }),
    ]);
    expect(names(forest.roots)).toEqual([
      ['Locker A', ['A1', 'C1']],
      ['Locker B', [['B1', ['A2']]]],
    ]);
  });

  it('breaks cycles and keeps all unlocked slots in the tree', () => {
    const forest = buildUnlockForest([
      slots[0]!,
      slotRow({ id: 3, name: 'B', lockStatus: 'unlocked', locks: [lock(1, 4, null)] }),
      slotRow({ id: 4, name: 'C', lockStatus: 'unlocked', locks: [lock(1, 3, null)] }),
    ]);
    expect(names(forest.roots)).toEqual([['Locker', [['B', ['C']]]]]);
  });
});

describe('buildUnlockForest with the locations of the open unlock items', () => {
  const closed = (lockerSlotId: number): SlotLock => ({ ...lock(lockerSlotId, null, null), unlocked: false });
  const copy = (lockedSlotId: number, finderSlotId: number, sphere: number, lockerSlotId = 1): Blocker => ({
    lockedSlotId,
    lockerSlotId,
    finderSlotId,
    locationName: `Location ${finderSlotId}-${sphere}`,
    sphere,
  });
  const base = [
    slotRow({ id: 1, name: 'Locker', isSlotLock: true, isSelectedSlotLock: true }),
    slotRow({ id: 2, name: 'Start', lockStatus: 'start_slot' }),
    slotRow({ id: 3, name: 'Open', lockStatus: 'unlocked', locks: [lock(1, 2, null)] }),
  ];

  it('puts a locked slot below the finder of the copy with the lowest sphere', () => {
    const forest = buildUnlockForest(
      [...base, slotRow({ id: 4, name: 'X', lockStatus: 'locked', locks: [closed(1)] })],
      [copy(4, 2, 5), copy(4, 3, 2)],
    );
    expect(names(forest.roots)).toEqual([['Locker', [['Start', [['Open', ['X']]]]]]]);
    const x = forest.roots[0]?.children[0]?.children[0]?.children[0];
    expect(x).toMatchObject({ kind: 'locked', alternativeFinderIds: [2] });
    expect(x?.openUnlocks.map((open) => open.sphere)).toEqual([2, 5]);
    expect(forest.lockedSlotCount).toBe(0);
  });

  it('chains locked slots and uses only finders that are in the tree', () => {
    const forest = buildUnlockForest(
      [
        ...base,
        slotRow({ id: 4, name: 'X', lockStatus: 'locked', locks: [closed(1)] }),
        slotRow({ id: 5, name: 'Y', lockStatus: 'locked', locks: [closed(1)] }),
        slotRow({ id: 6, name: 'Z', lockStatus: 'locked', locks: [closed(1)] }),
      ],
      [copy(4, 3, 3), copy(5, 4, 1), copy(5, 9, 0), copy(4, 5, 1)],
    );
    expect(names(forest.roots)).toEqual([['Locker', [['Start', [['Open', [['X', ['Y']]]]]]]]]);
    expect(forest.lockedSlotCount).toBe(1);
  });

  it('uses the last needed item when more SlotLock slots lock a slot', () => {
    const forest = buildUnlockForest(
      [
        base[0]!,
        slotRow({ id: 7, name: 'Locker 2', isSlotLock: true, isSelectedSlotLock: true, position: 2 }),
        ...base.slice(1),
        slotRow({ id: 4, name: 'X', lockStatus: 'locked', locks: [closed(1), closed(7)] }),
      ],
      [copy(4, 2, 1, 1), copy(4, 3, 4, 7)],
    );
    const x = forest.roots[0]?.children[0]?.children[0]?.children[0];
    expect(x).toMatchObject({ name: 'X', alternativeFinderIds: [2] });
  });

  it('leaves out a locked slot when one of its unlock items has no location', () => {
    const forest = buildUnlockForest(
      [
        base[0]!,
        slotRow({ id: 7, name: 'Locker 2', isSlotLock: true, isSelectedSlotLock: true, position: 2 }),
        ...base.slice(1),
        slotRow({ id: 4, name: 'X', lockStatus: 'locked', locks: [closed(1), closed(7)] }),
      ],
      [copy(4, 2, 1, 1)],
    );
    expect(forest.lockedSlotCount).toBe(1);
  });
});

describe('buildUnlockForest with copies in other locked slots', () => {
  const closed = (lockerSlotId: number): SlotLock => ({ ...lock(lockerSlotId, null, null), unlocked: false });
  const copy = (lockedSlotId: number, finderSlotId: number, sphere: number): Blocker => ({
    lockedSlotId,
    lockerSlotId: 1,
    finderSlotId,
    locationName: `Location ${finderSlotId}`,
    sphere,
  });
  const base = [
    slotRow({ id: 1, name: 'Locker', isSlotLock: true, isSelectedSlotLock: true }),
    slotRow({ id: 2, name: 'Start', lockStatus: 'start_slot' }),
  ];

  it('prefers a copy with a lower sphere in a slot that is locked too', () => {
    const forest = buildUnlockForest(
      [
        ...base,
        slotRow({ id: 4, name: 'X', lockStatus: 'locked', locks: [closed(1)] }),
        slotRow({ id: 5, name: 'Y', lockStatus: 'locked', locks: [closed(1)] }),
      ],
      [copy(4, 2, 1), copy(5, 4, 3), copy(5, 2, 6)],
    );
    expect(names(forest.roots)).toEqual([['Locker', [['Start', [['X', ['Y']]]]]]]);
  });

  it('breaks a cycle of the best copies with a copy in an earlier slot', () => {
    const forest = buildUnlockForest(
      [
        ...base,
        slotRow({ id: 4, name: 'X', lockStatus: 'locked', locks: [closed(1)] }),
        slotRow({ id: 5, name: 'Y', lockStatus: 'locked', locks: [closed(1)] }),
      ],
      [copy(4, 5, 1), copy(4, 2, 4), copy(5, 4, 1), copy(5, 2, 5)],
    );
    expect(names(forest.roots)).toEqual([['Locker', [['Start', [['X', ['Y']]]]]]]);
  });
});
