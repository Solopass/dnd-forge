# Sidereroll user guide

Sidereroll is a local-first D&D 5e character sheet, rules engine, encounter manager, DM toolkit and 2D battlemap that runs in a web browser. This guide describes what the app does at version v2.31.

Contents

1. [Getting started](#1-getting-started)
2. [Screen layout](#2-screen-layout)
3. [Characters](#3-characters)
4. [Compendium and content](#4-compendium-and-content)
5. [Packs](#5-packs)
6. [Combat and encounters](#6-combat-and-encounters)
7. [Campaign and DM tools](#7-campaign-and-dm-tools)
8. [Live Table](#8-live-table)
9. [Settings and themes](#9-settings-and-themes)
10. [Making content](#10-making-content)
11. [Printing](#11-printing)
12. [Troubleshooting and FAQ](#12-troubleshooting-and-faq)

---

## 1. Getting started

**Open the app.** Use the hosted version at <https://solopass.github.io/dnd-forge/>, or run it yourself:

```
bun install
bun run dev
```

then open `http://127.0.0.1:5198` (the dev server listens on 127.0.0.1 only). Use `bun` for every script.

**Where your data lives.** Everything is stored in your browser's IndexedDB (database `dnd-forge-local-db`): characters, the compendium, encounters, campaigns, battlemap scenes, duplicate decisions, content fixes, installed packs, the game log and recorded sessions. Some preferences are in localStorage (layout, theme, source priority, GitHub token, Live Table tab, Live Table player id and optional TURN server; none of these are in backups). There is no account and no server. Because the data is per browser and per site address, the hosted app, `127.0.0.1:5198` and another browser each have their own separate data. Clearing site data deletes it, so keep backups.

**Backups.** Settings (More ▾ > Settings) > *Print & Data Export*:

- **Export Full Backup (.json)** writes every table listed above into one file (`dnd-forge-backup-<time>.json`).
- **Restore Backup (.json)** reads a backup (or any importable file) and merges it into what you already have, after showing the import preview (section 4). It does not wipe your data first.
- **Export Active Character (.json)** writes only the current character.
- **Print / Save as PDF…** opens the Print dialog (section 11).

**First start.** The built-in SRD content is loaded into the compendium. On the first start the app also tries to download the Free5e pack from GitHub (needs internet; it is marked done after one success, and if it fails it simply tries again on the next start, or you can press Sync Free5e in Content & packs).

**Offline and install.** The hosted app registers a service worker (`sw.js`) that caches the app shell so it can start without a connection after the first visit. It can be installed as a PWA from the browser. GitHub features (packs, Free5e sync, repo sync) need a connection. Live Table over WebRTC needs both laptops online to connect (section 8).

---

## 2. Screen layout

### Header

- **Left:** the SIDEREROLL badge with the version. In DM role: the **Active campaign** selector, **Party (n)** (opens the character manager), **+ New** and **Encounter Forge** (opens the Encounter Builder). In Player role: the **Active character** selector, **Roster (n)**, **+ New**, **Level Up**.
- **Center:** the **DM / Player** switch (the DM option is disabled while you are connected to a table as a player), then either **DM Studio / Tactical Battlemap** (DM role) or the layout drop-down **Beyond Classic / Unified Command / Modular Grid** and a **Customize** button (Player role).
- **Right:** **Compendium (Ctrl+K)**, **Live Table** (shows the number of people while connected), Undo and Redo buttons, and **More ▾**.
- **More ▾ menu**, in three groups: *Character* (Print…); *Table* (Session Replay…, Content & packs…, Homebrew Builder, Battlemap for the Player role, Edit Blocks in Modular Grid, same as Customize); *App* (Themes, Rules, Keyboard Shortcuts & Tips, Settings). Esc closes the open dialog wherever focus is, topmost first.
- **First start:** a small welcome asks whether you play a character or run the game, and which layout (Beyond Classic is recommended). Skip keeps the defaults; Settings has **Show the welcome again**.

### DM role and Player role

The role switch is saved in your browser. **DM** shows encounter, monster and campaign controls. **Player** shows the sheet, dice and your own token and hides monster tools. When you connect to a table as a player, the app forces Player role. A DM can preview what players see with the Player View toggle in the combat drawer and the battlemap (Player View: monster HP is replaced by a health label and hidden combatants are not shown).

### The three player layouts

All three layouts share the same panels, so a fix to one panel applies everywhere.

- **Beyond Classic:** a character-sheet layout modelled on D&D Beyond: a vitals column, the actions board with tabs for Actions, Spells, Inventory, Features & Notes, Description and Companions, and the combat column. DM/VTT tools open as dialogs. On narrow screens it switches to tabs (Vitals & Skills, Actions & Spells, Combat & Encounter).

**Customize (Beyond Classic and Unified Command).** The **Customize** button next to the layout drop-down opens an edit bar (not offered in DM Studio or at 1080 px and narrower; in Modular Grid it opens the same bar for the blocks). While it is open you can drag a column edge to resize it (or focus the edge and use the arrow keys; Shift for bigger steps; double-click for the default width), move the sheet blocks (Health, rests & conditions; Abilities; Resources & slots; Skills) up, down or to the other column, hide or show any block, reorder or hide the centre tabs (Classic) or sections (Unified), and set each block Small / Normal / Large. Classic also has the top stats strip Slim / Big / Hidden (with the strip hidden the left card shows the name and AC again, the Abilities block appears, and Build / Stats, Attuned and Combat Rail sit on a thin row); Unified has the left rail Full / Icons. At least one block and one tab always stay visible. **Done** saves, **Cancel** goes back to how it was when you started, **Reset** goes back to that layout's defaults (Cancel still undoes it). Each layout is saved in this browser; hidden blocks stay hidden on narrow screens.

**Layout presets.** A preset is one layout (Beyond Classic, Unified Command or Modular Grid) plus the sheet size; it never holds your theme, house rules or characters. Open **Manage presets…** at the bottom of the layout drop-down (or **Presets…** in the Customize bar). There you can **save** the layout in use under a name (up to 30 per browser), **Use**, **Rename** or **Delete** a saved one (Delete shows an **Undo** right away), and use the built-in presets: Beyond Classic (Standard, Combat, Big text 115 %), Unified Command (Standard, Map first) and the four Modular Grid layouts. Using a preset replaces the saved layout of that kind and sets the sheet size; your other layouts stay as they were. A toast with **Undo** follows (from the drop-down, the dialog or Save and use): it brings back that layout's earlier arrangement, the sheet size and the layout that was showing. The offer goes away as soon as you change the layout or the size again, so it never undoes a later change. If you were customizing when you used a preset, that unsaved editing is dropped (Undo restores the last saved arrangement, not the unsaved edits). The drop-down lists the built-in and saved presets too. **Share:** *Copy code* gives a text starting `SRL1:`, *Download* a `.sidereroll-layout.json` file. **Import:** paste a code or choose a file, press Preview to see the name, the layout and the blocks it shows, then **Save** or **Save and use**. Nothing is applied by itself, a code is rebuilt from known fields only (anything else in it is dropped), and the preset always gets its own new id. Presets are saved in this browser and included in backups; restoring a backup that has no presets leaves yours alone. Layouts you saved earlier in the Modular Grid bar appear as Modular presets (the old list is left untouched).
- **Unified Command:** a left rail with *Play Sheet* and *Tactical VTT*, plus shortcuts for the character builder, the gear drawer, the Encounter Builder and the Compendium. The skills block here and in the Modular Grid offers a Wheel or List view (Beyond Classic shows the list).
- **Modular Grid:** a grid of blocks you can rearrange. The blocks are the same ones the other layouts use (HP with death saves, rests and resource pools in the first block; abilities, skills, conditions, actions and spells are the shared sheet blocks): HP, AC, Init & Speed; Abilities & Saves; Skills & Passives; Conditions & Defenses; Actions & Combat Buffs; Pinned Favorites; Spell Slots & Spells; My Inventory & Coins; Party Shared Inventory; Features & Notes; Description & Appearance and Companions & Familiars (both hidden until you add them from "Hidden blocks"); Encounter & Turn Tracker; Tactical Mini VTT; Dice & Combat Log; DM Campaign & Clock; DM Party Stash & Gold (the last two show "DM-only widget" for players). **Customize** (or More > Edit Blocks) opens the same edit bar as the other layouts, with **Done** (saves), **Cancel** (back to how it was when you started) and **Reset** (the default arrangement; Cancel still undoes it). In it you can load a layout preset (Balanced Commander, Combat & Mini VTT, Spellcaster Grimoire, DM Master Screen, plus your own), save the current layout under a name, and bring hidden blocks back from the "Hidden blocks" list. Every block then shows a short toolbar: move earlier/later, width (3, 4, 5, 6, 7, 8, 9, 10 or Full of 12), **Small / Normal / Large** (zoom on mouse screens only), Hide, and a ⋯ menu with the height preset (Auto, Compact, Tall) and the accent tint (Standard, Brand, Gold). Drag a block's right edge, bottom edge or corner to resize it. Blocks pack without gaps: a short block lets the next one slide up under it, although two blocks that are too wide to sit side by side (for example 4 + 6 of 12) still start a new row. The Dice & Combat Log block shows the newest rolls first.

### DM Studio

In DM role the main area is the DM Studio with a left rail of tabs and a party strip (each character's AC, HP, passive Perception and an **Open Sheet** button):

| Tab | What it is for |
|---|---|
| Party & Sync | Party overview, one-click Live Table roll prompts, Campaign packs, external GitHub repo link |
| Campaign Binder | Notes, handouts, NPCs, locations, quests |
| World Clock | Clock, weather, light and spell timers, downtime projects |
| Loot & Shops | Treasure roller, party treasury and stash, merchant shop generator |
| DM Screen | Searchable quick-reference rules table |
| Party XP & Milestones | XP awards and milestone level-ups |
| Improv | NPC, tavern and random-encounter generators |
| World Map | Map image with pins |
| Soundboard | Ambient loops and sound effects |
| Table Tools | Rollable tables and card decks (see section 7) |
| Tactical Battlemap | The battlemap, full size |

The combat drawer (section 6) sits beside the stage.

### Status console and dice tray

The bar at the bottom is the status console: a log of rolls and actions (it is where the app reports feedback instead of pop-up alerts), with a size control (**Expand** / **Collapse**: one line, normal, expanded), a Clear button, quick dice buttons (d4, d6, d8, d10, d12, d20, d100) and a **Dice tray** field that takes expressions such as `2d6+4`, `4d6kh3`, `1d20+9`. On a laptop-sized window (800 px tall or less) the bar starts as **one line** (dice field, Roll, last roll, Expand) so the sheet gets the room; **Expand** brings back the quick dice, the chat row and the log. The size you choose is remembered in this browser. Toasts appear briefly for important results.

**Last roll.** Your newest roll stays pinned in the console's top bar (label, total, hit or miss, damage), so it is still there when the log scrolls on or the console is collapsed. Rolls from other players do not replace it. The × hides it until your next roll.

**Undo on a toast.** After something is removed or changed in bulk, the toast names it and has an **Undo** button: removing an item or spell from the sheet, removing a companion, removing a combatant, resetting an encounter, dropping concentration, a short or long rest, and a level-up. The button is there only while that change is still the newest one; after any later change use the header's Undo button (or Ctrl+Z) as before. Toasts are hidden while a dialog is open.

The dice box only rolls dice math (`1d20+5`, `2d6+3`, `4d6kh3`). Anything else is refused with a line in the console, not rolled as 0. On a phone the console rows wrap, so Send and the dice buttons stay on screen.

The console is also the shared **game log**:

- **Roll cards:** a check, save, initiative or inline roll shows as a card with the d20 dice. On advantage or disadvantage the die that was thrown away is struck through. A critical hit or a fumble gets its own colour. An attack and its damage from the same action are one card (the hit or miss and the damage next to the total). When a roll has advantage or disadvantage the card says why under the dice ("Disadvantage: Poisoned", "Advantage: Flanking", "Advantage: chosen by hand" for the roll mode switch); if both apply it names both and says they cancel out. This covers checks, saves, skills, initiative, attacks (also against targets: cover and long range are named too) and the War Caster concentration save. Other players see the same note on your card, never more than that.
- **Chat:** type in the box above the log and press Send; everyone at the table sees it. Players also get a **to DM** tick box: that sends a **whisper** only the DM receives. The host never passes a whisper on to the other players. Players cannot see whispers of others.
- **Monster rolls:** rolls the DM makes for a monster or NPC are hidden from the players by default (they show in your log marked "DM only" and never leave your browser). The **Monster rolls: hidden / public** button flips that default for this browser. Rolls you make from a player character's sheet are always public. A token the DM has hidden always rolls hidden, even when the button says public. When a monster is hit, the players' log line leaves out its hit point numbers.
- **Filter:** All, Rolls & chat, or System lines.
- **Kept forever:** rolls, chat and whispers (what this browser can see) are saved in the browser's database, per campaign, and stay in backups; system lines are not saved. The log shows the last 200 saved lines; scroll to the end or press **Load older** for more. **Clear** only empties the screen, it does not delete the saved log (and the older lines can then only be loaded after a restart or campaign switch). A later version can replay a session from this log.


### Keyboard shortcuts

Keyboard users: the first Tab stop on the page is **Skip to the sheet**. The **More** menu opens with the Down arrow and moves with the arrow keys, Home and End. The sheet tabs (Actions, Spells, ...) are one Tab stop: move between them with the Left and Right arrows, Home and End. Closing a dialog with Esc puts focus back where you opened it.

| Keys | Action |
|---|---|
| Ctrl+K (Cmd+K) | Open or close the Compendium dialog |
| Ctrl+Z / Ctrl+Y (also Ctrl+Shift+Z) | Undo / redo the last sheet or combat edit (ignored while typing in a text field) |
| Arrow keys | Nudge the selected battlemap token by one cell |
| Esc | Close the open dialog or the More menu |

The same list is in More ▾ > Keyboard Shortcuts & Tips.

---

## 3. Characters

### Creating a character

**+ New** (Player role) or **+ New Character** in the character manager opens a 3-step creator: The Subclass dropdown says at which level the class picks one (level 1 Cleric, Sorcerer, Warlock; level 2 Druid, Wizard; level 3 the rest in the 2014 rules; level 3 for all in the 2024 rules). If you leave the name empty it becomes "Species Class" and the status console says so. In DM role **+ New** sits next to **Party**. A new Paladin or Ranger starts with prepared spells (no more than the class limit; in the 2014 rules they have none at level 1, spellcasting starts at level 2).

1. **Origin:** name, ruleset (2014 or 2024), class, species, background, starting level, optional subclass, alignment, optional avatar/portrait URL.
2. **Abilities:** base scores by Standard Array, Point Buy (27 points), or Roll 4d6 keep highest 3, with a Reset (8s) button.
3. **Gear:** pick starting spells and gear from the compendium for the chosen ruleset (search box). Above it, a **Class choices** block appears when the class and starting level earn any: a Fighting Style (Fighter, Paladin, Ranger), Eldritch Invocations (Warlock), Metamagic (Sorcerer) and Expertise (Rogue, Bard, and in the 2024 rules Ranger). Expertise is picked from the skills the class and background make you proficient in.

Classes, species and backgrounds come with presets that fill proficiencies, features and starting items.

### Roster and manager

Two tabs of the same browser share one saved copy of each character: a change in one tab shows in the other at once, so an older tab no longer writes over newer edits.

The app reopens the character you had open last (remembered per browser). Party / Roster opens the manager: a searchable list (name, class or species) of character cards. Per card: **Switch**, **Builder** (the full character builder with multiclass level-up), **Duplicate**, **JSON** (download that character), **Push Repo** (only when a campaign repo is linked; see section 7) and **Delete** (asks to confirm). Top buttons: **+ New Character**, **Import D&D Beyond PDF**, **Import JSON**.

### Importing and exporting characters

- **Import JSON:** a character exported from Sidereroll, or a simple-shape character. A file that is not valid JSON, or has no name or classes, is rejected with a message in the status console and a toast. Gear, spells and features listed by id or by name are looked up in the compendium (anything not found is named in the status console), and the character arrives with spell slots, hit dice and class pools filled in.
- **Import D&D Beyond PDF:** upload a character sheet exported from D&D Beyond ("Export to PDF"). The app reads the PDF's form fields (name, species, classes and levels, ability scores, HP, AC, saves, skills, weapons, spells) locally in the browser and enriches them against the compendium. It goes through the import preview.
- **Which rules (2014 or 2024)?** A D&D Beyond sheet or a character JSON that does not say which rules it uses gets a choice in the import preview: **2014 rules (5e)** or **2024 rules (5.5e)**. The choice decides which version of each weapon and spell is matched and how spell slots, prepared spells and class resources are worked out (a level 1 Paladin has spell slots in 2024 and none in 2014). The preview suggests an answer and says why when the file gives a clear sign (the Weapon Mastery class feature or a 2024 book label for 2024, the racial trait Ability Score Increase for 2014, or an edition field); with no clear sign nothing is picked and **Import** waits until you choose. Changing the choice redoes the matching without reading the file again. A file with several characters asks once for all the ones that do not say. A file that names its rules (an export from this app, a backup, a pack) is used as it says, with no question.
- **Export:** the JSON button on a card, Settings > Export Active Character, or Live Table > Share / Export Character (download, or copy a share code that starts with `DFC1:`; paste a share code to import).

### Vitals

The vitals column (or the "HP, AC, Init & Speed" block) holds:

- **HP:** quick buttons -5, -1, +1, +5; an exact amount field with Damage / Heal; half and double damage buttons (resistance / vulnerability); **Temp HP** field with Set Temp; the Hit Die readout. Damage is absorbed by temp HP first. Temp HP does not stack: setting a lower number than you already have is ignored (the status console says so); setting 0 clears it.
- **Death saving throws** with a **Roll Death Save** button, shown when HP is 0. Damage at 0 HP adds a failure by itself (two from a critical hit; damage left over of at least your maximum HP kills), and at a Live Table the DM's hit reaches your own sheet.
- **AC:** click to see the AC math or set a manual override (Reset clears it). **Init:** click to roll initiative and join the active combat. Initiative is a Dexterity check, so being Poisoned or Frightened, or 2014 exhaustion, gives it disadvantage (2024 exhaustion takes off 2 per level instead); with the 2024 surprise rule Surprised and Incapacitated do too, and Invisible gives advantage. The same goes when the DM rolls for everyone, and the console says who had what. **Speed / senses:** click to edit walk, fly, swim, climb, burrow speeds and senses.
- **Heroic Inspiration** toggle and **Exhaustion** (+/- buttons; the 2014 six-tier table or the 2024 linear -2 per level rule, depending on your ruleset settings, applies the penalties to d20 rolls and speed). Under the 2014 rule that means disadvantage on ability checks from level 1, and on attacks and every saving throw (concentration and death saves too) from level 3; the roll card names it.
- **Conditions:** pick one from "Add condition..." and use Toggle Cond; active conditions show on the sheet and in combat.
- **Defenses:** edit resistances, immunities and vulnerabilities by damage type.
- **Abilities & saves** table (score, check, save) and **Skills** (a list; Unified Command can also show a wheel), with a filter box and a "Prof Only" toggle.
- **Resource pools:** spell slots, pact slots and class resources (clickable pips), and a form to add a custom pool (name and max).

### Where a number comes from

Hover an **ability score** or the **AC** (or Tab to it) and a small card lists the parts: the base score, where each bonus came from (species, background, a level-up ASI with its level, a feat), items that set a score ("sets 21"; weaker ones stay listed, greyed out) and, for AC, the armor, DEX (with the armor's cap), shield, magic bonus and spell effects. Click or tap the number to pin the card open; Esc or a click elsewhere closes it. It works the same in all three layouts. A character made before this was added (or a score you edited by hand in Build / Stats) shows the part it cannot name as "Other bonus (not recorded)". The same cards exist for saves, ability checks, skills (hover the number, or click the skill name to pin), passive scores, initiative, speed, proficiency bonus and spell save DC / attack (a multiclass caster sees one section per casting ability). Item bonuses are listed one per item. On a save or skill card, the **Proficiency** / **Expertise** row also says where it came from: the class (with the level), the background or a feat; two sources are both listed, and expertise names where the proficiency came from too. Characters made before this was added, and anything you switch by hand in Build / Stats, say "not recorded" instead of a guess. Hover an armor, weapon or tool in **Proficiencies & Languages** to see its source the same way. Hovering an action's Use button shows where its attack bonus, save DC and flat damage come from (magic bonus, not-proficient weapons, exhaustion). The same goes for your hit point maximum (click the max number: hit dice, CON, Tough, and any amount you rolled or typed in), caster level (spell slots), the prepared-spells limit and carrying capacity; hovering a class resource name tells you where its maximum comes from. Settings > "Show where my roll bonuses come from to" adds a line under your roll cards ("+7 = DEX 4, Proficiency bonus +3") for you, the DM and/or other players; it is off for everyone by default and is saved in this browser.

### Rests and hit dice

The rest buttons sit under your hit points in every layout, in Unified Command on the Play Sheet and in the Tactical VTT view. The lines under them say what a rest would give back.

- **Short Rest** opens a dialog to spend hit dice: choose how many, it rolls them and adds your Constitution modifier. Pact Magic slots return on a short rest.
- **Spend Hit Die** is the quick single-die version.
- **Long Rest** restores full HP, spell slots, long-rest resource pools, and reduces exhaustion by one.
- **What you got back.** After a rest the status console lists what really changed ("HP 4 → 18 (+14) · 1st-Level Slots 1 → 4 · Exhaustion 2 → 1", or "nothing to regain") and a toast gives the short version with **Undo**. Hit dice spent in the Short Rest dialog show as their own roll card.

### Level up

If a level gives a pick (a fighting style, Expertise, an invocation...) and you leave it empty, the first click on Apply only points at it; the button then reads **Apply anyway** and a second click levels up without it.

After you apply a level, the status console lists what was gained (class and level, max HP, ability scores, new features and spells by name, new or bigger spell slots and class pools, Expertise) and a toast gives the short version with **Undo**.

**Level Up** opens a wizard: pick the class to advance (or a new class to multiclass), optionally auto-add matching SRD subclass features and domain/oath spells, take an Ability Score Improvement (+2 to one score or +1/+1) or a feat (searchable list of real feats only; the Ability Score Improvement slots are at 4, 8, 12, 16 and 19, plus 6 and 14 for a Fighter and 10 for a Rogue, and a pack class can set its own; a feat whose prerequisite you do not meet is greyed out with the reason, and **Show all** lets you take it anyway; a 2024 character lists the Epic Boons first at level 19; a repeatable feat such as Skilled can be taken again), and choose new spells from the class list. A **Class choices** block shows what the new level grants (for example Metamagic for a Sorcerer, a Fighting Style for a Fighter, invocations for a Warlock, Expertise for a Rogue or Bard) with an "n / m chosen" count; picks are added to the sheet, and Expertise doubles the proficiency bonus of the chosen skill. The numbers follow the SRD class text, and the 2014 and 2024 rules differ (Sorcerer Metamagic is 2 at level 3 then +1, +1 in 2014, but 2 at level 2 then +2, +2 in 2024). Battle Master maneuvers are not in the SRD and are not offered. The spell picker shows **Cantrips**, **Known** (2014 bard, ranger, sorcerer, warlock) and **Prepared** counts against the class limit and warns when a pick goes over; the sheet's Spellcasting header shows the same counts. The class feature buttons list only features of the class you are levelling and of the sheet's ruleset (a 2014 Cleric no longer sees Paladin or 2024 features); the **All classes** switch on that card shows everything again. Spell picks are filtered by class: spells with no class information only appear when "All classes" is ticked. The Artificer is not in the SRD and has no spell list unless you add one as content.

### Casting and the actions board

The center column is the actions board with tabs **Actions**, **Spells**, **Inventory**, **Features & Notes**, **Description** and **Companions**, a filter box, and **+ Add Spell** / **+ Add Gear** (open the compendium on that category). In the Beyond Classic header, the **Attuned 0/3** button opens the Gear & Spells drawer and shows how many of your 3 attunement slots are used. The tab labels never shorten. Each Use / Attack / Apply button carries the name of its spell, action or theme for screen readers. After a reload the character picker and the Party / Roster count stay hidden (shown as "…") until your saved characters have loaded, so the list is never half empty.

- **Where an action came from:** next to the item name, an action or spell row says where it came from in small muted text: "from Fighter 2" (a class feature, with the level), "from Champion" (a subclass grant), "from Dwarf" (a species trait), "granted by Magic Initiate" (a spell a feat gave you) or "from pack <id>" (an item from a content pack). It only shows what was recorded when the item was added (character creation or Level-Up) or what the item itself says; characters made before this, and items you added by hand, show nothing rather than a guess. It changes no numbers.
- Filter pills: all, attack, save, heal, summon, concentration. A roll mode switch sets disadvantage, normal or advantage for the next roll.
- Each action or spell has roll buttons for attack, damage, save DC or healing, built from its activities. Spells show CONC and RITUAL badges.
- **Slots and upcasting:** casting a leveled spell spends a slot; choose the slot level to upcast (the extra dice are added). **Ritual** casts a ritual spell without spending a slot. Pact slots are listed separately (short-rest recovery). The Spells tab can show all known or prepared only.
- **Class buttons (riders):** feats, class features and spells can carry a button that adds to your attacks while it is on: Bless (+1d4 to the attack roll), Rage (the damage bonus for your Barbarian level, melee weapon attacks only, shown on the button: +2, +3 or +4), Sneak Attack (the dice for your Rogue level), Hex and Hunter's Mark (+1d6 damage), and anything a content pack adds. A button shows when the sheet has that feature or spell (a Barbarian, Rogue or Paladin always has theirs). Sneak Attack only counts for finesse or ranged weapons, and it switches itself off after an attack roll that used it, so turn it back on when a new turn gives you a fresh chance. Divine Smite (the 2014 feature) is a button with a slot level selector that spends the slot and rolls the damage (2d8, +1d8 per slot level above 1st, at most 5d8). The 2024 Divine Smite is a spell: cast it from the Spells tab. A thrown weapon counts as a melee attack, and a rider's damage type is only a note on the roll card (the damage keeps the weapon's type). Features already on a saved sheet show "Update available" so they pick up their button data; the buttons for Rage, Sneak Attack, Bless and Smite keep working without the update.
- **Spell effect buttons:** next to the class buttons, a spell on your sheet that changes your AC gets its own button: Shield of Faith (+2 AC), Shield (+5 AC), Haste (+2 AC), Mage Armor (AC 13 + DEX with no armor), Barkskin (AC at least 16, or 17 on the 2024 rules), and pack or homebrew spells that carry modifiers. Casting the spell on yourself switches it on. It switches off by itself when your concentration ends, and Shield when your next turn starts. Click it when someone else's spell is on you and again when that ends; a long rest switches every effect off. While it is on, the AC tile changes and the AC breakdown names the spell ("+ 2 (Shield of Faith)"). The button does not cast the spell or spend a slot, and there is no button for a spell someone else cast on you unless the spell is on your own sheet.
- **Concentration:** concentration spells are marked, and in combat an active concentration effect can be dropped; taking damage while concentrating prompts a Constitution save DC (see section 6). Rolling a Constitution save from the Saves list that meets the pending DC clears the concentration banner too; a failed one leaves it so you can drop concentration. While you concentrate, a **Concentrating: <spell>** chip sits next to the class buttons on the Actions board in all three layouts (hover it to see who the spell is on); its × drops concentration. On a Live Table a spell you cast with no target is only known to your own browser, so the chip can disappear when the DM's next update arrives.
- **Class resources follow the ruleset:** a 2024 sheet gets the 2024 numbers (Channel Divinity 2/3/4 for a Cleric and 2/3 for a Paladin, Wild Shape 2/3/4, Second Wind 2/3/4, 6 rages at Barbarian 20, and Paladin and Ranger spell slots from level 1). A 2024 sheet made before v1.57 picks them up the next time it is saved; uses already spent stay spent.
- **Weapon Mastery:** under the 2024 ruleset, Mastery badges and Graze/Topple effects apply in combat.
- **Macros:** the Actions tab starts with a **Macros** card: buttons for rolls you make often. **+ Macro** takes a name and dice math (`3d6`, `1d20+7`, `2d6+1d4+3`, `4d6kh3`); each button rolls that expression through the normal dice path, so it makes a roll card in the game log (and follows your roll mode). **x** removes a macro. Macros are saved with the character; anything but plain dice math is refused.
- **Inspector:** clicking any spell, weapon, item or feature opens it in the inspector panel with full text, picture, clickable `{@damage}`, `{@dice}` and `{@dc}` roll chips, and rollable actions. **Remove from Sheet** is there too.

### Description

The **Description** tab (Beyond Classic; a collapsible section in Unified Command; a hidden "Description & Appearance" block in Modular Grid) holds appearance, age, height, weight, eyes, skin, hair, personality traits, ideals, bonds, flaws, allies and backstory. Each field saves when you leave it (a small "Saved" note confirms).

### Companions and familiars

The **Companions** tab (a section in Unified Command, a hidden "Companions & Familiars" block in Modular Grid) keeps animal companions, familiars and summoned creatures on the sheet. **Add** picks a creature with a statblock from the compendium (for familiars, a checkbox limits the list to the Find Familiar forms of the SRD 5.1 spell) or a custom creature with just a name, AC and hit points. Each companion shows AC and hit points with -5 / -1 / +1 / +5 buttons (temporary hit points absorb damage first), its full statblock with roll buttons (attacks and damage go to the status console as roll cards like any other roll), **To encounter** (puts a copy into the current encounter with its own hit points, owned by your character) and **Remove** (asks to confirm). Companions are saved with the character.

### Inventory

- **Containers:** each item can be Carried, in a Backpack, Bag of Holding or Pouch.
- **Currency:** quick coin adjust and **Simplify Coins** (converts copper, silver and electrum into the fewest platinum/gold/silver/copper coins).
- **Attunement:** items that require attunement have an Attune toggle; the header shows Attuned n/3.
- **Carrying weight (optional rule):** with **Carrying Weight** set to Standard or Variant in More > Rules, the header shows your load against capacity (15 lb x STR; Tiny counts half, Large x2, Huge x4, Gargantuan x8). Coins weigh 1 lb per 50, and items kept in a Bag of Holding, Handy Haversack or Portable Hole are not counted. Standard only flags weight over capacity. The SRD 5.1 variant slows you by 10 ft over 5 x STR (Encumbered) and by 20 ft over 10 x STR (Heavily Encumbered, which also gives Disadvantage on ability checks, attack rolls and STR/DEX/CON saves; the sheet lists this as a warning). Only items with a weight count. Off by default.
- **Magic items that change the sheet:** a number of SRD magic items now apply their effect while worn (and attuned, where required): Ring and Cloak of Protection, Bracers of Defense, Stone of Good Luck, Gauntlets of Ogre Power, Headband of Intellect, Amulet of Health, the SRD 5.1 Belts of Giant Strength (the score is raised only when it beats yours) and Wand of the War Mage. Items already on a sheet pick this up through **Update from compendium**.
- **Weapon proficiency:** an attack with a weapon your character is not proficient with gets no proficiency bonus, and its roll card says "Not proficient". Proficiency comes from your classes (the 2014 or 2024 lists, by the sheet's ruleset; with several classes any one of them is enough) and from the **Proficiencies** note: type what a species or feat gives you there, for example "longswords, shortbows" or "martial weapons". Classes that are not in the SRD (pack classes, Artificer, Blood Hunter) and weapons with no weapon data always count as proficient.
- **Spell DC with two casting classes:** a Cleric / Wizard uses Wisdom for spells on the cleric list and Intelligence for spells on the wizard list (save DC, spell attack and the casting modifier). A spell on both lists uses the better one; a spell with no class list uses the sheet's main casting ability. A DC or attack override on the sheet still wins. The header SPELL DC tile (and the Save DC badge) then lists one DC per ability, for example "14 WIS · 11 INT" (hover for the classes).
- **Weapons and armor follow their data:** a weapon's own data decides ranged or melee, two-handed, thrown range and versatile damage (shown on the action). A **finesse** weapon (Dagger, Rapier, ...) uses the better of STR and DEX. A shield adds +2 AC and keeps a Barbarian's Unarmored Defense; a Monk loses Unarmored Defense while holding one. Spellcasting uses the ability the class declares (a multiclass caster uses INT, then WIS, then CHA). Since v1.54 the 2024 weapons, armor and shields in the compendium attack and give AC; a copy added to a sheet before that (for example a 2024 Dagger listed as gear) shows **Update available**.
- **Magic bonus and custom name:** in the item inspector, weapons, armor and shields have a **Magic bonus** select (+0 to +3), added to attack and damage rolls (weapons) or to AC (armor, shields), and a **Name** field. The shown name is the custom name, otherwise "+N <base name>".
- **Update from compendium:** a sheet item is a copy made when you added it. When the compendium entry changes later (an approved fix, a pack update), the inventory shows **Update available** on that item and an **Update all (N)** bar. Open the item in the inspector to see what differs, then **Update this item**. Your quantity, equipped, attuned, container, magic bonus and custom name stay.
- **Party stash:** "Send 1 to Party Shared Inventory" moves an item to the shared stash; **+ Stash** adds a free-text item. The stash and party gold sync over the Live Table. DMs distribute it from the Loot & Shops tab (section 7).
- **Custom items and spells:** the gear/spell drawer lets you create a homebrew item, spell, weapon, armor, shield, feat or gear on the spot (name, category, action economy, activity type, damage and so on) and optionally add it straight to the sheet.

### Wild Shape and avatars

- **Wild Shape** (vitals column) lets you pick one of the built-in SRD beast forms (shown with AC, HP and speed) and **Shift** into it; the form's attacks replace yours until you press **Revert Form**.
- While you are in a beast form the big HP readout and bar show the beast's hit points, with your own HP next to them. The **Use** button on the Wild Shape action does not spend a use: it points you to the Wild Shape button, which spends the use when you pick a form.
- **Avatar:** click the character crest in Beyond Classic to upload a picture; it is also used as the battlemap token portrait. Uploads are shrunk in the browser (section 4, Images).

---

## 4. Compendium and content

### Searching

Press **Ctrl+K** (or the Compendium button). The Compendium is for looking things up: a search box, filters, the results on the left and the selected entry's full text on the right (a statblock for monsters), with **+ Sheet** (or **+ Encounter**), **Copy as homebrew** and **Report / fix** next to it. Up and Down move through the results. Imports, packs and maintenance live in a second dialog, **Content & packs** (More ▾ > Content & packs…, or the button in Settings, or **Content & packs…** in the Compendium's filter row). Its tabs: SRD & DLC Packs, Import (D&D Beyond PDF, Paste Markdown or 5e.tools / Backup JSON), New…, Duplicates, Gaps, Class spell lists and Fixes.

In the Compendium type to search names and text (search tokens cover name, category, source, ruleset and text). Filters:

- **Category** pills, **Ruleset** pills (2014 / 2024 / other), and "custom only" (homebrew, DLC and repo-synced content).
- For spells: **level** pills, **CONC** and **RITUAL** pills, and a class-castable pill (for example "Wizard (≤ L3)") that limits to spells your class can cast at your current slot level. When you open the dialog from **+ Add Spell** this filter starts on.
- Each result can be added to your sheet (or, in DM role for monsters, spawned into the encounter; monsters are marked "DM Only" in Player role).

### Sources and priority

Entries come from: **Mine** (homebrew, things you imported, and any installed pack other than Free5e), **SRD 2024** (SRD 5.2), **SRD 2014** (SRD 5.1) and **Free5e**. Priority order is **Mine > SRD 2024 > SRD 2014 > Free5e** by default. Change it in Settings > *Duplicate Source Priority* (Up / Down buttons, Reset to default). It is saved in your browser.

The SRD 5.1 and 5.2 content is used under CC-BY-4.0; Free5e is CC-BY-4.0.

### Duplicates

- **Exact duplicates** (same name ignoring case, accents, punctuation and spaces, same category and same ruleset) are folded: the highest-priority copy is shown, the others are listed as "also in: ..." in the inspector and result rows, and any class list, description or picture the shown copy lacks is filled in from the others. Nothing is deleted.
- **Near duplicates** (same category; same name after removing a possessive prefix like "Melf's" or a trailing "(note)", or very similar names; same spell level or CR when both have one) are imported as they are and flagged in the **Duplicates** tab. For each group choose **Keep one**, **Keep both** or **Merge**; **Undo** and **Show resolved** are available. Decisions are saved and included in backups.
- Names like "+1 Longsword" are treated as magic variants of "Longsword" (section 3, Inventory) and are not flagged as near duplicates.

### Class spell lists

Content & packs has a **Class spell lists** tab. Pick a class (Artificer, or any class from a pack), tick its spells and press **Save**; Level-Up then offers those spells to that class. Spells that already list the class show as "already on the list". Lists are stored in this browser and included in backups. **Export to pack.json** downloads the `spellLists` JSON for a pack repo (see PACK_GUIDE). The SRD has no Artificer list, and none is shipped: build yours from your own book. When Free5e is synced, its spells get their classes from the Free5e class spell list pages automatically.

### Pack gaps

The **Gaps** tab lists what installed packs still lack (no class list, no cast button, no weight, no image), per pack. Press **Report / fix** on a row, or tick several rows and propose one weight or one class for all of them. Everything lands in the Fixes tab as proposed fixes for the DM to review. Built-in SRD entries are not listed.

### Ways to bring content in

All of these first show the **import preview**: "N new, M exact duplicates (will fold into X), K possible duplicates (review)", plus a **pack doctor** section listing repaired entries (with notes) and rejected entries (with reasons). Nothing is written until you press **Import**; **Cancel** discards it. Values the app does not understand are listed as notes: an unknown modifier target or condition is dropped, an unknown `@token` or damage type is kept with a note. The allowed values are in [PACK_GUIDE.md](PACK_GUIDE.md), "Fields and allowed values". (The one-time Free5e auto-sync at startup skips the preview.)

| Path | Where | Accepts |
|---|---|---|
| JSON / batch | Content & packs > Import > 5e.tools / Backup JSON | One object or an array mixing entities and characters; characters may use the app's shape or a simple shape |
| Markdown paste | Paste Markdown tab | Statblocks (AC, HP, CR, size, speed, saves, attacks and save actions), spells, weapons, armor; stable ids so re-pasting replaces |
| 5e.tools / backup | 5e.tools / Backup JSON tab | 5e.tools datasets (spell, item, feat, monster, base items) and Sidereroll backup bundles |
| CSV / TSV | same tab (also `.md`, `.markdown`, `.txt`) | Simple tables of gear, weapons, armor, spells |
| D&D Beyond PDF | D&D Beyond PDF tab, or Import in the manager | 4-page D&D Beyond AcroForm character PDFs (abilities, saves, skills, senses, structured proficiencies, currency, attunement, equipment quantities/weights, weapons/notes, spells/item charges, features/feats, and subclass) |
| GitHub pack / Free5e | SRD & DLC Packs tab | See section 5 |

PDF *statblocks* (monster books) can only be converted with the command-line tool (section 10).

Odd values are repaired on import and noted: fractional or text challenge ratings, dice like "1d8 + 3", 5e.tools tags. Entries that cannot be understood (an unknown category, a monster without stats, an unusable character) are rejected with a reason in the console log.

### Report / fix

Imported and built-in entries can contain mistakes. Instead of editing the source data, flag it:

1. Press **Report / fix** on a compendium result or in the item inspector.
2. Edit the name, text, spell level, range, attack bonus, damage formula and type, save ability and DC, or CR / AC / HP for monsters. The form is prefilled; a note ("what is wrong?") is required.
3. Saving creates a **proposed** fix that stores only the changed fields plus a hash of the original entry.

In the **Fixes** tab (the tab shows a count of proposed fixes):

- Statuses: **proposed**, **approved**, **rejected**, and **needs re-review** (the original entry changed after the fix was made, for example after a re-import; the fix is not applied until re-approved).
- The **DM** can approve, reject, or edit then approve, with a before/after diff per field. **Players can propose but not approve.**
- An approved fix applies everywhere entries are read (search, Add to sheet, level-up picks, new character presets, Encounter Builder, monster picks) and the entry shows a "fixed" badge. Items already on a character sheet keep the values they had when added, until you update them (see Inventory, "Update from compendium").
- **Revert to original** deletes the fix. Stored entries are never edited, so re-imports and resyncs do not remove fixes.
- **Export fixes / Import fixes** write and read a JSON file (`sidereroll-content-fixes`), so fixes can be shared. Import also accepts a plain patch map (`{ "<entry id>": { "weight": 3 } }`, what `content:patch` uses). Imported fixes arrive as proposed. Backups include fixes.
- At a Live Table a player's proposed fix is also sent to the host's Fixes queue.

### Images

Entries can have a picture (`imageUrl`), shown in the inspector, the monster statblock and as battlemap token art. Accepted forms: `https://` links, `http://localhost` (development), `./images/...` relative paths (in a pack, resolved to the pack's repo at its pinned commit), and `data:image/...` base64 pictures from uploads. Anything else (`javascript:`, `file:`, root paths, bare file names) is dropped and the entry imports without a picture. A picture that fails to load shows the entry's initials. An optional `artCredit` line shows under the picture.

Pictures you upload (character avatar, token portrait, battlemap, world map, binder entry) are shrunk in the browser: at most 1600 px (512 px for avatars and tokens), converted to WebP (JPEG if the browser cannot), aiming for about 300 KB. SVG and GIF are stored unchanged. Pictures already stored are not touched. The built-in SRD data has no pictures.

---

## 5. Packs

A **pack** is a GitHub repository with a `pack.json` and content files (spells, monsters, items, feats, characters, campaign notes). Installed packs are tracked, so they can be updated or removed cleanly. How to write one: [PACK_GUIDE.md](PACK_GUIDE.md). A ready starter: the template repository `Solopass/dnd-forge-pack-template`.

### Installing, updating, uninstalling

Open More ▾ > Content & packs… > **SRD & DLC Packs** tab > *Installed packs*.

- **Add pack from GitHub:** type `owner/repo`, `owner/repo@ref` (a tag, branch or commit), or a github.com URL (a `/tree/<ref>` URL works). Press **Add pack**. The app reads the repo and shows the import preview; press Import to finish.
- Each installed pack shows its name, version, short commit id, number of items, repo and license. **Check for update** compares with the repo (Up to date / Update available / Could not check); **Update** (when available) shows the preview again.
- **Uninstall** asks for confirmation ("Remove its N entries") and removes exactly the entries that came from that pack. Characters you created stay.
- The tab also lists the built-in SRD packs and the Free5e pack with **Sync Free5e** / **Re-sync Free5e** and **Re-sync All**.
- Free5e weapons saved in this browser before the weapon-data update (finesse, ranged, range, versatile damage) get that data after a manual **Re-sync Free5e**; the automatic sync only runs once.

### Campaign packs (DM)

In DM Studio > Party & Sync, **Campaign packs** lists the packs your campaign uses, pinned to a commit. Players who join your Live Table get exactly those commits.

- **Link a GitHub pack** (`owner/repo[@ref]`) or **Add to campaign** from a pack you already installed.
- A pack shows its commit; if it says "Not pinned", press **Update to latest** to pin the current commit. **Update to latest** later moves the pin forward (and updates your own copy).
- **Enable / Disable** keeps a pack linked but stops sending it to players. **Remove from campaign** unlinks it; it does not uninstall it.
- Only enabled and pinned packs are sent.

### What players see

When a player joins a table, the host's campaign packs are installed on the player's browser at the pinned commits (marked "Campaign" in their Packs list). The player's Packs tab lists any pack that did not sync with a reason ("needs access", "could not reach GitHub", or an error) and a **Retry** button.

### Private repos and tokens

To read a private pack repo, or to push to a repo, add a GitHub fine-grained personal access token (Contents: Read, and Write for pushing) in Settings > *GitHub Campaign Repo Sync*. It is stored only in this browser's localStorage and sent only to GitHub. Players of a private campaign pack need their own access (a token, or a collaborator invitation to the repo).

---

## 6. Combat and encounters

### Encounter Builder

**Encounter Forge** (DM header) or Unified rail opens "Encounter Builder & Monster Forge".

- **Encounter Builder tab:** search monsters by name, filter by CR tier (CR 0-1, 2-5, 6-12, 13+), ruleset and size; **+ Stage** adds a monster to the staging list (click a staged entry to remove one). The builder shows XP and an encounter difficulty rating for your party. **Save Preset** stores the staged group under a name; **Load** brings back saved presets. The launch button spawns the monsters into the active encounter and flashes the Roll Initiative alert.
- **Custom Monster Forge tab:** name, CR, size, DEX, speeds, a primary attack (name, attack bonus, damage, damage type) and notes. **Save to Compendium & Spawn** or **Save to Compendium Only**. For traits, several attacks, saves or a CR check, use **Open Homebrew Builder** on this tab (see [Homebrew builder](#homebrew-builder)).

### Encounter generator

On the Encounter Builder tab, the **Generate an encounter** row picks monsters for you:

- Choose **Easy, Medium, Hard or Deadly**, the **Max monsters**, and an optional **filter** (words like `undead`, `dragon`, `goblin`; a monster matches when its name, traits or text mention one). The ruleset dropdown below also applies.
- **Generate** stages a group (a boss with weaker minions, a mixed group, or a horde of one kind). The staged badge shows the adjusted XP and the rating, which matches the difficulty you asked for.
- **Reroll** makes another one. The staged list works exactly like hand-picked monsters: remove one by clicking it, **Save Preset**, **Spawn** or **Launch & Start!**.
- If nothing fits (no monster matches the filter, or the limit is too low for that difficulty) a message says why and nothing is staged.

### Whose turn it is

Once initiative is rolled, one row under the header (in every layout, and at the top of the battlemap dialog) says whose turn it is:

- **Your turn** (a player whose token is active): the round, three markers for Action, Bonus and Reaction (struck through once used; a sheet action marks its own), your speed (doubled after Dash; feet already moved are not counted), and **End turn**. At a Live Table, End turn tells the DM and the row reads "Turn ended, waiting for the DM"; with no table it moves on to the next combatant.
- **Someone else's turn** (player): a quiet line with their name and the round, plus **You're next** when your token follows.
- **DM:** the active combatant, the same three markers, and **Next Turn**; when that combatant's player pressed End turn it says so until the turn changes.

Nothing shows before initiative is rolled. At a Live Table the markers are your own browser's count: the DM does not see them, and they reset when the turn comes round again.

### The combat drawer

The drawer holds the active encounter: **+ New**, duplicate, delete, an encounter selector, and:

- **+ Party** adds every saved character; **Roll All Init** rolls for everyone (d20 plus the initiative bonus on a character's sheet, or a monster's Dexterity modifier); **Start! (Roll Init)** sends the Roll Initiative alert (and your optional alert sound, Settings) to connected players; **Next Turn** advances the turn, round counter and effect timers, passing over monsters at 0 HP (not ones that regenerate); **Reset** clears monsters and summons and returns to Round 1; **Builder / Forge** opens the Encounter Builder; **Battlemap** opens the map.
- **Per combatant:** every combatant is one compact row (initiative, name, HP bar and numbers, AC, a dot per condition, **Target**; for a player, a monster shows a health label and `AC ?` instead). The active combatant starts expanded; click a row (or its ▾ button) to expand it, click the card (or its ▴ button) to fold it. The expanded card has the full controls (turn marker, HP bar and HP controls, conditions, move up/down, size, **Hide / Reveal**, **Stats**, and 1-click **Remove** `×`). For PCs, HP and condition changes sync directly to their character sheet (including an **Active Status** banner), and **Dash (2× Move)** doubles movement for the turn. At 0 HP a "0 HP" badge shows.
- **Targeting & range:** **Target** marks a combatant as the target; clicking a spell/weapon or monster action rolls against selected targets, enforces weapon/spell range and cover/obscuration Disadvantage on the battlemap, applies resistances/immunities/vulnerabilities and 2024 Weapon Mastery, and logs condition Disadvantage (`Poisoned`, `Prone`, `Blinded`, `Frightened`, `Restrained`). **Clear Targets** resets.
- **Attacks and saves:** an attack roll hits if it meets the target's AC (a natural 20 always hits and doubles the damage dice, a natural 1 misses); resistances, immunities and vulnerabilities of the target are applied, and 2024 Weapon Mastery notes are shown. A save action rolls a save for each target against the DC (default 13 when the action states none); a pass takes half damage, a failure full damage. A character saves with the bonus their sheet shows (proficiency, items, spell effects). The target's conditions count, for a hit's forced save and a Topple save too: disadvantage (Restrained on Dexterity saves, 2014 exhaustion from level 3; 2024 exhaustion is a penalty) and automatic failure of Strength and Dexterity saves while Paralyzed, Petrified, Stunned or Unconscious; the log says why. Your own roll mode switch does not change a target's save. A monster uses the save bonus in its stat block, else the modifier of that ability score; its stat block shows both for all six abilities. Only a monster without ability scores (some imports) rolls +0, or its Dexterity modifier for a Dexterity save. A monster that was already in an encounter keeps the numbers it was added with: remove it and add it again.
- **Automatic hits:** Magic Missile and the Wand of Magic Missiles have no attack roll and no save. Target one or more creatures and use them: the darts are dealt one at a time to the targets in the order you picked them (three darts on two targets = two and one), each dart rolled on its own. A target whose Shield spell is up takes nothing from Magic Missile.
- **Target's conditions:** an attack on a Blinded, Paralyzed, Petrified, Restrained, Stunned or Unconscious target has advantage, on an Invisible one disadvantage; Prone gives advantage from within 5 ft and disadvantage from further away. A hit from within 5 ft on a Paralyzed or Unconscious target (a character at 0 HP too) is a critical hit. The roll card names the reason.
- **Conditions from spells and hits:** whoever fails the save gets the condition (Hold Person: Paralyzed), on the token and on the sheet. It shows in Active Effects with its timer. At the end of each of their turns the repeat save is rolled for them when you press Next Turn, and a success ends it; losing concentration, the timer running out, or taking the condition off by hand ends it too. Immune monsters are left alone, and Magic Resistance counts. A second failed save does what the text says (a cockatrice's Restrained becomes Petrified), Flesh to Stone counts three passed or failed saves, and "fails by 5 or more" adds its extra condition.
- **Multiattack:** a monster with a Multiattack action can run its full sequence of attacks in one click (accumulating HP changes with a single Undo step).
- **Repeating turn damage:** effects with `turnDamage` (such as being on fire or bleeding) automatically roll and apply their damage at the start or end of the affected creature's turn when you advance with Next Turn.
- **Maximum HP reduction (Life Drain):** attacks and spells that reduce a creature's hit point maximum (such as Wight, Wraith, Specter, Vampire, and *Harm*) apply a `maxPenalty` on a failed save (or directly when no save is listed), cap healing at the reduced maximum, show the reduction beside HP on the sheet (`(<raw> − <penalty>)`), and clear on a Long Rest.
- **Creature-type save modes & permanent conditions:** creature types with advantage or disadvantage on specific saves (such as constructs against *Shatter*, or undead against *Sunbeam* / *Sunburst*) are applied automatically, and *Flesh to Stone* becomes permanent if concentration/duration runs out naturally.
- **Curses and healing blocks:** active curses/diseases that block healing (such as Mummy Rot) prevent HP recovery and `maxPenalty` clearing on a Long Rest until removed; selecting a cursed token on the battlemap exposes a **Clear Curse** button.
- **Combat actions and maneuvers:** on the battlemap action bar you can take **Dash (2× Move)**, **Disengage** (suppresses opportunity attacks until start of next turn, except against attackers with Sentinel), **Dodge** (grants advantage on DEX saves while active and not incapacitated/speed 0), **Help**, **Ready**, **Hide**, **Utilize**, and **Escape Grapple** (2014 contested Athletics/Acrobatics vs. grappler Athletics; 2024 vs. DC 8 + STR mod + prof bonus). Grappling tracks the grappler (`grappledById`) and automatically releases if the grappler is downed. **Shove** pushes 1 square (5 ft) away, and **Flanking** checks adjacent opposite allies.
- **Creature types:** a spell or attack that works only on some creatures leaves the others alone (Hold Person: humanoids; a ghoul's claws do not paralyze elves or undead). When nobody you picked can be affected, nothing is spent; at a Live Table the DM's app decides, so the slot is spent there. A monster whose type the app does not know is always affected; so is one that was already in the encounter before v2.20 (remove it and add it again). In the Homebrew Builder the **Type** field sets it.
- **Shooting with an enemy beside you:** a ranged attack has disadvantage while an enemy who can act stands within 5 ft of the shooter.
- **Death save reminder:** when the turn of a character at 0 HP starts, the app says so. **XP:** when the last monster goes down, the console shows the XP and each character's share.
- **Range:** taken from the spell or weapon itself. When every target is out of range, nothing is spent.
- **Defences:** a character's own resistances, immunities and vulnerabilities count against targeted damage, as a monster's do, and Rage halves bludgeoning, piercing and slashing damage for every character who has it switched on, whichever sheet is open. Taking a raging character out of the encounter keeps their Rage for when they come back. At a Live Table, Rage switched on before you have claimed a token reaches the DM as soon as you claim one. A character in Wild Shape is hit at the beast's AC, and at their own again once they drop out of the form. The switch belongs to the character's token: it goes off when they drop to 0 HP, when the encounter is reset or when you switch it off (never by itself at the end of a turn), and a Live Table player's switch reaches the DM for the token they claimed. Damage and healing on a character in Wild Shape go to the beast form first, also when their sheet is not open; the rest carries over to their own HP. Damage you type in yourself is taken as typed. For an attack with two damage types ("piercing + fire"), each part takes its own defence when the dice are written one group per type; otherwise a defence counts only if it covers every type, and the card names the type the target resists.
- **Concentration:** casting a concentration spell records it; damage to a concentrating combatant raises a Constitution save prompt (DC 10 or half the damage, whichever is higher). For a character whose sheet is not open, the log asks for the check and the prompt waits on that sheet. Falling to 0 HP ends concentration at once, with a line in the log (a Wild Shape form falling to 0 HP does not). **Drop Conc** ends it. On a Live Table, when the DM damages a player's character, that player gets the prompt in their own browser if they are concentrating (also for a spell only their browser knows of). Whoever rolls first, player or DM, clears the other's prompt, and a failure ends the spell on both. AI seats ignore the prompt; the DM rolls for them.
- **Effect timers:** add a named effect with a duration in rounds (+Timer); remaining rounds tick down on each new round.
- **Legendary actions and recharge:** monsters with legendary actions show an LA counter with spend buttons; abilities with recharge can be toggled or rolled.
- **Spawn:** search the SRD monsters (name, CR) or add a custom NPC with name, AC, HP, CR.

### What players see

In Player role or Player View: only your own and other PCs' exact HP; monsters show a health label instead of numbers (Down, Critical at 25% or less, Bloodied at 50% or less, Wounded at 75% or less, Healthy); hidden combatants and the encounter management controls are not shown; monster tools (spawn, Builder) are not available.

### Battlemap

Open it from the DM Studio's **Tactical Battlemap**, the Unified rail's Tactical VTT, or More ▾ > Battlemap (Player role). It is a 5-foot grid drawn in SVG.

- **One toolbar row:** Move, Target, Measure, Ping and Sketch (with its ink colours) on the left; zoom (**Zoom -**, **Zoom +**, **Fit**) and the **Map tools ▾** menu on the right. **Fit** sizes the whole grid to the visible map area; the first time a map opens in a session it is fitted for you, and a zoom you set by hand wins afterwards. **Map tools** holds the AoE template picker, the fog and terrain brush with Fog All / Clear buttons, **Preview as player**, **Pop-Out Screen**, Vision, ambient light and light brushes (DM), and **Map, Scenes & Grid**. Arrow keys open the menu and move through it, Esc closes it and returns to its button; its button names the tool in use (for example "Map tools: Fog Paint").
- **Modes & drag-to-move:** Move, Target, Measure, Ping, Sketch (with ink colour). Hold and drag your token to move within its live movement range circle (doubled by **Dash**); the DM can move any token freely. **Measure** draws a ruler while you drag; when you let go the line and its distance stay until your next click or **Esc** (the first Esc only clears the ruler). Selecting a token no longer moves the map (the row above it keeps its height). If the battlemap was open when you reload the page, it opens again. In Player view, clicking an enemy token in Move mode toggles targeting, and character sheet actions appear directly under the embedded battlemap.
- **Elevation & 3D distance:** the selected token bar includes an **Elev (ft)** field (0–1000 ft, 5 ft steps); grid distance checks incorporate vertical elevation alongside horizontal distance.
- **Quick Combat & AoE templates:** pick an attack or spell right on the battlemap; AoE spells (Sphere, Cone, Line, Cube) open a draggable preview (with 45° rotation for cones/lines) that highlights every token inside and lets you **Apply AoE** to all hit targets at once.
- **Aiming a cone or line:** a cone or line from a spell starts at your token (or the selected token, or whoever's turn it is), pointing at the nearest other token. Click or drag anywhere on the map to aim it there (45 degree steps); press and drag its own starting cell to move it. **R** or the ↻ button still turns it.
- **Fog and terrain:** brush dropdown with Fog Paint, Fog Reveal, Wall, Difficult Terrain, Erase Terrain; **Fog All** covers the whole map.
- **Vision:** the **Vision ON/OFF** toggle turns on dynamic line-of-sight (walls and closed doors block sight, token vision radius limits it); with it on, **Auto-Reveal** removes fog where a PC has seen.
- **Light (Vision ON, DM):** the **Ambient** select sets the light of the whole map: Bright (the default: sight is just line of sight), Dim, or Dark. In a Dim or Dark map a cell is seen only when it is lit: by a token light (the Light select on a selected token: Torch, Daylight, or **from equipment** when the character carries a torch, candle, lamp or hooded lantern, at the SRD radii), by a **map light**, or when the viewer has **darkvision** (taken from the sheet's senses, or from a monster's senses text). Walls and closed doors block light as well as sight. Darkvision shows darkness as dim and dim light as bright, out to its range. Cells seen only as dim light are shaded in Player View. **Light brush** places a map light (Candle, Torch, Lantern, Brazier) where you click; click a light again to remove it, **Clear Lights** removes them all. A hidden token's own light does not light the map.
- **Select several tokens (DM):** in Move mode, Shift+click tokens to add or remove them, or drag a box on empty map (Shift adds to the selection). Drag any selected token and the whole group moves together, stopping at the map edge; arrow keys move the group one cell, Esc clears the selection. A group move is one undo step.
- **Map:** upload a map image or load a preset map; set columns, rows, grid opacity, background scale and offset; **Fit** or zoom in/out.
- **Scenes:** **Save Scene** stores the current map, fog, terrain, ambient light and map lights under a name; **Load Scene** / **Del Scene** reuse them.
- **Player View ON/OFF** previews what players see. **Pop-Out Screen** opens a second window of the same browser (it receives updates through the browser's BroadcastChannel) to put on a second monitor or TV.
- Players may move their own token (they claim one in the Live Table dialog).

### Session replay

Sidereroll can record a session and play it back later: the battlemap (tokens, HP, fog, doors, lights, turns) together with the rolls and chat, in order.

- **Recording:** the top bar has **Start session**. While recording it shows a red **REC** chip with the session number and running time, and **End session**. Each session gets a number per campaign ("Session 12") and a title you can rename later. Every change to the encounter becomes a frame, at most one a second (the newest state wins). If you never press Start, the first change to the encounter (a token move, damage, a new combatant) opens a session by itself and says so in the status console; turn that off with **Start recording by itself at the first battlemap change** in the replay dialog. A session you forgot to end is closed where it went quiet, and the next change after a gap of more than 4 hours starts a new one. After a page reload a recent open session goes on.
- **Everyone records:** each browser records what it saw. The DM records the real state (hidden tokens included); a player records the state the DM sent, so a hidden goblin never appears in a player's replay. When the DM presses Start or End, players' browsers open and close their own session with the same number, so everyone's "Session 12" lines up (a player who joins mid-session is added to the running one).
- **Watching:** More ▾ > **Session Replay…** (or click the REC chip) lists the sessions of the open campaign with date, length, number of frames and "recorded on this computer". **Watch** opens the player: the battlemap as it was, the game log up to that moment, and a scrubber with marks for rolls (blue), critical hits (green) and new rounds. **Play** runs at 1x (real time), 2x, 8x, or **Fast** (8x, and jumps over quiet stretches of over 30 seconds). **Next roll** jumps to the next roll. The DM can switch between **DM view** and **Player view**; Player view shows only what the players saw (no hidden tokens, no monster numbers, only public log lines, and no line that names a hidden creature). The replay map is read-only.
- **Older play:** game-log lines from before recording (or while it was off) show up as **Game log only** entries, split wherever the play paused for more than 4 hours. They replay as a log without a map.
- **Rename / Delete:** **Rename** changes the title. **Delete** asks you to confirm, then removes the recorded frames and any pictures no other session uses. The game log lines stay.
- **Storage:** frames are small changes (a full copy of the encounter only every 50 frames), and each map or token picture is stored once. Everything is kept until you delete it, and it is included in backups unless you untick **Include replays** (section 9).

---

## 7. Campaign and DM tools

All in DM role (DM Studio tabs; the same tools appear as Modular Grid blocks and dialogs in other layouts).

- **Campaigns:** the header selector switches campaigns; the campaign bar has new, rename and delete, shows the world clock and weather, **Export .md** (the whole campaign as Markdown) and **Print Session Packet** (a printable page).
- **Campaign Binder:** entries with a folder (NPCs, Session Recap, Location, Quest, Faction, Player Handout), status (Active, Completed, DM Secret), title, short summary and details. Search box over all entries. A handout can have an image (Attach Handout / Portrait Image) and **Show to Players** sends it to connected players' screens (Hide Handout takes it away).
- **World Clock & weather:** advance by +1 min, +10 min (dungeon turn), +1 hr (short rest), +8 hr (long rest), +1 day; weather menu (Clear Skies, Overcast & Wind, Heavy Rain, Dense Fog, Thunderstorm, Blizzard). **Torch, light and spell timers:** quick adds (Torch 60m, Lantern 6h, Pass without Trace 1h, Mage Armor 8h) or your own label and minutes; they count down as you advance the clock and are removed when they expire. **Downtime, crafting and bastions:** add projects with an owner, title, kind and number of days, +1 Day Progress, Complete, Remove.
- **Loot & Shops:** the **SRD Treasure & Hoard roller** (roll treasure, then Save to Party Stash); **Party Treasury & Shared Stash** (shared gold with **Distribute All GP**, and **Give to PC** for stash items); a **Merchant Shop Generator** with Give Free. The party stash (shared) is separate from each character's own coin purse.
- **DM Screen:** a searchable table of quick rules (cover, light, travel, DCs, damage).
- **Party XP & Milestones:** shows the current encounter's total XP (default award amount; editable) and **Award n XP to the party** (split evenly); a roster table with each character's XP and XP to next level; **Milestone Level-Up (+1 All PCs)** with a confirmation step.
- **Improv:** **Generate Random NPC**, **Generate Random Tavern** (each with **Save to Binder**), and a **Random Encounter Generator** that rolls an encounter for the party's levels in a chosen environment (Dungeon, Forest, Urban, Underdark), shows its difficulty and XP, and can **Spawn into Active Encounter**.
- **World Map:** upload a region map, click the map to drop pins (label, kind: location, quest, NPC or danger, optionally linked to a binder entry), select and remove pins, clear the map.
- **Soundboard:** offline ambient loops (Web Audio) with volume and Stop Ambient; one-shot sound effects; load a local audio file (MP3/WAV/OGG) to play. The optional initiative alert sound URL is in Settings.
- **Table Tools:** rollable tables and card decks (DM Studio tab **Table Tools**; also a hidden "Table Tools: Tables & Decks" block in Modular Grid, shown in the DM Master Screen layout).
  - **Roll tables:** pick a table and press **Roll**. A table with a dice formula (say `1d12`) rolls it and shows the dice total with the row it landed on; a table without one picks a row by weight. The result is a roll card in the game log. Two small examples ship with the app (Tavern names, Weather on the road); **New table** writes your own: a name, an optional formula and one row per line (a leading `3: ` lets the row cover 3 die values). Your tables have **Edit** and **Delete** (asks to confirm). Tables from an installed pack are listed with the pack's name and cannot be edited here.
  - **Who sees a roll:** the **Results** menu defaults to the **Monster rolls: hidden / public** switch and can be set to Public or Hidden (DM only) for the next rolls. A hidden table roll stays in your log and never leaves your browser.
  - **Card decks:** a standard 52-card playing deck ships with the app; **New deck** writes your own (one card per line; `3x Name` makes copies; `Name | text` adds card text). **Draw a card** takes the top card; the first draw shuffles the deck. It posts a line in the game log ("drew The Crow from Omens"), public or hidden by the same menu. **Shuffle all** puts every card back, **Reshuffle discards** shuffles the drawn cards back under the ones still waiting, and the panel shows how many cards are left. The piles are saved per campaign (and in backups).
  - **Deal a card:** at a Live Table as host, choose a player and press **Deal a card to this player**: that player alone gets the card as a private line in their log (with a toast); you get a private "Dealt X to Name" line. If the player cannot be reached the card stays in the deck.
- **Party & Sync:** the party overview and **one-click roll prompts** (Perception, Stealth, Insight, Investigation checks; CON, DEX, WIS saves) with a DC field. They go to Live Table players.
- **External GitHub repo (legacy sync):** link `owner/repo`, branch and a manifest path (default `campaign-pack.json`); **Sync Repo** pulls the campaign's binder entries, content and characters; **Push Pack** commits this campaign's binder entries and custom content back (needs a token); **Template** downloads a starter manifest. Prefer packs (section 5) for new work.

---

## 8. Live Table

Live Table connects DM and players so vitals, rolls and encounters stay in sync. Open it with the **Live Table** header button. The dialog has a status card (role, room, connected peers) and three tabs; your last tab is remembered.

### Same computer (testing)

For two tabs or windows of the same browser. It uses the browser's BroadcastChannel, so it does not reach other devices. DM tab: enter a room code (a random one like `SIDE-A7K2` is pre-filled) and press **Host Room (DM)**. Player tab: same code, **Join Room (Player)**.

### Remote WebRTC (cross-laptop, no server)

A direct link between browsers; you swap two short codes (or links) by chat. No account, no server, nothing is uploaded: a code only describes how to reach your browser. Two public STUN servers (Google's and Cloudflare's) are used only to discover network addresses; no game data goes through them.

**The DM invites each player (one invite per player, as many as you like):**

1. Click **Invite a player**. A card appears with that player's invite. Click **Copy invite link** (or **Copy invite code**).
2. Send it to the player by chat.
3. The player sends back a reply link or code. Paste it into **Paste a player's reply**. It links by itself: the reply says which invite it answers, so replies can arrive in any order.
4. The player appears under **Players** with a status.

Each invite card shows **Waiting for the reply**, **Connected**, **Expired** (after 10 minutes; use **Remove** and invite again) or **Could not connect**.

**The player:**

1. Open the invite link (the dialog opens with the invite already filled in), or paste the link or code into **Paste the DM's invite**.
2. Click **Join**.
3. Click **Copy reply link** (or **Copy reply code**) and send it to the DM.
4. When the DM links you, the status shows PLAYER.

**Links.** An invite link looks like `https://.../dnd-forge/#join=DFO2:...` and a reply link like `.../#reply=DFA2:...`. The code is in the part after `#`, which the browser never sends to any server. The app reads it once and removes it from the address bar. If the DM opens a reply link in a new tab of the same browser, that tab hands it to the DM's open table tab and says so; otherwise the reply is pasted in the dialog. (A link made on `127.0.0.1` only works for people who can reach that address, so use the hosted app for real games.)

**Pasting.** Paste anything that contains a code: a bare code, a link, or a whole chat message. Codes starting `DFO2:`/`DFA2:` are the short form. Older `DFO1:`/`DFA1:` codes still work, and a browser without built-in compression writes the older form.

### Players and connection health

The **Players** list in the status card shows each person with a status:

- **Connected (42 ms)**: working. The time is the round trip of a small check the app sends every 5 seconds.
- **Slow connection**: the link is answering late.
- **Lost**: the link is gone. The DM keeps that player's **seat** (name and claimed token). The app first tries to repair the link by itself; if that fails the DM sees **Lost: send a rejoin invite** and a **Rejoin invite** button. The player opens the new invite as usual and gets the same seat and token back.

A player's seat is tied to a random player id stored in this browser (`sidereroll-live-player-id`). Two tabs of one browser connected at the same time get separate seats.

Next to each connected player the dialog says how the data travels: **same network**, **direct over the internet**, or **relayed through a TURN server**.

The **Live Table** header button shows the room, a count and a coloured dot per player (green connected, amber slow, red lost). Click it to open the dialog. A toast appears when someone joins, loses their connection or comes back. The dialog remembers whether you last hosted or joined and shows that side first.

The DM can use **Remove from table** (with a confirm step) to drop a player; the player is told. The DM also sees which battlemap token each player claimed. **Resync everyone** (DM) and **Resync** (player) send the table's full state again: encounter and map, campaign packs, party stash and gold, the handout being shown, and the player's token claim. The same snapshot is sent automatically when a player joins or rejoins.

### When a connection will not form

If the two networks cannot reach each other the dialog says so in plain words. Things to try, in order: put both people on the same Wi-Fi, use a phone hotspot on one side, or add a TURN relay server.

**TURN server (optional).** Under **Connection settings (optional TURN relay)** enter a `turn:` or `turns:` address, user name and password, then **Save TURN server**. New invites use it. It is stored only in this browser (`localStorage`), never in backups, logs or messages to other players. Only the side behind a strict network needs it. You must run or rent a TURN server yourself; the app does not provide one.

### AI players

A local AI can sit at your table like any remote player and play its own character. It is a small program (the table CLI, `tools/table-cli`) that joins with a normal invite, shares its sheet and claims its token. It needs a model server on the same computer as the CLI (the llama.cpp router at `http://127.0.0.1:11440/v1`, models `sol-fast` and `sol-smart`) and Bun. Nothing is sent anywhere else.

**Start a seat (DM, then the CLI).**
1. Open **Live Table**, host, and press **Invite a player**. Copy the invite (code or link). Do this once per AI player.
2. In a terminal in the repo run `bun run table join "<invite>" --character path/to/sheet.json`, or `bun run table seats tools/table-cli/examples/two-goblin-hunters.json` for several seats (put one invite in each seat of that file first). `--base http://127.0.0.1:5198/` makes the printed `#reply=` link point at your local dev server; `--ai sol-smart` picks another model; `--no-stun` skips the public STUN servers for a same-computer table.
3. The CLI prints a reply code and a `#reply=` link per seat. Paste each into the Live Table dialog like a human player's reply.
4. The seat shows a robot marker and **Connected**. The character file is a normal Sidereroll sheet (JSON, or a `DFC1:` share code). The CLI sends the sheet to you (it lands in your roster); add that character to the encounter, and the AI claims the token with the same id or name by itself. Put the AI character's **Description** (traits) on the sheet: its first line becomes the AI's personality.

**Auto, Approve, Paused.** Each AI seat has a select in the Live Table players list. The choice is remembered for the seat.
- **Approve** (the default for a new AI seat): on its turn the AI sends you a proposal (what it would do, as a plain line). It appears in **AI proposals** in the combat drawer with **Approve** and **Reject**. After Approve it acts. After Reject it gets your note (if any) and tries once more; a second rejection, or no answer within 2 minutes, makes it take the Dodge action. Nothing is done before you answer.
- **Auto**: it acts on its own turn. Use the usual undo to take a move or an attack back.
- **Paused**: it does nothing at all (no turn, no rolls, no chat), even on its turn. Switching to Auto or Approve lets it carry on with the turn it was on.

**What it does on its turn.** One optional move and one action. It moves no farther than its speed (twice as far with Dash) and not through walls or closed doors. It can attack or cast only at a creature it can see, that is not an ally, within the range of that action; it only uses actions it has (and spell slots it still has). Anything else becomes Dodge. Attacks and saves are sent as a normal targeted attack or save, so you see the usual roll cards and apply nothing by hand. A hidden token is never sent to players, so an AI can never target it. The model only suggests; the program checks every answer.

**Other behaviour.** When you send a roll prompt (a check or a save) the AI rolls it at once (not while paused). A chat line that names the character gets one short in-character reply, at most one every 30 seconds.

**Limits.** Only plain actions: no bonus actions, reactions, concentration tracking, area placement (a cone or sphere targets one named creature), Extra Attack or opportunity attacks. A seat tells the table when its turn is over (the host logs "<name> ended their turn"); a human DM still passes the turn on. If the model is cut off or too slow (30 s), the program retries once with a shorter question and then takes Dodge. A person or script can play a seat instead with `--manual` (JSON lines on stdin and stdout); see `tools/table-cli/README.md`.

### AI playtesting

A test tool, not a game mode: the **Auto-DM** plays the DM for AI seats so a whole fight can run with nobody at the controls, to find bugs. It exists only when the app is opened with `#autodm=<scenario>` in the address (for example `http://127.0.0.1:5198/#autodm=skirmish`); there is no button or setting for it, and the fragment is removed from the address once read. It always starts its own fresh campaign, so your own campaigns and encounters are never touched. It uses the normal DM actions (spawning monsters, moving tokens, rolling), not shortcuts.

Scenarios: `skirmish` (2 AI players vs 3 goblins; one seat on Auto, one on Approve), `spells-and-saves` (casters vs a wolf pack), `dark-dungeon` (torches, a closed door, a hidden ambusher revealed in round 2), `table-tools` (roll requests, a dealt card, a whisper, a chat line naming an AI player) and `last-stand` (a strong foe, death saving throws).

**Run one.** In a terminal in the repo: `bun run table playtest --scenario skirmish --seats 2 --base http://127.0.0.1:5198/`. It prints the address to open. The banner at the top of the app shows one invite per seat; give them to the command (paste them on its input, or `--invites-file`), paste each printed reply code into the banner's reply field for that seat, and the fight runs to its end. The banner has **Pause**, **Resume** and **Stop**, and **New invites**, which makes fresh invites for the seats that are not linked yet (answer an invite within about a minute; an older one may fail, and the banner then says "too old" next to that seat instead of blaming the network). A seat whose link fails shows the reason beside it. At the end it shows rounds, invariant failures, timeouts and errors, with **Copy report** and **Download report** (JSON). The command writes `tools/table-cli/runs/<run>/report.md` from the seats' traces; details in `tools/table-cli/README.md`.

**What players see during it (and in any game).**
- A player whose token is the active combatant gets an **End turn** button in the turn row and in the combat drawer; the DM sees "<name> ended their turn". It is ignored when it is not that player's turn.
- When the host drops something a player sent (a move out of reach, an action it refused, a refused token claim), that player gets a toast with the reason instead of silence.

### Large maps and handouts

Messages bigger than 16 KB (battlemap images, handouts) are split into pieces and put back together on the other side (limit 8 MB; an incomplete message is dropped after 30 seconds). Everything received from another player is checked before it is used; malformed messages are ignored, and a player cannot send DM-only messages (encounter state, handouts, roll prompts, snapshots).

### What syncs

- **Game log:** rolls (with their cards) and chat go to the host and on to every player; a whisper goes only to the DM. The DM's hidden monster rolls are never sent.
- **Players to the host (and on to everyone):** your HP, AC, conditions and initiative (party vitals) go to the DM. Your rolls, map pings, token moves (own token only), shared sheet and party stash edits are passed on by the DM's browser to the other players too. Also sent to the host: your attacks, saves, heals and buffs aimed at combatants; token claims; proposed content fixes; your character when you press **Send My Sheet**.
- **Host to players:** the encounter state (use **Push Encounter**; it also updates when things change), the Roll Initiative alert, roll prompts, handouts, map pings, the map with its ambient light and map lights (players see the lit cells; a hidden token and its light are never sent), the party stash and shared gold, and the host's campaign packs (players install them at the pinned commits). When the DM unlinks or disables a pack, players uninstall it if the table installed it for them; a pack a player installed themselves is never touched.
- **Session replay:** **Start session** and **End session** from the DM are sent to the players (host-only message `session_marker`) so every browser records the same numbered session. The recorded frames themselves are never sent; each browser keeps its own.
- **Dealt cards:** a card the DM deals goes to that one player only (a private line in their log). Table rolls and card draws the DM makes public appear in everyone's log like any other roll or chat line; hidden ones never leave the DM's browser.
- **Roll prompts:** the host's **DM Roll Prompt** card sends a saving throw or skill check with a DC to every player ("Request Roll from Players"), and DM Studio has one-click prompts.
- **Claim token:** a player selects which PC token on the battlemap they control (the card appears when you are a player and PC tokens exist).

### Share / Export Character

The third tab downloads the active character as JSON, copies a share code (`DFC1:...`), or imports a character from a pasted code.

**Disconnect** ends the session on your side.

---

## 9. Settings and themes

Settings (More ▾ > Settings, "Appearance, Print & Backup Settings") has these cards:

- **Interface layout:** Beyond Classic or Unified Command (Player view only; the Modular Grid is chosen in the header).
- **Duplicate source priority:** order the sources (section 4).
- **Theme Studio & modular layouts:** opens the Theme Studio.
- **Ruleset & house rules:** opens the ruleset dialog.
- **Color theme & accessibility:** System / Light / Dark; **High Contrast Borders & Labels** toggle; **Dice Roll Sound Effects** on or muted.
- **Light and Dark** switch to a theme of that kind: Parchment Grimoire for Light, Obsidian Forge for Dark (your theme stays when it already is that kind). **System** follows your computer.
- **Print & data export:** print the sheet, export character, export and restore backups (section 1).
- **Backups:** protection status, backup folder, Back up now, restore (merge or replace), optional private GitHub repo (see Backups and restoring below).
- **Initiative alert sound (optional):** a URL (`.mp3`, `.wav`, `.ogg`) played on connected players' browsers when the DM presses Start! (Roll Init); **Save URL** and **Test Sound**.
- **GitHub campaign repo sync (optional):** the personal access token (section 5).

### Backups and restoring

Everything is stored in this browser, so clearing site data (or the browser freeing space) would erase it. **Settings > Backups** is the protection:

- **Browser storage:** shows "Protected" or "Browser may clear data". The app asks the browser to keep its data on every start; **Ask browser to protect it** asks again.
- **Backup folder (Chrome and Edge):** **Choose backup folder...** picks a folder (ideally one your cloud drive syncs). The app then writes one file a day there, `sidereroll-backup-YYYY-MM-DD.json`, and keeps the last 14 days. It backs up when the app starts and it has been over 24 hours, and when you switch away from or close the tab after at least 10 minutes of changes. After the browser restarts it may need one click to write again: a banner (and **Resume backups**) appears. Firefox and Safari cannot write to a folder, so there **Back up now** downloads a file instead.
- **Back up now:** saves right away to the folder (or downloads a file) and shows when the last backup happened.
- **Small files:** these backups leave out the built-in SRD and Free5e entries, which the app puts back by itself; homebrew, imports, pack entities, characters, encounters, campaigns, maps, fixes and duplicate decisions are all kept. **Export Full Backup (.json)** in Print & data export still saves everything.
- **Include replays:** the checkbox under **Back up now** (on by default) puts recorded sessions (battlemap frames and their pictures) into backups. Untick it to make a backup much smaller. Restoring a backup that has no replays never removes the replays that are here.
- **Reminder banner:** appears when there has never been a backup (after the first 30 minutes of use) or none for over a week. **Dismiss** hides it for 3 days.
- **Restore from a backup:** **Choose backup file...**, then **Merge** (adds to what you have, through the import preview) or **Replace everything...** (asks you to confirm in the page). Before replacing, the app saves what is there now as `sidereroll-before-restore-<time>.json` (to the folder, or as a download), and it puts the built-in content back afterwards. If the backup had Free5e installed, it syncs again from GitHub.
- **Private GitHub repo (optional):** enter `owner/repo` and each backup is also pushed to `backups/sidereroll-backup.json` there (git history keeps the versions). It uses the GitHub token from Settings and refuses any repo that is not private. By hand it pushes every time; automatically at most once a day.

### Theme Studio

Eight built-in themes: Obsidian Forge, Crimson Keep, Parchment Grimoire, Astral Spelljammer, Feywild Emerald, Underdark Neon, Icewind Frost, High-Contrast Tactical. Build a custom theme with colors (live WCAG contrast check), heading, body and monospace fonts, density (compact, comfortable, spacious), corner radius, elevation and background texture; save it by name and delete it later. Modular block layout presets are managed here too. **Share or import setup** exports your theme, layout and house rules as a text code (starting `FORGE-UI:`) or setup JSON that another person can paste.

### Rulesets and house rules

More ▾ > Rules shows the preset (2014, 2024 or Custom) and lets you mix: **Exhaustion** (2014 six-tier or 2024 linear -2 per level), **Healing Potions** (Action or Bonus Action), **Weapon Mastery** (enabled or hidden), **Surprise** (2014 skip turn 1, or 2024 disadvantage on initiative), **Flanking** (off, advantage, or +2 to hit), **Critical hits** (standard double dice, or "crunchy": maximize base dice and roll the extra), **Carrying Weight** (off, carrying capacity, or the SRD 5.1 variant encumbrance). The rules apply in the sheet math and combat.

---

## 10. Making content

### Homebrew builder

Build a monster, spell, item or feature with forms instead of JSON. Open it from **More > Homebrew Builder**, from the Compendium dialog (**New...** to start blank, **Copy as homebrew** on a monster, spell, item, feature or feat to start from a copy), from the **+ Create Homebrew** tab of the Equipment dialog, or from the Custom Monster Forge tab.

- Tabs **Monster**, **Spell**, **Item** and **Feature**. The preview on the right updates as you type. Fields with problems are highlighted after you press **Save**.
- **Monster:** name, size, type, alignment, AC, hit points (a number or dice like `6d10+12`, with the average shown), speeds, the six ability scores (with save proficiency ticks that add the proficiency bonus for the CR), skills, senses, damage resistances, immunities and vulnerabilities, condition immunities, challenge rating, traits, legendary actions per round, and a list of actions: attack (to hit, reach or range, damage dice and type; leave the dice empty for an attack that only does something else, like a web, and tick **A hit forces a save for extra damage** for poison and the like: DC, ability, dice, type, and half or nothing on a success), saving throw (DC, ability, damage, half on success), multiattack and other text. Attack and save descriptions are written for you from the numbers.
- **Suggested CR:** a **rough estimate** from AC, hit points and damage per round. It interpolates between a handful of SRD 5.1 creatures; it is not the Dungeon Master's Guide table, so treat it as a starting point. **Use CR** copies it into the field.
- **Spell:** level, school, casting time, range, components, duration, concentration, ritual, classes (core classes plus any class named by an installed pack or homebrew spell list), and what the Roll button does (spell attack, saving throw or healing, with damage dice, damage type and extra dice per slot level).
- **Feature:** a class feature or feat with a name and text.
- **Class button** (Spell and Feature tabs): tick it to give the entry a button on the sheet that adds to attacks while it is switched on. Set the button text, which attacks it applies to (melee, ranged, finesse or ranged, spell, or every attack), what it adds to the attack roll and to the damage (dice like `1d6`), an optional damage type (shown on the roll card only) and whether it is once per turn. A copied button that scales with class level or spends a spell slot (Rage, Sneak Attack, Divine Smite) is kept as it is; the form cannot edit those parts.
- **Item:** weapon (damage, ability, +0 to +3), armor (base AC and Dex rule), shield, or gear; weight, cost, rarity, attunement, AC bonus and charges.
- **Save** puts the entry in the compendium (source Homebrew, it is backed up with your other data). **Save and add to encounter** (monster) or **Save and add to sheet** (spell, item or feature) also uses it right away. Saving an entry that was opened for editing replaces it; a copy gets a new id.

- Write a pack and publish it from a repo: [PACK_GUIDE.md](PACK_GUIDE.md) (pack.json, file formats, ids, images, licensing, validator, quality report, safe auto-fix, workflows).
- Command-line tools (run from a checkout, with `bun`):
  - `bun run content:validate --pack <folder> [--fix]` the pack doctor, optionally applying safe repairs.
  - `bun run content:report --pack <folder> [--out file.md]` the quality report.
  - Bulk PDF bestiary/book scraping and standalone file conversion now live in the companion `dnd-forge-pdf-converter` repository.
- The starter repo is `Solopass/dnd-forge-pack-template`.

---

## 11. Printing

More ▾ > **Print…** (also Settings > Print & data export, the Spellbook's **Print spell cards**, and the Encounter Forge's **Print monster cards**) opens the Print dialog.

- **What:** *Character sheet* (3 pages: abilities, saves, skills, attacks and proficiencies; features and inventory with weights and currency; spellcasting with slots and prepared spells), *Spell cards*, *Item cards*, *Monster cards* (the monsters in the active encounter), or the *Session packet*.
- **Character:** sheet, spell cards and item cards work for any character in the party.
- **Options:** include unprepared spells, card size (poker 2.5 x 3.5 in, 9 per page, or large 3.5 x 5 in, 4 per page), black and white.
- **Cards** have dashed cut lines. A spell or entry whose text is too long for one card continues on a second card ("(cont.)", footer 1/2).
- **Preview** shows the same document on screen in the dialog. **Print / Save as PDF** opens the browser's print window: pick "Save as PDF" as the destination there. There is no built-in PDF writer.

---

## 12. Troubleshooting and FAQ

**My characters disappeared.** Data is per browser and per address. The hosted app, `127.0.0.1:5198` and another browser each have separate storage, and clearing site data deletes it. Restore from a backup (Settings > Restore Backup).

**How do I move everything to another computer?** Export Full Backup on the old one, then Restore Backup on the new one.

**An import says "rejected".** Open the import preview's pack doctor section: each rejected entry has a reason (unknown category, monster without stats, unusable character). Fix the source and import again, or use the pack validator for packs.

**A spell is missing from my class's list.** Class-filtered spell pickers only show spells that list the class. Free5e spells get their classes from the Free5e class spell list pages when synced (re-sync to pick them up); a class with no list page still needs "All classes". You can also add spells to a class yourself in the Class spell lists tab (section 4). Free5e copies of SRD spells are hidden in favor of the SRD copy.

**Artificer has no spells.** The Artificer is not in the SRD, so its spell list is empty until you add it as content.

**An approved fix did not change my character's item.** Items already on a sheet keep the values they had when added. The inventory shows **Update available** on such an item; press it, or **Update all**, to take the fixed version (section 3, Inventory).

**A pack did not sync for a player ("needs access").** The repo is private or does not exist. The player needs repository access or a GitHub token in Settings; they can press Retry in the Packs tab.

**Packs or Free5e sync fails.** They read from GitHub, so they need a connection and are subject to GitHub's request limits; adding a token raises the limit. A missing `campaign-pack.json` on a repo is treated as "no pack" and remembered for 7 days.

**Live Table over WebRTC will not connect.** Make sure the whole code was pasted (they are long), do the steps in order (invite, reply, then link), and that both people have internet. Strict networks can block direct connections; a TURN relay server you add yourself gets around that (section 8). For testing on one computer use the Same computer tab.

**Players do not see the encounter.** A player gets the table's state when they join. If something is missing, the DM presses **Push Encounter** or **Resync everyone** in the Live Table dialog, or the player presses **Resync**.

**The dev console shows live-reload socket errors.** When using the dev server in the in-app browser pane, the page may be opened as `localhost` while the server listens on 127.0.0.1; open `http://127.0.0.1:5198` instead.

**Undo does not work while typing.** The shortcuts are ignored in text fields so they do not clash with text editing; click outside the field or use the Undo button in the header.
