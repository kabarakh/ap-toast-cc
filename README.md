# TOAST

TOAST (Tracking Opened Archipelago Slotlocks Together) shows the lock status of all slots in an Archipelago room that uses the game SlotLock. It replaces a manual Google sheet. The functions and the technical plan are in `PLAN slotlock.md`. The progress is in `CHECKLIST implementation.md`.

Language: ASD-STE100 (Simplified Technical English)

## Glossary

The terms are defined in the glossary of `PLAN slotlock.md`. Important: a **room** is the multiworld game on the Archipelago server. The word "event" is not used for a room.

## Architecture

- One npm project with two workspaces: `server` (NestJS) and `app` (Vue).
- The server gets data from the Cheese Tracker and the Archipelago web host by HTTP polling. It keeps the data in SQLite (Prisma).
- The server connects only to Archipelago web hosts on a whitelist: `archipelago.gg`, `multiworld.gg`, `localhost` (also `127.0.0.1` and `[::1]`) and all subdomains of `ionium.us`, with HTTP or HTTPS. The links of the Cheese Tracker give the host, so without the whitelist a tracker owner could make the server send requests to any address. Room setup refuses a tracker with another host (`ARCHIPELAGO_HOST_NOT_ALLOWED`); the synchronization of an existing room with another host fails, and the Archipelago service refuses all requests to such a host. The list is in `archipelago-link.ts`.
- The browser gets the first data by HTTP and all later changes by Socket.IO.
- In production, one Node process serves the API, Socket.IO and the built frontend. pm2 monitors the process. nginx is the reverse proxy.

## Concepts

### Shared types

The DTO classes of the server are the only source of the API types. The server writes an OpenAPI document from these classes. The app generates its TypeScript types from this document and uses a typed fetch client. The Socket.IO messages and their payloads are also part of the OpenAPI document. A check in the build fails if the generated files are not current.

### Lock detection

- Each selected SlotLock slot tells in its slot data which slots it locks (`locked_slots`). Archipelago gives this data through the slot data tracker. So the lock assignment is known before the first unlock.
- A slot is unlocked when each SlotLock slot that locks it has received an item "Unlock &lt;slot name&gt;". Only the first item of each pair counts. Items "Nothing" and "Unlock Bonus Slot n" are ignored. The server also keeps the later items of a pair with their sender (`LaterUnlockItem`). Each synchronization writes them again from the full list of received items, so an archived room gets them only after it is reopened. A later item keeps the time when a synchronization found it first (`firstSeenAt`). The key is the pair and the position of the item in the pair. Later items of the first synchronization and of the time before this field have no time.
- An unlock item from the server (no sender slot) is a start item: the SlotLock slot does not lock this slot. A slot with only start items is a start slot. Exception: an admin can send an unlock item with `!send` (or `/send`). Archipelago gives such an item the server as sender and the location -1; start items have the location -2. The server reads the location and keeps an item with the location -1 as an unlock that an admin sent (`UnlockItem.adminSent`), not as a start item. A synchronization also corrects an unlock item without sender that it stored before this field. In a room with more SlotLock slots, each SlotLock slot sends start items for all slots that it does not lock, so the start items do not count as partial unlocks. In the unlock tree, a start slot is below the SlotLock slot that locks most of the other slots of the same player.
- Slot names are compared without case. Unknown names are shown to the admins.
- An admin can add or remove a lock assignment. This replaces the detected value until the admin resets it.

### Rooms without SlotLock

The functions are in `PLAN async without slotlock.md`.

- A room without a selected SlotLock slot is a room without SlotLock. The admin sets this when the room is made; it cannot be changed later.
- The synchronization makes each slot that is not a SlotLock slot a start slot. So the inactivity, the statistics and the pace statistics work without changes.
- The app hides the lock functions (`hasSlotLock` of the room): lock columns and filters, unlock tree, lock tabs of the setup, lock parts of the statistics and of the room list.
- The server commands connect as a slot that the admin selects from all slots that are not SlotLock slots.

