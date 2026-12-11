# tools/e2e: browser smoke tests

Drives the real app in a hidden Chrome (Playwright over CDP). Costs no Claude usage; run it on this PC, not in CI.

```
bun run e2e smoke     # from the repo root
bun run e2e           # every spec in specs/
E2E_APP=dev bun run e2e smoke    # against the vite dev server instead
bun run e2e playtests [--scenario skirmish] [--real]   # hands-free Auto-DM playtests (see below)
bun run e2e characters   # the four character specs (see below)
bun run e2e combat | battlemap | live   # combat, battlemap, Live Table (see below)
bun run e2e content | backup | printing   # content and packs, backups, printing (see below)
```

## How it works
- `run.ts` takes a lock (`.tmp/e2e.lock`), waits while a Vitest run is going, refuses under 6 GB free RAM, starts the app on `127.0.0.1:5297`, starts Chrome, runs each `specs/*.spec.ts` with `bun test` one after another, writes `runs/<time>/report.md`, then stops only the Chrome and server it started.
- **App mode** is one switch near the top of `run.ts` (`APP_MODE`, env `E2E_APP=prod|dev`). `prod` = `vite build` into `.tmp/dist`, served statically (what ships). `dev` = the vite dev server. `prod` is the default (the report says PROVISIONAL when `dev` is used).
- Chrome is started by `lib/chrome.ts` (`--headless=new`, debug port on 127.0.0.1, blank profile in `.tmp/profile`); Playwright's own launcher hangs under Bun on Windows, so it only connects (`chromium.connectOverCDP`).
- **No network:** Chrome runs with `--host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"`, the context aborts any non-127.0.0.1 request (`lib/network.ts`) and blocks service workers. A blocked request fails the check.
- Each spec file gets one fresh browser context (fresh IndexedDB and localStorage); tabs in it share storage, so use the role/layout controls (`setRole`, `setLayout`), not the `openApp` options, after the first tab. `openApp` sets storage keys only when missing, and seeds `Math.random` per tab and load.
- `check(name, fn)` (`lib/app.ts`) fails on a thrown error, any console error, uncaught error or blocked request, and saves a screenshot of every tab. Console errors that are allowed go in `lib/allowed-errors.ts` with a reason.
- `known-bugs.json`: app bugs found while building tests. They are not fixed here. A failing check whose name contains a bug's `check` text shows as KNOWN; one that starts passing is flagged.
- Wait for startup with `waitForStartup(page)` (counts the ~4,000 compendium rows in IndexedDB); never use fixed sleeps.

## Playtests (`playtests.ts`)
`bun run e2e playtests` runs the 5 Auto-DM scenarios one after another with nobody touching it (fake model, about 2 min). `--scenario <id>` runs one; `--real` uses the local model router on 127.0.0.1:11440 (warm it with one request first; limit 20 min per scenario instead of 10).
- Per scenario: fresh context, open `#autodm=<id>`, read the `data-autodm-invite` fields into `.tmp/playtest-<id>.invites` (deleted afterwards), start `bun run table playtest --invites-file ... --no-stun --seed 4242` (plus `--fake-llm`) as a child, carry its `REPLY N:` lines into `data-autodm-reply` + submit, wait for `data-autodm-status` finished/stopped, save `data-autodm-report` as `<id>.auto-dm.json`, run `table review <run> --dm <file>`. If the seats do not link (stale invite), it tries once more with fresh invites in a new context.
- Chrome gets `--disable-features=WebRtcHideLocalIpsWithMdns` (the CLI cannot resolve mDNS candidate names with DNS blocked) and the no-throttling flags for headless timers.
- Output: `runs/<time>-playtests/report.md` (one row per scenario: end reason, rounds, broken rules, timeouts, errors, dodge fallbacks, anomalies) plus each scenario's `.auto-dm.json`, `.review.md`, `.cli.log`. Seat traces are in `tools/table-cli/runs/e2e-<time>-<id>/`. A broken rule, timeout or error (Auto-DM or seat trace) fails the run; anomalies are listed but do not fail it.
- `--seed` seeds the seats' dice, not the Auto-DM or the network timing, so round counts can differ by a round between runs. Invite and reply codes are never printed or logged.

## Characters (`bun run e2e characters`)
Runs `specs/new-character`, `level-up`, `feats` and `breakdowns` one after another (about 3 min). Each spec file gets a fresh browser context.
- **New Character, Level-Up and the sheet are driven through their visible controls** (role, label, visible text; `data-testid="feat-choices"` and `data-levelup-unpicked` already existed). `lib/characters.ts` has `createCharacterViaUi` (the + New dialog), `openLevelUp`, `readSheet` / `expectSheet` (AC, INIT, spell DC, HP, resource pools from the visible text) and `skillBonus`.
- **Test characters** for the other specs are built with the app's own `buildCharacterFromPreset` (`src/engine/classes.ts`, imported by relative path like the table CLI does) and loaded through the real Character Manager > Import JSON (`buildTestCharacter` + `importCharacter`).
- **Expected numbers are written by hand from the SRD** (HP per level, slot tables, spell DC = 8 + proficiency + ability, Epic Boons list, ...). The comment above each check shows the arithmetic. Do not copy a number from a failing run: work it out. Note the New Character dialog's standard array is per class (Wizard 8 14 13 15 12 10, Fighter 15 13 14 8 12 10); `importCharacter` characters get the scores the spec passes.
- **Breakdown cards** (`lib/cards.ts`): hover (tooltip) or click (pinned dialog) a number, read the `.bd-row` rows, check that they add up to the card total (`sumSection`) and that the total is the number printed on the sheet; also at 375 px (card inside the window, Esc closes a pinned card) and for multiclass spell DC (one section per casting ability). A tap on the AC button in Unified / Modular opens the AC inspector by design, so those use hover.
- Rests: the "Short:" / "Long:" preview line is parsed (`Pool a → b`) and compared with the hand-worked values and with what the sheet shows after the rest; the Short Rest dialog repeats it. Unified Command has no rest buttons by design (asserted).
- Known app bugs found while building this are in `known-bugs.json`.

