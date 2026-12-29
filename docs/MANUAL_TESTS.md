# Manual test checklist (v2.57)

Things the automated tests cover but no one has clicked through yet. Tick them off as you go, and write what broke next to the item.

## Setup
- **Two computers or two browsers:** for Live Table, use two laptops, or two *different* browsers on one PC (for example Chrome for the DM and Edge for the player). Two tabs in one browser share the same database, so recording and campaigns overwrite each other.
- **Version:** the live site is <https://solopass.github.io/dnd-forge/>. Check that the top bar shows **v2.57** (reload twice if it still shows the old version: the PWA cache).
- **Backup first:** Settings > Backups > **Back up now**.

## 1. Live Table (DM + 1–2 players)
- [ ] **Joining:** the DM invites through a join link, the player opens it, pastes the reply back, and both show "Connected".
- [ ] **Shared rolls:** a player rolls an attack, and the DM and the other player see a **roll card** (attack + damage together).
- [ ] **Chat:** a player's chat line reaches everyone.
- [ ] **Whisper:** a player's "to DM" whisper reaches the DM only, never the other player.
- [ ] **Hidden monster rolls:** a DM monster roll stays hidden from players while the Monster rolls switch says hidden; flip the switch and it shows.
- [ ] **Hidden token:** the DM hides a goblin. Players never see its token, its name in the log, or its HP.
- [ ] **Monster health:** a visible monster shows only Healthy / Hurt / Bloodied / Critical / Down to players, with no HP numbers, AC or actions.
- [ ] **Card dealing:** Table Tools > **Deal a card** to one player. Only that player (and the DM) sees it.
- [ ] **Darkness and light:** with the map set to Dark and Vision ON, the DM places a light, and the player's map shows only the lit area. A torch on a PC lights around them.
- [ ] **Darkvision:** a PC with darkvision sees dim instead of black.
- [ ] **Doors:** the DM opens and closes a door, and the player's view updates.
- [ ] **Multi-select:** Shift+click two tokens and drag them together, and the players see both move. Also try box-drag selection and arrow keys.
- [ ] **Reconnect:** a player closes the tab and rejoins with "Rejoin invite", and gets the same seat and token.
- [ ] **Remote:** one player on another network, such as a phone hotspot. Note the path label it shows.

## 1b. A full fight (new since v2.10, never played by hand)
- [ ] **Conditions:** cast Hold Person on a bandit. It is Paralyzed on the token, and the repeat save rolls by itself on Next Turn.
- [ ] **Creature type:** cast Hold Person on a skeleton. The app says it has no effect, and no slot is spent.
- [ ] **Second failed save:** a cockatrice bites a character: Restrained, then Petrified if the next save fails.
- [ ] **Fails by 5 or more:** a drow's poisoned hit can also leave the target Unconscious, and damage wakes them.
- [ ] **Range:** an attack from too far away is refused and spends nothing.
- [ ] **Concentration:** the DM damages a concentrating player, and the prompt appears on that player's laptop.
- [ ] **0 HP:** a hit on a character at 0 HP adds a death save failure on their own sheet.
- [ ] **End of the fight:** the console shows the XP and each character's share.
- [ ] **Rests on the map:** Short and Long Rest work in Unified's Tactical VTT view.
- [ ] **Battlemap combat actions:** Disengage (suppresses OA except Sentinel), Dodge (DEX save advantage), Help (attack advantage), Ready (inline trigger/action form + **Trigger Ready** spends reaction), Hide, Utilize, Escape Grapple, Shove (Push), **Elev (ft)** 3D distance, and **Clear Curse** (blocks Long Rest healing while Mummy Rot is active).
- [ ] **Mounted combat (v2.31–v2.32):** mount/dismount spends half speed; size/reach warnings log without blocking; moving a mount drags nested riders; moving a rider alone auto-dismounts (and clears dangling `mountedOnId`); knocking a mount prone/0 HP shows the forced-dismount **Save (DC 10)** prompt; mount dropdown hides indirect cycle targets; non-hidden mounts/dismounts sync to peers via `token_mount`.
- [ ] **Water, breath & suffocation (v2.31–v2.32):** grounded tokens in `water` cells show the `In Water` / `Nr` badge and step `chokeRoundsRemaining` on turn start using PC/monster CON modifier (Amphibious / Water Breathing exempt); at `0` rounds left, DM sees the **Suffocating — Drop to 0 HP** prompt (subtracting HP + temp HP); submerged targets resist fire damage.
- [ ] **Squeezing & swim movement parity (v2.32):** drag cue and deducted `movementUsedFeet` match for `Squeezing` (additive `+gridFeet` per step with difficult terrain) and swimmers in water (normal cost); `enemyBeside` stays 5 ft even on 10 ft/square grids.

