# Pack guide: making content for Sidereroll

This guide is for people who write content (spells, monsters, items, feats, characters, campaign notes) and want to load it into Sidereroll. For using the app, see [USER_GUIDE.md](USER_GUIDE.md). For code, see [../AGENTS.md](../AGENTS.md).

There are two ways to bring content in:

1. **A pack**: a GitHub repository with a `pack.json` and content files. Players install it from the app (Packs tab), and it can be updated or removed cleanly. This is the normal route.
2. **Built-in content** (maintainers only): JSON files in `src/custom-content/` that ship inside the app. See [Built-in content](#built-in-content-maintainers).

You can also paste or upload single files in the app without a pack (see [Importing single files](#importing-single-files)).

## Quick start

1. Open <https://github.com/Solopass/dnd-forge-pack-template> and click "Use this template" (or copy the folder).
2. Edit `pack.json`, replace the examples with your content, push.
3. In the app: **More ▾ > Content & packs…** > **SRD & DLC Packs** tab > **Add pack from GitHub** > `your-name/your-repo` > **Add pack** > review the import preview > **Import**.

## pack.json (format `dnd-forge-pack@1`)

```json
{
  "format": "dnd-forge-pack@1",
  "id": "example-pack",
  "name": "Example Pack",
  "version": "0.1.0",
  "author": "Your name",
  "license": "CC-BY-4.0",
  "ruleset": "any",
  "description": "One line about the pack.",
  "requires": [],
  "content": ["monsters/*", "spells/*", "items/*", "features/*"],
  "characters": ["characters/*.json"],
  "campaign": "campaign.json"
}
```

| Field | Required | Meaning |
|---|---|---|
| `format` | yes | Exactly `"dnd-forge-pack@1"`. |
| `id` | yes | Lower-case letters, digits and hyphens, starting with a letter or digit, up to 63 characters. Namespaces your entity ids. |
| `name` | yes | Display name; also the default "source" label of entries. |
| `version` | yes | Your own version text (a number is accepted and read as text). |
| `author`, `license`, `description` | no | Text. Shown in the Packs list (`license`). |
| `ruleset` | no | `"2014"`, `"2024"` or `"any"`. `"2014"`/`"2024"` becomes the default ruleset for entries that do not state one. |
| `requires` | no | Ids of other packs this one builds on. Informational: if one is not installed, references into it are skipped with a warning. |
| `content` | one of the three | File paths or globs of content files. |
| `characters` | one of the three | File paths or globs of character files. |
| `campaign` | one of the three | A file path (campaign binder entries). |
| `classes` | no | Whole classes (see Classes below). |
| `rollTables`, `decks` | no | Rollable tables and card decks (see Roll tables and decks below). |

Paths are relative to the repo root. Absolute paths, drive letters and `..` are rejected. Globs: `*` matches within a folder, `**` across folders, `?` one character. Every problem in `pack.json` is reported with the field it concerns.

Without a `pack.json` the pack doctor (below) treats every `.json`, `.md`, `.markdown`, `.csv`, `.tsv` and `.txt` file as content ("loose files"). An old `campaign-pack.json` (v0 manifest) is still read.

## Folders

The layout is free; `pack.json` lists what to read. The template uses:

```
pack.json
monsters/   spells/   items/   features/   characters/   images/
```

The category of an entry comes from the entry itself (`"category"`). Where the file cannot say (Markdown statblocks, CSV), the **folder or file name** is used as a hint: a path containing `spell` gives spells, `monster`/`creature`/`bestiary` monsters, `feat` feats, `background` backgrounds, `species`/`race` species, `infusion` infusions, `feature`/`class` features, `weapon` weapons, `armor`/`armour` armor; anything else is gear. Keep Markdown statblocks in a folder named `monsters/`.

README, LICENSE, CHANGELOG, CONTRIBUTING and CODE_OF_CONDUCT files are skipped; images and other binaries listed under `content` are skipped with a warning.

## Supported file formats

The importer looks at what is in the file, not at its extension. Every format ends in one of three states per entry: accepted, accepted after automatic repair (listed as notes), or rejected with a reason. Nothing is half-imported.

- **Sidereroll JSON**: one object or an array per file. Minimal entries:

  ```json
  { "id": "my-pack:steady-hands", "name": "Steady Hands", "category": "feat", "ruleset": "2014",
    "entries": ["Text of the feat."] }
  ```

  A spell with a rollable attack:

  ```json
  { "id": "my-pack:spark-thread", "name": "Spark Thread", "category": "spell", "ruleset": "2014",
    "spellLevel": 1, "castingTime": "1 action", "range": "30 feet", "components": "V, S",
    "duration": "Instantaneous", "concentration": false, "ritual": false,
    "activities": [{ "id": "act-spark", "name": "Spark Thread", "type": "attack",
      "actionEconomy": "action", "attackAbility": "int", "damageFormula": "2d6", "damageType": "lightning" }],
    "entries": ["Make a ranged spell attack. On a hit the target takes 2d6 lightning damage."] }
  ```

  A monster needs `monsterMeta`:

  ```json
  { "id": "my-pack:lantern-moth", "name": "Lantern Moth", "category": "monster", "ruleset": "2014",
    "monsterMeta": { "ac": 12, "hp": 9, "dexModifier": 2, "cr": "1/8", "size": "small", "creatureType": "beast",
      "abilities": { "str": 3, "dex": 14, "con": 10, "int": 2, "wis": 12, "cha": 5 }, "saves": "Dex +4",
      "speeds": "10 ft, Fly 40 ft", "senses": "Darkvision 60 ft, Passive Perception 12" },
    "activities": [{ "id": "act-flutter", "name": "Dusting Wing", "type": "attack",
      "actionEconomy": "action", "attackBonusFormula": "4", "damageFormula": "1d4+2", "damageType": "bludgeoning" }],
    "entries": ["A fist-sized moth whose abdomen glows like a shuttered lantern."] }
  ```

  `abilities` holds the six scores (whole numbers from 1 to 30) and `saves` only the saves the monster is proficient in, written like a stat block (`"Dex +4, Con +6"`). A save that isn't listed uses the score's modifier. Without `abilities`, every save except Dexterity rolls +0. `creatureType` (`"beast"`, `"humanoid (elf)"`) decides whom spells such as Hold Person work on; without it the monster is always affected.

  Categories the app knows: spell, weapon, armor, shield, gear, feat, feature, monster, background, species, infusion (and characters, below). Use the template repo's example files as the reference for field names.
- **5e.tools JSON** (spell, monster, item, feat bundles and base-item lists).
- **Markdown**: a statblock (`**Armor Class** 12`, `**Hit Points** 27`, ability line, `**Challenge** 1`, `***Name.*** *Melee Weapon Attack:* +4 to hit ... 9 (2d6 + 2) necrotic damage.`), or a page with `# Name` followed by `Type: weapon`-style lines and text, or Free5e-style Markdown (`[_metadata_:...]` lines, tables).
- **CSV / TSV**: tables of gear, weapons, armor or spells (quote-aware; cells may contain commas and line breaks).
- **Backup bundles** (a Sidereroll "Export Full Backup" file) are recognised, but belong in the app's import, not in a pack.

Odd values are repaired on import and listed as notes: fractional or "CR 5 (1,800 XP)" challenge ratings, dice written "1d8 + 3", 5e.tools tags such as `{@b x}`. Entries the importer cannot understand are rejected with a reason (for example a monster with no `monsterMeta`, an unknown category).

Rolls: `damageFormula`, `attackBonusFormula`, `saveDcFormula` and `upcastDicePerLevel` use dice formulas such as `2d6+4`; ability tokens look like `@str` (the autofix turns `2d6+STR` into `2d6+@str`).

## Ids and namespacing

- Give entries an `id` of the form `<pack id>:<slug>` (`my-pack:lantern-moth`) when you want stable ids. Characters refer to items, features and spells by id.
- Entries **without** an id get `<pack id>:<slug of the name>` at install time. Two entries with the same name in one pack get the category (and then a counter) appended.
- Ids must be unique inside the pack. Two packs can both contain an "Alert" because the ids differ.
- Every installed entry remembers its pack (`packId`, `packVersion`, `packRef`), so uninstalling removes exactly that pack's entries.

## Characters

Character files are JSON (one character or an array). The simple shape the template uses:

```json
{ "id": "my-pack:char-mira", "name": "Mira Lampwright", "ruleset": "2014", "level": 1,
  "species": "Human", "background": "Guild Artisan",
  "classes": [{ "name": "Fighter", "level": 1, "hitDie": "d10" }],
  "abilities": { "str": 15, "dex": 13, "con": 14, "int": 10, "wis": 12, "cha": 8 },
  "hp": { "current": 12, "max": 12, "temp": 0 }, "ac": 16, "speed": 30, "proficiencyBonus": 2,
  "savingThrows": ["str", "con"], "skills": ["athletics", "perception"],
  "equipment": ["my-pack:travelers-lamp"], "features": ["my-pack:feat-steady-hands"], "spells": [] }
```

A feat in `features` may carry its picks: `{ "id": "my-pack:gale-adept", "choices": { "abilities": ["wis"], "skills": ["stealth"], "spellList": "wizard", "spellAbility": "int", "cantrips": ["<spell id>"], "spells": ["<spell id>"] } }` (the same shape the app saves in `featChoices`; `abilities` lists the ability each point goes to). The picks are applied like the Choose dialog does: ability points (capped), skills, expertise, saves, tools and granted spells, and removing the feat later reverses them. A plain id string still works and adds the feat with no picks.

Entries in `equipment`, `features` and `spells` are entity ids. They are resolved in this order:

1. the pack's own entities (by the id written in the file, or by the id the install will give it: `<pack id>:<id>`),
2. packs listed in `requires` that are installed,
3. the rest of the compendium (SRD, other packs).

A class named in `classes` may be one of the pack's own classes (see Classes below) or a built-in one: the character takes its slot progression and spellcasting ability from it, so `casterProgression` need not be written in the file. Spell slots and class resource pools are filled in when the character is imported.

A pack's characters are added once. A character that is already saved in the app (same `id`) is the player's copy: updating or reinstalling the pack does not write over it. To get the pack's version again, delete the character first.

A reference that cannot be resolved is skipped with a warning. A reference into a `requires` pack that is not installed is skipped and reported once per pack ("Required pack ... is not installed").

## Images and Icons

`imageUrl` (also read from `image`, `img`, `portraitUrl`, `tokenUrl`) goes through one check in every importer. The first usable value is kept; an unusable one is dropped and the entry still imports without a picture.

| Form | Accepted | Notes |
|---|---|---|
| `https://host/pic.png` | yes | Any web host; sent without a referrer. Hotlinked pictures can disappear. |
| `http://localhost...`, `http://127.0.0.1...` | yes | Development only; any other `http://` is dropped. |
| `./images/pic.png` | yes | In a pack: turned into the raw GitHub URL of the pack's repo at the pinned commit. `..` is refused. |
| `data:image/png`, `jpeg`, `webp`, `gif`, `svg+xml` with `;base64,` | yes | What in-app uploads produce. |
| `javascript:`, `file:`, `//host/...`, root paths (`/img/x.png`), bare file names | no | Dropped. |

- Optional `"icon"` (also read from `iconUrl`) accepts any built-in SVG icon key (e.g. `sword`, `axe`, `bow`, `dagger`, `hammer`, `staff`, `wand`, `shield`, `armor`, `ring`, `potion`, `bag`, `coin`, `tool`, `instrument`, `sparkles`, `flame`, `bolt`, `snowflake`, `skull`, `droplet`, `leaf`, `sun`, `moon`, `eye`, `heart`, `book`, `scroll`, `star`, `crown`, `compass`, `flag`, `user`, `users`, `feather`, `dragon`, `beast`, `ghost`, `gem`, `dice`, `cards`, `table`, `map`, `key`, `trap`) or any image reference accepted above. Compact list rows prefer `icon`; larger boxes prefer `imageUrl` and fall back to `icon`.
- Optional `imageUrl` and `icon` are also accepted on pack `classes`, `subclasses`, `rollTables`, `decks`, and deck cards.
- Optional `"artCredit": "Art by Name, CC BY 4.0"` (one line, up to 200 characters) is shown under the picture in the Inspector.
- A picture that fails to load shows the entry's icon (and initials in the Inspector) instead.
- Not built: keeping pack images offline.
- Only publish art you have the right to publish.

## Licensing (public repos)

A public pack repo may contain only content you have the right to publish: your own work, or material under an open licence (for example the 5e SRD under CC-BY-4.0, with attribution). Text from purchased books belongs in a private repo (the app can read a private repo with a GitHub token; see USER_GUIDE, Packs). Set `license` in `pack.json` to what applies. The template itself is CC-BY-4.0.

## Validating: the pack doctor

Run from a checkout of this app (`bun install` first):

```
bun run content:validate --pack path/to/your-pack
```

It reads the folder the way an install does and prints the manifest kind, counts (accepted, repaired, rejected, unreadable), the most common repairs, rejections with reasons, and warnings. Exit code 1 if anything is rejected or unreadable, if `pack.json` has problems, or if nothing could be imported; 0 otherwise. Repaired entries are fine but worth a look.

`bun run content:validate` with no arguments validates the app's own built-in content instead (below).

## Quality report

```
bun run content:report --pack path/to/pack [--out CONTENT_REPORT.md] [--against other-pack-folder ...]
```

Writes a Markdown report (to stdout, or to `--out`): a 0-100 score per entry, the most common problems, and entries that clash with the built-in SRD data or with the packs given by `--against`. Scoring only looks at fields the app stores (for example a spell without level, class list, components, range, duration or any activity; OCR-looking names such as glued words). It always exits 0; it is advice, not a gate.

## Safe auto-fix

```
bun run content:validate --pack path/to/pack --fix
```

Rewrites **JSON files only** (not `pack.json`, `campaign-pack.json` or files under `characters/`), using an allow-list of repairs that never change meaning:

| Code | What it does |
|---|---|
| `cr-fraction` | Challenge rating `0.25`, `0.5`, `"CR 5"`, `"5 (1,800 XP)"` becomes `"1/4"`, `"1/2"`, `"5"`. |
| `dice-format` | `"1d8 + 3"`, `"1D8"` becomes `"1d8+3"`; `"2d6+STR"` becomes `"2d6+@str"`. |
| `id-slug` | An entity without an id gets `<pack id>:<slug of name>` (skipped when the name would clash). Needs a manifest. |
| `format-tags` | 5e.tools tags `{@b x}`, `{@atk mw}`, `{@filter ...}` in text become plain text (roll tags stay). |
| `encoding` | Removes a byte-order mark and CRLF line endings; the file is rewritten as 2-space JSON with a trailing newline. |

Markdown, CSV and text files are never edited; the command lists those with pending repairs as "fixable by hand". Everything else (unit guesses, dropped fields, category guesses, missing stats) stays a human decision. After fixing, it runs the pack doctor.

## Classes (`classes`)

`pack.json` may define whole classes. They appear in Level-Up, New Character and the sheet's "Add / Level Class" list, next to the built-in ones.

```json
"classes": [
  {
    "name": "Tidecaller",
    "hitDie": 8,
    "casterProgression": "full",
    "primaryAbility": "wis",
    "saveProficiencies": ["wis", "cha"],
    "skills": { "choose": 2, "from": ["nature", "survival", "insight"] },
    "startingEntityIds": ["my-pack:tide-staff"],
    "grantsByLevel": { "1": ["my-pack:tide-sense"], "3": ["my-pack:riptide"] },
    "subclasses": [{ "name": "Deep Current", "summary": "Pressure and dark water." }],
    "resourcePools": [{ "id": "tide-surge", "name": "Surge", "recovery": "short_rest", "minLevel": 2, "maxByLevel": { "2": 1, "5": 2 } }]
  }
]
```

| Field | Required | Meaning |
|---|---|---|
| `name` | yes | Class name on the sheet. Matched without regard to case. A built-in class (Fighter, Wizard, ...) cannot be replaced by a pack; a pack class wins over the built-in Free5e extras (Vanguard, Wodewose). The first pack that names a class wins. |
| `hitDie` | yes | 6, 8, 10 or 12. Drives HP gain at Level-Up (average, or the rolled die). |
| `casterProgression` | no | `none` (default), `full`, `half` (slots from level 2), `half_up` (slots from level 1), `third`, `pact`. Spell slots on the sheet follow it, also when multiclassing. |
| `spellcastingAbility` | no | `str`, `dex`, `con`, `int`, `wis` or `cha`: the ability this class casts with (spell save DC and spell attack). Without it the sheet guesses from the class name. |
| `primaryAbility` | no | Used for the suggested ability array of New Character (default: the first saving throw). |
| `saveProficiencies` | no | Ability keys `str dex con int wis cha`. |
| `skills` | no | `choose` and the `from` list (keys such as `animal_handling`, `sleight_of_hand`). The first `choose` skills are ticked on a new character. |
| `startingEntityIds` | no | Entities added to a new level-1 character. |
| `grantsByLevel` | no | Entities added when the class reaches that level (New Character adds every level up to the starting level; Level-Up adds the level just reached). |
| `featLevels` | no | Levels where the class gains an Ability Score Improvement or feat, e.g. `[4, 6, 8, 12, 14, 16, 19]`. Default `[4, 8, 12, 16, 19]`. In the 2024 rules the level-19 slot is an Epic Boon. |
| `subclasses` | no | Names (and a one-line summary) offered at the subclass prompt. Full subclasses with grants and pools still go in the top-level `subclasses` with `parentClass` set to this class. |
| `resourcePools` | no | Class pools, same fields as a subclass's `resourcePools`. |

Not covered by a class definition: cantrips known and spells prepared for pack classes (the sheet shows no limit), per-level class choices (fighting styles, invocations), the level at which the subclass is chosen (Level-Up asks from level 2), unarmored defense and armor/weapon proficiencies. Spells are tied to a class through their own `classes` field or through `spellLists` keyed by the class name.

An unknown class on a sheet (a pack that is not installed) no longer turns into another class: Level-Up says "Unknown class" and keeps Apply off until a pack defining it is installed.

## Class spell lists (`spellLists`)

`pack.json` may carry `"spellLists": { "artificer": ["Cure Wounds", "my-pack:catapult"] }`: extra spells for a class (spell names or ids). Level-Up offers them to characters of that class even when the spells carry no class list. The in-app **Class spell lists** editor (Compendium dialog) builds one and **Export to pack.json** writes the JSON to paste here; `content:patch` can also merge `{"spellLists": {...}}` into `pack.json`.

## Roll tables and decks (`rollTables`, `decks`)

`pack.json` may carry rollable tables and card decks. They show up in the **Table Tools** panel (DM Studio, or the Modular Grid block) next to the built-in examples and the player's own homebrew ones, labelled with the pack name.

```json
{
  "rollTables": [
    {
      "name": "Rumors of the marsh",
      "formula": "1d6",
      "rows": [
        { "weight": 3, "text": "The old mill is haunted." },
        { "weight": 2, "text": "A toll-keeper sells maps that are wrong on purpose." },
        "A boat left a trail of lanterns, then vanished."
      ]
    }
  ],
  "decks": [
    {
      "name": "Omens",
      "cards": ["The Crow", { "name": "The Lantern", "text": "A door you did not see is open." }, { "name": "The Empty Chair", "count": 2 }]
    }
  ]
}
```

- **Table:** `name` (required), `rows` (required, up to 200; a row is a text string or `{ "text", "weight"? }`), `id` (optional; defaults to a slug of the name), `formula` (optional `NdS` or `NdS+K`, e.g. `1d20`, `2d6`, `1d100`). With a formula the dice are rolled and rows cover consecutive values starting at the formula's lowest result, `weight` values each, so the weights should add up to the number of possible results. Without a formula a row is picked at random in proportion to its weight. A result outside the rows lands on the first or last row. Texts are cut at 400 characters.
- **Deck:** `name` and `cards` (required, up to 120 cards after copies). A card is a name string or `{ "name", "text"?, "count"? }`; `count` makes copies.
- **The pack doctor** (`bun run content:validate --pack <dir>`) reports a table with no rows, a bad formula, a deck with no cards or a duplicate id as a `pack.json` problem (the pack would not install), and warns when a table's weights do not fill its formula.
- Homebrew tables and decks made in the app are not in a pack: they are kept in the app's local records `my-roll-tables` and `my-decks`, which the Packs list hides, and they are part of backups.

## Fields and allowed values

The app reads a fixed set of values. A value outside the set is not an error (the entry is kept), but it does nothing, so the import preview and `content:validate` report it. The lists below are the same ones the app uses (`src/engine/content-vocabulary.ts`); a test keeps this section in step with them.

### Formula tokens

Formulas (`attackBonusFormula`, `saveDcFormula`, `damageFormula`, `upcastDicePerLevel`) are dice math with `@tokens`. The sheet replaces each token with a number before rolling. A token is matched by its start, so `@cantripd10` is `@cantrip` followed by `d10`.

| Token | Meaning |
|---|---|
| `@spell_dc` | The character's spell save DC. |
| `@spell_atk` | The character's spell attack bonus. |
| `@prof` | Proficiency bonus. |
| `@mod` | The ability modifier the activity uses (`attackAbility`; for a finesse weapon the better of STR and DEX). |
| `@spell` | The spellcasting ability modifier. |
| `@lvl` | Total character level. |
| `@cantrip` | Cantrip dice tier: 1, 2, 3 or 4 at levels 1, 5, 11 and 17. |
| `@str` `@dex` `@con` `@int` `@wis` `@cha` | One ability modifier. |

Examples: weapon attack `@mod+@prof`; weapon damage `1d8+@mod`; save DC `8+@prof+@spell`; cantrip damage `@cantripd10`; healing `1d8 + @spell`; spell attack `@spell_atk`. `upcastDicePerLevel` is plain dice added per slot level above the spell's level: `1d6`.

### Modifier targets and conditions

`modifiers` is a list of `{ "target", "value", "condition"? }`. Instead of `value` a modifier may carry a `formula` (formula tokens, whole numbers, `+` and `-`; no dice) on the targets `ac.bonus`, `save.all`, `speed.walk`, `initiative`, `attack.all`, `attack.ranged`, `damage.melee`, `spell.attack`, `spell.dc` and `check.all`: `{ "target": "initiative", "formula": "@prof" }` is the 2024 Alert feat. An unknown target or condition is dropped on import, with a note.

| Target | Effect |
|---|---|
| `ac.bonus` | Adds to AC. |
| `ac.min` | AC can't be lower than the value (Barkskin). The total is topped up to it and shown as its own line. |
| `save.all` | Adds to every saving throw. |
| `speed.walk` | Adds to walking speed (feet). |
| `initiative` | Adds to initiative. |
| `attack.all` | Adds to every attack roll. |
| `attack.ranged` | Adds to ranged weapon attack rolls. |
| `damage.melee` | Adds to melee weapon damage. |
| `spell.attack` | Adds to spell attack rolls. |
| `spell.dc` | Adds to spell save DCs. |
| `check.all` | Adds to every ability check. |
| `crit.threshold` | The natural roll a weapon attack crits on: `value` 19 means 19-20 (the lowest value wins). |
| `hp.perLevel` | Adds `value` to the maximum HP for every character level (Tough: 2). Applied when the entry is added to or removed from the sheet, and counted by Level-Up and the character builder. |
| `ability.<key>.min` | Your score is at least `value` (for example `ability.str.min` with 19). `<key>` is `str`, `dex`, `con`, `int`, `wis` or `cha`. |

**On a spell**, `modifiers` and `acFormula` are the spell's effect: they count only while the player has switched the effect on with the spell's **Effect** button on the sheet (never just because the spell is prepared), and show by the spell's name in the AC breakdown. A long rest switches every effect off.

Conditions: `wearing_armor` (applies only while armor is worn) and `unarmored_no_shield` (only with no armor and no shield). A modifier with an unknown condition is removed, because it would otherwise apply all the time.

```json
{ "id": "my-pack:ring-of-guard", "name": "Ring of Guard", "category": "gear", "modifiers": [{ "target": "ac.bonus", "value": 1 }, { "target": "save.all", "value": 1, "condition": "wearing_armor" }], "activities": [], "entries": ["A plain silver ring."] }
```

### Damage types

`damageType` is one of: `acid`, `bludgeoning`, `cold`, `fire`, `force`, `lightning`, `necrotic`, `piercing`, `poison`, `psychic`, `radiant`, `slashing`, `thunder`, and `healing` (for heal activities). Two types may be joined with `+`, `,` or `and` (`piercing + acid`, used by monster bites). Monster actions are not checked.

### Weapons (`weapon`)

A weapon entry (`category: "weapon"`) carries its rules in `weapon`. Without it the sheet guesses ranged and two-handed from the name and text.

| Field | Meaning |
|---|---|
| `kind` | `simple` or `martial`. Decides weapon proficiency: a character whose classes are not proficient attacks without the proficiency bonus. |
| `ranged` | `true` for a ranged weapon (uses DEX). |
| `properties` | Any of `ammunition`, `finesse`, `heavy`, `light`, `loading`, `reach`, `special`, `thrown`, `two-handed`, `versatile`. A `finesse` weapon uses the better of STR and DEX. |
| `range` | Optional `{ "normal": 80, "long": 320 }` in feet (ranged or thrown). |
| `versatileDamage` | Optional dice used when held in two hands, such as `1d10`. |

```json
{
  "id": "my-pack:warden-spear",
  "name": "Warden Spear",
  "category": "weapon",
  "weapon": { "kind": "simple", "ranged": false, "properties": ["thrown", "versatile"], "range": { "normal": 20, "long": 60 }, "versatileDamage": "1d8" },
  "activities": [{ "id": "act-warden-spear", "name": "Warden Spear", "type": "attack", "actionEconomy": "action", "attackAbility": "str", "attackBonusFormula": "@mod+@prof", "damageFormula": "1d6+@mod", "damageType": "piercing" }],
  "entries": ["A balanced spear."]
}
```

### Armor and shields

Armor (`category: "armor"`) has `acFormula`: `{ "base": 14, "dexCap": 2 }` is 14 + DEX modifier up to 2. `dexCap` is `null` for no cap (light armor) and `0` for none (heavy armor). A shield (`category: "shield"`) has `acFlatBonus`, for example `2`, and no `acFormula`. A feature that sets AC without armor (Unarmored Defense) uses `acFormula` with `"extraAbility": "con"` and `"requiresUnarmored": true`; add `"requiresNoShield": true` when a shield also turns it off (the Monk's does, the Barbarian's does not).

```json
{ "id": "my-pack:reef-mail", "name": "Reef Mail", "category": "armor", "acFormula": { "base": 14, "dexCap": 2 }, "activities": [], "entries": ["Medium armor."] }
```

```json
{ "id": "my-pack:reef-shield", "name": "Reef Shield", "category": "shield", "acFlatBonus": 2, "activities": [], "entries": ["A shield."] }
```

### Activity types

| Type | Use it when | Needs |
|---|---|---|
| `attack` | The player rolls to hit (weapon or spell attack). | `attackBonusFormula`; usually `damageFormula` and `damageType`. |
| `save` | A target rolls a saving throw. | `saveAbility` and `saveDcFormula`. |
| `heal` | The text says a creature regains hit points. | `damageFormula` (with `@spell` when the text adds the spellcasting modifier), `damageType: "healing"`. |
| `summon` | The effect creates a creature. | |
| `utility` | Anything else (no roll, or a roll with no damage). | |

A `utility` activity with `damageFormula` and `"autoHit": true` hits every chosen target without an attack roll or a save (Magic Missile). `NdS+K` with K divisible by N is dealt as N darts of `1dS+K/N`, one at a time across the targets; any other formula is rolled once and divided between them.

An `attack` whose hit also forces a saving throw for more damage (a spider's poison) says so in `hitSave`:

```json
{ "id": "act-my-bite", "name": "Bite", "type": "attack", "actionEconomy": "action", "attackBonusFormula": "5", "damageFormula": "1d8+3", "damageType": "piercing",
  "hitSave": { "ability": "con", "dc": 11, "damageFormula": "2d8", "damageType": "poison", "onSuccess": "half" } }
```

| Field | Meaning |
|---|---|
| `ability` | `str`, `dex`, `con`, `int`, `wis` or `cha`. |
| `dc` | A whole number from 1 to 40. |
| `damageFormula` | Plain dice (`2d8`, `3d6+2`): no `@` tokens. A critical hit does not double it. |
| `damageType` | One of the damage types above (one only). The target's defences apply to this damage by this type. |
| `onSuccess` | `half` or `none`. |

On a targeted hit each target rolls its own save, and the attack and this damage are one hit (one HP change, one concentration check). Rolled without a target, the DC and the extra damage are shown on their own line. A condition that comes with the hit goes in `inflicts` (below). A `hitSave` that does not fit these rules is removed with a note and the attack stays.

An activity that puts conditions on its targets can say so in `inflicts`. For a `save` it lands on everyone who fails; for an `attack`, on a hit (after its own save when there is one). Without the field the app reads the usual SRD wording of spells and monster attacks ("or be paralyzed for 1 minute", "has the Prone condition"), so most entries need nothing.

```json
{ "type": "attack", "attackBonusFormula": "+4", "damageFormula": "2d4+2", "damageType": "slashing",
  "inflicts": { "conditions": ["Paralyzed"], "save": { "ability": "con", "dc": 10 }, "rounds": 10, "repeat": "end" } }
```

| Field | Meaning |
|---|---|
| `conditions` | One or more of Blinded, Charmed, Deafened, Frightened, Grappled, Incapacitated, Paralyzed, Petrified, Poisoned, Prone, Restrained, Stunned, Unconscious. |
| `save` | Attacks only: `ability` and `dc` (1 to 40) of the save after the hit. Left out, the hit alone is enough. |
| `rounds` | How long it lasts (10 = 1 minute). |
| `until` | `end_of_target_turn`, `start_of_target_turn`, `end_of_source_turn` or `start_of_source_turn` instead of `rounds`. |
| `repeat` | `end` or `start`: the target saves again on each of its turns. |
| `endsOnDamage` | `true`: any damage ends it. |
| `maxSize` | The largest size it works on (`large`). |
| `concentration` | `true`: it ends with the caster's concentration. |
| `then` | What a failed repeat save turns it into: `conditions`, and optionally `rounds`, `repeat`, `endsOnDamage`, and `permanentOnExpire` (`true`: becomes permanent/indefinite when duration expires naturally, like Flesh to Stone). Needs `repeat`. |
| `tally` | With `then`: how many passed or failed repeat saves settle it (Flesh to Stone: 3). |
| `by5` | What a save failed by 5 or more adds: `conditions`, and optionally `rounds` and `endsOnDamage`. |
| `turnDamage` | Repeating damage rolled at the start or end of each of the target's turns: `{ "dice": "1d10", "type": "fire", "when": "start" }`. Uses resistances, temp HP, concentration checks, and death saves at 0 HP. |

`affects` says whom an activity works on or modifies its save mode: `{ "only": ["humanoid"] }`, `{ "not": ["undead", "elf"] }`, `{ "disadvantage": ["construct"] }`, or `{ "advantage": ["fey"] }`, with the SRD creature types (and `elf`). On a `save` it covers the whole activity, on an `attack` only the conditions of the hit. It is read from the usual wording when left out ("one humanoid", "other than an undead"). A monster's own type goes in `monsterMeta.creatureType` (`"undead"`, `"humanoid (elf)"`).

`multiattack` lets a monster's `Multiattack` action declare structured attack sequences directly: `{ "steps": [{ "actionName": "Bite", "count": 1 }, { "actionName": "Claw", "count": 2 }] }`, or `{ "options": [[...], [...]] }` when the DM chooses between combinations. Without it, the app parses the usual SRD wording automatically and never triggers recharge actions.

A monster's `monsterMeta.conditionImmunities` (`["charmed", "poisoned"]`) keeps those conditions off it. An `inflicts` that names no known condition is removed with a note. Weapons on a character sheet never put conditions on by themselves: their masteries are the player's choice.

A spell that deals damage and names a saving throw or a spell attack should not be `utility`. A `heal` whose text never says a creature regains hit points is reported as `activity-type-mismatch`.

### Resource pool ids (`resourceCost.poolId`)

- `spell_slot_1` to `spell_slot_9`: a spell slot of that level.
- `pact_slot`: a Pact Magic slot.
- Class pools the app creates: `auto_class_action_surge`, `auto_class_arcane_recovery`, `auto_class_bardic_insp`, `auto_class_blood_maledict`, `auto_class_channel_divinity`, `auto_class_defensive_field`, `auto_class_ki`, `auto_class_lay_on_hands`, `auto_class_pact_magic`, `auto_class_rage`, `auto_class_second_wind`, `auto_class_sorcery_points`, `auto_class_wild_shape`.
- Pools a pack's own `classes` or `subclasses` declare in `resourcePools` (their `id`).
- `hit_dice`: the sheet's Hit Dice.

Any other pool id is an `unknown-pool-id` **error** in `content:validate --pack`: no sheet will ever have that pool, so the activity could not be paid for. If the pack lists other packs in `requires`, the pool may come from one of them, so it is only a warning.

### What fails `content:validate --pack`

The check fails (exit code 1, so the pack's GitHub Action goes red) on:

- a manifest problem, a rejected entry or an unreadable file;
- a value outside the lists in this section: an unknown modifier `target` or `condition`, an unknown formula token (`@zap`), an unknown damage type, an unknown rider `appliesTo` value;
- an activity that spends a pool nothing defines (above).

Each is printed as an `Error:` line with the entry's name. Other repairs (a missing action type set to `action`, a bad weight removed) are still only counted as "auto-repaired". Importing the same file inside the app never blocks: the entry is kept and the import preview shows the note.

### Class `spellcastingAbility`

A class in `pack.json` may set `spellcastingAbility` to `str`, `dex`, `con`, `int`, `wis` or `cha` (see Classes above). It sets the ability behind `@spell`, the spell save DC and the spell attack bonus.

### Riders (class buttons)

Give a pack rider an id that starts with your pack id (`my-pack:storm-fury`): riders with the same id share one button and one on/off switch, so a pack rider named `rage` would switch together with the built-in Rage. Dice in a rider are capped at 100 dice of up to 1000 sides, and a spend rider's `baseDice` and `perLevelAbove1` must use the same die.

A feature, feat or spell entry may carry a `rider`: a short data block that gives the sheet a button which adds to attack rolls or damage. The built-in Rage, Sneak Attack, Bless, Hex and Hunter's Mark work this way, and so can anything in a pack, with no code change.

| Field | Meaning |
|---|---|
| `id` | Stable key, for example `my-pack:storm-fury`. Two entries with the same id give one button. |
| `label` | Button text (up to 60 characters). |
| `mode` | `toggle` (on until switched off) or `spend` (a one-off button that spends a spell slot; only the Divine Smite feature uses it). |
| `appliesTo` | Which attacks it adds to. Any of `weapon_attack`, `melee_weapon_attack`, `ranged_weapon_attack`, `finesse_or_ranged_weapon_attack`, `spell_attack`, `any_attack`. |
| `attackBonus` | Dice or a number added to the attack roll, for example `1d4`. |
| `damageBonus` | Dice or a number added to the damage, for example `1d6`, or `@scale`. |
| `damageType` | A note on the roll card (for example `lightning`). The damage keeps the attack's own type. |
| `scale` | `{ "className": "Rogue", "table": { "1": "1d6", "3": "2d6" } }`: the value of `@scale` by class level (1-20). The highest level at or below the character's class level wins. |
| `oncePerTurn` | The toggle switches itself off after an attack roll that used it (Sneak Attack). |
| `spend` | Only with `mode: "spend"`: `{ "poolPattern": "spell_slot", "baseDice": "2d8", "perLevelAbove1": "1d8", "maxDice": "5d8", "damageType": "radiant" }`. |

`@scale` is the one formula token that only riders may use (the sheet resolver does not replace it anywhere else).

Example: +1d6 lightning on melee weapon attacks while the toggle is on.

```json
{
  "id": "my-pack:storm-fury",
  "name": "Storm Fury",
  "category": "feature",
  "source": "My Pack",
  "ruleset": "2014",
  "entries": ["While your fury is up, your melee weapon attacks crackle with lightning."],
  "rider": {
    "id": "my-pack:storm-fury",
    "label": "Storm Fury",
    "mode": "toggle",
    "appliesTo": ["melee_weapon_attack"],
    "damageBonus": "1d6",
    "damageType": "lightning"
  }
}
```

Known limits: a thrown weapon (a Javelin) counts as a melee attack, because the sheet has no thrown mode. `damageType` on a rider is a note only; a second damage type is not rolled separately. Existing sheet copies do not get a new rider until the player uses "Update from compendium".

### Feats (`feat`)

A feat is an entry with `"category": "feat"`. Class features, subclass features, invocations and metamagic options use `"category": "feature"`: only entries that are really feats appear in the Level-Up "Take Feat" list. An optional `feat` object tells the app what kind of feat it is and who may take it:

```json
{
  "id": "gale-adept", "name": "Gale Adept", "category": "feat", "ruleset": "2024",
  "feat": {
    "type": "general",
    "repeatable": true,
    "prerequisite": { "level": 4, "abilities": { "anyOf": [{ "ability": "dex", "min": 13 }] }, "text": "Level 4+, Dexterity 13+" },
    "abilityIncrease": { "points": 1, "from": ["dex", "wis"], "maxPerAbility": 1, "cap": 20 },
    "grants": { "skills": { "choose": 1, "from": ["acrobatics", "stealth"] } }
  },
  "entries": ["..."], "activities": []
}
```

| Field | Meaning |
|---|---|
| `type` | `origin`, `general`, `fighting_style`, `epic_boon` or `other` (the default when missing or unknown). Epic Boons are offered first at the level-19 slot of a 2024 character; fighting styles are picked through the class's Fighting Style choice, not the feat list. |
| `repeatable` | `true`: the feat can be taken again (its second copy gets the sheet id `<id>#2`). Optional `repeatKey` names the choice that must differ (`spellList`). |
| `prerequisite.level` | Total character level, 1 to 20. |
| `prerequisite.abilities` | `{ "anyOf": [{ "ability": "str", "min": 13 }, ...] }`: met when any one entry holds. |
| `prerequisite.spellcasting` | `true`: needs at least one spellcasting class. |
| `prerequisite.proficiency` | `light_armor`, `medium_armor`, `heavy_armor`, `shield` or `martial_weapons`. |
| `prerequisite.text` | The prerequisite as printed. Shown as the reason when a character does not meet it. |
| `abilityIncrease` | `{ "points", "from", "maxPerAbility", "cap" }`: the player hands out `points` ability points among the abilities in `from` (at most `maxPerAbility` on one; `cap` is 20, or 30 for an Epic Boon). The points go to the character's bonus scores, a CON change adds the retroactive hit points, and taking the feat off the sheet puts them back. |
| `grants.skills` | `{ "choose": 3, "from"?: [skill keys] }`: the player picks that many skills (all skills when `from` is missing); already-proficient skills cannot be picked. |
| `grants.expertise` | `{ "choose": 2 }`: picks among skills the character is already proficient in. |
| `grants.saves` | `{ "choose": 1, "from"?: [ability keys] }`: saving throw proficiencies. |
| `grants.spells` | `{ "lists": ["cleric", "druid", "wizard"], "cantrips": 2, "level1": 1, "abilityFrom": ["int", "wis", "cha"], "freeCast": "long_rest" }`: Magic Initiate. The player picks one class list (a pack's `spellLists` count), that many cantrips and level 1 spells from it, and the casting ability. The spells are added to the sheet always prepared and cast with the chosen ability (spell attack and DC use it, whatever the classes say); with `freeCast` the level 1 spell can be cast once a day without a slot (a Free cast pool that a long rest refills; the cast spends it before a slot). They leave with the feat. A repeatable feat with `"repeatKey": "spellList"` needs a different list each time. |
| `grants.tools` | `{ "choose": 1 }`: the player types the tool names. |

A feat that fails its prerequisite stays in the Level-Up list, greyed out with the reason; "Show all" lists it as selectable anyway. When `feat` is missing the app treats the entry as an `other` feat with no prerequisite. The choices (`abilityIncrease`, `grants.skills` / `expertise` / `saves` / `tools`) are asked in the Level-Up "Take Feat" step, in a small dialog after "+ Sheet" in the Compendium, and by the "Choose" button on a sheet feat that is missing them; what was chosen is recorded on the sheet (`featChoices`) and shown by the feat. `grants.armor` and `grants.weapons` are part of the data model but not read yet: they are removed on import for now. Pack classes may set `featLevels` (see Classes) to say where their Ability Score Improvement or feat slots are.

### Quality codes

`content:validate`, `content:report` and the Gaps tab use these codes. They are warnings, not errors.

| Code | Meaning |
|---|---|
| `unknown-modifier-target` | A modifier target or condition the sheet does not read. |
| `unknown-formula-token` | An `@token` in a formula that the sheet does not replace. |
| `rider-unknown-target` | A `rider` whose `appliesTo` has a value the sheet does not know (or none), so its button never applies. |
| `damage-no-type` | An activity has damage but no `damageType`. |
| `cantrip-no-scaling` | The cantrip text scales damage by level, but the formula is fixed (use `@cantripd10`). |
| `heal-no-mod` | The healing text adds the spellcasting modifier, but the formula has no `@spell` or `@mod`. |
| `activity-type-mismatch` | A heal that never says hit points are regained, or a damaging save/attack spell typed `utility`. |
| `feat-no-type` | A feat has no `feat` data (type, prerequisite, what it gives). |
| `feat-prereq-text-only` | The feat's prerequisite is text only (no level, ability, spellcasting or proficiency data), so Level-Up cannot check it. |
| `spell-no-upcast` | The text adds dice at higher spell levels, but no activity has `upcastDicePerLevel`. |
| `weapon-no-properties` | A weapon has no `weapon` data. |
| `weapon-no-damage` | A weapon has no damage formula. |
| `armor-no-ac` | Armor has neither `acFormula` nor `acFlatBonus`. |
| `spell-no-level`, `spell-no-classes`, `spell-no-components`, `spell-no-range`, `spell-no-duration`, `spell-no-casting-time`, `spell-no-activity` | A spell field is missing (`spell-no-activity`: no cast button). |
| `monster-no-stats`, `monster-no-ac`, `monster-no-hp`, `monster-no-cr`, `monster-no-size`, `monster-no-speed`, `monster-no-senses`, `monster-no-saves`, `monster-no-actions` | A monster field is missing. |
| `item-no-weight` | Weight is missing. |
| `no-description` | The description is empty. |
| `no-image` | No image. |
| `bad-dice` | A dice expression that is not clean. |
| `leftover-tags` | Leftover `{@...}` formatting tags in the text. |
| `name-ocr` | The name looks OCR-damaged. |

## Finding and filling gaps

```
bun run content:gaps --pack path/to/pack [--code item-no-weight,spell-no-classes] [--limit N] [--json]
bun run content:patch --pack path/to/pack patches.json [--dry-run]
bun run content:apply-fixes --pack path/to/pack fixes.json [--dry-run]
```

`content:gaps` prints one short line per gap (`id | category | name | code | the few fields that help`), 60 lines by default with a "N more" count. Codes: `spell-no-classes`, `spell-no-activity`, `item-no-weight`, `no-image`, plus the ones listed under Quality codes in "Fields and allowed values".

`content:patch` takes a patch map `{ "<entity id>": { "weight": 1 } }` (field names or `monsterMeta.<k>` / `activities.<id>.<k>` paths; `null` removes a field; `"spellLists"` merges into `pack.json`). Each entry is checked the way an import would check it: bad paths, unknown ids, values the import would drop and entries that would be rejected are refused with a reason, and nothing is changed for them. Files keep their formatting (indent, line endings, final newline); files holding one entity or an array both work. It prints at most 10 lines: applied, rejected, and the average quality score before and after. `--dry-run` writes nothing.

`content:apply-fixes` takes a file exported from the app (Fixes tab > Export fixes) and writes the **approved** fixes for this pack into its JSON files, so table fixes can travel upstream as a pull request.

## Pack repo workflows (from the template)

The template repo ships two GitHub Actions workflows. Both check out this app (`Solopass/dnd-forge`) and run its CLI against your pack.

- `validate.yml`: on every push and pull request runs `content:validate --pack`, builds the quality report, adds it to the job summary and uploads it as the `CONTENT_REPORT` artifact.
- `autofix.yml`: weekly (and on demand from the Actions tab) runs `content:validate --pack --fix`, refreshes `CONTENT_REPORT.md`, and opens or updates a pull request from the branch `bot/content-autofix`.

For the auto-fix pull request to be created, enable **Settings > Actions > General > Workflow permissions > Allow GitHub Actions to create and approve pull requests** in your pack repo.

## Publishing and installing

1. Push the pack to GitHub (public, or private for content you may not publish).
2. Tag a release or just use a branch; players can pin with `owner/repo@ref` (a tag, branch or commit).
3. Players: Packs tab > Add pack from GitHub. DMs: link it under Campaign packs so players get exactly the DM's pinned commit when they join a Live Table.

## Importing single files

Without a pack: **More ▾ > Content & packs… > Import** has a choice of Paste Markdown, 5e.tools / Backup JSON (also accepts `.csv`, `.tsv`, `.md`, `.markdown`, `.txt`) and D&D Beyond PDF. All of them go through the same pipeline and show the import preview first.

## Converting files

Standalone and bulk file/PDF conversion (PDF, Markdown, CSV, TSV, JSON to Sidereroll entity JSON) lives in the separate `dnd-forge-pdf-converter` repository.

## Built-in content (maintainers)

JSON files in `src/custom-content/` are bundled into the app:

| Content | Folder |
|---|---|
| Spells | `src/custom-content/spells/*.json` |
| Weapons, armor, shields, magic items, gear | `src/custom-content/items/*.json` |
| Monsters / NPCs | `src/custom-content/monsters/*.json` |
| Feats, class features, traits, infusions | `src/custom-content/features/*.json` |
| Pre-built characters | `src/custom-content/characters/*.json` |
| Pictures | `public/images/...`, referenced as `./images/...` |

Each file is one object or an array. Prefer medium-sized files (for example `spells-2024-level-0-3.json`). `bun run content:validate` checks JSON syntax, duplicate ids across built-ins and custom files, required fields (`name`, `category`, `monsterMeta` on monsters), local `./images/...` files that do not exist under `public/`, and spells/weapons without `activities` (warning). CI runs it before every deploy. Do not commit material you may not publish.

Classes, hit dice, spellcasting progression and subclass grants live in `src/engine/classes.ts` (`CLASS_DEFINITIONS`). A new subclass needs its feature and spell JSON files plus an entry in `subclasses` with `grants` referencing those ids.

## Magic variants (+1 / +2 / +3)

On a sheet, weapons, armor and shields have a Magic bonus (+0 to +3) and an optional custom name. So in a pack, ship the base item and let players set the bonus. Compendium entries named "+N X", "X +N" or "X, +N" are folded into their base item when the base exists (same category and ruleset, name equal after dropping the bonus and a trailing "(note)"): they are hidden from search and Add Gear, not deleted. Add a separate "+N" entry only for items with extra effects. The duplicate finder never flags "+N X" as a near duplicate of "X".

## Duplicates and priority (what players see)

Exact duplicates (same normalized name, category and ruleset) are folded into the copy from the highest-priority source: Mine (homebrew, imported, packs) > SRD 2024 > SRD 2014 > Free5e; the order is changeable in Settings. Near duplicates are flagged in the Duplicates tab. Nothing is deleted. To avoid your entry being folded under an SRD copy, give it a different name or set it up as a deliberate variant.

## Fixes

Players and DMs can flag a mistake in any entry and propose a fix in the app; fixes are a separate, reviewable layer and never edit your pack files. See USER_GUIDE, "Report / fix". If your pack changes an entry that has a fix, the fix is shown as "Needs re-review".
