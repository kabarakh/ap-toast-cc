import { expect, test, type Locator } from '@playwright/test';

import { CHEESE_TRACKER_ID, ensureRoom, ensureSeed, loginAs, OWNER, PLAYER } from './support';

test.describe.configure({ mode: 'serial' });

const SLOT_NAME_COLUMN = 2;

const row = (table: Locator, slotName: string): Locator =>
  table.locator('tbody tr').filter({
    has: table.page().locator(`td:nth-child(${SLOT_NAME_COLUMN})`).getByText(slotName, { exact: true }),
  });

test('the owner creates a room with the setup form', async ({ page }) => {
  await loginAs(page, OWNER);
  await page.goto('/rooms/new');
  await page.getByTestId('tracker-input').fill(`https://cheese.example/tracker/${CHEESE_TRACKER_ID}`);
  await page.getByTestId('preview-button').click();
  await expect(page.getByText('confirmed through your claimed slot')).toBeVisible();
  await page.getByTestId('room-title').fill('Big Chill');
  await page.getByTestId('room-slug').fill('big-chill');
  await page.getByTestId('create-room-button').click();
  await expect(page).toHaveURL(/\/room\/big-chill$/);
  await expect(page.getByTestId('room-title')).toHaveText('Big Chill');
});

test('the room list shows only the own rooms', async ({ page }) => {
  await ensureRoom(page);
  await loginAs(page, OWNER);
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Big Chill' })).toBeVisible();
  await expect(page.getByTestId('room-role')).toHaveText('Owner');
  await expect(page.getByTestId('room-unlocks')).toContainText('1/4 (25 %)');
  await expect(page.getByTestId('room-checks')).toContainText('201/752 (26.7 %)');
  await expect(page).toHaveTitle('Rooms - TOAST');
  await page.getByRole('link', { name: 'Big Chill' }).click();
  await expect(page).toHaveTitle('Roster - Big Chill - TOAST');
  await page.getByRole('link', { name: 'Rooms', exact: true }).click();
  await expect(page).toHaveTitle('Rooms - TOAST');
  await page.context().clearCookies();
  await page.goto('/');
  await expect(page.getByTestId('rooms-empty')).toContainText('Log in to see your rooms');
  await expect(page.getByRole('link', { name: 'Big Chill' })).toHaveCount(0);
});

test('a visitor opens a room with its link and sees the roster', async ({ page }) => {
  await ensureRoom(page);
  await page.context().clearCookies();
  await page.goto('/room/big-chill');
  await expect(page).toHaveTitle('Roster - Big Chill - TOAST');
  const roster = page.getByTestId('roster-table');
  await expect(row(roster, 'Alice')).toContainText('Unlocked');
  await expect(row(roster, 'Bob')).toContainText('Locked');
  await expect(row(roster, 'Carol')).toContainText('Partially unlocked');
  await expect(page.getByTestId('roster-checks')).toContainText('Checks: 201 of 752');
  await expect(row(roster, 'Locker2')).toHaveCount(0);
  await expect(page.getByTestId('sync-now')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Setup' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Game control' })).toHaveCount(0);
});

test('the roster filter reduces the rows', async ({ page }) => {
  await ensureRoom(page);
  await page.goto('/room/big-chill');
  await page.getByTestId('roster-search').fill('factorio');
  const roster = page.getByTestId('roster-table');
  await expect(row(roster, 'Davey (Dave)')).toBeVisible();
  await expect(row(roster, 'Alice')).toHaveCount(0);
  await page.getByTestId('roster-search').fill('');
});

