# D&D Forge — Product & Engineering Roadmap

**Baseline:** `v2.84.0` (`dev` → `main` release; `335` Vitest files / `2,500+` tests passing, `public-audit` `high=0, warn=0`, `typecheck` + `content:validate` + `vite build` green)  
**Last updated:** 2027-01-01

## Guiding Principles & Guardrails
1. **Local-first, zero-required-server** — Everything must work offline in IndexedDB (Dexie) with optional opt-in networking (WebRTC, GitHub pack sync, optional relay).
2. **Strict quality budgets** — Keep `INLINE_STYLE_BUDGET = 83` (`inline-style-budget.test.ts`), `bun run typecheck` in `bun run test`, and `bun run content:validate` green on every PR.
3. **Table-speed UX** — Prioritize fewer clicks during live play over form-heavy prep workflows; keep Player View strictly redacted from DM secrets (`live-redact.ts`).
4. **Incremental testability** — Every milestone ships with unit tests and, where UI-facing, a Playwright E2E spec in `tools/e2e/specs/`.

---

## Horizon 1: Close Out External Checks (Immediate)
Goal: The v2.62-v2.74 releases are cut and live; close the remaining external-hardware audit items from `docs/UI_AUDIT.md` and `docs/PLAYTEST_FINDINGS.md`.

| Item | Touchpoints | Effort | Exit Criteria |
|---|---|---|---|
| **1.1 Local E2E & Release Cut** | `package.json`, `tools/e2e/specs/{battlemap,v259-features,v262-features}.spec.ts` | S | `bun run e2e` passes locally; `bun run version:bump` to `2.62.0`; PR `dev` → `main` merged; local `main` fast-forwarded (`a42092a` → `origin/main`). |
| **1.2 Real D&D Beyond PDF Verification (`C7`)** | `src/engine/ddb-pdf-importer.ts` | S | Import 1–2 real exported DDB character PDFs; log and patch any field-name mismatches; add anonymized regression fixture to `src/engine/__tests__/`. |
| **1.3 Two-Device WebRTC Smoke Test** | `src/engine/live-transport.ts`, `src/engine/live-signal.ts` | S | Verify host + remote browser across two physical machines on LAN/WAN, including stale-invite error messaging (`INVITE_FRESH_MS`) and reconnect. |
| **1.4 `useAppUiState` Minor Cleanup** | `src/components/app/useAppUiState.ts` | XS | Wrap `clearBinderJump` in `useCallback` for stable prop identity across parent renders. |

---

## Horizon 2: Table Flow & Cross-Linking (v2.63 – v2.65)
Goal: Connect the surfaces that already exist (Binder, World Map, Saved Shops, Battlemap, Command Palette) so DMs run live sessions without context-switching.

### 2.1 Binder ↔ World Map ↔ Saved Shops Hub
*Current gap:* `WorldMapPin.entryId` and `CampaignShop.locationEntryId` already store links, and `BinderTab` supports `initialSearch`, but clicking a pin doesn't jump to its Binder entry or open its linked shop.
- **Work:**
  - Add **"Open in Binder"** and **"Open Linked Shop"** buttons to the selected pin card in `src/components/dm-hub/WorldMapTab.tsx` (reusing `jumpToBinderEntry` and adding `jumpToShop(shopId)` in `useAppUiState.ts`).
  - Show linked shops and linked World Map pins on each `location` card in `src/components/dm-hub/BinderTab.tsx`.
  - Allow linking a Battlemap scene to a Binder `location` entry so loading a location can optionally load its map.
- **Effort:** M
- **Verification:** Unit tests in `WorldMapTab.test.tsx`, `BinderTab.test.tsx`, and a cross-tab E2E check.

### 2.2 Player-Facing Live Shops (`Live Table` Trading)
*Current gap:* Saved Location Shops (`LootTab.tsx`) are DM-only with clipboard export (**Copy Price List**).
- **Work:**
  - Add **"Share Shop to Table"** / **"Close Shop"** controls in `LootTab.tsx` wired through `src/engine/live-protocol.ts` and `src/engine/live-sync.ts`.
  - Render a compact read/request modal on the Player view showing item name, category, adjusted GP price, and live stock (respecting `live-redact.ts`).
  - Player **"Request Buy"** sends a live message to the host; DM approves (or enables auto-approve) to deduct from that PC's purse, add the item to their inventory, decrement shop stock, and log the purchase.