### Room archive

The functions are in `PLAN room archive.md`.

- An archived room (`Room.archivedAt`) is not synchronized: the scheduler ignores it, and a manual synchronization answers `ROOM_ARCHIVED`. All data stays visible, and admins can still change the room.
- Admins archive and reopen a room in the setup tab "Room". The synchronization archives a room automatically when all slots that are not SlotLock slots have reached the goal (`autoArchive`, on by default, in the settings).
- Reopen starts a synchronization at once. Reopen of an automatic archive switches `autoArchive` off, so that the next synchronization does not archive the room again.
- Inactivity and pace use the archive time as the current time, so the values do not change after the archive.
- The room list hides archived rooms. A checkbox shows them.

### Slot notes

- Each slot has three notes. The player writes the player note in the Cheese Tracker. The synchronization copies it, and the app shows it read-only.
- Admins and admin helpers write the public note and the internal note. All users see the public note, also visitors. Only admins and admin helpers see the internal note.
- The public note is part of the slot rows. So it goes through the roster and the socket messages, which are public. The internal note is never part of the slot rows: the browser of an admin or an admin helper gets it from `GET /rooms/:slug/notes/internal` and loads it again after each room update.
- The roster shows the player note and the public note in one column, and the internal note in a column only for admins and admin helpers. The tab "Notes" of the game control shows all three notes for each slot.
- A note keeps only its last change: the text, the time and the user. An empty text is a valid note with its last change.
- In an archived room, the notes are read-only.
- The Cheese Tracker has no length limit for its note. The app limits each staff note to 10,000 characters, so that a very long text does not go to all socket clients.

### Unlock times

- Archipelago gives no time for received items. The server records the time when a synchronization finds an unlock item for the first time.
- Unlock items of the first synchronization have no known time. The server estimates the time from the checks history of Cheese: the start of the 10-minute step with the first increase of the checks of the locked slot.
- Manual and CSV times have priority over all other times. An estimation never replaces a found, manual or CSV time.

### Inactivity, players and statistics

The browser calculates inactivity, player summaries and statistics from the roster. The statistics show a donut chart for each part of a total and a bar chart for each distribution. `d3-shape` and `d3-scale` calculate the geometry (`charts.ts`); Vue draws the SVG, as for the unlock tree. The colors are CSS variables (`--app-chart-*`), so the charts follow the light and the dark mode. The statistic "Unlocked slots per player" counts for each player the slots that received an unlock item from a slot of this player. A slot with more than one unlock item counts one time for each player that sent one of them. Unlock items from SlotLock slots count for no player. The donut chart shows the percentage of each player in the sum of these counts; the first players by count get a color of the series `--app-chart-series-*`, all other players are one part. The table shows the absolute numbers. The statistic "Unlocks compared with the expectation" gives each player an expected number of unlocks: the sum of all counts multiplied by the share of the player in the slots, and also in the locations (`checksTotal`). A bar shows the difference between the count and the expected number, so zero means "as expected". Small rooms give large random differences. A pale bar next to each bar counts also the later unlock items that the slots of each player sent. The later items show who would have unlocked a slot with a faster find. When no slot of the room has received a later unlock item, the pale bars and the columns of the later items are hidden. The inactivity counts from the latest of these times: last activity in Cheese, last "Still BK" click in Cheese, activity timer of Archipelago, unlock time. Slots with reached goal have no inactivity. It uses the current time, so the colors change without a new synchronization.

### Extended statistics

The statistics have four tabs. The tabs "Unlock times" and "Who unlocks" are only in rooms with SlotLock.

- **Overview:** the donut charts and the players by locked and unlocked slots.
- **Unlock times:** the unlocked slots over time, the time from the start of the room until each unlock, the time from the unlock until the first check, the unlocked slots without checks and the lead of the first unlock item before the second item.
- **Who unlocks:** the unlocked slots per player, the unlocks compared with the expectation per player and per game, a heatmap of the sender and receiver players and the depth of the unlock tree.
- **Progress:** the checks over time with a forecast, the activity by weekday and hour, the active players at the same time and a goal timeline.

