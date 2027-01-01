# AGENTS.md

Instructions for any AI agent (Claude, Gemini, local models) working on this repository. Humans: see [README.md](README.md) and [docs/USER_GUIDE.md](docs/USER_GUIDE.md).

**Detailed reference docs (read on demand):**
- Full Directory & Subsystem Map: [`docs/architecture/directory-map.md`](docs/architecture/directory-map.md)
- Live Table Protocol Spec (messages, seat rules, AI seats, whispers): [`docs/architecture/live-table-protocol.md`](docs/architecture/live-table-protocol.md)
- Content & Pack Format: [`docs/PACK_GUIDE.md`](docs/PACK_GUIDE.md)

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
| `bun run layout:validate [path ...]` | Validate external `.sidereroll-layout.json` presets (default: `src/custom-content/layouts`). |
| `bun run layout:encode <file.json>` | Encode a layout JSON file into a shareable `SRL1:` code. |
| `bun run layout:decode <code\|file> [--out path]` | Decode an `SRL1:` code or JSON file to normalized `.sidereroll-layout.json`. |
| `bun run layout:list` / `bun run layout:schema` | List built-in presets, or print the JSON preset schema, widget IDs, and an example. |
| `bun run sim --scenario <id\|all> [--fights N] [--seed S]` | Play scripted combat fights headless and check the rules after every action (`--list`, `--replay <seed>`; `tools/combat-sim/README.md`). |
| `bun run srd:fix` | Rewrite built-in SRD JSON from `scripts/srd-data-fix.ts`; idempotent, prints a report. |
| `bun run srd:monster-abilities [--refresh]` | Populate SRD monster ability scores/saves from 5e-bits (cached in git-ignored `local-content/`). Network: never run in tests or CI. |
| `bun run srd:class-tables [--refresh]` | Write `src/engine/__tests__/fixtures/srd-class-tables.ts` from 5e-bits SRD API. Network: never run in tests or CI. |
| `bun run srd:spell-classes` | Write `src/engine/srd-spell-classes.ts` from built-in spell JSON; rerun after changing either. |
| `bun run version:bump [small\|medium\|major]` | Bump `src/version.ts` (+0.01 / +0.10 / +1.00). Run before every push. |

**Verify = `bun run build` and `bun run test`, both passing, and for UI work the feature actually exercised in a browser.** Show the command output; do not report "done" from reading code.

CI (`.github/workflows/deploy.yml`, ubuntu): `content:validate`, `bun run test`, `bun run build`, then deploy. A failing test blocks the deploy and the live site stays on the old version. Do not push or merge without the owner's say-so.

## Architecture and layer rules

One-way flow: `components -> state -> engine -> storage`.

- `src/types/`: pure TypeScript interfaces and constants only.
- `src/engine/`: pure functions. **No React, no DOM, no IndexedDB imports.** All 5e math, parsing, importing, dedupe, pack logic lives here.
- `src/storage/`: Dexie database (`db.ts`, schema v8), `structuredClone` sanitizing, source priority.
- `src/state/`: the store (React hooks). Components never touch Dexie directly.
- `src/components/`: receive resolved view-models (`ResolvedCharacterSheet`) and dispatch semantic actions. **Never embed 5e math or regex parsers in JSX.**