- **Effort:** L
- **Verification:** Protocol/sync unit tests (`live-sync.test.ts`), `LootTab.test.tsx`, and a Live Table E2E spec.

### 2.3 Command Palette (`Ctrl+K`) Power Actions
*Current gap:* `src/components/app/quickActions.ts` covers DM tabs, weather, clock, fog, and Binder jumps, but misses common mid-combat DM actions.
- **Work:**
  - Add `>Shop: <name>` jump actions (opening `LootTab` with that shop selected).
  - Add `>Table: Roll <tableName>` for built-in and custom roll tables (`src/engine/table-tools.ts`).
  - Add `>Sound: <track>` play/stop triggers (`src/engine/soundboard.ts`).
  - Add `>Spawn: <monster>` quick-stage into the active encounter from the compendium.
- **Effort:** M
- **Verification:** Expand `src/components/__tests__/quickActions.test.ts` and `CommandPalette.sections.test.tsx`.

### 2.4 Battlemap Tactical Templates & Safe Scene Loading
*Current gap:* Hazard brush supports label/DC/damage, and scenes load immediately on click without previewing what will be replaced.
- **Work:**
  - Add one-click terrain/hazard stamp presets (e.g., *Fire Pit*, *Difficult Rubble*, *Web / Entangle*, *Poison Cloud*) in `BattlemapToolbar.tsx` alongside the single-cell brush.
  - Show a compact scene summary (token count, terrain/wall cells, ambient lighting) and undoable confirmation before overwriting the current map in `BattlemapCalibratePanel.tsx`.
- **Effort:** M
- **Verification:** Unit tests for stamp geometry and undo-stack round-trip; update `tools/e2e/specs/battlemap.spec.ts`.

---

## Horizon 3: Campaign Depth, Multiplayer Friction & Test Hardening (v2.7x)
Goal: Remove the biggest real-world friction points (WebRTC pairing, multi-day campaign tracking, session recaps) and harden shell-level tests.

### 3.1 Turnkey 6-Character Room-Code Relay
*Current gap:* `src/engine/signaling-relay.ts` already implements the client (`PUT/GET /rooms/<CODE>/<slot>`), but users have no ready-to-deploy relay server or QR join flow.
- **Work:**
  - Add a tiny zero-dependency reference relay in `tools/signal-relay/` (Bun HTTP server + Cloudflare Worker script with 5-minute TTL and rate limits).
  - Add a QR code (`src/engine/qr-svg.ts`) and 6-character room-code UI in `LiveTableModal.tsx` when a relay URL is configured, falling back seamlessly to copy-paste when offline.
- **Effort:** M
- **Verification:** Relay unit tests + mocked `signaling-relay.test.ts` covering TTL expiry, bad codes, and fallback.

### 3.2 World Clock ↔ Bastion & Downtime Automation
*Current gap:* `ClockTab.tsx`, `downtime-rules.ts`, and `BastionState` exist independently; advancing days doesn't nudge active projects or Bastion turns.
- **Work:**
  - When `advanceCampaignClock` crosses midnight (or +7 days), surface a non-blocking banner/prompt to advance active `DowntimeProject` progress and trigger a 2024 **Bastion Turn** (facility orders, Bastion Points, defender check, and Bastion Event roll).
  - Log completed projects and Bastion events straight into the Game Log and optional Binder recap.
- **Effort:** M
- **Verification:** Engine tests in `downtime-rules.test.ts` and store tests for multi-day clock jumps.

### 3.3 One-Click Session Recap → Binder Draft
*Current gap:* `src/engine/session-recap.ts` generates standalone recaps, and `src/engine/replay.ts` records session frames, but DMs still manually copy highlights into the Campaign Binder.
- **Work:**
  - Add **"Draft Binder Recap"** button in `ReplayModal.tsx` / `BinderTab.tsx` that summarizes the selected session's combat rounds, downed/defeated foes, XP/loot awarded, and auto-links known Binder titles using `@Entity` / `@[Multi Word]` syntax.
- **Effort:** M
- **Verification:** Unit tests in `session-recap.test.ts` verifying deterministic `@Entity` auto-linking and no duplicate mentions.