## Combat, battlemap, Live Table (`combat`, `battlemap`, `live`)
Each name runs one spec (`live` = `live-table`). The report header shows **peak RAM** of this run only (runner, spec processes, our Chrome and their children; sampled every 3 s).
- **Forced dice:** the app rolls with `Math.random`, so `setRandom(page, v)` (`lib/combat.ts`) pins it (0.5 -> d20 11, d6 4, d8 5; 0.999 -> d20 20; 0 -> every die 1) and every expected number is worked out by hand in the spec. It lasts until the tab reloads.
- **Test paladin and encounter** (`lib/combat.ts`): `testPaladin()` (level 5, AC 18, HP 44, javelin +6 / 1d6+3, Shield of Faith added from the SRD JSON), `setupCombat` (import as a player, then as DM add "Dummy" AC 14 HP 40, a Steam Mephit and the party). The foe is 55 ft away: melee is refused, the javelin is at long range.
- **Combat:** hit, miss, crit, range refusal, Bless, Divine Smite, Shield of Faith pill and concentration (passed and failed CON save), death saves, Long Rest + Undo toast, the mephit's DEX-save breath on two targets, and attack + effect pill in Unified and Modular. Unified has no rest buttons by design, so the Undo toast is checked in Classic.
- **Battlemap** (`lib/battlemap.ts`): the map is an SVG of 50 px cells; tokens are found by their `<title>`, drags use real mouse events. The "Map tools" popover covers the top right of the map: close it (`closeMapTools`) before clicking there. Covers drag, ruler (stays until Esc, first Esc does not close the map), box select, walls and doors, reload, darkness + torch in the player preview, and a Burning Hands cone picked in the player's map.
- **Live Table** (`lib/live.ts`): Part 1 is a "Same computer" room with three tabs (DM and two players; the tabs share IndexedDB and localStorage, so only protocol effects are judged: whisper privacy, read-only rows, breakdown line to the DM only, End turn). Part 2 is two separate contexts linked over a scripted WebRTC handshake (the run starts Chrome with `--disable-features=WebRtcHideLocalIpsWithMdns` and no-throttling flags only for this spec): claim, a hidden foe never on the player's page, console or IndexedDB (it is hidden before the player connects, because replay frames keep what a player once saw), breakdown line, read-only foe row, tab close and Rejoin invite. Invite and reply codes only move between the two pages in memory; they are never logged.
- Known app bugs found: see `known-bugs.json` (map jumps when a token is pressed; a cone includes its caster).

## Content, backup, printing (`content`, `backup`, `printing`)
Each name runs one spec (about 40 s, 15 s and 25 s).
- **Fake GitHub** (`lib/fake-github.ts`): `installFakeGithub(ctx, repos)` answers `api.github.com` (commits, git trees) and `raw.githubusercontent.com` from memory with the same answers as the Vitest helper `src/engine/__tests__/fakeGithub.ts` (sha as text, 403 without one, tree listing, raw files, 404 otherwise). Change `gh.repos[...]` between steps to publish a new version; `gh.urls` lists what the app asked for. Nothing reaches the real GitHub. The pack is the synthetic `src/state/__tests__/fixtures/everything-pack.ts` (v1 and v2), never real book content.
- **Content** (`lib/content.ts`): pasted Markdown import (preview, Cancel writes nothing, Import adds), the pack's whole life through the Content & packs dialog (preview numbers, pack card, compendium entries, use as the pack character with its Gale Fury button, Check for update / Update, Uninstall with its confirm), the four Homebrew Builder kinds, Duplicates (Keep both), Report / fix > Approve > Revert to original, and a character JSON download re-imported as a new character.
- **Backup** (`lib/opfs.ts`): the Windows folder picker is replaced by `showDirectoryPicker` returning a folder in the browser's private file system (OPFS), the same handle API, so the app's own choose, save, prune and restore code runs. The spec reads the backup files from that folder, restores them through the real "Choose backup file" > Replace everything flow, and covers "Include replays" on and off (a restore of a file without replays leaves local replays alone; one with them brings them back).
- **Printing**: the print dialog's preview is read for every kind (sheet, spell, item, monster cards, session packet), both card sizes and black and white: every card has a title and text, nothing is cut off (scroll size against box size), the page sections add up. The app's own Print path runs with `window.print` stubbed, then Chrome prints that page to PDF through Playwright (`Page.printToPDF`) and the page count of the PDF is compared with the preview's pages (US Letter; A4 for the poker size).
- Known app bugs found: see `known-bugs.json` (poker cards overflow a US Letter page).