## 2. Session replay
- [ ] **Session numbers:** the DM presses **Start session** while a player is connected, and the player's top bar also shows REC with the same session number.
- [ ] **Record and end:** play a few rounds (moves, damage, fog, a hidden monster), then **End session**.
- [ ] **DM replay:** in the DM's Session Replay, scrub, play at 1×, 8× and Fast, and use jump to next roll. Then switch to Player view: the hidden monster never shows.
- [ ] **Player replay:** the same session on the player's computer has no hidden monster at any point.
- [ ] **Reload:** reload mid-session and recording carries on.
- [ ] **Old logs:** older game logs from before v1.47 show up as "Game log only" sessions.

## 3. Character sheet
- [ ] **Class choices:** level up a Fighter, Warlock, Sorcerer, Rogue and Bard, and check the class choices (fighting style, invocations, metamagic, expertise) match your rulebook counts.
- [ ] **Spell limits:** a warning shows when a character has too many prepared, known or cantrip spells.
- [ ] **Magic item bonuses:** equip and attune an SRD item (Ring of Protection, Gauntlets of Ogre Power, Bracers of Defense), and the AC, saves or STR change.
- [ ] **Carrying capacity:** turn it on in house rules, and the load and speed change.
- [ ] **Description tab:** it saves. In Modular Grid, the Description and Companions widgets can be added.
- [ ] **Companions:** add a familiar, roll its attack (a roll card appears), and send it to the encounter.
- [ ] **New Character:** make a character with Vanguard or Wodewose (or a pack class), then level them up.
- [ ] **Macros:** add a quick-roll button ("Stealth 1d20+5") and click it.

## 4. DM tools
- [ ] **Roll tables and decks:** make your own table and deck, roll and draw, and reshuffle the discards.
- [ ] **Homebrew builder:** build a monster, spell and item, and use them in an encounter or on a sheet.
- [ ] **Encounter generator:** generate Easy / Hard / Deadly for your real party, and check the ratings feel right.

## 5. Data and printing
- [ ] **Backup folder:** Settings > Backups > choose a folder, and a file appears. Close and reopen the browser, then "Resume".
- [ ] **Restore:** "Restore > Replace everything" from that file works, with replays included.
- [ ] **Printing:** a real paper print of a character sheet (3 pages) and spell cards. Check the card size and cut lines.
- [ ] **Update from compendium:** approve a content fix on an item, then use the sheet item's "Update available" button.

## 6. Private pack
- [ ] **Converter:** convert a few entries from one of your books with the converter GUI ("Write into pack folder") or `--pack D:\Workspace\dnd-forge-pack-books`.
- [ ] **Push and check:** push the pack (it's private), and the pack's GitHub check passes.
- [ ] **Install:** install it in the app (Packs > install from GitHub, with a token that can read private repos), and the entries show up in the compendium.
- [ ] **Campaign pack:** link it as a campaign pack, and a connected player receives it.

## 7. Recent additions (v2.34–v2.57)
- [ ] **Right-click context menus & Settings deep links (v2.57):** right-click the scrolling ticker (toggle two feeds in one open menu, verify the last active feed cannot be unchecked, switch speed & Style `Ticker`/`Bar`/`Compact`, click **Interface layout settings…**), press `Shift+F10` on the strip/ticker, verify `Shift+Right-Click` preserves the native browser menu, and check context menus on sheet rows, combatant cards, battlemap tokens, Table Tools decks, Companions, and Conditions.
- [ ] **Weapon mastery & reactions (v2.34–v2.35):** attack with a weapon that has mastery, and verify reaction prompt banners fire and dismiss cleanly; confirm 2024 Bastion orders and group skill checks log cleanly.
- [ ] **Icons & pictures (v2.50):** add a custom icon/image in Homebrew Builder or the inspector and verify it renders and persists across reload.
- [ ] **Unified nav & VTT vitals (v2.51):** in Unified Command, check the top nav bar and collapsing/expanding VTT vitals.
- [ ] **Beyond Classic ticker (v2.52, v2.56):** check scrolling feeds (including **HP** and **Inspiration**), speed control, and Customize modes.
- [ ] **Theme Studio split & preview sandbox (v2.53, v2.56):** change semantic button colors and recolor overrides; verify the preview sandbox updates immediately and persists across reload.
- [ ] **Turn reminders & dice tray (v2.56):** verify turn reminders appear at turn start and the dice tray overlay opens, rolls, and closes cleanly.
- [ ] **VTT doors, secret doors & elevation (v2.56):** draw doors/windows/secret doors, check Player View masking (secret doors never leak), and verify elevation affects 3D distance.
- [ ] **Encounter risk strip & Binder backlinks (v2.56):** open Encounter Builder to verify the risk strip and CR calculation (no NaN), and check `[[wiki]]` backlinks in the Campaign Binder.
- [ ] **Session recap & Life Drain/Harm (v2.54, v2.56):** generate a replay recap via `buildRecap`, and verify `Clay Golem`/`Wight`/`Harm` max HP reduction caps healing and restores on Long Rest.
- [ ] **D&D Beyond PDF importer (v2.56):** run a real exported DDB PDF through the importer and confirm custom content matches in `mine > SRD > free5e` order.

## Notes
Write anything that broke or felt clunky here, one line each. That list becomes the next round of fixes.
