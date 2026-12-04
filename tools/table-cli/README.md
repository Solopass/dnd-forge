# Sidereroll table CLI

A small Bun program that joins a Sidereroll **Live Table** as a player seat. The seat is either an **AI player** (a local model plays its own character) or a **manual** seat (a person, Claude or a script plays through JSON lines on stdin/stdout). The DM sees it like any remote player, marked with a robot, and chooses per AI seat whether it acts on its own, needs approval or is paused (see "AI players" in `docs/USER_GUIDE.md`).

Everything about the app itself stays in the repo root. This folder has its own `package.json` (the only dependency is `node-datachannel`), its own `bun test`, and it is not part of the root Vitest or CI run. It imports engine code from `../../src` by relative path.

## Run

From the repo root (not from this folder):

```
bun install --cwd tools/table-cli                                  # once
bun run table join "<invite link or DFO2 code>" --character tools/table-cli/examples/characters/brenna-fighter.json
bun run table seats tools/table-cli/examples/two-goblin-hunters.json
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

## Run traces and review

Every AI seat writes a JSON-lines trace to `tools/table-cli/runs/<run>/<seat>.jsonl` (git-ignored). A `turn` line holds the round and turn key, the compact turn view, each model call (prompt, model, seed, settings, raw reply, time), every rejection (code, message, who: rules, model, host or DM), the retry count, the final action, the messages sent, host notices and roll results. Other lines: `session_start`, `connection`, `roll_request`, `chat_reply`, `log` (public roll/chat lines), `error` and `anomaly`. Handshake codes and anything named like a credential are scrubbed; the TURN credential never reaches a trace.

Anomaly lines (`{"type":"anomaly","code":...,"detail":...,"round":...}`): `turn_missed` (no turn for 3 rounds), `token_missing`, `move_not_reflected` (a sent move not in the state after 5 s), `hit_no_effect` (soft: a hit left the target's health word unchanged for 2 rounds), `host_notice`, `claim_mismatch`.

```
bun run table review tools/table-cli/runs/<run> [--dm <auto-dm-report.json>]
```

writes `<run>/report.md`: per seat (turns, valid first try, retries, fallbacks by code, timeouts, cut-offs, average and slowest model time), one line per error or anomaly, the 5 worst turns in full, and the Auto-DM report merged when `--dm` is given (a JSON object; the optional fields `scenario`, `seed`, `rounds`, `invariantFailures`, `aiTurns`, `timeouts`, `errors`, `replaySessionId` are printed when present).

## What the AI does

- **Its turn** (the active token is the seat's own token): one optional move and one action, chosen by the model, checked by the program. Mode `paused` does nothing, `approve` sends an `ai_proposal` and waits for `ai_decision` (up to 2 minutes, then Dodge; a rejection note goes back to the model for one more try, a second rejection is Dodge), `auto` acts at once.
- **The model call** follows the workstation rules: the chat API, the model per seat, a fixed seed per seat and round, the model's own sampling defaults (no temperature forced), a JSON schema as `response_format`, `finish_reason` / `done_reason` = `length` treated as "ran out", a 30 s timeout, one retry with a shorter prompt, then Dodge. The prompt is about 2 KB: own HP, AC, conditions and speed; its actions with ids, to-hit or DC, damage and range; the creatures it can see with distance and a health word (players never get monster HP); the round; the last 8 public log lines; a one-line personality from the sheet's Description.
- **The check** (`src/ai-prompt.ts`, `src/movement.ts`): the move is clamped to speed (double with Dash) and walls, closed doors and creatures; an action must be on the sheet (and its slot or charge available); the target must be visible, not an ally, standing and within range from where the token ends up. Anything else becomes Dodge.
- **Doing it:** `token_move`, then `target_attack` / `target_save` exactly as the browser sends them (so the DM's table rolls and applies damage), or a `roll` card for self-targeted actions. A spoken line becomes a `chat`.
- **Roll requests** from the DM are rolled at once (a skill, ability check or save), without the model, unless paused.
- **Chat:** a line that names the character gets one short in-character reply, at most one per 30 s (not while paused).
- The DM has to pass the turn on: the protocol has no end-turn message.

Not done: bonus actions, reactions, concentration, placing areas, Extra Attack, opportunity attacks.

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

`cd tools/table-cli && bun test`. Covers the prompt (snapshot), the schema and rules check (hidden or unknown target, ally, range, speed, walls, Dash), the model client (seed, schema, `length`, timeout), a host `LiveTableSession` with two CLI seats on the engine's `FakeNetwork` (join, claim, auto turns, approve and wait, rejection to Dodge, timeout to Dodge, paused, roll requests, chat, model failure and retry), the manual commands, and a real node-datachannel loopback that skips itself if the native module cannot load.

## Notes and results

- **Spike (2026-12):** node-datachannel's `polyfill` runs a real WebRTC data channel under Bun 1.4 on Windows (loopback offer, answer and message). `CompressionStream` is available in Bun, so the short `DFA2:` codes work. The spike script was replaced by the loopback test (`test/loopback.test.ts`); it is in git history.
- Nothing listens on a port. The outbound connections are the WebRTC link (public STUN servers unless `--no-stun`) and the model URL. No secrets or TURN credentials are logged.
- A real model run needs the llama.cpp router (`curl http://127.0.0.1:11440/v1/models`). Services are not started by this tool.