### 3.4 Shell & State Test Hardening
*Current gap:* `src/components/DmHubModal.tsx` and `src/components/app/useAppUiState.ts` have no dedicated unit test suites, relying only on broad `App.behavior.test.tsx` / `App.render.test.tsx`.
- **Work:**
  - Add `src/components/__tests__/DmHubModal.test.tsx` (tab switching, `binderJump` consumption, campaign switching).
  - Add `src/components/app/__tests__/useAppUiState.test.tsx` (role persistence, `jumpToBinderEntry` monotonic nonce, layout switching).
- **Effort:** S
- **Verification:** Included in `bun run test`.

---

## Horizon 4: Strategic Bets & New-DM Onboarding (v3.0 Vision)
Goal: Expand `dnd-forge` from a strong browser VTT/sheet tool into a resilient, cross-device, beginner-friendly campaign platform while staying local-first.

1. **New-DM Guided Experience ("Don't Know DM Stuff" Mode)**
   - Add a **First-Time DM Quick-Start** card inside **DM Screen** (`DmScreenTab.tsx`) with plain-English steps for prep, scenes, combat, and session wrap-up, plus quick DC rules of thumb (Easy 10 / Medium 15 / Hard 20 / Very Hard 25). *(Initial card shipped on `dev`.)*
   - Add contextual **"What do I do next?"** helper tips in Encounter Tracker, World Clock, and Saved Shops that can be toggled off once comfortable.
   - Add a guided **"Build My First Session"** wizard in **Binder / Improv** that creates 1 starter location, 2 NPCs, 1 quest hook, and 1 balanced encounter with pre-linked `@Entity` mentions.
   - Add plain-English tooltips on D&D jargon (CR, DC, Concentration, Advantage/Disadvantage, Saving Throw, Opportunity Attack) and pacing cues (when to take a short rest, when to hand out loot, how tough a fight feels).
   - **Verification:** Unit tests in `DmScreenTab.test.tsx` and starter-session generator tests.
2. **Installable Offline-First PWA**
   - Add Vite PWA manifest + Service Worker precaching for SRD data and app shell so tablets/laptops run reliably with zero Wi-Fi at the game table.
   - Add versioned, optional encrypted campaign archive export/import (`.forge.zip` or encrypted JSON) for easy desktop-to-tablet handoff.
3. **Opt-In Local AI Co-DM (`ImprovTab` & `BinderTab`)**
   - Reuse the local-LLM patterns from `tools/table-cli` (Ollama / llama.cpp OpenAI-compatible endpoint) as a strictly opt-in helper inside **Improv** and **Binder** to draft NPC dialogue, tavern rumors, or encounter twists grounded in the active campaign's Binder entries and backlinks.
   - Zero cloud requirement, zero telemetry, clear UI toggle off by default.
4. **Battlemap Visual & Lighting Upgrade**
   - Colored light sources (torch amber, arcane blue, moonlight) with optional subtle flicker on the Player Display (`PlayerDisplayApp.tsx`).
   - Persistent animated/styled spell AoE overlays (`vtt-aoe.ts`) tied to concentration spells so dropping concentration automatically clears the AoE template from the map.
   - Built-in circular token portrait cropper on image upload (`src/lib/image-upload.ts`).

---

## Explicit Non-Goals
- **No mandatory cloud accounts or paywalled sync** — Local IndexedDB + file/GitHub/WebRTC workflows remain first-class.
- **No bloat to the core Player Sheet bundle** — Keep heavy DM tools, importers, and PDF/replay code lazy-loaded in separate Vite chunks.
- **No breaking legacy saves** — Every Dexie schema or `CampaignRecord` addition stays additive with clean migration/fallback defaults (like `restockTo ?? 3`).

---

## Horizon 5: Sync Robustness, Release Hygiene & Polish (v2.8x)
Goal: Finish the hardening started in v2.73-v2.74 and make releases cheaper to cut and safer to trust.

