import { Injectable, Logger } from '@nestjs/common';

import type { Prisma, Room } from '../generated/prisma/client.js';
import { LiveGateway } from '../live/live.gateway.js';
import { nextGoalTime, type GoalTimeSource } from '../locations/goal-time.logic.js';
import { LocationStatusService } from '../locations/location-status.service.js';
import { detectLocks, detectStartSlots } from '../lock/lock.logic.js';
import type { LockDetectionResult } from '../lock/lock.types.js';
import { estimateUnlockTime } from '../lock/unlock-time.logic.js';
import { PaceSignalsService } from '../pace/pace-signals.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { trackerOwnerIdentity } from '../room-setup/owner-check.js';
import { shouldAutoArchive } from '../rooms/archive.logic.js';
import { RoomsService } from '../rooms/rooms.service.js';
import type { CheeseTracker } from '../sources/cheese/cheese.schemas.js';
import { CheeseService } from '../sources/cheese/cheese.service.js';
import {
  checksHistoryPoints,
  lockedSlotNamesByPosition,
  receivedItemsByPosition,
  archipelagoSlotsByPosition,
  slotIdentity,
  slotRecordsFromCheese,
} from './room-source.mapper.js';
import { RoomSourceService, type RoomSource } from './room-source.service.js';
import { diffRoster } from './roster.diff.js';
import { compressSnapshotPayload, snapshotHash } from './snapshot-payload.js';

export type SyncTrigger = 'schedule' | 'manual' | 'create' | 'seed';
export type SyncOutcome = 'success' | 'failed' | 'skipped';

type SlotIdByPosition = Map<number, number>;

@Injectable()
export class SyncService {
  private readonly logger = new Logger(SyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly rooms: RoomsService,
    private readonly roomSource: RoomSourceService,
    private readonly cheese: CheeseService,
    private readonly live: LiveGateway,
    private readonly locationStatus: LocationStatusService,
    private readonly paceSignals: PaceSignalsService,
  ) {}

