# AGENTS.md

Instructions for any AI agent (Claude, Gemini, local models) working on this repository. Humans: see [README.md](README.md) and [docs/USER_GUIDE.md](docs/USER_GUIDE.md).

## What this is

Sidereroll (repo `dnd-forge`): a local-first D&D 5e character sheet, rules engine, encounter manager, DM toolkit and 2D battlemap. Static single-page app; all data lives in the browser (IndexedDB via Dexie). Public repo: every push to `main` deploys to <https://solopass.github.io/dnd-forge/> (GitHub Pages). Never put secrets, private notes or copyrighted book content in the repo.

Stack: React 19, TypeScript 5.7 (`strict`, `noUncheckedIndexedAccess`), Vite 6, Vitest 2, Dexie 4, pdfjs-dist, PWA (`public/sw.js`). No router, no backend.

## Commands (use bun; do not use npm or npx)

| Command | Purpose |
|---|---|
| `bun install` | Install (CI uses `--frozen-lockfile`). |
| `bun run dev` | Dev server on `http://127.0.0.1:5198` (bound to 127.0.0.1, strict port). |
| `bun run test` | Vitest, all tests. |
| `bun run build` | `tsc` type-check, then `vite build`. |
| `bun run content:validate` | Validate `src/custom-content/**`. With `--pack <dir> [--fix]` = pack doctor / safe auto-fix. |
| `bun run content:report --pack <dir>` | Pack quality report (Markdown). |
| `bun run content:gaps --pack <dir> [--code a,b] [--limit N] [--json]` | Compact gap list (one line per gap, 60 lines by default). |
| `bun run content:patch --pack <dir> <patches.json> [--dry-run]` | Apply a tiny patch map to the pack's JSON files. |
| `bun run content:apply-fixes --pack <dir> <fixes.json> [--dry-run]` | Write approved table fixes (exported fixes file) into the pack's JSON files. |
| `bun run version:bump [small\|medium\|major]` | Bump `src/version.ts` (+0.01 / +0.10 / +1.00). Run before every push. |

**Verify = `bun run build` and `bun run test`, both passing, and for UI work the feature actually exercised in a browser.** Show the command output; do not report "done" from reading code.

CI (`.github/workflows/deploy.yml`, ubuntu): `content:validate`, `bun run test`, `bun run build`, then deploy. A failing test blocks the deploy and the live site stays on the old version. Do not push or merge without the owner's say-so.

## Architecture and layer rules

One-way flow: `components -> state -> engine -> storage`.

- `src/types/`: pure TypeScript interfaces and constants only.
- `src/engine/`: pure functions. **No React, no DOM, no IndexedDB imports.** All 5e math, parsing, importing, dedupe, pack logic lives here.
- `src/storage/`: Dexie database (`db.ts`), schema versions, `structuredClone` sanitizing, source priority.
- `src/state/`: the store (React hooks). Components never touch Dexie directly.
- `src/components/`: receive resolved view-models (`ResolvedCharacterSheet`) and dispatch semantic actions. **Never embed 5e math or regex parsers in JSX.**

Rules:
- TypeScript: never introduce `any`; use `unknown` and narrow. Keep `noUncheckedIndexedAccess` clean.
- Never use `window.alert()`, `window.confirm()` or `window.prompt()`. Route feedback to the status console (`appendLog`) and toasts; use in-page confirm UI.
- Styling: CSS custom properties from `src/styles/tokens.css` (`#0d1117` base, `#161b22` elevated). Keep numeric readouts aligned with the `.tabular` class. Prefer CSS classes over inline `style={{`; there is an inline-style budget test (below).
- Servers bind to 127.0.0.1, no CORS `*`.

### Directory map