test('players and statistics show the summaries', async ({ page }) => {
  await ensureRoom(page);
  await page.goto('/room/big-chill/players');
  await expect(page.getByTestId('players-table').getByRole('row', { name: /carol/ })).toBeVisible();
  await page.goto('/room/big-chill/statistics');
  await expect(page.getByTestId('statistics')).toContainText('1 / 4');
  await expect(page.getByTestId('statistics-checks')).toContainText('201 / 752');
  await expect(page.getByTestId('statistics-checks').getByTestId('donut-chart')).toBeVisible();
  await expect(page.getByTestId('bar-chart')).toHaveCount(2);
  await page.getByTestId('statistics-tab-statistics-unlock-senders').click();
  await expect(page).toHaveURL(/statistics\/unlock-senders$/);
  await expect(page.getByTestId('unlocks-sent-shares')).toContainText('bob: 50 %');
  await expect(page.getByTestId('section-balance').getByTestId('diverging-bar-chart')).toBeVisible();
  await expect(page.getByTestId('unlocks-sent-balance')).toContainText('Alice');
  await expect(page.getByTestId('section-balance').getByTestId('statistic-info')).toHaveAttribute(
    'aria-label',
    /The pale bars count also the later items/,
  );
  await expect(page.getByTestId('unlocks-sent-balance').getByRole('row', { name: /bob/ })).toBeVisible();
  await expect(page.getByTestId('unlocks-sent-by-player').getByRole('row', { name: /bob/ })).toContainText('Alice');
  await expect(page.getByTestId('section-matrix').getByTestId('heatmap-chart')).toBeVisible();
  await expect(page.getByTestId('game-balance')).toContainText('A Link to the Past');
  await expect(page.getByTestId('longest-chain')).toContainText('Alice');
});

test('the statistics show the unlock times and the progress', async ({ page }) => {
  await ensureRoom(page);
  await page.goto('/room/big-chill/statistics/unlock-times');
  await expect(page.getByTestId('section-unlock-curve').getByTestId('time-line-chart')).toBeVisible();
  await expect(page.getByTestId('wait-times')).toContainText('Alice');
  await expect(page.getByTestId('section-reactions')).toBeVisible();
  await page.getByTestId('statistics-tab-statistics-progress').click();
  await expect(page).toHaveTitle('Progress - Statistics - Big Chill - TOAST');
  await expect(page).toHaveURL(/statistics\/progress$/);
  await expect(page.getByTestId('section-forecast').getByTestId('time-line-chart')).toBeVisible();
  await expect(page.getByTestId('slot-forecasts')).toContainText('Alice');
  await expect(page.getByTestId('section-activity').getByTestId('heatmap-chart')).toBeVisible();
  await expect(page.getByTestId('section-goals').getByTestId('gantt-chart')).toBeVisible();
});

