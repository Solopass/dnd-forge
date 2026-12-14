# Combat simulator

Developer tool. Plays whole fights without a browser or an AI, through the app's real store (`useSheetStore`), and writes logs. Nothing in the app points to it.

```
bun run sim --list
bun run sim --scenario <id|all> [--fights N] [--seed S] [--max-rounds N] [--out DIR] [--keep-all]
bun run sim --scenario <id> --replay <seed>
bun run sim --party fighter,wizard --level 5 --monsters "Ogre,Goblin x3" [--fights N]
```

Defaults: 10 fights, seed 1. Fight `i` uses seed `S + i`. Bad input exits 2; any broken rule or error exits 1.

The same seed gives the same fight and the same log: `Math.random` and `Date.now` are replaced in the simulator process only, and each fight starts from an empty in-memory database. Nothing touches real user data or the network.

## Logs

In `tools/combat-sim/runs/<time>/` (git-ignored), or `--out`:

- `fight-<scenario>-<seed>.log` (play by play) and `.jsonl` (one event per line). Kept for failed fights and the first 2 per scenario; `--keep-all` keeps every one.
- `summary.md`: the table, damage per character, broken rules and errors, each with a seed and the command that replays it.

## Broken rules

A failed check is a broken rule and the run exits 1.

After every action (`src/checks.ts`): HP stays between 0 and max, sheet and token agree, the damage applied matches the roll card after monster defences, nobody untargeted loses HP, healing never lowers HP, slots and uses are spent exactly once, conditions change the roll mode, a character saves with the bonus on their sheet, an automatic hit leaves no effect, concentration ends at 0 HP and a hit asks for its check, turn order and round count are right, the downed do not act, one concentration at a time, and every attack makes a card. A failed check may also be a simulator mistake: read the fight log before calling it an app bug.

Every roll is logged with its d20, modifiers and damage dice (`dice` events). The simulator records them by wrapping `dice.ts` in its own build; the app is unchanged.

## Who plays

- Monsters: the Auto-DM's `decideMonsterTurn` and death saves (`src/engine/auto-dm.ts`). Monsters with a save ability use it when it recharges.
- Heroes: `src/policy.ts`, seeded: heal a dying ally, else the best attack, save spell or automatic hit by expected damage, else walk closer, else Dodge. Extra Attack is used, and a barbarian switches Rage on.
- Party: synthetic SRD characters (`src/party.ts`).

Scenarios are in `src/scenarios.ts`: the five Auto-DM ones (beats that need a live seat are logged as skipped) plus simulator-only ones. No built-in Imp deals two types with every hit (its poison needs a save), so `resistances` fights a "Mixed Imp" (the hand-made Imp under its own name, its poison folded into the hit, added only inside the simulator). `hit-saves` fights the real spiders and imps, whose poison is rolled after a save. Checked too: a condition's automatic save failure (`save_auto_fail`), Rage on the token (`rage_on_token`, `rage_at_0_hp`). Wild Shape is covered by unit tests only, not by a scenario.

## Not covered

Opportunity attacks, multiattack, reactions, class buttons other than Rage, Warlock pact slots, Ready and Dodge, Live Table and anything the browser draws. Save areas are taken as 30 ft. A win rate says how this simple policy does, not how hard the fight is for players.

The test is `src/state/__tests__/combat-sim.test.ts`.