| Item | Touchpoints | Effort | Exit Criteria |
|---|---|---|---|
| **5.1 Delta Sync for Gold & Other Shared State** | `party_stash_sync` (`partyLootGp`), `src/engine/party-stash.ts`, `live-protocol.ts` | M | Party gold is sent as `+/-` deltas like stash items, so two simultaneous edits both survive; unit tests mirror the stash-ops tests. |
| **5.2 Host-Authoritative Stash Option** | `live-table.ts`, `campaign.ts` | M | Optional DM setting: players send stash *requests*, host applies and rebroadcasts (fixes ordering and lets the DM veto); off by default to keep current behavior. |
| **5.3 Isolated Second-Store Test Harness** | `src/state/__tests__/storeHarness.ts`, `pack-e2e/live-table.test.ts` | S | A `secondStore()` with its own fake IndexedDB, so live-table tests no longer need `db.packs.clear()` workarounds and can assert real player state. |
| **5.4 Two-Client Live Table E2E** | `tools/e2e/specs/` | M | A Playwright spec with two browser contexts: pack sync to the player, simultaneous stash edits, gazette shows only player-visible events. |
| **5.5 "New Version Available" Update Prompt** | `public/sw.js`, `src/components/app/AppBanners.tsx` | S | Since the service worker no longer calls `clients.claim()`, show a non-blocking banner when a new worker is waiting, with a Reload button; tested with a fake registration. |
| **5.6 Public-Audit Allowlist** | `public-audit` skill config, `README.md`, `docs/*` | S | Known-safe hits (item ids like `srd14-wpn-rapier`, repo-name mentions in docs) are allowlisted or reworded so the pre-merge audit passes clean instead of needing manual review. |
| **5.7 Release Script** | `package.json`, `scripts/` | S | One command runs version bump, full tests, build and prints the `dev` -> `main` PR command, replacing the manual steps used for v2.73-v2.74. |
| **5.8 Accessibility Pass** | Modals, Battlemap toolbar, Command Palette | M | Keyboard-only run-through of the DM Hub and Live Table; focus traps, labels and contrast issues logged in `docs/UI_AUDIT.md` and fixed. |
| **5.9 Reaction & Mastery Table Aids** | `combat-targeting.ts`, `weapon-mastery.ts`, `SelectedTokenBar.tsx` | S | Seat notices for every reaction type, and a one-click "Apply mastery" prompt when a mastery weapon hits, using the existing 8 mastery tooltips. |

---

## Explicit Non-Goals
- **No mandatory cloud accounts or paywalled sync** — Local IndexedDB + file/GitHub/WebRTC workflows remain first-class.
- **No bloat to the core Player Sheet bundle** — Keep heavy DM tools, importers, and PDF/replay code lazy-loaded in separate Vite chunks.
- **No breaking legacy saves** — Every Dexie schema or `CampaignRecord` addition stays additive with clean migration/fallback defaults (like `restockTo ?? 3`).
- **No silent protocol breaks** — New live-table message fields are optional so older clients keep working (as with stash `ops`).

---

## Current Status & Recommended Next Steps
- **Shipped and live (`v2.74.0`, `main` @ `c3f80b5`):**
  - Horizons `1.4`, `2.1` to `2.4`, `3.1` to `3.4`, and the Horizon 4.1 New-DM pieces (Quick-Start card, Starter Session wizard, tips and glossary, `>Spawn:` quick actions, Binder scene links).
  - v2.73 hardening: service worker cache and install fixes, atomic pack install/uninstall, replay and gazette visibility filtering, live-protocol bounds, 3D AoE and weapon-mastery fixes, campaign timeline fixes, image-upload validation.
  - v2.74: party stash syncs as deltas (`party-stash.ts`), so simultaneous edits are kept.
- **Shipped in `v2.84.0` (Horizon 5):**
  - **5.1** Gold delta sync (`goldDelta` on `party_stash_sync`, plus `addPartyLoot` broadcast).
  - **5.2** Host-authoritative party stash core/protocol (`hostAuthoritativeStash`, `party_stash_request`) **and** host-only toggle in `LiveTableModal` (off by default).
  - **5.3** Shared `setupSecondStore()` helper in `storeHarness.ts` (note: hooks still share one `fake-indexeddb` instance; `clearSharedPacks` isolates pack state).
  - **5.4** Two-context host-authoritative stash toggle check added to `tools/e2e/specs/live-table.spec.ts`.
  - **5.5** `UpdateBanner` + `watchForServiceWorkerUpdate` in `main.tsx`.
  - **5.6** Scrubbed 5 private-repo mentions from docs + added `.gitleaks.toml` allowlist (`public-audit` passes `high=0, warn=0`).
  - **5.7** `bun run release:check` pre-release gate script (`scripts/release-check.ts`).
  - **5.8** `DmHubModal` WAI-ARIA `tablist`/`tabpanel` linkage + roving arrow/Home/End keyboard navigation, and `role="region"` on `CommandPalette` list containers.
  - **5.9** `ItemHoverCard.tsx` full `weaponMasteryTip` hover tooltip + `formatMasteryApplyPrompt` pure helper in `weapon-mastery.ts`.