| Path | What |
|---|---|
| `src/App.tsx` | ~46 lines: composes `src/components/app/*` inside `SheetRefreshProvider`. |
| `src/components/app/` | `useAppUiState.ts` (all UI flags, handlers, keyboard shortcuts), `TopBar.tsx`, `MoreMenu.tsx`, `AppBanners.tsx`, `AppModals.tsx`, `lazy.ts` (every `lazy()` modal), `panels.tsx` (`buildAppPanels`: panels shared by the layouts), `layouts/{Dm,Modular,Classic,Unified}Layout.tsx`. |
| `src/components/*.tsx` | Feature components. Biggest: `DmHubModal`, `SummonCombatDrawer` (combat drawer, `CommandPalette` = the Compendium/Packs dialog, `StatusConsole`), `BattlemapModal`, `ModularCanvas`, `VitalsColumn`, `ActionEconomyBoard`. |
| `src/state/useSheetStore.ts` | Facade (~195 lines). `App` reads state only through `store.x`. |
| `src/engine/game-log.ts`, `src/state/store/game-log.ts`, `src/components/GameLogCard.tsx` | Shared game log. Engine (pure): `RollCard`, `GameLogEvent` (one row of the Dexie `gameLog` table: `seq` auto, `campaignId`, `timestamp`, `kind` roll/chat/whisper/system, `senderId`, `senderName`, `visibility` public/whisper_dm/dm_hidden, `tone`, `text`, `card?`, `to?`, `remote?`), `rollCardFromResult`, `mergeAttackDamage`, `rollCardText`, `visibilityForCombatRoll` (hidden combatant always `dm_hidden`; monster/NPC rolls by the DM hidden unless the switch in localStorage `sidereroll-dm-rolls-hidden` is off), `whisperIsForMe`. `appendLog(text, tone, opts?)` in `core.ts` is the one path: it adds the console line, sends `roll` (with `card`, plus plain `text` for old clients) / `chat` / `whisper`, and batches play lines (not system lines) into `gameLog` via `appendGameLog`. The table is append-only and kept forever (replay later); `loadGameLog(campaignId, {limit, beforeSeq})` pages it newest first; the console shows the last 200. Slice `useGameLogActions`: `sendChat`, `sendWhisperToDm`, `loadOlderLog`, filter, DM switch. |
| `src/state/store/` | `core.ts` (all `useState`/`useRef`, toasts, log, undo, persist helpers, startup Dexie load) and one slice per feature: `character`, `activities`, `combat`, `battlemap`, `campaign`, `campaign-packs`, `content-import` (all imports, GitHub sync, packs install/update/uninstall), `content-fixes`, `live-table`. Slices are `useXActions(core, deps)`; cross-slice calls come in through `deps`. |
| `src/state/seed.ts` | Demo character and encounter the app starts with. |
| `src/engine/import-pipeline.ts` | The one import pipeline: `detectFormat` -> adapters -> `import-normalize.ts` (`sanitizeEntity`: clean, validate, repair one entity) -> `PipelineResult`; also `processPackFiles` and `analyzePackFiles` (pack doctor). |
| `src/engine/pack-manifest.ts` | `pack.json` v1 parsing (`parsePackManifest`), globs, legacy v0 conversion, id namespacing (`assignPackIdentity`). Types in `src/types/pack.ts`. |
| `src/engine/compendium-dedupe.ts` | Exact folding ("also in"), near-duplicate detection, source tiers (`sourceTierOf`). Priority setting in `src/storage/source-priority.ts`. |
| `src/engine/content-fixes.ts` | Reviewable fix layer (patch, hash, apply, status). Types in `src/types/content-fix.ts`. |
| `src/engine/magic-variants.ts` | "+N X" variants, folded into base items. |
| `src/engine/image-ref.ts` | The single `imageUrl` accept/resolve check. |
| `src/engine/content-quality.ts`, `pack-autofix.ts` | Quality scoring/report; safe JSON auto-fix allow-list. Used by `scripts/content-tool.ts`. |
| `src/engine/spell-list-editor.ts`, `src/state/store/spell-lists.ts`, `src/components/SpellListEditor.tsx` | Class spell list editor ("Class spell lists" tab of the Compendium dialog). Homebrew lists live in one local pseudo-pack record `my-spell-lists` in the Dexie `packs` table (no schema change; backed up with the rest; `buildPackSpellListIndex` already reads it; the Packs panel and campaign pack picker hide it). "Export to pack.json" downloads the `spellLists` JSON. |
| `src/engine/sheet-refresh.ts`, `src/state/store/sheet-refresh.ts`, `src/components/SheetRefreshContext.tsx` | "Update from compendium" for sheet items: `computeSheetUpdates` diffs each sheet copy (found by `entityIdForSheetItem`) against the effective compendium entry, ignoring player fields (equipped, prepared, attuned, quantity, container, magicBonus, customName) and pack provenance; `refreshSheetItems(ids?)` merges the entry over the copy and keeps those fields. The badge, diff and buttons read the context (no prop threading) in `InventoryHub` and `ItemInspectorPanel`. |
| `src/engine/entity-builder.ts`, `src/state/store/builders.ts`, `src/components/HomebrewBuilderModal.tsx`, `src/components/builder/`, `src/components/MonsterStatblock.tsx` | Homebrew builder. Engine (pure): `MonsterDraft` / `SpellDraft` / `ItemDraft` (form state, numbers kept as strings), `draftToEntity` (field errors keyed like `actions.0.damage`; output goes through `sanitizeEntity`, ids `hb-<slug>-<ts>`, source `Homebrew`) and `entityToDraft` (round trip; `copy: true` drops the id), `suggestCr` (rough estimate from a few SRD 5.1 creatures, not the DMG table), `averageFormula`. Store slice `useBuilderActions`: `saveBuiltEntity(entity, {addToSheet, addToEncounter})`, `duplicateAsHomebrew(id)` (returns a draft). Builder lines live in a monster's `entries` (type line, `Hit Points: 45 (6d10+12)`, ability scores) because `MonsterStatMeta` has no fields for them. `MonsterStatblock` is the statblock body shared by `MonsterStatblockModal` and the builder preview (`readOnly`). The dialog opens through `openHomebrewBuilder(kind, draft?)` in `useAppUiState`. |
| `src/engine/class-choices.ts`, `src/components/ClassChoicesSection.tsx` | Per-level class choices. `choiceSlotsForLevel` / `choiceSlotsUpToLevel` (fighting style, invocation, metamagic, expertise; counts per class and ruleset), `choiceOptions` (one entry per option from the pool, matched by name prefix, sheet ruleset preferred), `expertiseOptions`. The section is shared by `LevelUpModal` (`LevelUpPlanInput.choiceEntityIds` / `expertiseSkills`, applied in `character.ts`) and `NewCharacterModal` (`NewCharacterPresetInput.expertiseSkills`, picks ride in `extraEntityIds`). Never add Battle Master maneuvers or other non-SRD options. |
| `src/engine/spell-limits.ts` | `computeSpellLimits(classes, abilityMods, ruleset)`: prepared (2014 formula, 2024 table), known (2014 bard/ranger/sorcerer/warlock) and cantrip limits; `spellcasting.maxPrepared/maxKnown/maxCantrips` and the counts on the resolved sheet. |
| `src/engine/srd-item-modifiers.ts` | Effects of SRD magic items by id (`SRD_ITEM_EFFECTS`), filled in when the built-in JSON loads (`loadCustomRepoEntities`). Resolver targets: `ac.bonus`, `save.all`, `check.all`, `spell.attack`, `spell.dc`, `ability.<key>.min`. A test checks each number against the item text. Built-in rows are only rewritten when the app version changes (builtin fingerprint), so run `version:bump` before pushing a change here. |
| `src/engine/encumbrance.ts` | `computeCarryLoad` and the `encumbrance` house rule (`off` / `standard` / `variant`, off in both presets); `sheet.carry`, speed penalty in the resolver, readout in `InventoryHub`. |
| `src/engine/companions.ts`, `src/state/store/companions.ts`, `src/components/CompanionsPanel.tsx`, `CharacterDescriptionPanel.tsx` | `RawCharacterState.companions` (creatures kept as `CombatantNode`; `sanitizeCompanions` runs on import in `character-adapter.ts`), actions `addCompanion`, `removeCompanion`, `adjustCompanionHp`, `addCompanionToEncounter` (a copy, id `<companionId>-enc-...`). Both panels are built in `app/panels.tsx` and passed to `ActionEconomyBoard` (tabs in Classic, sections in Unified) and `ModularCanvas` (hidden widgets `description`, `companions`). Companion rolls use `triggerCombatantActivity`, so they make roll cards. `details.appearance` is the new Description field. |
| `src/engine/srd-weights.ts` | SRD weights for the hand-written base weapons, armor and shield in `srd-packs.ts` / `srd-expansion.ts`; a test keeps it equal to the SRD equipment table in `src/custom-content`. |
| `src/engine/pack-gaps.ts`, `src/components/PackGapsPanel.tsx` | Gaps (missing class list / weight / activity / image) from `scoreEntity`: the Gaps tab and `content:gaps`. Bulk fixes go through `proposeContentFix`. |
| `src/engine/pack-patch.ts` | `content:patch` / `content:apply-fixes`: patch map -> pack JSON files (format kept: indent, line endings, final newline), checked through `sanitizeEntity`. The same patch map can be imported in the app (Fixes tab > Import fixes) via `patchMapToFixes` in `content-fixes.ts`. |
| `src/engine/campaign-packs.ts`, `campaign-repo-sync.ts` | Campaign pack linking/pinning/table sync; GitHub fetch/push, token (`localStorage` key `sidereroll-github-pat`). |
| `src/engine/live-sync.ts` | Live Table: `LiveTableMessage` union, BroadcastChannel and WebRTC sessions, invite/reply/share codes. |
| `src/engine/encounter-math.ts` | CR to XP, party thresholds, `evaluateEncounterDifficulty`, and `generateEncounter` (seeded via `createSeededRng`, never `Math.random`; random growth attempts, then an exhaustive fallback; returns `{ok:false, reason}` when nothing fits). The "Generate an encounter" row is in `EncounterBuilderModal`. |
| `src/engine/vtt-vision.ts`, `light-sources.ts`, `group-move.ts` | Battlemap vision. `computeVisionField(combatants, cols, rows, gridFeet, terrain, {ambient, lights})` returns `{visible, dim}` (line of sight AND lit, or within darkvision; walls and closed doors block light; hidden tokens' lights are ignored; last result cached by input identity, so pass stable arrays). `computeVisibleCells` is a wrapper; `visionOptionsOf(map)` reads `map.ambientLight` / `map.lights`. `lightFromEquipment` maps SRD torch/candle/lamp/hooded lantern to a radius. `clampGroupMove` / `membersInBox` back the DM multi-select (`moveCombatants` = one persist, one undo step). Received map lighting is cleaned in `live-protocol.ts` (`cleanReceivedMapLighting`). |
| `src/engine/rules-math.ts`, `combat-machine.ts`, `target-combat.ts`, `classes.ts`, `dice.ts` | Sheet resolution, combat, targeting, class data, dice. |
| `src/engine/srd-packs.ts`, `custom-content-loader.ts` | Built-in packs; loader for `src/custom-content/**` via `import.meta.glob`. |
| `src/storage/db.ts` | Dexie database `dnd-forge-local-db`, **schema version 7** (`CURRENT_SCHEMA_VERSION`). Tables: `characters`, `compendium` (indexed incl. `packId`), `encounters`, `campaigns`, `scenes`, `dupDecisions`, `contentFixes`, `packs`, `gameLog` (append-only, `++seq`, never edited or pruned; always in slim backups). Also `exportFullBundle` / `importBackupBundle`. |
| `src/engine/backup-policy.ts`, `src/storage/backup-target.ts`, `src/storage/change-tracker.ts`, `src/state/store/backup.ts` | Automatic backups. Engine (pure): `slimBundle` (drops built-in SRD/Free5e rows), `backupFileName`, `filesToPrune`, `backupDue`, `backupAgeStatus`, `backupBannerKind`. Storage: folder handle + metadata in the separate Dexie DB `sidereroll-settings` (never in backups), `showDirectoryPicker`, persistent storage; `change-tracker.ts` is the in-memory "changed since last backup" flag, bumped by the `db.ts` save/delete helpers (rebuildable startup writes pass `trackChange: false`). Store slice `useBackupActions`: run backup, choose/resume folder, replace-restore, optional private GitHub push (`pushBackupToPrivateRepo` in `campaign-repo-sync.ts`). UI: `BackupSettings.tsx` (in `SettingsModal`), `app/BackupBanner.tsx`. |
| `src/engine/print-model.ts`, `src/components/print/`, `src/styles/print.css` | Printing. Engine (pure): `PrintRequest`/`PrintKind`, `buildSheetModel` (character sheet view-model), `buildSpellCards`/`buildItemCards`/`buildMonsterCards`, `splitCardText` (long text continues on a second card). Components: `usePrintRouter` (`printDocument(request)` mounts `PrintRoot`, waits two frames, `window.print()`, clears on `afterprint`; exposed as `ui.printRequest`/`ui.printDocument`), `PrintRoot` (portal `#print-root[data-print-kind]`, sets `body.print-doc-mode` so print CSS shows only it), `PrintContent` (shared by the root and the dialog's Preview `#print-preview`), `PrintCharacterSheet`, `PrintCards`, `PrintSessionPacket`, `PrintDialog` (lazy; `ui.openPrintDialog(kind)`). New print kind: add it to `PrintKind`/`PRINT_KIND_LABELS`, render it in `PrintContent`. Print CSS lives only in `print.css`. |
| `src/custom-content/` | Built-in SRD JSON (spells, items, monsters, features, characters). Large: do not read it whole. |
| `scripts/` | `content-tool.ts` (validate / report), `bump-version.ts`. (Standalone/bulk file & PDF conversion lives in `dnd-forge-pdf-converter`.) |
| `docs/` | `USER_GUIDE.md`, `PACK_GUIDE.md`, `UI_AUDIT.md` (history of the 2026-11-25 audit). |

## How to

**Add a store action.** Add it to the matching slice in `src/state/store/<slice>.ts` (state lives in `core.ts`; take cross-slice functions via `deps`), export it from the slice's return, then expose it in the object returned by `useSheetStore.ts`. Update the **inline snapshot of every store key** in `src/state/__tests__/useSheetStore.test.ts` on purpose (an added or removed action changes it). Add a test with `storeHarness.ts` (`setupStore`, `useFreshDatabase`).

**Add a UI panel shared by layouts.** Build the node in `src/components/app/panels.tsx` (`buildAppPanels`) and render it from each layout file that needs it. Never copy the panel into one layout. Lazy-load heavy modals in `lazy.ts`. Update the App render snapshot deliberately (below).

**Add a compendium field.** Add it to the type in `src/types/compendium.ts`; read, clean and validate it in `sanitizeEntity` (`src/engine/import-normalize.ts`) so every importer gets it; add a fixture to `src/engine/__tests__/import-corpus/fixtures.ts` (and extend `validate.ts` `expectValidEntity` when it is an invariant). If users can fix it, add it to the Report / fix editor (`ContentFixEditor.tsx`) and `content-fixes.ts`. If it must survive pack autofix or scoring, see `pack-autofix.ts` and `content-quality.ts`.

**Add an importer format.** Add the value to `DetectedFormat` and a rule to `detectFormat` in `import-pipeline.ts` (detect by content, not extension), parse it in `runImportPipeline` with an adapter in its own engine file, and let the result go through `import-normalize.ts`. Add corpus fixtures and `importers.test.ts` / `import-corpus/*` tests (corpus, fuzz, round-trip). Every in-app import must show the import preview (`stageImport` in `content-import.ts`).

**Change the Dexie schema.** Add a new `this.version(N)` block in `src/storage/db.ts` (never edit an old block), bump `CURRENT_SCHEMA_VERSION`, write an `.upgrade()` if data must change, include the table in `exportFullBundle` / `importBackupBundle` and `BackupBundle`, and add an upgrade test next to `src/storage/__tests__/db-upgrade.test.ts`. Existing user data must load unchanged.

**Add a Live Table message type.** (1) Add the variant to `LiveTableMessageBody` in `src/engine/live-sync.ts` (every message also carries an optional `msgId`). (2) Add a `case` to `parseLiveTableMessage` in `src/engine/live-protocol.ts`: it is the only door for received data, must check every field (types, string caps, nested shapes) and return a cleaned copy; a type with no case is dropped. Add cases to `src/engine/__tests__/live-protocol.test.ts`. (3) Decide who may send it: add it to `HOST_ONLY_TYPES` if only the DM may (the host drops it when a player sends it, and never forwards it), and to `RELAY_TYPES` if the host should pass a player's message on to the other players. Types the session handles itself (`heartbeat`, `rtc_restart`, `chunk`, `kick`, `resync_request`) never reach the app. **Whisper rule:** `whisper` is private, so it is in neither `HOST_ONLY_TYPES` nor `RELAY_TYPES` (the host never forwards it) and `LiveTableSession` hands it to the app only when `to` is `'dm'` on the host or this browser's `playerId`/`senderId` (BroadcastChannel rooms deliver every message to every tab). Anything the DM wants kept private (`dm_hidden`) is never sent at all. (4) Send it with `session.broadcast` or `session.sendTo(peerOrSeatId, msg)` from the right slice; messages over 16 KB are chunked automatically (8 MB cap), so large payloads are fine. (5) Handle it in `onRemoteMessageRef.current` in `src/state/store/live-table.ts`, guarded by `liveStatus.role`. (6) Test it through the in-memory fake network (`src/engine/__tests__/live-harness.ts`: `FakeNetwork`, `makeSeat`, `connect`, `flush`; use `vi.useFakeTimers()` for heartbeat/recovery tests). Rules: keep session timers running only while a link is open and clear them in `disconnect()`; never put the TURN credential (`src/storage/live-turn.ts`, localStorage only) in a message, log line or backup; the handshake codes live in `src/engine/live-signal.ts` (`DFO2:`/`DFA2:`, old `DFO1:`/`DFA1:` must stay readable); the real WebRTC transport is `src/engine/live-transport.ts` and is replaceable (`LiveSessionOptions.transport`). The host's seat table (stable `playerId` from `hello`, claimed tokens) lives in `LiveTableSession`; the full-table `snapshot` is built in the store (`buildSnapshot`) and applied by `applyRemoteEncounter` / `applyCampaignPacks`.

**Change pack format or CLI behavior.** Keep `docs/PACK_GUIDE.md` and the template repo `Solopass/dnd-forge-pack-template` in step.

## Testing rules

- Tests live next to their layer: `src/engine/__tests__`, `src/state/__tests__`, `src/components/__tests__`, `src/components/app/__tests__`, `src/storage/__tests__`, `src/lib/__tests__`, `src/styles/__tests__`.
- Component, App and store tests need the `// @vitest-environment jsdom` docblock on the first line, and `fake-indexeddb` (`import 'fake-indexeddb/auto'`; `storeHarness.ts` does this). Use `useFreshDatabase()` so each test gets a clean DB and the Free5e auto-sync flag set.
- The startup load puts ~4,000 compendium entries into Dexie. Wait for it with `src/state/__tests__/compendiumReady.ts` (`expectedCompendiumSize`, `waitForFullCompendiumInDb`) before asserting or snapshotting; never use fixed sleeps.
- `src/components/app/__tests__/App.render.test.tsx` holds DOM snapshots of 8 layout/role combinations. A snapshot diff after a UI change is expected: **read the diff before running `bun run test -u`, never update blindly.** The version text is normalized (so `version:bump` does not break it) and decimals are rounded to 4 places (float last digits differ between Windows and Linux).
- `src/styles/__tests__/inline-style-budget.test.ts` caps `style={{` occurrences in `src/**/*.tsx`. Lower the number when you move styles into CSS; never raise it without a real reason (a truly computed value is fine inline).
- Local-only tests (`src/engine/__tests__/private-material.test.ts`) read the git-ignored `local-content/private-tests.json` and the owner's own files; they skip themselves when the files are missing (CI). Never print book content; counts only.
- jsdom is pinned to **25**: newer versions break under the Bun runtime ("addEventListener called on an object that is not a valid instance of EventTarget"). Do not bump it.
- A test that mocks GitHub uses `fakeGithub.ts` / `fakeVersionedGithub.ts`. Never call the real network in tests.

## Content rules

- Never commit purchased or copyrighted material, anything under `DnD content/` or `local-content/` (both git-ignored), or names of private books. Test fixtures are synthetic.
- Built-in SRD 5.1 / 5.2 and Free5e content is CC-BY-4.0; keep attribution intact.
- Sources and priority: Mine (homebrew, imports, any installed pack except Free5e) > SRD 2024 > SRD 2014 > Free5e (`sourceTierOf`, user-changeable in Settings). Exact duplicates (normalized name + category + ruleset) fold into the highest tier and nothing is deleted; near duplicates are flagged for review; "+N X" variants are never near duplicates of "X".
- Pack entity ids are `<packId>:<slug>`; an entity's `packId` / `packVersion` / `packRef` are stamped at install; uninstall removes by `packId`.
- Character references in a pack resolve against the pack's own entities first, then `requires` packs, then the compendium.

## Gotchas

- **CI differs from Windows:** timing (startup load) and float last digits. Wait on `compendiumReady`, round snapshot decimals.
- **Content fixes are a separate layer** (Dexie `contentFixes`): an approved fix changes the compendium entry as read, but items already on a character sheet keep the values they had when added.
- **Artificer has no SRD spell list**: the Level-Up wizard offers it no class spells unless "All classes" is ticked. Build one in the Class spell lists tab (never commit Artificer spell names: they come from a paid book). Free5e spells get their classes from `Spell_Lists/<Class>_Spells.md` during the sync; classes with no list page (or spells missing from the pages) still need "All classes".
- **Free5e:** an auto-sync runs once on first start (flag in localStorage `sidereroll-free5e-autosynced`); `campaign-pack.json` 404s are remembered for 7 days.
- **Targeted saves** (`resolveTargetSaves`) look up `activity.saveAbility` in `monsterMeta.saves` first, falling back to `dexModifier` for DEX/unspecified saves and `0` otherwise.
- **Dev server HMR:** the server binds 127.0.0.1; opening it as `localhost` in a browser pane gives live-reload socket errors.
- Version text lives in `src/version.ts`; the PWA cache name is in `public/sw.js`.
- **Backups:** folder access (File System Access API, Chromium only) must be re-granted by a click after a browser restart (Chrome may remember it): the slice never writes to a folder whose permission is not `granted` and only the user-click paths (`chooseBackupFolder`, `resumeBackupFolder`) may ask. Automatic backups never trigger downloads. New code that writes user data through `db.ts` helpers is tracked automatically; a direct `db.<table>.put/delete` outside `db.ts` must call `noteDataChanged()`.

## Filling gaps with an AI (cheap loop)

An AI never reads or rewrites whole pack JSON files. It reads a compact gap list and writes a tiny patch file:

1. `bun run content:gaps --pack <dir> --code item-no-weight --limit 40` prints `id | category | name | code | detail` lines (codes: `spell-no-classes`, `spell-no-activity`, `item-no-weight`, `no-image`). The id is the one to use in the patch.
2. Write `patches.json`: `{ "<entity id>": { "weight": 3 }, "<id>": { "classes": ["wizard"] }, "spellLists": { "artificer": ["Spell name"] } }`. Paths are the same as content fixes: a top-level field, `monsterMeta.<k>` or `activities.<activityId>.<k>`; `null` removes a field. Never patch `id` or pack provenance.
3. `bun run content:patch --pack <dir> patches.json --dry-run`, read the summary (applied / rejected with reasons / score before -> after), then run it again without `--dry-run`. Run `content:validate --pack <dir>` and commit in the pack repo.

The same `patches.json` can be imported in the app (Compendium dialog > Fixes > Import fixes): it arrives as proposed fixes for the DM to review.
