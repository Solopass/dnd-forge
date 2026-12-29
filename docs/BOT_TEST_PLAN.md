# Sidereroll test plan for a browser bot (updated 2026-12-29, for v2.57)

Paste this whole file to the tester bot. It is written so the bot follows scripts with expected results instead of wandering, and so every finding comes back in the same shape.

## Ground rules for the bot

- Test the live site: <https://solopass.github.io/dnd-forge/>. Before starting, read the version text in the app and put it at the top of the report. If it is not v2.57 or later, stop and say so.
- Start each mission from a clean state: clear the site's data (IndexedDB and localStorage) and reload, unless the mission says to keep the data.
- Keep the browser console open. Any red error is a finding, even when the screen looks fine.
- Do every step as written. Do not skip a step because an earlier one failed; note the failure and go on.
- A finding only counts if it happens again after clearing the data and repeating the steps. Try three times and report "3/3", "2/3" or "1/3". Mark 1/3 as "seen once".
- Do not report these, they are by design:
  - A session recording starts by itself on the first encounter change (the console says so).
  - Bless and other toggles are off again after a reload.
  - Two 404 lines in the network log for Free5e pack files.
  - Two tabs of the same browser share saved data, so a change in the player tab can show up in the DM tab's saved characters.
  - Artificer has no class spell list unless "All classes" is ticked.
- Do not test: the backup folder picker, restoring a backup, printing on paper, or a table across two computers. The owner does those.

## How to report

One row per finding, nothing else:

| ID | Mission.step | Layout / ruleset / role | What I did | Expected | What happened | Console error (first line) | Repeats | Severity |
|---|---|---|---|---|---|---|---|---|

Severity: **A** wrong number or lost data, **B** a feature does not work, **C** confusing or ugly but works, **D** idea.

After the table, three short lists: steps that passed with nothing to report (by mission number only), steps the bot could not do and why, and the five things a new player would find most confusing.

## Numbers to check everywhere

Whenever a sheet is on screen, check these by hand from the ability scores and level. A mismatch is severity A.

- Ability modifier = (score - 10) / 2, rounded down.
- Proficiency bonus: +2 at levels 1-4, +3 at 5-8, +4 at 9-12, +5 at 13-16, +6 at 17-20.
- Skill and save = modifier, plus proficiency when proficient (twice for expertise).
- Passive Perception = 10 + Perception bonus.
- Spell save DC = 8 + proficiency + casting modifier. Spell attack = proficiency + casting modifier.
- Weapon attack = proficiency + STR (or DEX for ranged; the better of the two for finesse). Damage adds the same modifier, not proficiency.
- Initiative = DEX modifier plus anything the sheet lists.
- The AC readout equals the sum of the lines in its tooltip.
- Hit points never go above the maximum or below 0. Temporary hit points do not stack: a new amount replaces the old one only when it is higher.

## Mission 1: make characters (25 min)

For each of these, use **+ New**, pick the options, then check the numbers list above plus hit points and spell slots against the SRD class table.

1. Fighter 1, 2014 rules.
2. Wizard 1, 2014 rules.
3. Paladin 1, 2024 rules (expect spell slots at level 1).
4. Ranger 1, 2014 rules (expect no spells yet) and Ranger 1, 2024 rules (expect slots).
5. Warlock 3, either ruleset (expect Pact Magic slots, invocations offered).
6. Rogue 3 (expect expertise picks and Sneak Attack 2d6).
7. Barbarian 1 with no armor (expect AC = 10 + DEX + CON).
8. Monk 1 with no armor, then equip a shield (expect the unarmored bonus to stop).

For each: reload the page. The same character should open again with the same numbers.

## Mission 2: level up (25 min)

1. Take the Wizard from 1 to 5, one level at a time. After each level check: hit points went up, slots match the table, the summary toast lists what was gained, Undo on that toast puts the character back exactly.
2. At a level with choices, press Apply with nothing picked. Expect a warning and a second click to go on, and a "Not picked yet" note afterwards.
3. Take the Barbarian to 3. Use one Rage, then level to the level where Rage uses grow. Expect the new use to be available and the spent one to stay spent.
4. Multiclass a Cleric 3 into Wizard 2. Expect two spell DCs in the header (one per ability) and each spell to use its own class's DC.
5. Level a character to 20. Check proficiency +6 and that nothing overflows or breaks the layout.

## Mission 3: a fight on one screen (30 min)