A filter bar above the tabs selects players and slots. A slot is in the filter when its player or the slot itself is selected. Without a selection, all slots are in the filter. The button "My slots" selects the player of the logged-in user. The statistics then calculate all values as if the room had only these slots, for example the expectation and the heatmap "Who unlocks whom". The unlock tree stays complete, but its values count only the selected slots. The history endpoint takes the selected slot IDs (`slotIds`), so the checks curve, the forecast and the activity also show only these slots. The tab "Dependencies" uses the same filter: it shows the blockers and the progression items where the locked slot, the finder or the receiver is in the filter. The filter stays while the user changes tabs and is reset when the room changes.

Each statistic has its explanation behind an info icon next to the title. The line charts, the bar charts and the goal timeline measure their width (`use-element-width.ts`) and draw with real pixels, so the text has a fixed size of 12 px and the lines stay thin. The lines are smooth (`curveMonotoneX`). In a heatmap, a number on a strong cell uses the color `--app-chart-on-<color>`, which is defined for each chart color in the light and in the dark mode.

The game control has the tab "Dependencies" for admins and admin helpers in rooms with a seed: the open unlock items of locked slots (who blocks whom), the open progression items for other players and the lowest open sphere over time.

- The server gives the time values with `GET /rooms/:slug/statistics/history` to all users, optionally only for the slots in `slotIds`. It uses the checks history of Cheese on the 10-minute grid of the pace statistics and sums it in buckets of one hour: the checks, the new checks, the active slots and the active players. A step with more new checks than the bulk limit is not activity. For each slot, the server gives the first check (only when the history starts with 0 checks) and the checks of the last 24 hours.
- The start of the room is the first check in the checks history. The forecast continues the checks of the last 24 hours until all open checks of the slots without goal are done.
- The time until the first check uses only unlock times that a synchronization, an admin or a CSV gave. An estimated unlock time is the first check, so it gives no value.
- The heatmap of the activity uses the time zone of the browser.
- The server gives the dependencies with `GET /rooms/:slug/statistics/dependencies` only to admins and admin helpers, because they show items. A blocker is an open location with the item "Unlock &lt;slot name&gt;" for a SlotLock slot, when this pair is not unlocked. A sphere is done at the latest time of its locations: the check, the filler mark or the goal of the slot.
- The browser calculates all other values from the roster and from these two answers (`unlock-statistics.ts`, `progress-statistics.ts`, `dependency-statistics.ts`). `d3-scale` and `d3-shape` calculate the line charts, the heatmaps and the goal timeline (`statistics-charts.ts`).

### Game control and setup

Admins and admin helpers have two areas:

- **Game control** (`/control`) contains the work during the game: spheres, the admin view of the locations, messages (inactivity reminder and sphere clean-up), pace, dependencies, warnings and the Archipelago server. A click on a sphere shows its open locations in a side panel. From there, the admin opens the clean-up text for this sphere or the location list with this sphere as filter. The tabs show counters: the lowest open sphere, the red and yellow slots, the warnings.
- **Setup** (`/admin`) contains the work for the setup of a room: settings, lock assignment, admins, seed, unlock times and room. Admin helpers see only the tabs seed and room.

The URL contains the active tab, so the back button and bookmarks work. Old links with `?view=admin` go to the game control. The browser keeps the selections of the clean-up and of the reminder. In the roster, admins and admin helpers click the inactivity of a slot to copy its reminder or to give a warning.

### Inactivity reminder

Admins and admin helpers make an English text for Discord with the slots in the yellow or red inactivity range, like the sphere clean-up. A filter selects yellow, red or both. Slots with reached goal or with all checks done are not in the text. Each line has the color, the user, the slot, the game, the inactivity and the checks. The longest inactivity is first; the lines of one user stay together. The browser makes the text from the roster, so it needs no seed and no request to the server. The sphere clean-up and the inactivity reminder share the split into messages of at most 10 pings and 2000 characters (`ping-messages.ts`).