  async syncRoom(roomId: number, trigger: SyncTrigger): Promise<SyncOutcome> {
    if (this.rooms.isSyncRunning(roomId)) {
      return 'skipped';
    }
    const room = await this.prisma.room.findUniqueOrThrow({ where: { id: roomId } });
    if (room.archivedAt !== null) {
      return 'skipped';
    }
    this.rooms.markSyncRunning(roomId, true);
    const startedAt = new Date();
    const run = await this.prisma.syncRun.create({ data: { roomId, trigger, startedAt, result: 'running' } });
    try {
      const before = await this.rooms.getRosterForRoom(roomId);
      const source = await this.roomSource.fetch(room.cheeseTrackerId);
      await this.saveSnapshots(roomId, run.id, source);
      const isFirstSync = room.lastSuccessfulSyncAt === null;
      const changedLocations = await this.applySource(room, source, startedAt, isFirstSync);
      if (isFirstSync) {
        await this.estimateUnknownUnlockTimes(room);
      }
      await this.prisma.syncRun.update({ where: { id: run.id }, data: { finishedAt: new Date(), result: 'success' } });
      this.rooms.markSyncRunning(roomId, false);
      const updatedRoom = await this.prisma.room.findUniqueOrThrow({ where: { id: roomId } });
      const after = await this.rooms.getRosterForRoom(roomId);
      this.live.publishSynced({
        slug: room.slug,
        room: this.rooms.toDetail(updatedRoom, after, await this.rooms.hasSeed(roomId)),
        ...diffRoster(before, after),
      });
      if (changedLocations > 0) {
        await this.locationStatus.publishChanged(room.slug, roomId, changedLocations);
      }
      return 'success';
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Synchronization of room ${room.slug} failed: ${message}`);
      await this.prisma.syncRun.update({
        where: { id: run.id },
        data: { finishedAt: new Date(), result: 'failed', error: message },
      });
      const failedRoom = await this.prisma.room.update({
        where: { id: roomId },
        data: { lastSyncAt: startedAt, lastSyncError: message },
      });
      this.rooms.markSyncRunning(roomId, false);
      this.live.publishSyncFailed({ slug: room.slug, syncStatus: this.rooms.toSyncStatus(failedRoom) });
      return 'failed';
    } finally {
      this.rooms.markSyncRunning(roomId, false);
      await this.updatePaceSignals(room);
    }
  }

  private async updatePaceSignals(room: Room): Promise<void> {
    try {
      await this.paceSignals.updateSignals(room);
    } catch (error) {
      this.logger.warn(`Pace signals of room ${room.slug} not updated: ${String(error)}`);
    }
  }

  private async saveSnapshots(roomId: number, syncRunId: number, source: RoomSource): Promise<void> {
    const payloads: Record<string, unknown> = {
      cheese: source.cheese,
      ap_tracker: source.tracker,
      ap_static: source.staticTracker,
      ap_slot_data: source.slotData,
    };
    for (const [sourceName, payload] of Object.entries(payloads)) {
      const hash = snapshotHash(sourceName, payload);
      const last = await this.prisma.syncSnapshot.findFirst({
        where: { roomId, source: sourceName },
        orderBy: { id: 'desc' },
      });
      if (last?.hash === hash) {
        await this.prisma.syncSnapshot.update({ where: { id: last.id }, data: { lastSyncRunId: syncRunId } });
      } else {
        await this.prisma.syncSnapshot.create({
          data: {
            roomId,
            source: sourceName,
            hash,
            compressedPayload: await compressSnapshotPayload(JSON.stringify(payload)),
            firstSyncRunId: syncRunId,
            lastSyncRunId: syncRunId,
          },
        });
      }
    }
  }

  private async applySource(room: Room, source: RoomSource, now: Date, isFirstSync: boolean): Promise<number> {
    const records = slotRecordsFromCheese(source.cheese, archipelagoSlotsByPosition(source.roomStatus, source.tracker));
    return this.prisma.$transaction(async (tx) => {
      await tx.slot.deleteMany({
        where: { roomId: room.id, position: { notIn: records.map((record) => record.position) } },
      });
      const previousSlots = await tx.slot.findMany({ where: { roomId: room.id } });
      const previousByPosition = new Map(
        previousSlots.map((slot) => [
          slot.position,
          { ...slot, goalTimeSource: slot.goalTimeSource as GoalTimeSource | null },
        ]),
      );
      for (const record of records) {
        const data = { ...record, ...nextGoalTime(previousByPosition.get(record.position), record, now) };
        await tx.slot.upsert({
          where: { roomId_position: { roomId: room.id, position: record.position } },
          create: { roomId: room.id, ...data },
          update: data,
        });
      }
      const slots = await tx.slot.findMany({ where: { roomId: room.id } });
      const slotIdByPosition: SlotIdByPosition = new Map(slots.map((slot) => [slot.position, slot.id]));
      const selectedPositions = slots.filter((slot) => slot.isSelectedSlotLock).map((slot) => slot.position);
      const lockedSlotNamesByLocker = lockedSlotNamesByPosition(source.slotData, selectedPositions);
      const detection = detectLocks({
        slots: records.map(slotIdentity),
        slotLockPositions: selectedPositions,
        lockedSlotNamesByLocker,
        receivedItemsByLocker: receivedItemsByPosition(source.tracker, selectedPositions, source.slotLockItemNames),
        overrides: [],
      });
      const startPositions = detectStartSlots(
        records.map((record) => ({ ...slotIdentity(record), isSlotLock: record.isSlotLock })),
        selectedPositions,
        lockedSlotNamesByLocker,
        detection.assignments,
      );
      await tx.slot.updateMany({ where: { roomId: room.id }, data: { isStartSlot: false } });
      await tx.slot.updateMany({
        where: { roomId: room.id, position: { in: startPositions } },
        data: { isStartSlot: true },
      });
      await this.storeDetectedLocks(tx, room.id, detection, slotIdByPosition);
      await this.storeNewUnlocks(tx, room.id, detection, slotIdByPosition, now, isFirstSync);
      await this.storeLaterUnlocks(tx, room.id, detection, slotIdByPosition, now, isFirstSync);
      await this.applyOwnerChange(tx, room, source.cheese);
      await tx.room.update({
        where: { id: room.id },
        data: {
          archipelagoOrigin: source.archipelagoOrigin,
          archipelagoTrackerId: source.archipelagoTrackerId,
          archipelagoRoomId: source.archipelagoRoomId,
          ownerCtUserId: source.cheese.owner_ct_user_id ?? null,
          ownerDiscordName: source.cheese.owner_discord_username ?? null,
          ...(room.limitsOverridden
            ? {}
            : {
                yellowLimitHours: source.cheese.inactivity_threshold_yellow_hours,
                redLimitHours: source.cheese.inactivity_threshold_red_hours,
              }),
          unknownSlotNames: JSON.stringify(detection.unknownSlotNames),
          lastSyncAt: now,
          lastSuccessfulSyncAt: now,
          lastSyncError: null,
          ...(shouldAutoArchive(room, slots) ? { archivedAt: now, archiveReason: 'auto' } : {}),
        },
      });
      return this.locationStatus.applyChecks(tx, room.id, source.tracker.player_checks_done, now);
    });
  }

  private async applyOwnerChange(tx: Prisma.TransactionClient, room: Room, cheese: CheeseTracker): Promise<void> {
    const ownerUnchanged =
      (cheese.owner_ct_user_id ?? null) === room.ownerCtUserId &&
      (cheese.owner_discord_username ?? null) === room.ownerDiscordName;
    if (ownerUnchanged) {
      return;
    }
    const userId = await this.ownerUserId(tx, cheese);
    if (userId === null) {
      this.logger.warn(`The new owner of the Cheese tracker of room ${room.slug} is not clear`);
      return;
    }
    const current = await tx.roomAdmin.findFirst({ where: { roomId: room.id, isOwner: true } });
    if (current?.userId === userId) {
      return;
    }
    await tx.roomAdmin.updateMany({ where: { roomId: room.id, isOwner: true }, data: { isOwner: false } });
    await tx.roomAdmin.upsert({
      where: { roomId_userId: { roomId: room.id, userId } },
      create: { roomId: room.id, userId, isOwner: true, role: 'admin' },
      update: { isOwner: true, role: 'admin' },
    });
    this.logger.log(`The owner of room ${room.slug} changed with the owner of the Cheese tracker`);
  }

  private async ownerUserId(tx: Prisma.TransactionClient, cheese: CheeseTracker): Promise<number | null> {
    const identity = trackerOwnerIdentity(cheese);
    if (identity === null) {
      return null;
    }
    if ('discordId' in identity) {
      const name =
        cheese.games.find((game) => game.effective_discord_user_id === identity.discordId)
          ?.effective_discord_username ?? identity.discordId;
      const user = await tx.user.upsert({
        where: { discordId: identity.discordId },
        create: { discordId: identity.discordId, name },
        update: {},
      });
      return user.id;
    }
    const username = identity.username.toLocaleLowerCase('en');
    const users = await tx.user.findMany({ where: { username: { not: '' } } });
    const matches = users.filter((user) => user.username.toLocaleLowerCase('en') === username);
    return matches.length === 1 && matches[0] ? matches[0].id : null;
  }

  private async storeDetectedLocks(
    tx: Prisma.TransactionClient,
    roomId: number,
    detection: LockDetectionResult,
    slotIdByPosition: SlotIdByPosition,
  ): Promise<void> {
    const existing = await tx.lockAssignment.findMany({ where: { roomId } });
    const detectedKeys = new Set<string>();
    for (const assignment of detection.assignments) {
      const lockerSlotId = slotIdByPosition.get(assignment.lockerPosition);
      const lockedSlotId = slotIdByPosition.get(assignment.lockedPosition);
      if (lockerSlotId === undefined || lockedSlotId === undefined) {
        continue;
      }
      detectedKeys.add(`${lockerSlotId}:${lockedSlotId}`);
      const row = existing.find((lock) => lock.lockerSlotId === lockerSlotId && lock.lockedSlotId === lockedSlotId);
      if (!row) {
        await tx.lockAssignment.create({ data: { roomId, lockerSlotId, lockedSlotId, source: 'detected' } });
      }
    }
    const obsolete = existing.filter(
      (lock) => lock.source === 'detected' && !detectedKeys.has(`${lock.lockerSlotId}:${lock.lockedSlotId}`),
    );
    if (obsolete.length > 0) {
      await tx.lockAssignment.deleteMany({ where: { id: { in: obsolete.map((lock) => lock.id) } } });
    }
  }

  private async storeNewUnlocks(
    tx: Prisma.TransactionClient,
    roomId: number,
    detection: LockDetectionResult,
    slotIdByPosition: SlotIdByPosition,
    now: Date,
    isFirstSync: boolean,
  ): Promise<void> {
    const existing = await tx.unlockItem.findMany({ where: { roomId } });
    for (const item of detection.firstUnlockItems) {
      const lockerSlotId = slotIdByPosition.get(item.lockerPosition);
      const lockedSlotId = slotIdByPosition.get(item.lockedPosition);
      if (lockerSlotId === undefined || lockedSlotId === undefined) {
        continue;
      }
      const stored = existing.find(
        (unlock) => unlock.lockerSlotId === lockerSlotId && unlock.lockedSlotId === lockedSlotId,
      );
      if (stored) {
        if (stored.senderSlotId === null && stored.adminSent !== item.adminSent) {
          await tx.unlockItem.update({ where: { id: stored.id }, data: { adminSent: item.adminSent } });
        }
        continue;
      }
      await tx.unlockItem.create({
        data: {
          roomId,
          lockerSlotId,
          lockedSlotId,
          senderSlotId: slotIdByPosition.get(item.senderPosition) ?? null,
          adminSent: item.adminSent,
          firstSeenAt: now,
          unlockTime: isFirstSync ? null : now,
          timeSource: isFirstSync ? 'unknown' : 'sync',
        },
      });
    }
  }

  private async storeLaterUnlocks(
    tx: Prisma.TransactionClient,
    roomId: number,
    detection: LockDetectionResult,
    slotIdByPosition: SlotIdByPosition,
    now: Date,
    isFirstSync: boolean,
  ): Promise<void> {
    const existing = await tx.laterUnlockItem.findMany({ where: { roomId }, orderBy: { sequence: 'asc' } });
    const knownTimes = laterUnlockTimes(existing);
    await tx.laterUnlockItem.deleteMany({ where: { roomId } });
    const occurrences = new Map<string, number>();
    const rows = detection.laterUnlockItems.flatMap((item, sequence) => {
      const lockerSlotId = slotIdByPosition.get(item.lockerPosition);
      const lockedSlotId = slotIdByPosition.get(item.lockedPosition);
      if (lockerSlotId === undefined || lockedSlotId === undefined) {
        return [];
      }
      const pair = `${lockerSlotId}:${lockedSlotId}`;
      const occurrence = occurrences.get(pair) ?? 0;
      occurrences.set(pair, occurrence + 1);
      const key = `${pair}:${occurrence}`;
      const firstSeenAt = knownTimes.has(key) ? (knownTimes.get(key) ?? null) : isFirstSync ? null : now;
      const senderSlotId = slotIdByPosition.get(item.senderPosition) ?? null;
      return [{ roomId, lockerSlotId, lockedSlotId, senderSlotId, sequence, firstSeenAt }];
    });
    if (rows.length > 0) {
      await tx.laterUnlockItem.createMany({ data: rows });
    }
  }

  private async estimateUnknownUnlockTimes(room: Room): Promise<void> {
    const unknown = await this.prisma.unlockItem.findMany({
      where: { roomId: room.id, timeSource: 'unknown' },
      include: { lockedSlot: true },
    });
    if (unknown.length === 0) {
      return;
    }
    let history;
    try {
      history = checksHistoryPoints(await this.cheese.getChecksHistory(room.cheeseTrackerId), new Date());
    } catch (error) {
      this.logger.warn(`Checks history of room ${room.slug} not available: ${String(error)}`);
      return;
    }
    for (const unlock of unknown) {
      const estimate = estimateUnlockTime(history, String(unlock.lockedSlot.cheeseGameId));
      if (estimate) {
        await this.prisma.unlockItem.update({
          where: { id: unlock.id },
          data: { unlockTime: estimate, timeSource: 'estimated' },
        });
      }
    }
  }
}

function laterUnlockTimes(
  rows: { lockerSlotId: number; lockedSlotId: number; firstSeenAt: Date | null }[],
): Map<string, Date | null> {
  const occurrences = new Map<string, number>();
  const times = new Map<string, Date | null>();
  for (const row of rows) {
    const pair = `${row.lockerSlotId}:${row.lockedSlotId}`;
    const occurrence = occurrences.get(pair) ?? 0;
    occurrences.set(pair, occurrence + 1);
    times.set(`${pair}:${occurrence}`, row.firstSeenAt);
  }
  return times;
}