1. As DM, open the encounter builder, use **Generate an encounter** for a party of four level 3 characters at medium difficulty, and add it.
2. Roll initiative. Expect the order sorted high to low and the turn strip to name whose turn it is.
3. Attack a monster with a weapon. Expect a roll card with the attack total and damage, and the monster's hit points to drop by the damage.
4. Roll until a natural 1 comes up (or use the dice box many times). Expect "fumble" and no damage rolled.
5. Cast a save spell at two monsters. Expect each monster to roll its own save and take full or half damage as the spell says.
6. Cast a concentration spell. Expect a concentration chip naming the spell. Take damage, roll the CON save. On a pass the banner clears and the spell stays; on a fail the spell ends.
7. Turn on Rage, Sneak Attack, or Bless and attack. Expect the extra damage or dice on the card. Sneak Attack should switch off after one use that turn.
8. Toggle a Shield of Faith or Mage Armor pill. Expect AC to change, a note under the AC readout, and the tooltip sum to match.
9. Drop your character to 0. Roll death saves to three successes and, on another run, three failures. Expect a roll card each time and the right end state.
10. Undo five times, redo five times. Expect hit points and conditions to end exactly where they were.
11. Remove a combatant and reset the encounter. Expect an Undo toast each time that really restores it.
12. Short rest: spend a hit die. Expect the heal, the hit die to stay spent after closing the dialog, and a summary. Long rest: expect full hit points, slots back, effect pills switched off, and a summary.

## Mission 4: DM and player in two tabs (30 min)

Open the site in two tabs. Tab 1 is the DM and starts a Live Table with the **Same computer** option. Tab 2 joins as a player and claims a character token.

1. Player moves their own token. Expect the DM to see it. Player tries to move or edit another character's token or a monster. Expect it to be refused.
2. DM hides a monster. Expect it to vanish from the player's list and map. DM reveals it. Expect the player to see a health word only and "AC ?".
3. DM rolls for a monster. Expect the player not to see the hidden roll. Player rolls an attack. Expect the DM to see the full card.
4. Player whispers to the DM, DM whispers back to that player. Open a third tab as a second player: it must not see either whisper.
5. On the player's turn the turn strip says so. Press **End turn**. Expect "ended their turn" on the DM side.
6. DM deals a card to the player. Expect only that player to see it.
7. Close the player tab. Expect the DM's list to show the seat as gone within a few seconds. Reopen and rejoin: expect the same token and current state.
8. Player reloads mid-fight. Expect the encounter to come back in step with the DM.

## Mission 5: battlemap (25 min)

1. Open the battlemap, place tokens, drag one. Expect it to snap to the grid and the move to be undoable.
2. Use the ruler. Expect the distance in feet, and the line to stay until the next click.
3. Drag a box around three tokens and move them together. Expect one undo to put all three back.
4. Place a cone and a line from a caster. Expect them to start at the caster and turn toward where you click. Place a sphere. Expect the tokens inside to be marked.
5. Draw a wall with a door between two tokens. Expect the player view to hide what is behind the wall, and show it when the door is open.
6. Set the map to dark, give a token a torch, give another darkvision. Expect light around the torch, a dim ring past it, and the darkvision token to see in the dark.
7. Close the battlemap and reload. Expect it to open again with everything in place.
8. Zoom far in and far out, and resize the window narrow. Expect the toolbar to stay usable and nothing to jump.

## Mission 6: content in and out (30 min)