### Unlock tree

The unlock tree shows which slot sent the unlock item of which slot. The SlotLock slot is the root. A slot that needed more than one unlock item is below the sender of the last item. A dotted line connects it with the senders of the other unlock items. Start slots are below the SlotLock slot.

- A slot that an admin sent with `!send` is below its SlotLock slot with a dash-dot line, until a player finds the real unlock item. Then it is below the finder of the first later item with a sender slot; later items without sender (more admin sends) do not count. The unlock status and the unlock time stay those of the admin send, because the slot was playable from then. The statistic "Unlocked slots per player" counts the real item only as a later item (pale bar), so the finder gets no unlock that the admin made. The tooltip shows the admin send and, when known, the finder and the time of the real item. Later items of the first synchronization have no time.
- `!send_location` checks a location of the finder, so the unlock has the finder as sender, as a normal find. When the sender is not in the tree (for example, it is still locked), the slot is below its SlotLock slot with a red dashed line, and the tooltip names the sender and its lock status. When the view with the locked slots places the sender in the tree, the slot is below the sender.

The browser builds the tree from the roster; `d3-hierarchy` calculates the layout. A user with own slots can highlight them in the tree; the browser remembers this choice.

Admins and admin helpers in a room with a seed can also show the locked slots ("Show locked slots where their unlock items are"). The browser then loads the dependencies (the open unlock items with finder, location and sphere) and puts each locked slot below the slot that has its unlock item. The rules:

- A seed can have more copies of one unlock item. The copy with the lowest sphere counts, because Archipelago calculates the spheres with the slot locks: the lowest sphere is the copy that is in logic first. A faint dotted line connects the slot with the finders of all other copies. The tooltip lists all copies with location, finder and sphere.
- A slot that more SlotLock slots lock needs one item from each of them. For each open pair, the browser takes the copy with the lowest sphere. The slot is below the finder of the copy with the highest sphere of these copies, because this item comes last. This is the same rule as for unlocked slots, which are below the sender of the last item.
- A copy counts only when its finder is in the tree: an unlocked slot, a start slot, a SlotLock slot or a locked slot that the browser placed before. The browser places the locked slots in rounds until no more slot can be placed. A locked slot with an open pair without a known copy (for example, the item is in an item link group) is not in the tree; the text below the tree counts these slots.
- When the copies with the lowest sphere make a cycle (X has the item of Y and Y has the item of X), the browser takes for one slot of the cycle the best copy in a slot of an earlier round. So the tree has no cycles.
- Partially unlocked slots stay below the sender of their last received item. The tooltip shows their open copies, and a faint dotted line connects them with the finders.

A large tree does not fit into the page. A toolbar above the tree zooms it, fits it into the visible area ("Fit") and shows it in full screen; full screen also fits the tree. The export buttons download the complete tree as SVG or PNG, independent of the zoom. For the export, the browser copies the SVG and writes the computed styles (colors, lines, fonts) into each element, because the file has no access to the CSS of the app. The PNG has double resolution; for a very large tree, the browser lowers the resolution so the image stays in the canvas limits. The export file uses the fonts of the computer that opens it, not the web font of the app.

### Room owner

- The first owner is the owner of the Cheese Tracker who made the room. When the Cheese Tracker gets another owner, the synchronization makes this user the owner of the room, if the user is clear. The old owner then stays admin.
- The owner can transfer the room by hand and selects if the old owner stays admin. Admins and admin helpers can leave a room. Only the owner can delete a room.

### Sphere checker

The functions are in `PLAN sphere checker.md`. The technical plan is in `PLAN sphere checker implementation.md`.