Top-level folders: `src/custom-content/` (large SRD JSON — don't read whole), `scripts/`, `tools/e2e/` (`bun run e2e`), `tools/combat-sim/` (`bun run sim`), `tools/table-cli/` (`bun run table`), `docs/`. See [`docs/architecture/directory-map.md`](docs/architecture/directory-map.md) for module-by-module details.

Rules:
- TypeScript: never introduce `any`; use `unknown` and narrow. Keep `noUncheckedIndexedAccess` clean.
- Never use `window.alert()`, `window.confirm()` or `window.prompt()`. Route feedback to the status console (`appendLog`) and toasts; use in-page confirm UI.
- Styling: CSS custom properties from `src/styles/tokens.css` (`#0d1117` base, `#161b22` elevated). Keep numeric readouts aligned with the `.tabular` class. Prefer CSS classes over inline `style={{`; there is an inline-style budget test (below).
- Servers bind to 127.0.0.1, no CORS `*`.

## How to

**Add a store action.** Add it to the matching slice in `src/state/store/<slice>.ts` (state lives in `core.ts`; take cross-slice functions via `deps`), export it from the slice's return, then expose it in the object returned by `useSheetStore.ts`. Update the **inline snapshot of every store key** in `src/state/__tests__/useSheetStore.test.ts` on purpose. Add a test with `storeHarness.ts` (`setupStore`, `useFreshDatabase`).

**Add a class button.** Add a `rider` to the feature, feat or spell entry (a pack file, or `BUILTIN_RIDERS` for built-in SRD content, then `bun run srd:fix`); no roll or UI code is needed. A new `RiderTarget` value goes in `content-vocabulary.ts` and `riderApplies`, and `PACK_GUIDE.md` must list it (a drift test checks).

**Add a UI panel shared by layouts.** Build the node in `src/components/app/panels.tsx` (`buildAppPanels`) and render it from each layout file that needs it. Never copy the panel into one layout. Lazy-load heavy modals in `lazy.ts`. Update the App render snapshot deliberately (below).

**Add a compendium field.** Add it to the type in `src/types/compendium.ts`; read, clean and validate it in `sanitizeEntity` (`src/engine/import-normalize.ts`) so every importer gets it; add a fixture to `src/engine/__tests__/import-corpus/fixtures.ts` (and extend `validate.ts` `expectValidEntity` when it is an invariant). If users can fix it, add it to `ContentFixEditor.tsx` and `content-fixes.ts`.

**Add an importer format.** Add the value to `DetectedFormat` and a rule to `detectFormat` in `import-pipeline.ts` (detect by content, not extension), parse it in `runImportPipeline` with an adapter in its own engine file, and let the result go through `import-normalize.ts`. Add corpus fixtures and `importers.test.ts` / `import-corpus/*` tests. Every in-app import must show the import preview (`stageImport` in `content-import.ts`).

**Change the Dexie schema.** Add a new `this.version(N)` block in `src/storage/db.ts` (never edit an old block), bump `CURRENT_SCHEMA_VERSION`, write an `.upgrade()` if data must change, include the table in `exportFullBundle` / `importBackupBundle` and `BackupBundle`, and add an upgrade test next to `src/storage/__tests__/db-upgrade.test.ts`. Existing user data must load unchanged.

**Add a Live Table message type.** Read [`docs/architecture/live-table-protocol.md`](docs/architecture/live-table-protocol.md) first. Key rule: validate every field in `parseLiveTableMessage` (`src/engine/live-protocol.ts`), classify into `HOST_ONLY_TYPES` / `RELAY_TYPES` (never put `whisper`, `card_dealt`, or `ai_proposal` in `RELAY_TYPES`), keep TURN credentials out of messages/logs/backups, and test via `FakeNetwork` (`src/engine/__tests__/live-harness.ts`).

**Add a modifier target or formula token.** Add it to `content-vocabulary.ts`, handle it in `rules-math.ts`; the drift tests and the PACK_GUIDE test will tell you what else.

**Change pack format or CLI behavior.** Keep `docs/PACK_GUIDE.md` and the template repo `Solopass/dnd-forge-pack-template` in step.

## Testing rules

- Tests live next to their layer: `src/engine/__tests__`, `src/state/__tests__`, `src/components/__tests__`, `src/components/app/__tests__`, `src/storage/__tests__`, `src/lib/__tests__`, `src/styles/__tests__`.
- Component, App and store tests need `// @vitest-environment jsdom` on line 1, and `fake-indexeddb` (`storeHarness.ts` handles this). Use `useFreshDatabase()` for a clean DB + Free5e auto-sync flag.
- **Slim compendium in store/App tests.** `useFreshDatabase()` routes `loadCustomRepoEntities()` to `TEST_COMPENDIUM_IDS` (`src/state/__tests__/test-compendium.ts`) via a Vite alias (`vitest.config.ts`). Add needed ids there, or call `useFullCompendium()`. Keep full-App renders ≤ ~8 per test file (16 renders ran away to 13+ GB RAM).
- Wait for startup Dexie load (~4,000 entries) with `src/state/__tests__/compendiumReady.ts`; never use fixed sleeps.
- `App.render.test.tsx` holds DOM snapshots of 8 layout/role combinations: **read the diff before running `bun run test -u`, never update blindly.**
- `srd-class-tables.test.ts` checks numbers against `fixtures/srd-class-tables.ts` (generated by `bun run srd:class-tables`; never edit by hand).
- `src/state/__tests__/fixtures/everything-pack.ts` exercises every content field in `pack-e2e/`. New content fields get a row and assertion there.
- `inline-style-budget.test.ts` caps `style={{` occurrences in `src/**/*.tsx`. Lower it when moving styles to CSS; never raise it without a real reason.
- Local-only tests (`private-material.test.ts`) read git-ignored `local-content/private-tests.json` and skip in CI. Never print book content; counts only.
- **jsdom is pinned to 25**: newer versions break under Bun. Do not bump it.
- Tests mocking GitHub use `fakeGithub.ts` / `fakeVersionedGithub.ts`. Never call the real network in tests.

## Content rules

- Never commit purchased or copyrighted material, anything under `DnD content/` or `local-content/` (both git-ignored), or names of private books. Test fixtures are synthetic.
- Built-in SRD 5.1 / 5.2 and Free5e content is CC-BY-4.0; keep attribution intact.
- Sources and priority: Mine (homebrew, imports, any installed pack except Free5e) > SRD 2024 > SRD 2014 > Free5e (`sourceTierOf`, user-changeable in Settings). Exact duplicates fold into the highest tier and nothing is deleted; "+N X" variants are never near duplicates of "X".
- Pack entity ids are `<packId>:<slug>`; uninstall removes by `packId`.
- Character references in a pack resolve against the pack's own entities first, then `requires` packs, then the compendium.

## Gotchas

- **Hand-made SRD entries must share the name of their JSON copy.** Duplicates fold on name + category + ruleset (`srd-twins.test.ts` checks parity). Put mastery in `weaponMastery`, not the name. Built-in rows only refresh on a version change, so `version:bump` before pushing data changes.
- **The Auto-DM is test-only.** It runs only behind `#autodm=<scenario>`, only in its own fresh campaign, and has no button, setting or menu entry: never add one, and never let it touch the user's campaigns. `setWebRtcTransportForTests` is a test seam only. Run traces (`tools/table-cli/runs/`) stay local and git-ignored.