test('the statistics filter by players and slots', async ({ page }) => {
  await ensureRoom(page);
  await page.goto('/room/big-chill/statistics');
  await expect(page).toHaveTitle('Overview - Statistics - Big Chill - TOAST');
  await expect(page.getByTestId('statistics-checks')).toContainText('201 / 752');
  await page.getByTestId('statistics-filter-slots').click();
  await page.getByRole('option', { name: 'Alice (alice_owner)' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('statistics-filter-summary')).toContainText('1 slot selected');
  await expect(page.getByTestId('statistics-checks')).not.toContainText('201 / 752');
  await page.getByTestId('statistics-tab-statistics-progress').click();
  await expect(page.getByTestId('slot-forecasts')).toContainText('Alice');
  await expect(page.getByTestId('slot-forecasts')).not.toContainText('Bob');
  await page.getByTestId('statistics-filter-clear').click();
  await expect(page.getByTestId('statistics-filter-summary')).toHaveCount(0);
});

test('an admin sees the slots without Discord user and the extra statistics', async ({ page }) => {
  await ensureRoom(page);
  await loginAs(page, OWNER);
  await page.goto('/room/big-chill/statistics');
  await expect(page.getByTestId('slots-without-discord')).toContainText('Davey (Dave)');
  await expect(page.getByTestId('players-by-unlocked')).toBeVisible();
  await page.goto('/room/big-chill/players');
  await expect(page.getByTestId('players-table')).toContainText('Carol');
});

test('the unlock tree shows who unlocked which slot', async ({ page }) => {
  await ensureRoom(page);
  await page.goto('/room/big-chill');
  await page.getByRole('link', { name: 'Unlock tree' }).click();
  const tree = page.getByTestId('unlock-tree');
  await expect(tree.locator('[data-slot-name="Locker"]')).toBeVisible();
  await expect(tree.locator('[data-slot-name="Alice"]')).toBeVisible();
  await expect(tree.locator('[data-slot-name="Bob"]')).toHaveCount(0);
  await expect(page.getByText('slots are still locked')).toBeVisible();
});

test('a player highlights the own slots in the unlock tree', async ({ page }) => {
  await ensureRoom(page);
  await loginAs(page, PLAYER);
  await page.goto('/room/big-chill/unlock-tree');
  const tree = page.getByTestId('unlock-tree');
  await expect(tree.locator('[data-highlighted]')).toHaveCount(0);
  await page.getByTestId('highlight-my-slots').click();
  await expect(tree.locator('[data-slot-name="Carol"]')).toHaveAttribute('data-highlighted', 'true');
  await expect(tree.locator('[data-slot-name="Alice"]')).not.toHaveAttribute('data-highlighted');
});

test('the unlock tree zooms, goes full screen and exports the whole tree', async ({ page }) => {
  await ensureRoom(page);
  await page.goto('/room/big-chill/unlock-tree');
  const tree = page.getByTestId('unlock-tree');
  await expect(tree.locator('[data-slot-name="Locker"]')).toBeVisible();
  const zoom = page.getByTestId('unlock-tree-zoom');
  await expect(zoom).toHaveText('100 %');
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect(zoom).toHaveText('125 %');
  await zoom.click();
  await expect(zoom).toHaveText('100 %');

  await page.getByTestId('unlock-tree-fullscreen').click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
  await expect(page.getByTestId('unlock-tree-fullscreen')).toHaveText('Exit full screen');
  await page.getByTestId('unlock-tree-fullscreen').click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);

  const svgDownload = page.waitForEvent('download');
  await page.getByTestId('unlock-tree-export-svg').click();
  const svgFile = await svgDownload;
  expect(svgFile.suggestedFilename()).toBe('unlock-tree-big-chill.svg');
  const svgStream = await svgFile.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of svgStream) {
    chunks.push(chunk as Buffer);
  }
  const markup = Buffer.concat(chunks).toString('utf8');
  expect(markup).toContain('Locker');
  expect(markup).toContain('xmlns="http://www.w3.org/2000/svg"');

  const pngDownload = page.waitForEvent('download');
  await page.getByTestId('unlock-tree-export-png').click();
  expect((await pngDownload).suggestedFilename()).toBe('unlock-tree-big-chill.png');
});

test('an admin sees the locked slots at the locations of their unlock items', async ({ page }) => {
  await ensureSeed(page);
  await loginAs(page, OWNER);
  const roster = (await (await page.request.get('/api/rooms/big-chill/roster')).json()) as {
    id: number;
    name: string;
    isSelectedSlotLock: boolean;
    lockStatus: string;
    locks: { lockerSlotId: number; unlocked: boolean }[];
  }[];
  const finder = roster.find((slot) => slot.name === 'Alice');
  const lockedSlots = roster.filter((slot) => slot.lockStatus === 'locked');
  expect(finder).toBeDefined();
  expect(lockedSlots.length).toBeGreaterThan(0);
  const blockers = lockedSlots.flatMap((slot) =>
    slot.locks
      .filter((lock) => !lock.unlocked)
      .map((lock) => ({
        lockedSlotId: slot.id,
        lockerSlotId: lock.lockerSlotId,
        finderSlotId: finder!.id,
        locationName: `Chest of ${slot.name}`,
        sphere: 2,
      })),
  );
  await page.route('**/statistics/dependencies', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), blockers } });
  });

  await page.goto('/room/big-chill/unlock-tree');
  const tree = page.getByTestId('unlock-tree');
  const lockedName = lockedSlots[0]!.name;
  await expect(tree.locator(`[data-slot-name="${lockedName}"]`)).toHaveCount(0);
  await page.getByTestId('show-locked-forecast').click();
  await expect(tree.locator(`[data-slot-name="${lockedName}"]`)).toHaveClass(/unlock-tree-node-locked/);
  await expect(tree.locator(`[data-slot-name="${lockedName}"] title`)).toContainText(`Chest of ${lockedName}`);
  await expect(page.getByTestId('unlock-tree-still-locked')).toHaveCount(0);
});