- An admin uploads the multidata file (`AP_<seed>.archipelago`) or the ZIP file of the generation one time for each room. From a ZIP file, the server reads only the multidata file. It contains the item, the receiver and the sphere of each location. The server compares its players with the slots of the room before it saves data.
- The seed check compares the seed name of the uploaded file with the seed name that the Archipelago server reports. They must be the same; otherwise the file is not the file of this room. The server wakes the room, connects to its websocket and reads the seed name from the first message (`RoomInfo`). It does not log in, so it needs no password. Admins and admin helpers start the check in the tab seed.
- The multidata file is a compressed Python pickle. A pickle can run code when Python reads it. The server never runs code from the file: an own decoder accepts only simple values and four known Archipelago classes, and it stops at all other content.
- The server keeps only the locations and the item names. It ignores the server options of the file, because they contain the passwords of the room.
- Archipelago does not put locations that are not reachable into a sphere. The server puts them after the last sphere.
- An item for an item link group has the group as receiver. The group is not a slot of the room.
- The sphere limit for players is the lowest sphere with open locations plus a number that the admin sets. Slots with reached goal and locations marked as filler do not hold the limit back.
- The socket messages of a room are public. So the live message about changed locations contains no items. The browser loads the data again through the API, which checks the role of the user.
- Admin helpers see the admin view of the locations and make the Discord text, but they cannot change the room.
- A location marked as filler is not open: the open locations, the sphere overview, the sphere limit and the clean-up text leave it out, and only the view "marked as filler" shows it. There, admin helpers remove the mark. The server counts the marked locations of each sphere with a second grouping, because the mark is a date and not a group key.
- The clean-up mode "in logic" lists only the open locations that a slot can surely reach now. For each slot, the server takes the lowest sphere with an unchecked progression item for this slot; a location marked as filler counts as unchecked here. A location of the slot is in logic up to this sphere: Archipelago puts a location into sphere *n* when it is reachable with all items of the spheres before *n*, and the logic only gets better with more items. Slots that are not unlocked yet (locked or partially unlocked) have no locations in logic. Only slots with progression in logic are in the text. Items for item link groups do not count, because the server does not know the members of a group. Rules that ask for items of other slots are not covered.
- A sphere without open locations is done. The sphere overview hides done spheres unless the switch "show done spheres" is on.

### Connection to the Archipelago server

- The admin commands are chat lines that start with `!admin`, the same as in Archipolygo. The server connects as a text client of the selected SlotLock slot, logs in with the admin password, sends the lines and disconnects.
- A room on archipelago.gg stops after some time without activity and can get a new port. Before each command, the server opens the room page (this starts the room) and reads the current port.
- The passwords stay only in the memory of the server. After a restart, the admin logs in again.
- The Archipelago server answers successful admin commands only with a message to all players. It answers errors directly. So the server sends the lines with a short pause and collects the error answers.
- The chat function of `archipelago.js` waits for its own message to come back. The server hides the password in this echo, so the application sends the chat packet directly.

### Pace statistics

The functions are in `PLAN pace statistics.md`. The technical plan is in `PLAN pace statistics implementation.md`.

- The tab "Pace" of the game control shows for each slot how fast the player does checks while the player can play: active time, checks, checks per hour, BK time, BK periods and breaks. A second table shows the values of each game. Only admins and admin helpers see the tab.
- The server calculates the values from the checks history of Cheese. A point of Cheese with the time *T* holds the checks that Cheese saw from *T* to *T* + 10 minutes, so the server reads the point at the end of this window (but not after the current time). The checks history of the statistics and the estimation of unlock times use the same times. Cheese writes a point on a 10-minute grid only when a slot of the room changes, so the server first fills the missing grid points with the values of the point before, also after the last point up to the current time. One step of the history is then 10 minutes.
- Each step of a slot gets one kind:
  - **No data**: the step touches a gap of the synchronization (no successful synchronization run for more than 30 minutes, also from the last run up to now). Then Cheese may not have seen the checks in time. The checks of the step count, its time does not.
  - **Bulk step**: more new checks than the bulk limit (for example a release). Neither the checks nor the time count.
  - **Active step**: new checks.
  - **BK period**: a step without new checks while the slot can do nothing (see below).
  - **Not started**: a step without new checks before the first step with checks of the slot, for example after the unlock of a slot that the player did not start yet. It does not count as play time.
  - **Short pause** or **break**: the other steps without new checks. Such steps in a row (a bulk step does not end them) are a short pause when they are between two steps with activity and are not longer than the break limit. A short pause counts as play time. All other quiet steps are a break, also the quiet steps at the end of a slot without goal and after a gap of the synchronization.