- **Completed on `dev` (ready to ship as `v2.86.0`):**
  - Phase 1–2 cleanup: `EncounterBuilderModal` (`0` AC/HP + 80-row cap notice), `ItemInspectorPanel` (per-activity `upcastLevels`, trimmed `customName` on blur, hide Remove from Sheet for party stash), `AppBanners` (`0` initiative, explicit `save`/`check` roll requests), `action-list` (`pinnedIds` parse guard + upcast slot fallback), `combat-targeting` (prefer `rawChar.id` / `activeTurnNode` match), `InventoryHub` (block drag-reorder while sorted, inspect-first party grid click, `aria-label`/`aria-pressed` polish), `ModularCanvas` (zoom-aware keyboard resize + `onDragLeave` flicker guard).
  - Wild Shape attacks use only the beast stat block + `exhaustion2024Penalty` (`rules-math-actions.ts`).
  - **5.9 follow-up:** One-click **Topple** Weapon Mastery apply prompt (`pendingMasteryPrompt`, `applyPendingMastery`, `dismissMasteryPrompt`, `AppBanners.tsx`) + `mastery-prompt-store.test.ts` (confirmed `Push`/`Sap`/`Slow`/`Vex`/`Cleave`/`Nick`/`Graze` already auto-resolve so only `Topple` prompts).
  - **5.3 follow-up:** `DndForgeDatabase(name)` constructor + `createIsolatedDatabase()` helper with auto-cleanup in `storeHarness.ts` (simultaneous hooks still share the singleton `db`; `clearSharedPacks: true` isolates pack state).
  - **4.2 shipped:** `vite.config.ts` emits `dist/precache-manifest.json` and `public/sw.js` fetches and precaches it on install (`bump-version.ts` stamps `CACHE_NAME = 'dnd-forge-vX.YY'`).
- **Shipped in `v2.88.0` (Phases 2–4 & Horizons 4.3/4.4 + local E2E):**
  - Bug sweeps: StrictMode nested state updaters, stale refs, player-role guards (`Alt+M`, `quickActions.ts`), Encounter Builder party-picker reset, Modular Focus View blank-canvas/Escape leak & `pinned-actions` JSON guard, `db.ts` backup hotkey merge precedence, unhandled storage rejections (`live-table.ts`, `live-session.ts`, `replay.ts`), and `BattlemapModal.tsx` `onLostPointerCapture` cleanup.
  - **Phase 2 (Combat Engine & 2024 Rules):** `filterAttackTargets` + `computePerTargetAttackModifiers` (`combat-resolution.ts`), spell-specific `filterEffectiveHitReactions` (`Shield` filtering in `reactions.ts`), and 2024 standard actions (`Influence`, `Magic`, `Search`, `Study`, `Utilize`) + `Heroic Inspiration Ready` badge.
  - **Phase 3 (Battlemap & Visual Table — Horizon 4.4):** collision-free `computeSpawnFormation` (`cluster`, `line`, `ambush`, `flank` in `spawn-formations.ts`) and built-in circular token cropper (`TokenCropperModal.tsx` + `image-upload.ts`).
  - **Phase 4 (Opt-In Local AI Co-DM — Horizon 4.3):** `src/engine/local-ai-codm.ts` (off by default, localhost/private-LAN-only URL guardrail, Binder `@Entity`-grounded prompt builder, invalid-JSON guard, `AbortSignal`) wired into `ImprovTab.tsx` and `BinderTab.tsx`.
  - **Local E2E (`1.1`):** Fixed `[content] pack update` wait race in `tools/e2e/specs/content.spec.ts` (`173/174` on full run, then `14/14` on `content.spec.ts`).
  - **5.3 shipped:** Per-hook isolated `DndForgeDatabase` injection across `src/storage/db.ts` and all 17 store slices (`useSheetStore(..., { db })`, `setupIsolatedStore()`), verified by `isolated-db-store.test.ts` (zero leaked singleton `db` calls).
- **Remaining external-hardware checks:** real D&D Beyond PDF import (`1.2`), and two-device WebRTC smoke test (`1.3`).
- **Next build targets:**
  1. Complete real-world DDB PDF (`1.2`) and 2-device WebRTC (`1.3`) checks.
