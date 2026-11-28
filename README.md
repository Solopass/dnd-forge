# Sidereroll

A local-first D&D 5e character sheet, rules engine, encounter manager, DM toolkit and 2D battlemap that runs in your browser. No account and no server: your data stays in the browser's IndexedDB. Works with the 2014 (SRD 5.1) and 2024 (SRD 5.2) rules.

**Live app:** <https://solopass.github.io/dnd-forge/>

## What it does

- Character sheets with a 3-step creator, level-up wizard, rests, spell slots and pact magic, concentration, inventory with party stash, Wild Shape, and D&D Beyond PDF import.
- Three player layouts (Beyond Classic, Unified Command, Modular Grid with editable blocks) and a DM Studio (campaign binder, world clock, loot and shops, XP, improv generators, world map, soundboard).
- Compendium with search, filters, duplicate folding across sources, and import from JSON, Markdown, 5e.tools, CSV and PDF, always with a preview first.
- Content packs installed from GitHub, with a reviewable "Report / fix" layer for mistakes in imported entries.
- Encounter builder, combat drawer and a battlemap with tokens, fog, vision, templates and scenes.
- Live Table sync between laptops over WebRTC (no server) or between tabs of one browser.

## Quick start

```bash
bun install
bun run dev        # http://127.0.0.1:5198
```

Check your changes with `bun run build` (type-check and bundle) and `bun run test`. Use `bun` for every script.

## Documentation

- [User guide](docs/USER_GUIDE.md): how to use everything in the app.
- [Pack guide](docs/PACK_GUIDE.md): writing, validating and publishing content packs, and the command-line content tools.
- [AGENTS.md](AGENTS.md): architecture, commands, tests and rules for contributors and AI agents.
- Pack starter repo: <https://github.com/Solopass/dnd-forge-pack-template>
- [UI audit history](docs/UI_AUDIT.md)

## Content tools

```bash
bun run content:validate                    # validate the built-in content
bun run content:validate --pack <folder>    # check a pack (add --fix for safe repairs)
bun run content:report --pack <folder>      # quality report
bun run content:convert <file>              # PDF / Markdown / CSV / JSON to entity JSON
bun run content:gui                         # local converter page on 127.0.0.1:4179
```

## Content and licensing

The built-in SRD 5.1 and 5.2 content is used under CC-BY-4.0, as is the Free5e pack. A public pack repository must only contain content you have the right to publish; see the pack guide.