- BK with seed: a step is BK when no location of the slot is in logic at some time of the step. The server finds this for each time from the seed and from the first time that a synchronization saw a check (`checkedFirstSeenAt`). A location is in logic up to the lowest sphere with an open progression item for the slot, but at least up to the lowest sphere of the slot itself: the first locations of a slot behind SlotLock come late in the spheres, because they need the unlock item, while items for the slot can lie in earlier spheres. Locations that are not reachable do not count. This rule is only for the pace; the clean-up mode "in logic" stays as it is. Locations checked before the upload of the seed have the time of the upload, so the rule starts at the upload.
- BK without seed and before the upload of the seed: a step is BK when Cheese shows `bk` or `soft_bk` at some time of the step. These signals come from the snapshots of the synchronizations, so there are no signals before the first synchronization of the room.
- The server keeps the gaps of the synchronization in the pace signals, because it removes old synchronization runs. Before it removes them, it updates the pace signals of the room.
- A slot gets one row for each Discord user that played it. The SlotLock slots are not in the statistics.
- A click on a slot opens the timeline of the full slot in a side panel. It shows the parts, the changes of the Cheese status and of the player, and the snapshots that the server could not read. `d3-scale` calculates the time axis (`pace-timeline.ts`); Vue draws the SVG with the colors `--app-pace-*`.
- Limits: BK periods and pauses that are shorter than one step are not visible. The rule "in logic" uses only the spheres, so it can see a BK where the slot still has reachable locations; items for item link groups and rules with items of other slots are not covered. Checks of different games need different effort, so compare the pace only in the same game.
- The server keeps the result of each room in memory. A new synchronization, a change of the limits or a change of the room by an admin calculates the values again.

### Snapshot storage

- Each synchronization saves the data of Cheese and of the Archipelago tracker as a snapshot. The server saves a new snapshot only when the data changed. For Cheese, a new `updated_at` alone is no change.
- The snapshots are compressed with Brotli (`compressedPayload`). The column `payload` holds only snapshots of older versions. At the start and every 6 hours, the server compresses them.
- The pace signals (`PaceSignalState`) keep the result of all read snapshots. So the server needs the old snapshots only to read everything again.
- Active room: the server removes the snapshots that are older than `SNAPSHOT_RETENTION_DAYS` (default 14) and that the pace signals already read. It keeps the newest snapshot of each source and the synchronization runs of the kept snapshots. The pace signals read only the snapshots of Cheese.
- Archived room: the server first updates the pace signals, then removes all snapshots and synchronization runs. Slots, seed data, unlock times and pace signals stay, so the archived room shows the same data. After a reopen, the synchronization saves new snapshots.
- `Room.snapshotsPrunedAt` marks a room with removed snapshots. If new snapshots of such a room are older than the saved pace signals, the server ignores them and does not read everything again, because the old snapshots are missing.
- SQLite gives free space back to the file system only with `auto_vacuum = INCREMENTAL`. The server then runs `PRAGMA incremental_vacuum` after each cleanup. A new database gets this mode at the first deployment; see `deploy/README.md` for the one-time switch of an older database.

### Vue components

