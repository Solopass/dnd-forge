# Sidereroll table CLI

A small Bun program that joins a Sidereroll **Live Table** as a player seat. The seat is either an **AI player** (a local model plays its own character) or a **manual** seat (a person, Claude or a script plays through JSON lines on stdin/stdout). The DM sees it like any remote player, marked with a robot, and chooses per AI seat whether it acts on its own, needs approval or is paused (see "AI players" in `docs/USER_GUIDE.md`).

Everything about the app itself stays in the repo root. This folder has its own `package.json` (the only dependency is `node-datachannel`), its own `bun test`, and it is not part of the root Vitest or CI run. It imports engine code from `../../src` by relative path.

## Run

From the repo root (not from this folder):

```
bun install --cwd tools/table-cli                                  # once
bun run table join "<invite link or DFO2 code>" --character tools/table-cli/examples/characters/brenna-fighter.json
bun run table seats tools/table-cli/examples/two-goblin-hunters.json
bun run table playtest --scenario skirmish --seats 2 --base http://127.0.0.1:5198/   # Auto-DM runs, see "Playtest"
bun run table review tools/table-cli/runs/<run>                                      # report.md from a recorded run
```

The DM makes an invite in **Live Table** (host, "Invite a player"). The command prints a **reply code** and a `#reply=` link; paste either into the DM's Live Table dialog. Options:

| Option | Meaning |
|---|---|
| `--character X` | A Sidereroll character JSON file, or a `DFC1:` share code (required for `join`). |
| `--name N` | The name shown in the DM's list (default: the character's name). |
| `--ai MODEL` | Model for this seat (default `sol-fast`; for example `sol-smart`). |
| `--manual` | No AI: JSON lines on stdin/stdout (below). |
| `--base URL` | The page the `#reply=` link points to. Default `https://solopass.github.io/dnd-forge/`; for a local dev server use `http://127.0.0.1:5198/`. |
| `--llm-url URL` | Model server, OpenAI style. Default `http://127.0.0.1:11440/v1` (the llama.cpp router). |
| `--fake-llm` | No model: a built-in player that walks at the nearest foe and uses its first attack. For testing the table without a GPU. |
| `--no-stun` | Do not use the public STUN servers (same-computer tables). |
| `--run NAME` | Trace folder `tools/table-cli/runs/NAME` (default: a timestamp). See "Run traces and review". |
| `--think` | Let the model think out loud before answering. Off by default: `sol-fast` (a thinking model) needs about 1400 tokens and 15 s for a choice that takes 80 tokens and 2 s without it, and a long think can run into the token limit and the 30 s timeout. The request carries `chat_template_kwargs.enable_thinking=false`; servers that do not know it ignore it. |

`table seats <table.json>` runs several seats in one process:

```json
{ "base": "http://127.0.0.1:5198/", "llm": { "url": "http://127.0.0.1:11440/v1" },
  "seats": [ { "name": "Brenna (AI)", "join": "<invite code or link>", "character": "characters/brenna-fighter.json", "model": "sol-fast" } ] }
```

`character` paths are relative to the table file. The example file has placeholders for the invites and refuses to start until you replace them. The two example characters are synthetic level 3 SRD characters (a fighter and a wizard).

The process runs until you press Ctrl+C, the DM removes the seat, or the DM's connection is lost for good. It gives up if no connection is made within 15 minutes (invites last 10).

## Playtest

`playtest` is the seat side of an **Auto-DM** run (`#autodm=<scenario>` in the app, a test tool: see "AI playtesting" in `docs/USER_GUIDE.md`). A driver (a person, or Claude in the browser pane) does this:

