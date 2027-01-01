# D&D Forge — Product & Engineering Roadmap

**Baseline:** `v2.61.0` (`dev` @ `1306e22`, `321` Vitest files / `2,458` tests passing, `typecheck` + `content:validate` + `vite build` green)  
**Last updated:** 2027-01-01

## Guiding Principles & Guardrails
1. **Local-first, zero-required-server** — Everything must work offline in IndexedDB (Dexie) with optional opt-in networking (WebRTC, GitHub pack sync, optional relay).
2. **Strict quality budgets** — Keep `INLINE_STYLE_BUDGET = 83` (`inline-style-budget.test.ts`), `bun run typecheck` in `bun run test`, and `bun run content:validate` green on every PR.
3. **Table-speed UX** — Prioritize fewer clicks during live play over form-heavy prep workflows; keep Player View strictly redacted from DM secrets (`live-redact.ts`).
4. **Incremental testability** — Every milestone ships with unit tests and, where UI-facing, a Playwright E2E spec in `tools/e2e/specs/`.

---

## Horizon 1: Close & Ship v2.62 (Immediate)
Goal: Cut a clean release from `dev` (`1306e22`) and close the last two external-hardware audit items from `docs/UI_AUDIT.md` and `docs/PLAYTEST_FINDINGS.md`.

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

## Current Status & Recommended Next Steps
- **Shipped on `dev` (`75a01a3`):** Horizons `1.4`, `2.1` (except Binder ↔ Battlemap scene link), `2.2`, `2.3` (except `>Spawn: <monster>`), `2.4`, `3.1`, `3.2`, `3.3` (already present & tested), `3.4`, and the initial **New-DM Quick-Start** card in `DmScreenTab.tsx`. Note: `public/manifest.webmanifest`, `public/icon.svg`, and `public/sw.js` already exist and only need offline precache verification.
- **Remaining external-hardware checks:** local `bun run e2e` (`1.1`), real D&D Beyond PDF import (`1.2`), and two-device WebRTC smoke test (`1.3`).
- **Next build targets:**
  1. **Starter Session Wizard & New-DM Helper Tips** (Horizon 4.1: one-click starter pack + toggleable tips & jargon glossary).
  2. **Command Palette `>Spawn: <monster>`** (Horizon 2.3 completion) & **Binder ↔ Battlemap scene link** (Horizon 2.1 completion).
  3. **PWA precache verification** (Horizon 4.2) and follow-up PR `dev` → `main` for `v2.62.0`.