- **Functional components** get all data from Pinia stores and call store actions. They have no props, no emits, no provide and no inject.
- **Presentational components** (`app/src/components/ui`) get props only. They do not use stores and send no events.
- Only store actions send HTTP requests or use the socket.
- A functional component that uses a presentational component with other content fills a slot of it (for example the sphere column of `SphereOverviewTable` or the inactivity column of `SlotTable`).
- The imports are in four groups with an empty line between them: libraries, PrimeVue, own components, own code (stores, domain, API). Inside a group the imports are in alphabetical order. Oxfmt (`fmt.sortImports` in `vite.config.ts`) checks and corrects the order. The server has two groups: libraries and own code.

## Development

### Requirements

- Node.js 26 (see `.nvmrc`). With nvm: `nvm use`.
- On Windows the native SQLite module is built for the active Node version. Use Node 26 for all commands, also for the Git hooks.

### Setup

```bash
npm install
cp server/.env.development.example server/.env.development
npm run prisma:migrate -w server
npm run dev
```

Replace the placeholders in `server/.env.development`. For a Discord login in development, add the redirect URL `http://localhost:5173/api/auth/discord/callback` to the Discord application.

The app runs on `http://localhost:5173`. Vite sends `/api` and `/socket.io` to the server on port 3000. The API documentation is on `http://localhost:5173/api/docs`.

### Public test mode

`npm run dev:public` starts the development environment so that it is reachable from the internet through the public domain, for example `https://toast.example.com`. Vite and `npm run cert:dev` take the domain from `PUBLIC_BASE_URL` in `server/.env.development`, so the domain is not in version control.

1. Set `PUBLIC_BASE_URL` and `DISCORD_CALLBACK_URL` in `server/.env.development` to the public domain, for example `https://toast.example.com` (without port). `example.com` is only a placeholder: Let's Encrypt does not issue certificates for it. Set `ADDITIONAL_ORIGINS=http://localhost:5173,https://localhost:5173`, so that `localhost` also works. The login uses the origin of the request if `PUBLIC_BASE_URL` or `ADDITIONAL_ORIGINS` contains it: the Discord callback and the return after the login stay on this origin. For other origins, the login uses `PUBLIC_BASE_URL`. The Vite proxy sends the protocol and the host in the `X-Forwarded-*` headers.
2. Add the callback URL of each origin to the Discord application, for example `https://toast.example.com/api/auth/discord/callback` and `http://localhost:5173/api/auth/discord/callback`.
3. Forward the external port 443 in the router to the internal port 5173 of this computer and allow the port 5173 in the firewall. If you use another external port, set `TOAST_PUBLIC_DEV_PORT` to it, so that the live reload of Vite uses the correct port.
4. Stop the test mode and close the port after the test. The Vite development server is not made for the internet.

In this mode, Vite listens on all network interfaces and uses HTTPS. Without a certificate in `app/.certs`, Vite uses a self-signed certificate (`@vitejs/plugin-basic-ssl`). Browsers show a warning, and some security programs (for example Bitdefender) block the page.

#### Trusted certificate from Let's Encrypt

1. Forward the external port 80 in the router to the port 80 of this computer and allow the port 80 in the firewall. Another local port is possible with `ACME_HTTP_PORT`.
2. Run `npm run cert:dev`. Optional: `ACME_EMAIL` for expiry mails, `-- --staging` for a test with the Let's Encrypt test system.
3. The script gets the certificate with the HTTP-01 challenge and saves it in `app/.certs` (not in version control). Running the script accepts the Let's Encrypt Subscriber Agreement.
4. Restart `npm run dev:public`. Vite uses the certificate automatically.
5. The certificate is valid for 90 days. Run `npm run cert:dev` again when less than 30 days are left (the script renews only then, or with `-- --force`).
6. Close the port 80 again after the certificate request.

The production server uses its own Let's Encrypt certificate through nginx (see `deploy/README.md`).

### Scripts