1. Homebrew builder: make one monster, one spell with damage, one item with an AC bonus, and one feature with a class button (+1d6 on weapon attacks). Add each to a sheet or encounter and use it. Expect the numbers on the cards to match what was typed.
2. Leave a required field empty or type letters in a number field. Expect a message beside that field, not a silent failure.
3. Export a character as JSON, delete it, import the file. Expect the same character with the same gear, spells, pools and numbers.
4. Import a JSON file that is broken (cut off halfway). Expect a clear message and nothing half-imported.
5. Install the public example pack `Solopass/dnd-forge-pack-template` from the Packs tab. Expect a preview first, then its entries in the compendium tagged with the pack. Use one entry on a sheet. Uninstall. Expect the entries gone from the compendium.
6. Run the Free5e sync. Expect entries marked Free5e and no duplicates of SRD entries shown twice in search.
7. Open the Duplicates, Fixes and Gaps tabs. Propose one fix (change an item's weight), approve it, and check the compendium entry shows the new value.
8. Roll on a built-in roll table and draw from a deck until it is empty. Expect a clear "empty" state and a working reshuffle.

## Mission 7: every layout, theme and size (30 min)

Do this with one mid-level caster that has gear, spells and a pool.

1. Switch between Beyond Classic, Unified Command and Modular Grid. In each: every panel is reachable, nothing is cut off, the same numbers show.
2. In each layout switch Light and Dark. Report any text that is hard to read against its background (name the element). Light theme has had the least checking.
3. Set the window to 375 px wide. Expect no sideways scrolling of the whole page, every button at least finger sized, and dialogs that fit.
4. Keyboard only, no mouse: Tab from the top of the page through the sheet, open the More menu with the arrow keys, open and close three dialogs with Enter and Esc. Expect a visible focus ring everywhere, focus to stay inside an open dialog, and to return to the button that opened it.
5. In Modular Grid: drag a widget to a new place, resize one from each edge, reload. Expect the layout to be kept and resizing never to reorder widgets.
6. Print dialog: open the preview for the character sheet, spell cards, item cards and monster cards. Expect no empty cards, no cut-off text, and long text continuing on a second card.

## Mission 8: try to break it (20 min)

1. Names: 200 characters, emoji, quotes, `<b>bold</b>`. Expect plain text shown as typed and no broken layout.
2. Numbers: 0, -5, 99999 and letters in hit points, temp hit points, ability scores, quantity, damage. Expect sensible limits or a message.
3. Dice box: `1d20+5`, `2d6 + 1d4`, `d20`, `0d6`, `1d0`, `100d100`, `hello`, an empty box. Expect a roll or a refusal, never a frozen page.
4. Click Attack, Use and Level Up buttons twenty times fast. Expect each click to count once and no doubled items or spent uses.
5. Open the same character in two tabs and change hit points in one. Expect the other tab to follow without a reload.
6. Add 60 items and 40 spells to one sheet and 30 monsters to one encounter. Report anything that takes longer than a second to respond.
7. Reload in the middle of a level-up, in the middle of a short rest, and with a dialog open. Expect no half-applied change.

## Mission 9: mounted combat, breath & repeat condition saves (15 min, v2.31–v2.33)

1. Select a token on the battlemap and mount it on another token. Switch between **Controlled** and **Independent**; in Controlled mode, verify **Mount Dash**, **Mount Disengage**, and **Mount Dodge** buttons appear.
2. Knock a ridden mount **Prone** (or drop it to 0 HP). Expect a **Forced dismount (DC 10 DEX save or fall prone)** banner with **Save** and **Dismount** buttons.
3. With a grounded token off water (without underwater breathing), click **Hold Breath**. Expect the `Holding Breath: Nr` badge and **Surface / Gasp** button; click **Surface / Gasp** and confirm the badge clears.
4. Put a token in `water` cells and step turns until choking reaches 0. Expect the suffocation alert banner with a **Drop to 0 HP** button (creatures with water breathing are immune).
5. In **Ruleset Differences & Custom House Rules**, set **Turn-Start/End Condition Saves** to **Prompt for PCs**. Apply a repeating-save effect (e.g., *Hold Person*) to a PC, advance turns, and verify the banner offers **Roll**, **Pass**, **Fail**, and **Dismiss**. Drop concentration or remove the combatant and confirm the stale banner disappears.

## Mission 10: recent additions (20 min, v2.50–v2.56)

1. **Icons & pictures (v2.50):** Open a spell, item, or monster in the Homebrew Builder or inspector and confirm custom icons/images render cleanly and persist after reload.
2. **Unified nav & VTT vitals (v2.51):** Switch to **Unified Command** layout; confirm the nav bar sits at the top and VTT vitals collapse/expand cleanly.
3. **Beyond Classic news ticker (v2.52, v2.56):** Switch to **Beyond Classic** layout; verify the scrolling ticker renders (including **HP** and **Inspiration** feeds), speed control changes scroll pace, and Customize modes toggle feeds on/off.
4. **Themes, AI Designer & preview sandbox (v2.53, v2.56):** Open **Theme Studio**; change a semantic button color or recolor override, confirm the live preview sandbox updates without going stale and persists across reload.
5. **Life Drain & Harm max HP reduction (v2.54):** Run a `Clay Golem` Slam (2014), `Wight` Life Drain, or `Harm` (2014/2024) against a PC. Confirm reduced effective max HP caps healing, `Harm` never drops max HP below 1, and Long Rest restores max HP.
6. **Turn reminders & dice tray (v2.56):** Verify turn reminders appear when a turn starts and the dice tray overlay opens, rolls, and closes cleanly.
7. **VTT secret doors & elevation (v2.56):** Draw a window, door, and secret door on the battlemap; switch to **Player View** and confirm the secret door is masked (never leaks) while elevation updates 3D distances.
8. **Encounter risk strip, Binder backlinks & replay recap (v2.56):** Open Encounter Builder and confirm the risk strip displays cleanly with valid CR/XP (no `NaN`); verify `[[wiki]]` backlinks in Campaign Binder and recap generation inside Replay.

## What only the owner can check (about 15 minutes)

1. **D&D Beyond PDF import:** Export a real D&D Beyond character PDF and run it through the importer.
2. **Backups:** Settings > Backups > choose a folder, run a backup, change a character's name, then restore the backup. The old name should come back. Close and reopen the browser: the app should ask for the folder again with one click, not write silently.
3. **Paper:** print one character sheet and one page of spell cards. Check nothing is cut off at the page edges.
4. **Two laptops:** one starts a Live Table, the other joins by link or code. Move a token, roll an attack, whisper, end a turn. Then close the lid on the player laptop for a minute and open it: it should reconnect by itself.
