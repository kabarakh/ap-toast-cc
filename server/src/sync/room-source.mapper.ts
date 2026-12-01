import type { ReceivedItem, SlotIdentity } from '../lock/lock.types.js';
import type { ChecksHistoryPoint } from '../lock/unlock-time.logic.js';
import { CHECKS_HISTORY_STEP_MINUTES } from '../pace/pace.constants.js';
import {
  slotLockSlotDataSchema,
  type RoomStatus,
  type SlotDataTracker,
  type TrackerData,
} from '../sources/archipelago/archipelago.schemas.js';
import type { CheeseChecksHistory, CheeseTracker } from '../sources/cheese/cheese.schemas.js';

export const SLOTLOCK_GAME = 'SlotLock';
const ITEM_ID_INDEX = 0;
const LOCATION_INDEX = 1;
const SENDER_INDEX = 2;
const SERVER_POSITION = 0;
const CHEAT_LOCATION = -1;
const FIRST_PLAYER_POSITION = 1;
const ALIAS_DISPLAY_PATTERN = /^(.+) \((.+)\)$/;
const MS_PER_MINUTE = 60_000;

export interface ArchipelagoSlotInfo {
  name: string | null;
  alias: string | null;
  goal: boolean;
  activity: Date | null;
}

export const ARCHIPELAGO_CLIENT_GOAL = 30;

export interface SlotRecord {
  cheeseGameId: number;
  position: number;
  name: string;
  archipelagoName: string | null;
  archipelagoGoal: boolean;
  archipelagoActivity: Date | null;
  game: string;
  discordUserId: string | null;
  discordName: string | null;
  checksDone: number;
  checksTotal: number;
  lastActivity: Date | null;
  lastChecked: Date | null;
  trackerStatus: string;
  progressionStatus: string;
  completionStatus: string;
  availabilityStatus: string;
  notes: string;
  isSlotLock: boolean;
}

export function archipelagoSlotsByPosition(
  roomStatus: RoomStatus | null,
  tracker: TrackerData | null,
): Map<number, ArchipelagoSlotInfo> {
  const result = new Map<number, ArchipelagoSlotInfo>();
  const entry = (position: number): ArchipelagoSlotInfo =>
    result.get(position) ?? { name: null, alias: null, goal: false, activity: null };
  roomStatus?.players.forEach(([name], index) => {
    result.set(index + FIRST_PLAYER_POSITION, { ...entry(index + FIRST_PLAYER_POSITION), name });
  });
  for (const alias of tracker?.aliases ?? []) {
    result.set(alias.player, { ...entry(alias.player), alias: alias.alias });
  }
  for (const status of tracker?.player_status ?? []) {
    result.set(status.player, { ...entry(status.player), goal: status.status === ARCHIPELAGO_CLIENT_GOAL });
  }
  for (const timer of tracker?.activity_timers ?? []) {
    const activity = timer.time === null ? null : new Date(timer.time);
    result.set(timer.player, {
      ...entry(timer.player),
      activity: activity !== null && !Number.isNaN(activity.getTime()) ? activity : null,
    });
  }
  return result;
}

export function slotIdentity(slot: Pick<SlotRecord, 'position' | 'name' | 'archipelagoName'>): SlotIdentity {
  const display = ALIAS_DISPLAY_PATTERN.exec(slot.name);
  const aliases = [slot.archipelagoName, display?.[1], display?.[2]].filter(
    (alias): alias is string => typeof alias === 'string' && alias.length > 0,
  );
  return { position: slot.position, name: slot.name, aliases };
}

export function slotRecordsFromCheese(
  tracker: CheeseTracker,
  archipelagoSlots: Map<number, ArchipelagoSlotInfo> = new Map(),
): SlotRecord[] {
  return tracker.games.map((game) => ({
    cheeseGameId: game.id,
    position: game.position,
    name: game.name,
    archipelagoName: archipelagoSlots.get(game.position)?.name ?? null,
    archipelagoGoal: archipelagoSlots.get(game.position)?.goal ?? false,
    archipelagoActivity: archipelagoSlots.get(game.position)?.activity ?? null,
    game: game.game,
    discordUserId: game.effective_discord_user_id ?? null,
    discordName: game.effective_discord_username ?? game.discord_username ?? null,
    checksDone: game.checks_done,
    checksTotal: game.checks_total,
    lastActivity: game.last_activity ? new Date(game.last_activity) : null,
    lastChecked: game.last_checked ? new Date(game.last_checked) : null,
    trackerStatus: game.tracker_status,
    progressionStatus: game.progression_status,
    completionStatus: game.completion_status,
    availabilityStatus: game.availability_status,
    notes: game.notes,
    isSlotLock: game.game === SLOTLOCK_GAME,
  }));
}

export function receivedItemsByPosition(
  tracker: TrackerData,
  positions: number[],
  itemNames: Map<number, string>,
): Map<number, ReceivedItem[]> {
  const result = new Map<number, ReceivedItem[]>();
  for (const position of positions) {
    const entry = tracker.player_items_received.find((received) => received.player === position);
    const items = (entry?.items ?? []).flatMap((item) => {
      const itemName = itemNames.get(item[ITEM_ID_INDEX]);
      return itemName === undefined
        ? []
        : [
            {
              itemName,
              senderPosition: item[SENDER_INDEX],
              adminSent: item[SENDER_INDEX] === SERVER_POSITION && item[LOCATION_INDEX] === CHEAT_LOCATION,
            },
          ];
    });
    result.set(position, items);
  }
  return result;
}

export function lockedSlotNamesByPosition(slotData: SlotDataTracker, positions: number[]): Map<number, string[]> {
  const result = new Map<number, string[]>();
  for (const position of positions) {
    const entry = slotData.find((data) => data.player === position);
    const parsed = slotLockSlotDataSchema.safeParse(entry?.slot_data);
    if (parsed.success) {
      result.set(position, parsed.data.locked_slots);
    }
  }
  return result;
}

export function itemNamesById(itemNameToId: Record<string, number>): Map<number, string> {
  return new Map(Object.entries(itemNameToId).map(([name, id]) => [id, name]));
}

export function checksHistoryPoints(history: CheeseChecksHistory, now: Date): ChecksHistoryPoint[] {
  return history.map((point) => {
    const windowEnd = new Date(point.time).getTime() + CHECKS_HISTORY_STEP_MINUTES * MS_PER_MINUTE;
    return { time: new Date(Math.min(windowEnd, now.getTime())), checksBySlotKey: point.slots };
  });
}
