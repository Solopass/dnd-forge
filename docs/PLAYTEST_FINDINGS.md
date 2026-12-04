# AI playtest findings (round 1, 2026-12-03)

The first round of AI playtests, run on branch `feat/ai-playtest`. Each scenario was run once in the browser pane with the Auto-DM (`#autodm=<scenario>`) and two AI seats on the local model `sol-fast`, with thinking off. The seats were Brenna Ashford (fighter 3) and Pip Quillfeather (wizard 3). The recordings are in `tools/table-cli/runs/` (git-ignored), and each run's `report.md` was made with `bun run table review`.

## Results

| Scenario | End | Rounds | Failed rule checks | Timeouts | Errors | AI turns | First-try valid | Fell back to Dodge |
|---|---|---|---|---|---|---|---|---|
| skirmish (`--inject-errors`) | monsters down | 4 | 0 | 0 | 0 | 8 | 6 of 8 (the 2 misses were the planted bad actions) | 0 |
| dark-dungeon | monsters down | 6 | 0 | 0 | 0 | 12 | 11 of 12 | 0 |
| spells-and-saves | monsters down | 6 | 0 | 0 | 0 | 12 | 11 of 12 | 0 |
| table-tools | monsters down | 3 | 0 | 0 | 0 | 6 | 5 of 6 | 0 |
| last-stand | party down | 7 | 0 | 0 | 0 | 12 + 2 death saves | 12 of 12 | 0 |

Model time per call averaged 5–8 s and never went over 15 s. No reply was cut off or timed out.

What worked as planned:
- **Planted errors:** with `--inject-errors`, the out-of-range and unknown-target errors reached the model with real distances and its valid options. Its retry each time was a valid action, such as moving and throwing a javelin.
- **Hidden ambusher:** in dark-dungeon, the hidden Bandit was never in an AI's view before it was revealed in round 2.
- **Turns:** every turn ended through `turn_done`; none needed the 90 s timeout.
- **Death saves:** a downed Brenna rolled them on her own, with no model call.
- **Replays:** each run saved one.
- **Table tools:** the roll requests were rolled, and named chat got replies.

## Already fixed on this branch
- **A re-shared sheet made a duplicate** (commit c815b75). A sheet shared again over Live Table was saved as a new "Name (Imported)" copy with a new id. The player's token then no longer matched the character, so the AI seat could not claim it, and the Auto-DM added no party. A shared sheet now replaces the earlier copy with the same id; file imports still keep both.

## Findings to fix (proposed order)

