# Custom Content Drop-In & AI Formatting Guide

Drop any `.json` file into the matching subfolder below and **Sidereroll** will automatically load it on startup (no TypeScript or code edits needed):

| What you are adding | Drop `.json` file into |
| :--- | :--- |
| **Monsters / NPCs / Bosses** | `src/custom-content/monsters/<slug>.json` |
| **Weapons, Armor, Shields, Magic Items, Gear** | `src/custom-content/items/<slug>.json` |
| **Spells** | `src/custom-content/spells/<slug>.json` |
| **Feats, Class Features, Backgrounds, Species** | `src/custom-content/features/<slug>.json` |
| **Full Player Characters** | `src/custom-content/characters/<slug>.json` |

Reference templates live in `src/custom-content/_templates/` (they are **not** auto-loaded into the app).

---

## Copy-Paste AI Prompt

Paste this prompt along with any raw D&D 5e stat block, item, spell, feat, or character sheet into any AI:

```text
Convert the following D&D 5e content into a single valid JSON object matching Sidereroll's schema.
Rules:
1. Output ONLY raw JSON (no markdown fences, no commentary).
2. Include a unique kebab-case "id" (e.g. "custom-mob-shadow-drake").
3. Set "ruleset" to "2014" or "2024".
4. Choose the exact schema for the entity type:

- MONSTER (save to src/custom-content/monsters/<slug>.json):
  {
    "id": "custom-mob-<slug>",
    "name": "Monster Name",
    "category": "monster",
    "source": "Homebrew",
    "ruleset": "2014",
    "monsterMeta": {
      "ac": 15,
      "hp": 65,
      "dexModifier": 2,
      "cr": "3",
      "size": "large",
      "creatureType": "dragon",
      "abilities": { "str": 18, "dex": 14, "con": 16, "int": 8, "wis": 12, "cha": 10 },
      "speeds": "40 ft, Fly 60 ft",
      "saves": "DEX +4, CON +5",
      "skills": "Perception +5, Stealth +4",
      "resistances": ["fire"],
      "immunities": ["poison"],
      "conditionImmunities": ["poisoned"],
      "vulnerabilities": [],
      "senses": "Darkvision 60 ft, Passive Perception 15",
      "legendaryActionsMax": 0
    },
    "activities": [
      {
        "id": "act-bite",
        "name": "Bite",
        "type": "attack",
        "actionEconomy": "action",
        "attackBonusFormula": "6",
        "damageFormula": "2d8+4",
        "damageType": "piercing"
      },
      {
        "id": "act-breath",
        "name": "Flame Breath (Recharge 5-6)",
        "type": "save",
        "actionEconomy": "action",
        "saveAbility": "dex",
        "saveDcFormula": "14",
        "damageFormula": "6d6",
        "damageType": "fire"
      }
    ],
    "entries": ["Multiattack: Makes two Bite attacks."]
  }

- ITEM / WEAPON / ARMOR (save to src/custom-content/items/<slug>.json):
  category must be one of: "weapon" | "armor" | "shield" | "gear"
  For weapons include activities[0] with type "attack", attackBonusFormula "@mod+@prof", attackAbility "str"|"dex", damageFormula "1d8+@mod", damageType "...". Optional "weaponMastery": "Cleave"|"Graze"|"Nick"|"Push"|"Sap"|"Slow"|"Topple"|"Vex".
  Also include "weapon": { "kind": "simple"|"martial", "ranged": false, "properties": [...], "range": { "normal": 20, "long": 60 } (thrown or ranged only), "versatileDamage": "1d10" (versatile only) }. properties: ammunition, finesse, heavy, light, loading, reach, special, thrown, two-handed, versatile. A finesse weapon uses the better of STR and DEX.
  damageType: acid, bludgeoning, cold, fire, force, lightning, necrotic, piercing, poison, psychic, radiant, slashing, thunder (healing for heals).
  Formula tokens: @spell_dc @spell_atk @prof @mod @spell @lvl @cantrip @cantrip(t1|t2|t3|t4) @str @dex @con @int @wis @cha. Nothing else is replaced.
  Tiered cantrip example: "@cantrip(1d8|1d10|1d12|2d6)" picks tier 1/2/3/4 at levels 1/5/11/17 (or "@cantrip(0|1d6|2d6|3d6)").
  Modifier targets: ac.bonus, save.all, speed.walk, initiative, attack.all, attack.ranged, damage.melee, spell.attack, spell.dc, check.all, crit.threshold, ability.<str|dex|con|int|wis|cha>.min. Conditions: wearing_armor, unarmored_no_shield.
  For armor include "acFormula": { "base": 14, "dexCap": 2 } (dexCap: null for light, 2 for medium, 0 for heavy).
  For shields use "category": "shield" and "acFlatBonus": 2 (no acFormula). Armor example: "acFormula": { "base": 14, "dexCap": 2 }.

- SPELL (save to src/custom-content/spells/<slug>.json):
  {
    "id": "custom-spl-<slug>",
    "name": "Spell Name",
    "category": "spell",
    "source": "Homebrew",
    "ruleset": "2014",
    "spellLevel": 3,
    "school": "Evocation",
    "castingTime": "1 action",
    "range": "120 feet",
    "components": "V, S, M",
    "duration": "Instantaneous",
    "concentration": false,
    "ritual": false,
    "prepared": true,
    "activities": [
      {
        "id": "act-cast",
        "name": "Cast Spell Name",
        "type": "save",
        "actionEconomy": "action",
        "saveAbility": "dex",
        "saveDcFormula": "8+@prof+@spell",
        "damageFormula": "8d6",
        "damageType": "fire",
        "upcastDicePerLevel": "1d6",
        "resourceCost": { "poolId": "spell_slot_3", "amount": 1 }
      }
    ],
    "entries": ["Spell description text."]
  }
  Optional activity fields: "upcastStep": 2 (adds upcastDicePerLevel once per 2 slot levels above base, e.g. Flame Blade / Spiritual Weapon) and "damageTypeOptions": ["acid", "cold", "fire", "lightning", "poison", "thunder"] (adds a cast-time element picker).

- FEAT / FEATURE (save to src/custom-content/features/<slug>.json):
  category: "feat" or "feature" (or "background" / "species").
  Optional "rider" (a sheet button that adds to attacks while it is on; also allowed on spells):
    "rider": { "id": "custom-<slug>", "label": "Button text", "mode": "toggle",
               "appliesTo": ["melee_weapon_attack"], "damageBonus": "1d6", "damageType": "lightning" }
  appliesTo values: weapon_attack, melee_weapon_attack, ranged_weapon_attack, finesse_or_ranged_weapon_attack,
  spell_attack, any_attack. Use "attackBonus" for a bonus to the attack roll (Bless: "1d4"), "damageBonus" for damage.
  "scale": { "className": "Rogue", "table": { "1": "1d6", "3": "2d6" } } with "damageBonus": "@scale" scales by class level.
  damageType is a note on the roll card only (the damage keeps the attack's own type). See docs/PACK_GUIDE.md "Riders".

- CHARACTER (save to src/custom-content/characters/<slug>.json):
  Follow src/custom-content/_templates/character.json.

Here is the content to convert:
<PASTE RAW STAT BLOCK / ITEM / SPELL / CHARACTER HERE>
```

---

## Themes & Modular Layouts (`themes/` & `layouts/`)

- **Custom Themes (`src/custom-content/themes/<slug>.json`)**: Export from **Theme Studio -> Share Setup -> Download Setup .json** or drop a `ThemeDefinition` JSON file directly into `src/custom-content/themes/`.
- **Custom Layouts (`src/custom-content/layouts/<slug>.json`)**: Drop a `WorkspaceLayoutConfig` JSON file directly into `src/custom-content/layouts/` to make it available in the **Theme Studio -> Layouts & Share Setup** preset list.