| Script | Function |
|---|---|
| `npm run dev` | Server and app in watch mode |
| `npm run dev:public` | Same, reachable through the DynDNS name (public test mode) |
| `npm run cert:dev` | Gets a Let's Encrypt certificate for the public test mode |
| `npm run icons` | Makes `favicon.ico`, `favicon-32.png`, `apple-touch-icon.png` and `logo-512.png` from `app/public/favicon.svg` and `app/public/logo.svg` |
| `npm run build` | Server build, OpenAPI export, type generation, app build |
| `npm run lint` / `npm run lint:check` | Lint and format with fixes / check without changes (`vp check`) |
| `npm run format` | Format only (`vp fmt`) |
| `npm run typecheck` | Type check of both workspaces |
| `npm test` | Unit and integration tests of both workspaces |
| `npm run test:e2e` | Playwright tests against the built server with mocked Cheese and Archipelago data |
| `npm run api:check` | Fails if the generated API types are not current |
| `npm run audit:check` | Security audit of the production packages |
| `npm run prototype:report -w server -- <trackerId>` | Prints the roster and the player summary of a real Cheese tracker |

### Tooling

The project uses [Vite+](https://viteplus.dev/) (`vp`). Vite+ contains Vite, Vitest, Oxlint and Oxfmt. The lint and format configuration for both workspaces is in the `vite.config.ts` of the root. Oxlint uses different rules for `app/**` and `server/**` through `overrides`, because Vite+ ignores the configuration files in the subfolders.

- Oxlint cannot read Vue templates. The template rules of `eslint-plugin-vue` are not checked. `vue-tsc` and the Vue compiler find most template errors. A missing `:key` at `v-for` is not found.
- The type check stays with `tsc` (server) and `vue-tsc` (app). `vp check` does not check types.
- The Playwright rules come from `eslint-plugin-playwright` through the JS plugins of Oxlint.

### Git hooks

Vite+ runs the hooks in `.vite-hooks` (`npm install` sets them up through `vp config`): lint and type check before each commit, and the audit and the tests before each push. `VP_GIT_HOOKS=0` switches them off.

### Tests

- Unit tests check the lock logic, the estimation of unlock times, the mapping of the source data, the CSV import and the store getters.
- Integration tests start the full NestJS application with a temporary SQLite database and fixture data.
- Playwright tests start the built server with a mock server for Cheese and Archipelago. A test login replaces Discord. The test login exists only with `NODE_ENV=test`.
- `server/test/e2e-server.ts` imports the built server through a calculated path. The type check runs before the build, so `server/dist/main.js` does not exist yet, and a static import fails the type check.
- The fixtures follow the source code of Cheese Tracker and Archipelago. They are not copies of real responses.

## Tool settings

- npm: no funding messages and no update notifier (`.npmrc`).
- Prisma: no telemetry (`CHECKPOINT_DISABLE=1`).
- `@scarf/scarf` (install analytics of a Swagger UI dependency) is blocked in `allowScripts`.

## Logo and favicon

The logo and the favicon show the six colored circles of the Archipelago mod icon with a large padlock in front. The gaps between the circles and around the padlock are transparent. The padlock is dark on light backgrounds and light on dark backgrounds: the favicon follows the color scheme of the system, and the header shows `logo.svg` or `logo-dark.svg` for the color mode of the app. The Apple touch icon has a white background, because iOS shows transparent areas as black. Ask the Archipelago community before a public release, because the design is based on their icon.

## Licenses

PrimeVue 5 and `@primeuix/themes` 3 need a license key (PrimeUI License). The app uses PrimeVue 4.5 with `@primeuix/themes` 2 and PrimeIcons 7. These versions use the MIT license.

## Deployment

See `deploy/README.md`.

## Thanks

- Malandor (Discord user)
- [Archipelago](https://archipelago.gg) and the JavaScript library [archipelago.js](https://www.npmjs.com/package/archipelago.js)
- [Cheese Tracker](https://cheesetrackers.theincrediblewheelofchee.se) ([source code](https://github.com/cdhowie/cheese-trackers))
- [Spheretracker](https://spheretracker.de)