1. Start the app (`bun run dev`, 127.0.0.1:5198) and run `bun run table playtest --scenario skirmish --seats 2 --base http://127.0.0.1:5198/ [--run NAME] [--fake-llm] [--inject-errors]`. It checks the scenario id, picks the example characters (Brenna the fighter, then Pip the wizard: `--seats` is 1 or 2) and prints the address to open, `<base>#autodm=<scenario>`.
2. Open that address. The Auto-DM banner shows one invite per seat (the inputs `[data-autodm-invite="N"]`).
3. Give the invites to the command on **stdin, all at once**: one per line, or the whole copied banner text. Every `DFO1:` / `DFO2:` code found is used, in order: seat N gets invite N, repeats are ignored. Or put them in a file and pass `--invites-file <path>` (no stdin). It stops reading as soon as it has `--seats` codes followed by a line break (or at end of input).
4. It prints one line per seat, `REPLY N: DFA2:...` (and `REPLY_LINK N: <base>#reply=...`). Paste reply N into `[data-autodm-reply="N"]` and press `[data-autodm-reply-submit="N"]`.
5. The seats play (the Auto-DM sets each seat's Auto / Approve mode) until the Auto-DM ends the session (a `session_marker` end) or every link is lost; then the command waits a moment, writes `tools/table-cli/runs/<run>/report.md` (the `review` below) and prints it. `--dm <file>` merges an Auto-DM JSON report into it if the file exists at that time; or run `review --dm <file>` afterwards with the report downloaded from the banner (banner `[data-autodm-report]`).

| Option | Meaning |
|---|---|
| `--scenario ID` | `skirmish`, `spells-and-saves`, `dark-dungeon`, `table-tools` or `last-stand` (required). |
| `--seats N` | 1 or 2 (default 2). |
| `--model M` | Model for every seat (default `sol-fast`). |
| `--run NAME` | Trace folder name (default: a timestamp). |
| `--base URL` | The app address (default the GitHub Pages site; local: `http://127.0.0.1:5198/`). |
| `--fake-llm` | The built-in heuristic player instead of a model. |
| `--inject-errors` | Each seat's first model answer is replaced by a bad action: an attack on a foe out of reach (no move) so the rules check says `out_of_range`, or on an unknown id (`unknown_target`) when every foe is in reach. The trace then shows the rejection, the retry with the reason, and a valid action. Works with `--fake-llm` and a real model. |
| `--invites-file F` | Read the invites from a file instead of stdin. |
| `--dm F` | Merge this Auto-DM report JSON into `report.md` if the file exists when the run ends. |
| `--llm-url`, `--think`, `--no-stun` | As for `join`. |

If not every seat connects within 15 minutes it stops (invites last 10 minutes). Ctrl+C also stops it and still writes the report.

## Run traces and review

Every AI seat writes a JSON-lines trace to `tools/table-cli/runs/<run>/<seat>.jsonl` (git-ignored). A `turn` line holds the round and turn key, the compact turn view, each model call (prompt, model, seed, settings, raw reply, time), every rejection (code, message, who: rules, model, host or DM), the retry count, the final action, the messages sent, host notices and roll results. Other lines: `session_start`, `connection`, `roll_request`, `chat_reply`, `log` (public roll/chat lines), `card` (a card the DM dealt to this seat: round, from, deck, card name, text) and `whisper_received` (a whisper to this seat: round, from, text), `error` and `anomaly`. Handshake codes and anything named like a credential are scrubbed; the TURN credential never reaches a trace.

Anomaly lines (`{"type":"anomaly","code":...,"detail":...,"round":...}`): `turn_missed` (no turn for 3 rounds), `token_missing` (the claimed token left the state, or no token showed up within 10 s of the first state with combatants), `move_not_reflected` (a sent move not in the state after 5 s), `hit_no_effect` (soft: a hit left the target's health word unchanged for 2 rounds), `host_notice`, `claim_mismatch`.

```
bun run table review tools/table-cli/runs/<run> [--dm <auto-dm-report.json>]
```

writes `<run>/report.md`: per seat (turns, valid first try, retries, fallbacks by code, timeouts, cut-offs, average and slowest model time, and a "Table messages received" list of dealt cards and whispers), one line per error or anomaly, the 5 worst turns in full, and the Auto-DM report merged when `--dm` is given (a JSON object; the optional fields `scenario`, `seed`, `rounds`, `invariantFailures`, `aiTurns`, `timeouts`, `errors`, `replaySessionId` are printed when present).

## What the AI does

- **Its turn** (the active token is the seat's own token, and the fight has begun: the encounter says `initiativeRolled`; before that no token counts as active): one optional move and one action, chosen by the model, checked by the program. Mode `paused` does nothing, `approve` sends an `ai_proposal` and waits for `ai_decision` (up to 2 minutes, then Dodge; a rejection note goes back to the model for one more try, a second rejection is Dodge), `auto` acts at once.
- **The model call** follows the workstation rules: the chat API, the model per seat, a fixed seed per seat and round, the model's own sampling defaults (no temperature forced), a JSON schema as `response_format`, `finish_reason` / `done_reason` = `length` treated as "ran out", a 30 s timeout, one retry with a shorter prompt, then Dodge. The prompt is about 2 KB: own HP, AC, conditions and speed; its actions with ids, to-hit or DC, damage and range; the creatures it can see with distance and a health word (players never get monster HP); the round; the last 8 public log lines; a one-line personality from the sheet's Description.
- **The check** (`src/ai-prompt.ts`, `src/movement.ts`): the move is clamped to speed (double with Dash) and walls, closed doors and creatures; an action must be on the sheet (and its slot or charge available); the target must be visible, not an ally, standing and within range from where the token ends up. Anything else becomes Dodge.
- **Doing it:** `token_move`, then `target_attack` / `target_save` exactly as the browser sends them (so the DM's table rolls and applies damage), or a `roll` card for self-targeted actions. A spoken line becomes a `chat`.
- **Roll requests** from the DM are rolled at once (a skill, ability check or save), without the model, unless paused.
- **Chat:** a line that names the character gets one short in-character reply, at most one per 30 s (not while paused).
- **Ending the turn:** after its play (and a short wait for the host to refuse it) the seat sends `turn_done` for its token. The host accepts it only from the seat whose token is the active combatant and shows "<name> ended their turn"; it does not advance the turn by itself (the Auto-DM does, a human DM passes it on).
- **Host notices:** the host answers a dropped move, action or claim with a `seat_notice` (`move_refused`, `action_refused`, `claim_refused`, `claim_ok`). A refused move or action goes back to the model once with the reason (the trace marks it `host`); every notice is a `notice` line in the trace and the anomaly monitor reports it as `host_notice`.
- **Death saves:** a seat at 0 HP on its turn makes no model call: it rolls a death save (10 or more succeeds, 1 counts as two failures, 20 brings it back to 1 HP), sends it as a roll card, then ends the turn. Stable or dead characters just end the turn. The seat is the only roller: the Auto-DM does not roll for a PC whose seat is connected, it waits for `turn_done` and copies the result from the seat's card into its own tally (the run's `aiTurns` then has a `death_save` outcome with the roll for that turn).

### Error codes

One list for the program's own check, manual mode and the trace. The text carries the real numbers; the model gets the message, a hint and the valid options in the next prompt.

| Code | Meaning |
|---|---|
| `unknown_activity` | The action id is not on the sheet. |
| `needs_target` | The action needs a `targetId` and none was given. |
| `unknown_target` | No creature with that id that can be targeted. |
| `hidden_target` | The creature is hidden or not one the seat can see. |
| `self_target` | The action cannot target the caster. |
| `ally_target` | The target is an ally. |
| `target_down` | The target is already down. |
| `not_visible` | The target is not visible from where the token would stand. |
| `out_of_range` | The target is farther than the action reaches from where the token ends up (message: "Goblin 1 is 30 ft away; Longsword reaches 5 ft."). |
| `outside_area` | An area action names a creature outside the area (message: "Wolf 9 is 35 ft from you; Burning Hands covers a 15 ft cone from you."; the hint lists who is inside). Only the extra ids in `targetIds` are checked this way: a main target that is too far is `out_of_range`. |
| `no_slot` | The action's spell slot or charge is used up. |
| `bad_json` | The reply was not the expected JSON. |
| `cut_off` | The reply ran out of tokens (`length`). |
| `timeout` | The model did not answer in 30 s, or the DM did not answer a proposal in 2 minutes. |
| `model_error` | The model server failed, or the DM rejected the plan twice. |
| `not_your_turn` | Manual mode: the token is not the active combatant. |

A rejected answer gets one retry with the reason; a second failure becomes Dodge, and the trace keeps the first reason (`fallbackCode`).

**Reach column.** For a character with a melee attack (an attack whose reach is 10 ft or less) the prompt's creature list ends each foe line with how that attack gets there: `in reach`, `move to 7,5 (25 ft)` (the cheapest free cell within reach that the speed and walls allow; ties go to the cell closest to the foe, then the straightest walk), `only with Dash: move to 11,5 (45 ft)` or `too far this turn`. Allies and casters with no melee attack get no column.

**Area actions.** Under the creature list the prompt has one line per area activity saying which visible, standing foes it would catch if aimed from where the token stands now, with the answer that names them (`- Burning Hands (15 ft cone from you) would catch Wolf 1, Wolf 2: {"targetId":"...","targetIds":[...]}`, plus `also ally X` when an ally is inside; `areaCatch` in `movement.ts`, same distance approximation as the check; a sphere is aimed where it catches most). A `needs_target` rejection on an area action carries the same answer as its hint. A `targetId` that holds several ids (`"a,b,c"`) is read as a list. The prompt marks an area activity (`AREA 15 ft cone from you`) and the decision may add `"targetIds": [...]` next to `targetId` (main target first, at most 10; `targetId` alone still works). Each id gets the normal target checks; the whole list goes to the host in one `target_attack` / `target_save`. The area is read from the activity text (`activityArea` in `movement.ts`, same parser as the battlemap templates) and checked as a **distance, not as its exact shape** (an approximation): for a cone, line or "Self" spell every target must be within the area's size of where the caster ends up; for a sphere or cube cast at a point, within the area's size of the main target (the caster aims at it, and it must be in range). A bare "within 30 feet" is a range, not an area. A one-target activity keeps only its main target (a note in the trace). Manual mode: `{"cmd":"act","activityId":"..","targets":["a","b"]}`.

Not done: bonus actions, reactions, concentration, placing areas with a chosen angle, Extra Attack, opportunity attacks.

## Manual / agent mode

`bun run table join "<invite>" --character <sheet> --manual`. Output lines are JSON: first `{"event":"reply","code":...,"link":...}`, then table events (`connected`, `your_turn`, `roll_request`, `chat`, `decision`, `mode`, `lost`). Send one command per line, as JSON or plain words:

| Command | JSON | Words |
|---|---|---|
| state (character, token, creatures, your actions) | `{"cmd":"state"}` | `state` |
| recent public log | `{"cmd":"log"}` | `log` |
| move your token (refused with the nearest reachable cell if out of reach) | `{"cmd":"move","x":4,"y":5}` | `move 4 5` |
| use an action on a creature | `{"cmd":"act","activityId":"act-srd14-wpn-longsword","target":"goblin-1"}` | `act act-srd14-wpn-longsword goblin-1` |
| roll a check or save | `{"cmd":"check","what":"stealth"}` / `{"cmd":"check","kind":"save","what":"dex"}` | `check stealth` / `check save dex` |
| chat | `{"cmd":"say","text":"..."}` | `say ...` |
| tell the table you are done | `{"cmd":"end"}` | `end` |

Every command answers with `{"event":"result","ok":true|false,...}`.

## Tests

`cd tools/table-cli && bun test`. Covers the prompt (snapshot), the schema and rules check (hidden or unknown target, ally, range, speed, walls, Dash), the model client (seed, schema, `length`, timeout), a host `LiveTableSession` with two CLI seats on the engine's `FakeNetwork` (join, claim, auto turns, approve and wait, rejection to Dodge, timeout to Dodge, paused, roll requests, chat, model failure and retry), the manual commands, and traces, the anomaly monitor and `review`, host notices and `turn_done`, the playtest invite extraction and stdin reading, `--inject-errors` (rejection, retry, valid action) and a whole `playtest` run on the fake network ending on the `session_marker`, and a real node-datachannel loopback that skips itself if the native module cannot load. Playtest needs a running app and cannot be tested end to end without one; the tests stand in a host session for the Auto-DM.

## Notes and results

- **Spike (2026-12):** node-datachannel's `polyfill` runs a real WebRTC data channel under Bun 1.4 on Windows (loopback offer, answer and message). `CompressionStream` is available in Bun, so the short `DFA2:` codes work. The spike script was replaced by the loopback test (`test/loopback.test.ts`); it is in git history.
- Nothing listens on a port. The outbound connections are the WebRTC link (public STUN servers unless `--no-stun`) and the model URL. No secrets or TURN credentials are logged.
- A real model run needs the llama.cpp router (`curl http://127.0.0.1:11440/v1/models`). Services are not started by this tool.
