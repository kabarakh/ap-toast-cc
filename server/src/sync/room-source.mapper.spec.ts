import { loadFixture } from '../../test/fixtures/fixtures.js';
import { detectLocks } from '../lock/lock.logic.js';
import {
  datapackageSchema,
  roomStatusSchema,
  slotDataTrackerSchema,
  trackerDataSchema,
} from '../sources/archipelago/archipelago.schemas.js';
import { cheeseTrackerSchema, type CheeseTracker } from '../sources/cheese/cheese.schemas.js';
import {
  archipelagoSlotsByPosition,
  checksHistoryPoints,
  itemNamesById,
  lockedSlotNamesByPosition,
  receivedItemsByPosition,
  slotIdentity,
  slotRecordsFromCheese,
} from './room-source.mapper.js';

const cheese = cheeseTrackerSchema.parse(loadFixture('cheese-tracker'));
const roomStatus = roomStatusSchema.parse(loadFixture('ap-room-status'));
const tracker = trackerDataSchema.parse(loadFixture('ap-tracker'));
const slotData = slotDataTrackerSchema.parse(loadFixture('ap-slot-data'));
const itemNames = itemNamesById(datapackageSchema.parse(loadFixture('ap-datapackage-slotlock')).item_name_to_id);
const archipelagoNames = archipelagoSlotsByPosition(roomStatus, tracker);

const detect = (source: CheeseTracker, names = archipelagoNames) =>
  detectLocks({
    slots: slotRecordsFromCheese(source, names).map(slotIdentity),
    slotLockPositions: [1, 6],
    lockedSlotNamesByLocker: lockedSlotNamesByPosition(slotData, [1, 6]),
    receivedItemsByLocker: receivedItemsByPosition(tracker, [1, 6], itemNames),
    overrides: [],
  });

describe('room source mapping', () => {
  it('maps Cheese games to slot records with the Archipelago name', () => {
    const slots = slotRecordsFromCheese(cheese, archipelagoNames);
    expect(slots.map((slot) => slot.isSlotLock)).toEqual([true, false, false, false, false, true]);
    expect(slots[1]).toMatchObject({
      position: 2,
      name: 'Alice',
      discordUserId: '100000000000000001',
      lastChecked: new Date('2026-10-24T11:30:00Z'),
    });
    expect(slots[4]).toMatchObject({
      name: 'Davey (Dave)',
      archipelagoName: 'Dave',
      discordUserId: null,
      discordName: null,
      lastActivity: null,
    });
  });

  it('reads original names, aliases, goal and activity by player number', () => {
    expect(archipelagoNames.get(5)).toEqual({ name: 'Dave', alias: 'Davey', goal: false, activity: null });
    expect(archipelagoNames.get(2)).toEqual({
      name: 'Alice',
      alias: null,
      goal: false,
      activity: new Date('2026-10-24T10:00:00Z'),
    });
    expect(archipelagoNames.get(4)?.goal).toBe(true);
  });

  it('gives each slot its Cheese name, its Archipelago name and the parts of an alias display', () => {
    expect(slotIdentity({ position: 5, name: 'Davey (Dave)', archipelagoName: 'Dave' })).toEqual({
      position: 5,
      name: 'Davey (Dave)',
      aliases: ['Dave', 'Davey', 'Dave'],
    });
    expect(slotIdentity({ position: 2, name: 'Alice', archipelagoName: null }).aliases).toEqual([]);
  });

  it('maps received items to item names and senders', () => {
    const items = receivedItemsByPosition(tracker, [1, 6], itemNames);
    expect(items.get(1)).toEqual([
      { itemName: 'Unlock Alice', senderPosition: 3, adminSent: false },
      { itemName: 'Nothing', senderPosition: 2, adminSent: false },
      { itemName: 'Unlock Bonus Slot 1', senderPosition: 4, adminSent: false },
      { itemName: 'Unlock Alice', senderPosition: 5, adminSent: false },
    ]);
    expect(items.get(6)).toEqual([{ itemName: 'Unlock Carol', senderPosition: 2, adminSent: false }]);
  });

  it('marks an item from the server at the cheat location as sent by an admin', () => {
    const adminTracker = {
      ...tracker,
      player_items_received: [
        {
          team: 0,
          player: 1,
          items: [
            [1001, -1, 0, 1],
            [1001, -2, 0, 1],
            [1001, 5, 3, 1],
          ] as [number, number, number, number][],
        },
      ],
    };
    const items = receivedItemsByPosition(adminTracker, [1], new Map([[1001, 'Unlock Alice']]));
    expect(items.get(1)?.map((item) => item.adminSent)).toEqual([true, false, false]);
  });

  it('reads the locked slots from the slot data of SlotLock slots', () => {
    expect(lockedSlotNamesByPosition(slotData, [1, 6, 2])).toEqual(
      new Map([
        [1, ['Alice', 'Bob', 'Carol']],
        [6, ['Carol', 'Dave']],
      ]),
    );
  });

  it('gives the expected lock result for the fixture room', () => {
    const result = detect(cheese);
    expect(result.assignments).toHaveLength(5);
    expect(result.firstUnlockItems).toEqual([
      { lockerPosition: 1, lockedPosition: 2, senderPosition: 3, adminSent: false },
      { lockerPosition: 6, lockedPosition: 4, senderPosition: 2, adminSent: false },
    ]);
    expect(result.laterUnlockItems).toEqual([
      { lockerPosition: 1, lockedPosition: 2, senderPosition: 5, adminSent: false },
    ]);
    expect(result.unknownSlotNames).toEqual([]);
  });

  it('finds a slot that Cheese shows only with its alias', () => {
    const aliasOnly: CheeseTracker = {
      ...cheese,
      games: cheese.games.map((game) => (game.position === 5 ? { ...game, name: 'Davey' } : game)),
    };
    expect(detect(aliasOnly).unknownSlotNames).toEqual([]);
    expect(detect(aliasOnly, new Map()).unknownSlotNames).toEqual(['Dave']);
  });
});

describe('checksHistoryPoints', () => {
  it('gives each point the end of its 10-minute window and not a time after now', () => {
    const history = [
      { time: '2026-11-14T01:10:00Z', slots: { '7': 90 } },
      { time: '2026-11-14T11:00:00Z', slots: { '7': 94 } },
    ];
    expect(checksHistoryPoints(history, new Date('2026-11-14T11:04:00Z'))).toEqual([
      { time: new Date('2026-11-14T01:20:00Z'), checksBySlotKey: { '7': 90 } },
      { time: new Date('2026-11-14T11:04:00Z'), checksBySlotKey: { '7': 94 } },
    ]);
  });
});