test('a player does not get the locked slots in the unlock tree', async ({ page }) => {
  await ensureSeed(page);
  await loginAs(page, PLAYER);
  await page.goto('/room/big-chill/unlock-tree');
  await expect(page.getByTestId('unlock-tree')).toBeVisible();
  await expect(page.getByTestId('show-locked-forecast')).toHaveCount(0);
});

test('a player sees the own slots', async ({ page }) => {
  await ensureRoom(page);
  await loginAs(page, PLAYER);
  await page.goto('/room/big-chill/my-slots');
  const table = page.getByTestId('my-slots-table');
  await expect(row(table, 'Carol')).toBeVisible();
  await expect(row(table, 'Alice')).toHaveCount(0);
});

test('an admin gives a warning that only admins see', async ({ page, browser }) => {
  await ensureRoom(page);
  const admin = await browser.newPage();
  await loginAs(admin, OWNER);
  await admin.goto('/room/big-chill');
  await expect(admin.getByTestId('live-indicator')).toHaveText('Live');

  await loginAs(page, OWNER);
  await page.goto('/room/big-chill/control/warnings');
  await page.getByTestId('add-warning').click();
  await page.getByTestId('warning-slot').click();
  await page.getByRole('option', { name: /Dave/ }).click();
  await page.getByTestId('warning-text').fill('No activity');
  await page.getByTestId('save-warning').click();
  await expect(page.getByTestId('warnings-table')).toContainText('No activity');

  const adminRoster = admin.getByTestId('roster-table');
  await expect(row(adminRoster, 'Davey (Dave)').getByTestId('warning-badge')).toHaveText('1');
  await admin.close();

  const visitor = await browser.newPage();
  await visitor.goto('/room/big-chill');
  await expect(visitor.getByTestId('roster-table').getByTestId('warning-badge')).toHaveCount(0);
  await visitor.goto('/room/big-chill/players');
  await expect(visitor.getByTestId('players-table').getByRole('columnheader', { name: 'Warnings' })).toHaveCount(0);
  await visitor.close();
});

test('an admin opens the slot menu from the inactivity in the roster', async ({ page }) => {
  await ensureRoom(page);
  await loginAs(page, OWNER);
  await page.goto('/room/big-chill');
  await row(page.getByTestId('roster-table'), 'Alice').getByTestId('inactivity-action').click();
  const menu = page.getByTestId('slot-menu');
  await expect(menu).toContainText('Copy inactivity reminder');
  await menu.getByText('Give warning').click();
  await expect(page.getByTestId('warning-slot')).toContainText('Alice');
});

test('an invitation link makes a guest admin', async ({ page, browser }) => {
  await ensureRoom(page);
  await loginAs(page, OWNER);
  await page.goto('/room/big-chill/admin');
  await page.getByRole('tab', { name: 'Admins' }).click();
  await page.getByRole('button', { name: 'Make invitation link' }).click();
  const url = await page.getByTestId('invitation-url').inputValue();

  const guest = await browser.newPage();
  await loginAs(guest, { discordId: '100000000000000077', name: 'Guest', username: 'guest' });
  await guest.goto(new URL(url).pathname);
  await expect(guest).toHaveURL(/\/room\/big-chill\/admin$/);
  await expect(guest.getByRole('tab', { name: 'Lock assignment' })).toBeVisible();
  await guest.close();
});

test('the language switch changes the texts', async ({ page }) => {
  await ensureRoom(page);
  await page.goto('/');
  await page.getByTestId('locale-select').click();
  await page.getByRole('option', { name: 'Deutsch' }).click();
  await expect(page.getByRole('heading', { name: 'Räume' })).toBeVisible();
  await page.getByTestId('locale-select').click();
  await page.getByRole('option', { name: 'English' }).click();
});