1. **(Fixed) Flaky test (blocks CI).** *Fixed:* the cause was the random goblin initiative (a d20 above the PC's 16 keeps the PC at index 1, about 1 run in 5), not parallelism; the test now fixes `Math.random`. The Auto-DM store test had its own load-dependent flake (a simulated seat acted before initiative was rolled); seats now wait for the initiative line. Original finding: `useSheetStore.test.ts` "stepCombatTurn advances the active turn…" sometimes sees `activeTurnIndex` 1 instead of 0. This only happens when `auto-dm-store.test.ts` runs at the same time; alone, and in the full suite on this PC, it passes. *Fix:* find out which startup write lands after `setup()` (probably the encounter hydration) and wait for it, or isolate the Auto-DM store test.
2. **(Fixed) Invites go stale with the wrong message.** *Cause found:* nothing in the session expires an invite before 10 minutes (`INVITE_TTL_MS`), and two libdatachannel peers on this PC link fine from an offer 150 s old, so the age is not a session timeout. The browser's offer holds an mDNS host name (`<uuid>.local`, which the CLI's libdatachannel most likely cannot resolve) plus a STUN `srflx` address, so the CLI depends on the router's temporary port mapping, which is made when the invite is created and goes stale when idle (not confirmed end to end: that needs the real browser and CLI pair). *Fixed:* invites cannot be made to last, so a failed link on an invite older than `INVITE_FRESH_MS` (60 s) now says "This invite is too old, make a new one" (`describeLiveFailure`, `inviteProblem`); the Auto-DM banner has a **New invites** button (fresh invites for unlinked seats only, `renewAutoDmInvites`), shows each seat's link error and an "old invite" badge, and a seat whose reply was accepted but whose link failed goes back to unlinked. Original finding: A WebRTC invite answered about 2 minutes after it was made fails with "The two networks could not reach each other directly…". That blames the network when the real cause is the invite's age. It happened twice (skirmish and spells-and-saves). *Fix:* say "This invite is too old, make a new one" when the reply comes after N seconds. In the Auto-DM banner, add a "New invites" button, or make fresh invites on their own when a link fails.
3. **Area spells hit one creature.** In spells-and-saves Pip cast Burning Hands (a 15 ft cone) at a pack of four wolves, but the AI's decision has only one `targetId`, so only one wolf was affected. *Fix:* let a decision list several targets (`targetIds`) for area activities. The rules check would test that each is inside the area from the caster, and `target_save` already takes a list.
4. **(Fixed) Wasted turn before initiative.** *Fixed:* the encounter now carries `initiativeRolled` (set by Roll initiative and by stepping a turn, cleared by Reset encounter, kept by `cleanReceivedEncounter`); a seat treats no token as active until it is true (an older host is read from round above 1 or a "Turn started" log line). Original finding: In table-tools Pip started "thinking" as soon as she connected: before initiative was rolled, the first token in the list looked like the active one. The turn then moved on (`outcome: gone`, one wasted model call). *Fix:* the CLI should not treat a token as active until the encounter has rolled initiative (for example `round ≥ 1` and an initiative value set). The Auto-DM could also roll initiative before sending the first full state.
5. **"token missing" false alarm.** Every seat in every run logs `token_missing` the moment it connects, before the Auto-DM has added the party. *Fix:* wait for the first state that contains combatants (or about 10 s) before running that check.
6. **Received cards and whispers are not recorded.** The DM's log shows the dealt card (Ace of Clubs to Brenna) and the whisper to Pip, but the seat recordings have no line for either, so the review cannot show that the right seat, and only that seat, received them. *Fix:* record `card_dealt` and `whisper` in the seat recording, and add them to the review report.
7. **(Fixed) A round-1 Fire Bolt shows no result line on the seats.** *Fixed:* the host logged a MISS (and a passed save) with tone `info`, and `appendLog` only sent public roll lines with tone `roll`/`crit`, so a miss never left the DM's screen. It now sends every public `kind: 'roll'` line; an attack on a target that left the encounter now logs a line; new Auto-DM invariant `attack_has_card` (every accepted `target_attack` makes a roll card, and a public one unless a hidden combatant is involved). Original finding: In table-tools Pip sent `target_attack` (Fire Bolt on Giant Rat 1) in round 1. The DM's console shows a "Pip Quillfeather: Fire Bolt" card, but neither seat's log got a HIT/MISS line for it, while other attacks did get one. It may be a miss that is only sent as a card, or an attack that was dropped. *Fix:* check what the host sends for a missed `target_attack`. If nothing reaches the players, send the result line too, and add an Auto-DM check that every accepted `target_attack` produces a roll card.
8. **(Fixed) The last-stand end condition stops too early.** *Fixed:* `sideDown` takes the death saves, so a PC at 0 hp who is not yet dead or stable is still in play (`isOutOfPlay`), and `recordAiTurn` keeps one outcome per PC turn (a downed PC's late `turn_done` is no longer recorded next to `skipped_down`). Original finding: The run ends "party down" when both PCs are at 0 HP, even though Brenna was still rolling death saves (2 successes). The turn list also records her final turns twice (`turn_done` and `skipped_down`). *Fix:* treat an unconscious but stable PC as still in play, and end only when every PC is dead or stable with no living enemy around. Record one outcome per turn.
9. **Melee without moving first.** The AI sometimes swings a longsword at a target 10 ft away instead of moving first, which happened twice in dark-dungeon and spells-and-saves. The retry always fixed it. *Fix (prompt):* in the turn view, show "reach after moving" for each foe (whether it is reachable this turn with a move), so the model sees "move then attack" directly.

## Not covered yet
- AI turns in approve mode beyond the one rejection the Auto-DM makes on purpose: only skirmish's Pip seat was on approve.
- Concentration: neither example character has a concentration spell prepared.
- A browser player and AI seats at the same table. The End turn button is still not clicked by hand.
- Longer runs, or more than 2 seats (only two example characters exist).
