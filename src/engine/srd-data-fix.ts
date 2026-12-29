/**
 * Pure fixers for the built-in SRD JSON (`src/custom-content/{items,spells}`), used by
 * `scripts/srd-data-fix.ts` (which only reads and writes the files) and by the tests.
 *
 * Every fix is idempotent: a second pass over fixed data changes nothing. Spell fixes read only the
 * spell's own text; what is not cleanly parseable is returned in `unparsed` and left untouched.
 * Weapon and armor values come from `srd-weapon-table.ts` / `srd-armor-table.ts` (SRD 5.1 / 5.2, CC-BY 4.0).
 */
import { cleanHitSave } from './hit-save';
import { SRD_AUTO_HIT_IDS } from './auto-hit';
import type { Activity, Affects, CompendiumEntity, HitSave, Inflicts } from '../types/compendium';
import type { AbilityKey } from '../types/core';
import { DAMAGE_TYPES } from './content-vocabulary';
import { RIDER_CATEGORIES, builtinRiderFor } from './class-riders';
import { SRD_PASSIVE_MODIFIERS, srdFeatData } from './srd-feat-data';
import { diceDescribedAsDamage, hasSpellAttackText, savingThrowAbilities, saysRegainsHitPoints } from './content-quality';
import { SRD_SHIELD_AC_BONUS, isSrdShieldName, srdArmorRow } from './srd-armor-table';
import { srdWeaponData, srdWeaponValues } from './srd-weapon-table';

export interface SrdFixReport {
  /** Counts per kind of fix. */
  changed: Record<string, number>;
  /** Things the fixer could not read cleanly; they are left as they were. */
  unparsed: Array<{ id: string; code: string; reason: string }>;
}

export function emptyReport(): SrdFixReport {
  return { changed: {}, unparsed: [] };
}

function bump(report: SrdFixReport, key: string): void {
  report.changed[key] = (report.changed[key] ?? 0) + 1;
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

type Obj = Record<string, unknown>;

/** A copy of `obj` with `key` set; a new key goes right after `after` (or at the end when `after` is absent). */
function withKey<T extends object>(obj: T, key: string, value: unknown, after?: string): T {
  const src = obj as Obj;
  if (key in src) return { ...src, [key]: value } as T;
  const out: Obj = {};
  let placed = false;
  for (const k of Object.keys(src)) {
    out[k] = src[k];
    if (k === after) {
      out[key] = value;
      placed = true;
    }
  }
  if (!placed) out[key] = value;
  return out as T;
}

// ---------------------------------------------------------------------------------------------------
// Weapons, armor, shields

function attackActivityFor(e: CompendiumEntity, ability: AbilityKey, dice: string, damageType: string): Activity {
  return {
    id: `act-${e.id}`,
    name: e.name,
    type: 'attack',
    actionEconomy: 'action',
    attackAbility: ability,
    attackBonusFormula: '@mod+@prof',
    damageFormula: `${dice}+@mod`,
    damageType,
  };
}

function convertToWeapon(e: CompendiumEntity): CompendiumEntity | undefined {
  const v = srdWeaponValues(e.name, e.ruleset);
  if (!v || v.damage === undefined || v.damageType === undefined) return undefined;
  const ability: AbilityKey = v.ranged || v.properties.includes('finesse') ? 'dex' : 'str';
  let out: CompendiumEntity = { ...e, category: 'weapon', activities: [attackActivityFor(e, ability, v.damage, v.damageType)] };
  if (v.mastery) out = withKey(out, 'weaponMastery', v.mastery, 'weight');
  return withKey(out, 'weapon', srdWeaponData(e.name, e.ruleset), v.mastery ? 'weaponMastery' : 'weight');
}

function fixWeapon(e: CompendiumEntity, report: SrdFixReport): CompendiumEntity {
  const v = srdWeaponValues(e.name, e.ruleset);
  const data = srdWeaponData(e.name, e.ruleset);
  if (!v || !data) {
    report.unparsed.push({ id: e.id, code: 'weapon-not-in-table', reason: 'no row in the SRD weapon table' });
    return e;
  }
  let out = e;
  if (!sameJson(out.weapon, data)) {
    out = withKey(out, 'weapon', data, out.weaponMastery ? 'weaponMastery' : 'weight');
    bump(report, 'weapon data filled');
  }
  if (v.mastery && out.weaponMastery !== v.mastery) {
    out = withKey(out, 'weaponMastery', v.mastery, 'weight');
    bump(report, 'weapon mastery filled');
  }
  return out;
}

function fixArmor(e: CompendiumEntity, report: SrdFixReport): CompendiumEntity {
  if (isSrdShieldName(e.name)) {
    const out: Obj = {};
    for (const [k, val] of Object.entries(e as unknown as Obj)) {
      if (k === 'acFormula') out.acFlatBonus = SRD_SHIELD_AC_BONUS;
      else out[k] = val;
    }
    out.category = 'shield';
    if (!('acFlatBonus' in out)) out.acFlatBonus = SRD_SHIELD_AC_BONUS;
    bump(report, 'shield made a shield');
    return out as unknown as CompendiumEntity;
  }
  const row = srdArmorRow(e.name);
  if (!row) {
    report.unparsed.push({ id: e.id, code: 'armor-not-in-table', reason: 'no row in the SRD armor table' });
    return e;
  }
  const want = { base: row.base, dexCap: row.dexCap };
  if (sameJson(e.acFormula, want)) return e;
  bump(report, 'armor AC rule written');
  return withKey(e, 'acFormula', want, 'weight');
}

/** Weapons, armor and shields of one equipment file. */
export function fixEquipment(entities: readonly CompendiumEntity[]): { entities: CompendiumEntity[]; report: SrdFixReport } {
  const report = emptyReport();
  const out = entities.map((e): CompendiumEntity => {
    if (e.category === 'weapon') return fixWeapon(e, report);
    if (e.category === 'armor') return fixArmor(e, report);
    if (e.category === 'gear' && e.id.startsWith('srd24-gear-')) {
      if (isSrdShieldName(e.name)) {
        const out: Obj = {};
        for (const [k, val] of Object.entries(e as unknown as Obj)) {
          out[k] = val;
          if (k === 'weight') out.acFlatBonus = SRD_SHIELD_AC_BONUS;
        }
        if (!('acFlatBonus' in out)) out.acFlatBonus = SRD_SHIELD_AC_BONUS;
        out.category = 'shield';
        bump(report, '2024 gear became shield');
        return out as unknown as CompendiumEntity;
      }
      const row = srdArmorRow(e.name);
      if (row) {
        bump(report, '2024 gear became armor');
        return withKey({ ...e, category: 'armor' as const }, 'acFormula', { base: row.base, dexCap: row.dexCap }, 'weight');
      }
      const weapon = convertToWeapon(e);
      if (weapon) {
        bump(report, '2024 gear became weapon');
        return weapon;
      }
    }
    return e;
  });
  return { entities: out, report };
}

/**
 * Magic weapons whose first line names one SRD weapon ("Weapon (mace), rare") get that weapon's data.
 * "Weapon (any sword)" leaves the base weapon to the owner, so it is reported and left alone.
 */
export function fixMagicWeapons(entities: readonly CompendiumEntity[]): { entities: CompendiumEntity[]; report: SrdFixReport } {
  const report = emptyReport();
  const out = entities.map((e) => {
    if (e.category !== 'weapon') return e;
    const base = /^Weapon \(([^)]+)\)/.exec(e.entries[0] ?? '')?.[1]?.trim();
    const data = base ? srdWeaponData(base, e.ruleset) : undefined;
    if (!data) {
      if (!e.weapon) report.unparsed.push({ id: e.id, code: 'weapon-no-properties', reason: `base weapon "${base ?? '?'}" is not one SRD weapon` });
      return e;
    }
    if (sameJson(e.weapon, data)) return e;
    bump(report, 'magic weapon data filled');
    return withKey(e, 'weapon', data);
  });
  return { entities: out, report };
}

/**
 * Magic shields ("Armor (shield), rare"): category `shield` with `acFlatBonus` = the shield's 2 plus the +N of the name
 * ("Shield +2" = 4) and the standard 6 lb weight when missing. No `magicBonus` and no SRD_ITEM_EFFECTS row, so the bonus counts once.
 * Other magic armor is left alone.
 */
const SRD_SHIELD_WEIGHT = 6;

export function fixMagicShields(entities: readonly CompendiumEntity[]): { entities: CompendiumEntity[]; report: SrdFixReport } {
  const report = emptyReport();
  const out = entities.map((e): CompendiumEntity => {
    if (e.category !== 'armor' && e.category !== 'shield') return e;
    if (!/^Armor \(shield\)/i.test(e.entries[0] ?? '')) return e;
    const plus = /\+\s*(\d)\s*$/.exec(e.name)?.[1];
    const want = SRD_SHIELD_AC_BONUS + (plus ? Number(plus) : 0);
    const needWeight = e.weight === undefined;
    if (e.category === 'shield' && e.acFlatBonus === want && !e.acFormula && !needWeight) return e;
    const next: Obj = {};
    for (const [k, val] of Object.entries(e as unknown as Obj)) {
      if (k === 'acFormula') continue;
      next[k] = val;
      if (k === 'weight') next.acFlatBonus = want;
    }
    next.category = 'shield';
    if (needWeight) next.weight = SRD_SHIELD_WEIGHT;
    next.acFlatBonus = want;
    bump(report, 'magic shield made a shield');
    return next as unknown as CompendiumEntity;
  });
  return { entities: out, report };
}

/** All fixes of one magic item file: weapons, then shields. */
export function fixMagicItems(entities: readonly CompendiumEntity[]): { entities: CompendiumEntity[]; report: SrdFixReport } {
  const w = fixMagicWeapons(entities);
  const sh = fixMagicShields(w.entities);
  const changed: Record<string, number> = { ...w.report.changed };
  for (const [k, n] of Object.entries(sh.report.changed)) changed[k] = (changed[k] ?? 0) + n;
  return { entities: sh.entities, report: { changed, unparsed: [...w.report.unparsed, ...sh.report.unparsed] } };
}

// ---------------------------------------------------------------------------------------------------
// Spells

const TYPE_ALTERNATION = DAMAGE_TYPES.join('|');
const HIGHER_LEVEL_START = /at higher levels|using a higher[- ]level (?:spell )?slot|using a spell slot of \d+(?:st|nd|rd|th) level or higher/i;
const SPELL_MOD_IN_TEXT = /spellcasting (?:ability )?modifier/i;
const ANY_MODIFIER_TOKEN = /@(?:spell|mod|str|dex|con|int|wis|cha)/i;
const CANTRIP_GROWS = /increases? by (\d+d\d+) when you reach (?:5th level|level 5|levels 5)/i;
/** Phrases that state dice per slot level: group 1 = dice, group 2 = the level the rule counts from. */
const UPCAST_PHRASES: readonly RegExp[] = [
  /by (\d+d\d+(?:\s*\+\s*\d+)?) for (?:each|every) (?:spell |slot )*level above (\d+)(?:st|nd|rd|th)?/gi,
  /roll an additional (\d+d\d+) for each (?:spell |slot )*level above (\d+)(?:st|nd|rd|th)?/gi,
  // SRD 5.1 Shatter's text is garbled: "increases by 1d8 for each level of higher spell slot 2"
  /by (\d+d\d+) for each level of higher spell slot (\d+)/gi,
];

/**
 * Spells whose higher-level text adds a projectile ("one more dart for each slot level above"): the extra
 * dice are one projectile's damage. Each rule only applies when the spell's own text says so.
 */
const PROJECTILE_RULES: ReadonlyArray<{ name: string; text: RegExp; formulaFrom?: string; formula: string; upcast: string }> = [
  // Three darts, each "1d4 + 1" force damage; the formula is the three darts together.
  { name: 'Magic Missile', text: /three glowing darts[\s\S]*1d4 \+ 1[\s\S]*one more dart for each (?:spell |slot )*level above/i, formulaFrom: '1d4+1', formula: '3d4 + 3', upcast: '1d4 + 1' },
  // Three rays, each 2d6 fire damage; the formula is one ray.
  { name: 'Scorching Ray', text: /three (?:fiery )?rays[\s\S]*2d6 fire damage[\s\S]*one additional ray for each (?:spell |slot )*level above/i, formula: '2d6', upcast: '2d6' },
];

const compact = (f: string | undefined): string => (f ?? '').replace(/\s+/g, '').toLowerCase();

/** "1d8 + @spell" -> "1d8" (so the text lookup works the same before and after the modifier was added). */
function stripSpellModifier(formula: string): string {
  return formula.replace(/\s*\+\s*@spell\s*$/i, '');
}

/** "1d4+1" -> a pattern that also matches "1d4 + 1". */
function flexible(formula: string): string {
  return formula
    .replace(/\s+/g, '')
    .replace(/[.*?^${}()|[\]\\]/g, (c) => `\\${c}`)
    .replace(/\+/g, String.raw`\s*\+\s*`);
}

function spellText(e: CompendiumEntity): string {
  return e.entries.join('\n');
}

function isBlank(v: string | undefined): boolean {
  return v === undefined || v.trim() === '';
}

/** The damage type the text gives for `formula`, or undefined when it is not unambiguous. */
export function parseDamageType(text: string, formula: string): string | undefined {
  const exact = new RegExp(`(?<![\\w@])${flexible(formula)}\\s+(${TYPE_ALTERNATION})\\s+damage`, 'i').exec(text);
  if (exact) return exact[1]!.toLowerCase();
  // "Force damage equal to 1d8 plus your spellcasting ability modifier"
  const equalTo = new RegExp(`\\b(${TYPE_ALTERNATION})\\s+damage\\s+equal\\s+to\\s+${flexible(formula)}`, 'i').exec(text);
  if (equalTo) return equalTo[1]!.toLowerCase();
  return undefined;
}

function parseHigherLevelDice(e: CompendiumEntity): { dice?: string; hasDice: boolean; reason?: string } {
  const text = spellText(e);
  const at = text.search(HIGHER_LEVEL_START);
  const higher = at >= 0 ? text.slice(at) : '';
  if (!/\d+d\d+/.test(higher)) return { hasDice: false };
  const found = new Map<string, string>();
  for (const phrase of UPCAST_PHRASES) {
    for (const m of higher.matchAll(phrase)) {
      if (Number(m[2]) !== (e.spellLevel ?? 0)) return { hasDice: true, reason: `per-level rule starts above level ${m[2]}, not the spell level` };
      found.set(m[1]!.replace(/\s+/g, ''), m[1]!);
    }
  }
  if (found.size === 0) return { hasDice: true, reason: 'higher-level text has dice but no "for each slot level above" rule' };
  if (found.size > 1) return { hasDice: true, reason: 'more than one per-level dice amount' };
  return { dice: [...found.keys()][0], hasDice: true };
}

/**
 * The type the spell's own text gives a "utility" or "heal" activity that carries dice:
 * a save (one named saving throw), an attack (a spell attack), or a utility (the dice are not damage and no hit points
 * come back, or damage with neither a save nor an attack). A heal stays a heal when its dice are hit points regained.
 * Several saves, or a save and a spell attack, are ambiguous: reported and left alone.
 */
function retypedActivity(e: CompendiumEntity, a: Activity, text: string, report: SrdFixReport): Activity | undefined {
  if (a.type !== 'utility' && a.type !== 'heal') return undefined;
  const isHeal = a.type === 'heal';
  const own = `${text}\n${a.description ?? ''}`;
  const dealsDamage = !!a.damageFormula && diceDescribedAsDamage(text, a.damageFormula);
  if (isHeal && saysRegainsHitPoints(own) && !dealsDamage) return undefined;
  if (!isHeal && (!dealsDamage || (savingThrowAbilities(text).length === 0 && !hasSpellAttackText(text)))) return undefined;
  const saves = savingThrowAbilities(text);
  const attack = hasSpellAttackText(text);
  let out: Activity;
  if (!dealsDamage || (saves.length === 0 && !attack)) {
    out = { ...a, type: 'utility' };
  } else if (saves.length > 0 && attack) {
    report.unparsed.push({ id: e.id, code: 'activity-type-ambiguous', reason: `activity "${a.name}" is ${a.type} but the text has both a spell attack and a saving throw` });
    return undefined;
  } else if (saves.length > 1) {
    report.unparsed.push({ id: e.id, code: 'activity-type-ambiguous', reason: `activity "${a.name}" is ${a.type} but the text names several saving throws (${saves.join(', ')})` });
    return undefined;
  } else if (attack) {
    out = { ...a, type: 'attack' };
    if (isBlank(out.attackBonusFormula)) out = withKey(out, 'attackBonusFormula', '@prof+@spell', 'actionEconomy');
  } else {
    out = withKey({ ...a, type: 'save' } as Activity, 'saveAbility', saves[0]!, 'actionEconomy');
    if (isBlank(out.saveDcFormula)) out = withKey(out, 'saveDcFormula', '8+@prof+@spell', 'saveAbility');
  }
  if (isHeal && dealsDamage && isBlank(out.damageType)) {
    const t = parseDamageType(own, stripSpellModifier(a.damageFormula!));
    if (t && (DAMAGE_TYPES as readonly string[]).includes(t)) out = withKey(out, 'damageType', t, 'damageFormula');
  }
  bump(report, `${a.type} made ${out.type}`);
  return out;
}

/** Spells without damage that ask their targets for a save when cast; the SRD 5.2 file had them as plain utilities. */
const SAVE_ON_CAST: Readonly<Record<string, string>> = {
  'Animal Friendship': 'wis', Bane: 'cha', Banishment: 'cha', 'Blindness/Deafness': 'con', 'Calm Emotions': 'cha', 'Charm Monster': 'wis', 'Charm Person': 'wis',
  'Color Spray': 'con', Command: 'wis', Compulsion: 'wis', Confusion: 'wis', Counterspell: 'con', 'Divine Word': 'cha', 'Dominate Beast': 'wis', 'Dominate Monster': 'wis',
  'Dominate Person': 'wis', Entangle: 'str', Enthrall: 'wis', Eyebite: 'wis', 'Faerie Fire': 'dex', Fear: 'wis', 'Flesh to Stone': 'con', Grease: 'dex', 'Gust of Wind': 'str',
  'Hideous Laughter': 'wis', 'Hold Monster': 'wis', 'Hold Person': 'wis', 'Hypnotic Pattern': 'wis', Imprisonment: 'wis', 'Irresistible Dance': 'wis', 'Mass Suggestion': 'wis',
  'Modify Memory': 'wis', 'Planar Binding': 'cha', 'Ray of Enfeeblement': 'con', 'Resilient Sphere': 'dex', Scrying: 'wis', Sleep: 'wis', 'Sleet Storm': 'dex', Slow: 'wis',
  'Stinking Cloud': 'con', Suggestion: 'wis', 'Zone of Truth': 'cha',
};

function castSave(e: CompendiumEntity, a: Activity, text: string, report: SrdFixReport): Activity | undefined {
  const ability = SAVE_ON_CAST[e.name];
  if (!ability || a.type !== 'utility' || e.ruleset !== '2024') return undefined;
  if (!savingThrowAbilities(text).includes(ability as never)) {
    report.unparsed.push({ id: e.id, code: 'cast-save', reason: `the text names no ${ability} save` });
    return undefined;
  }
  // the dice of Bane or Confusion are not damage: as a save they would take hit points
  const { damageFormula, damageType: _type, upcastDicePerLevel: _upcast, ...rest } = a;
  const base: Activity = damageFormula && diceDescribedAsDamage(text, damageFormula) ? a : (rest as Activity);
  let out = withKey({ ...base, type: 'save' } as Activity, 'saveAbility', ability as never, 'actionEconomy');
  if (isBlank(out.saveDcFormula)) out = withKey(out, 'saveDcFormula', '8+@prof+@spell', 'saveAbility');
  bump(report, 'save on cast');
  return out;
}

const PHASE4_SAVE_AFFECTS: Readonly<Record<string, Affects>> = {
  'srd14-spl-shatter': { disadvantage: ['construct'] },
  'srd24-spl-shatter': { disadvantage: ['construct'] },
  'srd14-spl-sunbeam': { disadvantage: ['undead', 'ooze'] },
  'srd14-spl-sunburst': { disadvantage: ['undead', 'ooze'] },
};

const FLESH_TO_STONE_INFLICTS: Inflicts = {
  conditions: ['Restrained'],
  rounds: 10,
  concentration: true,
  repeat: 'end',
  tally: 3,
  then: { conditions: ['Petrified'], permanentOnExpire: true },
};

const SRD_TURN_DAMAGE: Readonly<Record<string, Readonly<Record<string, Inflicts>>>> = {
  'srd14-mob-fire-elemental': { Touch: { conditions: [], turnDamage: { dice: '1d10', type: 'fire', when: 'start' } } },
  'srd14-mob-magmin': { Touch: { conditions: [], turnDamage: { dice: '1d6', type: 'fire', when: 'end' } } },
  'srd14-mob-chain-devil': { Chain: { conditions: ['Grappled', 'Restrained'], turnDamage: { dice: '2d6', type: 'piercing', when: 'start' } } },
  'srd14-mob-pit-fiend': { Bite: { conditions: ['Poisoned'], save: { ability: 'con', dc: 21 }, repeat: 'end', turnDamage: { dice: '6d6', type: 'poison', when: 'start' } } },
  'srd14-mob-vrock': { Spores: { conditions: ['Poisoned'], rounds: 10, repeat: 'end', turnDamage: { dice: '1d10', type: 'poison', when: 'start' } } },
  'srd24-mob-djinni': { 'Create Whirlwind': { conditions: ['Restrained'], concentration: true, turnDamage: { dice: '6d6', type: 'thunder', when: 'start' } } },
  'srd24-mob-pit-fiend': { Bite: { conditions: ['Poisoned'], save: { ability: 'con', dc: 21 }, repeat: 'end', turnDamage: { dice: '6d6', type: 'poison', when: 'start' } } },
  'srd24-mob-shambling-mound': { Engulf: { conditions: ['Blinded', 'Grappled', 'Restrained'], turnDamage: { dice: '3d6', type: 'lightning', when: 'start' } } },
  'srd24-mob-vrock': { Spores: { conditions: ['Poisoned'], rounds: 10, repeat: 'end', turnDamage: { dice: '1d10', type: 'poison', when: 'start' } } },
  'srd24-mob-water-elemental': { Whelm: { conditions: ['Grappled', 'Restrained'], maxSize: 'large', turnDamage: { dice: '2d8', type: 'bludgeoning', when: 'start' } } },
};

/** Attaches structured `inflicts` (with `turnDamage`) to the built-in SRD monsters that deal damage each turn. Idempotent. */
export function fixTurnDamage(entities: readonly CompendiumEntity[]): { entities: CompendiumEntity[]; report: SrdFixReport } {
  const report = emptyReport();
  const out = entities.map((e) => {
    const byAction = SRD_TURN_DAMAGE[e.id];
    if (!byAction) return e;
    let changed = false;
    const activities = e.activities.map((a) => {
      const want = byAction[a.name];
      if (!want || sameJson(a.inflicts, want)) return a;
      changed = true;
      bump(report, 'turn damage filled');
      return withKey(a, 'inflicts', want, 'description');
    });
    return changed ? { ...e, activities } : e;
  });
  return { entities: out, report };
}

function fixSpell(e: CompendiumEntity, report: SrdFixReport): CompendiumEntity {
  const text = spellText(e);
  let activities = e.activities;
  let changed = false;
  const replaceActivity = (i: number, next: Activity) => {
    activities = activities.map((a, j) => (j === i ? next : a));
    changed = true;
  };

  // 0. activity type from the spell's own text (save, attack, heal, utility)
  activities.forEach((a, i) => {
    const next = castSave(e, a, text, report) ?? retypedActivity(e, a, text, report);
    if (next) replaceActivity(i, next);
  });

  // 0b. Web: its 2d4 fire damage is only when lit on fire, not on cast; a failed save restrains
  if (e.name === 'Web' && (e.id === 'srd14-spl-web' || e.id === 'srd24-spl-web')) {
    const wantInflicts = { conditions: ['Restrained' as const], rounds: 600, concentration: true };
    activities.forEach((a, i) => {
      if (a.type !== 'save') return;
      const hasBogusDmg = a.damageFormula === '2d4' && a.damageType === 'fire';
      const needsInflicts = !sameJson(a.inflicts, wantInflicts);
      if (!hasBogusDmg && !needsInflicts) return;
      const { damageFormula: _dmg, damageType: _type, ...rest } = a;
      const base = hasBogusDmg ? (rest as Activity) : a;
      replaceActivity(i, withKey(base, 'inflicts', wantInflicts, 'saveDcFormula'));
      bump(report, 'web spell fixed');
    });
  }

  // 0c. Creature-type save disadvantage (Shatter, Sunbeam, Sunburst) and Flesh to Stone permanent petrification
  const wantAffects = PHASE4_SAVE_AFFECTS[e.id];
  if (wantAffects) {
    activities.forEach((a, i) => {
      if (a.type !== 'save' || sameJson(a.affects, wantAffects)) return;
      replaceActivity(i, withKey(a, 'affects', wantAffects, 'saveDcFormula'));
      bump(report, 'save affects filled');
    });
  }
  if (e.id === 'srd14-spl-flesh-to-stone' || e.id === 'srd24-spl-flesh-to-stone') {
    activities.forEach((a, i) => {
      if (a.type !== 'save' || sameJson(a.inflicts, FLESH_TO_STONE_INFLICTS)) return;
      replaceActivity(i, withKey(a, 'inflicts', FLESH_TO_STONE_INFLICTS, 'saveDcFormula'));
      bump(report, 'flesh to stone fixed');
    });
  }

  // 1. damage type from "takes NdX <type> damage"
  activities.forEach((a, i) => {
    if (!a.damageFormula || isBlank(a.damageFormula)) return;
    if (!isBlank(a.damageType)) return;
    const own = `${text}\n${a.description ?? ''}`;
    if (a.type === 'heal') {
      const t = parseDamageType(own, a.damageFormula);
      if (t) report.unparsed.push({ id: e.id, code: 'heal-type-damage', reason: `activity "${a.name}" is a heal but the text deals ${t} damage` });
      return;
    }
    const type = parseDamageType(own, stripSpellModifier(a.damageFormula));
    if (type && (DAMAGE_TYPES as readonly string[]).includes(type)) {
      replaceActivity(i, withKey(a, 'damageType', type, 'damageFormula'));
      bump(report, 'damage type filled');
    } else {
      report.unparsed.push({ id: e.id, code: 'damage-no-type', reason: `no single damage type for "${a.damageFormula}" in the text` });
    }
  });

  // 2. damage cantrips whose text says the damage grows at 5th level
  if ((e.spellLevel ?? 0) === 0) {
    const grows = CANTRIP_GROWS.exec(text);
    if (grows) {
      const m = /^(\d+)d(\d+)$/.exec(grows[1]!);
      activities.forEach((a, i) => {
        if (!a.damageFormula || a.type === 'heal' || /@cantrip/i.test(a.damageFormula)) return;
        const lead = /^\s*1d(\d+)(?![\d])/.exec(a.damageFormula);
        if (m && m[1] === '1' && lead && lead[1] === m[2]) {
          replaceActivity(i, { ...a, damageFormula: a.damageFormula.replace(/^\s*1d(\d+)/, `@cantripd${m[2]}`) });
          bump(report, 'cantrip scaling');
        } else {
          report.unparsed.push({ id: e.id, code: 'cantrip-no-scaling', reason: `formula "${a.damageFormula}" does not start with the 1d${m?.[2] ?? '?'} the text scales` });
        }
      });
    }
  }

  // 3. heals and damage that the text says add the spellcasting modifier ("1d8 + your spellcasting ability modifier")
  activities.forEach((a, i) => {
    if (!a.damageFormula || ANY_MODIFIER_TOKEN.test(a.damageFormula)) return;
    const isHeal = a.type === 'heal' || a.damageType === 'healing';
    const stated = new RegExp(`${flexible(a.damageFormula)}\\s*(?:\\+|plus)\\s*your spellcasting (?:ability )?modifier`, 'i');
    if (stated.test(text)) {
      replaceActivity(i, { ...a, damageFormula: `${a.damageFormula} + @spell` });
      bump(report, isHeal ? 'heal modifier added' : 'damage modifier added');
    } else if (isHeal && SPELL_MOD_IN_TEXT.test(`${text}\n${a.description ?? ''}`)) {
      report.unparsed.push({ id: e.id, code: 'heal-no-mod', reason: `text mentions the spellcasting modifier but not as "${a.damageFormula} + modifier"` });
    }
  });

  // 3b. "one more dart / ray for each slot level above": each extra projectile deals one projectile's damage
  for (const rule of PROJECTILE_RULES) {
    if (e.name !== rule.name || !rule.text.test(text)) continue;
    const i = activities.findIndex((a) => !!a.damageFormula);
    const a = activities[i];
    if (!a) continue;
    let next = a;
    if (rule.formulaFrom && compact(a.damageFormula) === compact(rule.formulaFrom)) {
      next = { ...next, damageFormula: rule.formula };
      bump(report, 'projectile damage totalled');
    }
    if (isBlank(next.upcastDicePerLevel)) {
      next = withKey(next, 'upcastDicePerLevel', rule.upcast, next.damageType ? 'damageType' : 'damageFormula');
      bump(report, 'upcast dice filled');
    }
    if (next !== a) replaceActivity(i, next);
  }

  // 4. dice added per slot level above the spell's level
  if ((e.spellLevel ?? 0) >= 1 && !activities.some((a) => !isBlank(a.upcastDicePerLevel))) {
    const higher = parseHigherLevelDice(e);
    if (higher.hasDice) {
      const withDamage = activities.map((a, i) => ({ a, i })).filter(({ a }) => !!a.damageFormula);
      if (!higher.dice) {
        if (withDamage.length > 0) report.unparsed.push({ id: e.id, code: 'spell-no-upcast', reason: higher.reason ?? 'unreadable' });
      } else if (withDamage.length === 1) {
        const { a, i } = withDamage[0]!;
        replaceActivity(i, withKey(a, 'upcastDicePerLevel', higher.dice, a.damageType ? 'damageType' : 'damageFormula'));
        bump(report, 'upcast dice filled');
      } else if (withDamage.length > 1) {
        report.unparsed.push({ id: e.id, code: 'spell-no-upcast', reason: 'more than one damage or heal activity' });
      }
    }
  }

  return changed ? { ...e, activities } : e;
}

/** Spells of one file: damage type, cantrip scaling, heal modifier, upcast dice. */
export function fixSpells(entities: readonly CompendiumEntity[]): { entities: CompendiumEntity[]; report: SrdFixReport } {
  const report = emptyReport();
  const out = entities.map((e) => (e.category === 'spell' ? fixSpell(e, report) : e));
  return { entities: out, report };
}

// ---------------------------------------------------------------------------------------------------
// Riders (class buttons): Rage, Sneak Attack, Divine Smite (2014), Bless, Hex, Hunter's Mark

/**
 * Gives features and spells that have a built-in rider (`BUILTIN_RIDERS` in class-riders.ts) their `rider`, so the
 * hand-made SRD entries (srd-packs.ts) and these JSON entries agree. Idempotent: an entry that already has exactly
 * that rider is left alone.
 */
export function fixRiders(entities: readonly CompendiumEntity[]): { entities: CompendiumEntity[]; report: SrdFixReport } {
  const report = emptyReport();
  const out = entities.map((e) => {
    if (!RIDER_CATEGORIES.has(e.category)) return e;
    const rider = builtinRiderFor(e.name, e.ruleset);
    if (!rider) return e;
    if (sameJson(e.rider, rider)) return e;
    bump(report, 'rider filled');
    return withKey(e, 'rider', rider, 'activities');
  });
  return { entities: out, report };
}

/** Marks the activities that hit automatically (`SRD_AUTO_HIT_IDS`, by id). Idempotent. */
export function fixAutoHit(entities: readonly CompendiumEntity[]): { entities: CompendiumEntity[]; report: SrdFixReport } {
  const report = emptyReport();
  const out = entities.map((e) => {
    if (!SRD_AUTO_HIT_IDS.has(e.id) || !e.activities?.some((a) => a.damageFormula && !a.autoHit)) return e;
    bump(report, 'automatic hit marked');
    return { ...e, activities: e.activities.map((a) => (a.damageFormula ? { ...a, autoHit: true } : a)) };
  });
  return { entities: out, report };
}

// ---------------------------------------------------------------------------------------------------
// Feats: type, prerequisite, repeatable

/**
 * Gives the SRD feats their `feat` data from `SRD_FEAT_DATA` (by id), so the JSON and the hand-made entries in
 * srd-packs.ts read the same table. Idempotent: an entry that already has exactly that data is left alone.
 */
export function fixFeats(entities: readonly CompendiumEntity[]): { entities: CompendiumEntity[]; report: SrdFixReport } {
  const report = emptyReport();
  const out = entities.map((e) => {
    if (e.category !== 'feat') return e;
    const data = srdFeatData(e.id);
    if (!data) {
      report.unparsed.push({ id: e.id, code: 'feat-no-data', reason: 'no row in SRD_FEAT_DATA' });
      return e;
    }
    if (sameJson(e.feat, data)) return e;
    bump(report, 'feat data filled');
    return withKey(e, 'feat', structuredClone(data), 'category');
  });
  return { entities: out, report };
}

// ---------------------------------------------------------------------------------------------------
// Passive effects (modifiers) of feats and species traits

/** Gives the built-in entries in `SRD_PASSIVE_MODIFIERS` their `modifiers`. Idempotent. */
export function fixPassiveModifiers(entities: readonly CompendiumEntity[]): { entities: CompendiumEntity[]; report: SrdFixReport } {
  const report = emptyReport();
  const out = entities.map((e) => {
    const mods = SRD_PASSIVE_MODIFIERS[e.id];
    if (!mods || sameJson(e.modifiers, mods)) return e;
    bump(report, 'passive modifiers filled');
    return withKey(e, 'modifiers', structuredClone(mods), 'category');
  });
  return { entities: out, report };
}

// ---------------------------------------------------------------------------------------------------
// Monster attacks: the damage a hit always deals, in every type

export interface AttackDamagePart {
  /** "2d10+6", "1d6" or a flat number. */
  formula: string;
  type: string;
}

/** `13 (2d10 + 6) piercing damage` or `1 piercing damage`: dice or flat number, then the type. */
const DAMAGE_CLAUSE = String.raw`(?:\d+\s*\((\d*d\d+(?:\s*[+\-–−]\s*\d+)?)\)|(\d+))\s+(${DAMAGE_TYPES.join('|')})\s+damage`;
const HIT_CLAUSE = new RegExp(String.raw`Hit:\s*${DAMAGE_CLAUSE}`, 'i');
const PLUS_CLAUSE = new RegExp(String.raw`^,?\s*plus\s+${DAMAGE_CLAUSE}`, 'i');
/** An "or ..." alternative (two hands, bloodied) between the first damage and a "plus" that goes with both. */
const ALTERNATIVE = /^(?:,\s*or\s+\d+\s*\([^)]*\)\s+\w+\s+damage[^,.]*(?=,\s*plus\b)|\s*—\s*or\s[^—]*—\s*(?=plus\b))/i;
/** Damage that depends on something ("... if the attack roll had Advantage") is not dealt by every hit. */
const CONDITIONAL = /^\s+(?:if|when|while|unless|against)\b/i;

const clausePart = (m: RegExpExecArray): AttackDamagePart => ({
  formula: (m[1] ?? m[2]!).replace(/\s+/g, '').replace(/[–−]/g, '-'),
  type: m[3]!.toLowerCase(),
});

/**
 * The damage an attack's own text says every hit deals: the "Hit:" damage and each "plus" damage right after it. Saves,
 * alternatives, conditions and later turns are not part of it. `leftover` says there is a "plus" the parser did not take.
 */
export function parseAttackDamage(text: string): { parts: AttackDamagePart[]; leftover: boolean } {
  const first = HIT_CLAUSE.exec(text);
  if (!first) return { parts: [], leftover: false };
  const parts = [clausePart(first)];
  let rest = text.slice(first.index + first[0].length).replace(ALTERNATIVE, '');
  for (;;) {
    const m = PLUS_CLAUSE.exec(rest);
    if (!m || CONDITIONAL.test(rest.slice(m[0].length))) break;
    parts.push(clausePart(m));
    rest = rest.slice(m[0].length);
  }
  return { parts, leftover: /\bplus\s+\d/i.test(rest) };
}

/**
 * One formula and one type text for several parts, in the shape `splitDamageFormula` takes apart again:
 * `2d10+6+1d6` "piercing + fire". A flat part goes first (`1+2d4` "piercing + poison"). Undefined when the shape
 * cannot keep each part with its own type.
 */
export function joinDamageParts(parts: readonly AttackDamagePart[]): { damageFormula: string; damageType: string } | undefined {
  const flat = parts.filter((p) => /^\d+$/.test(p.formula));
  const diced = parts.filter((p) => !/^\d+$/.test(p.formula));
  if (flat.length > 1 || diced.length === 0) return undefined;
  // only the first dice part may carry a flat bonus, unless every part has one; beside a flat part there is one dice part
  const eachHasFlat = diced.every((p) => /^\d*d\d+\+\d+$/.test(p.formula));
  if (!eachHasFlat && diced.slice(1).some((p) => !/^\d*d\d+$/.test(p.formula))) return undefined;
  if (flat.length === 1 && diced.length > 1) return undefined;
  const ordered = [...flat, ...diced];
  return { damageFormula: ordered.map((p) => p.formula).join('+'), damageType: ordered.map((p) => p.type).join(' + ') };
}

/**
 * Monster attacks whose text adds a second damage ("piercing damage plus 3 (1d6) fire damage") get both in the data.
 * Only an attack that still holds one of the parts (or already all of them) is touched. Idempotent.
 */
export function fixMonsterDamage(entities: readonly CompendiumEntity[]): { entities: CompendiumEntity[]; report: SrdFixReport } {
  const report = emptyReport();
  const out = entities.map((e) => {
    if (e.category !== 'monster') return e;
    let changed = false;
    const activities = (e.activities ?? []).map((a) => {
      if (a.type !== 'attack' || !a.description) return a;
      const { parts, leftover } = parseAttackDamage(a.description);
      const skip = (code: string, reason: string) => {
        report.unparsed.push({ id: e.id, code, reason: `"${a.name}": ${reason}` });
        return a;
      };
      if (parts.length < 2) return leftover ? skip('monster-damage-not-folded', 'a "plus" damage that not every hit deals, or with no single type') : a;
      const want = joinDamageParts(parts);
      if (!want) return skip('monster-damage-shape', 'the parts cannot be written as one formula');
      if (a.damageFormula === want.damageFormula && a.damageType === want.damageType) return a;
      if (!parts.some((p) => compact(a.damageFormula) === p.formula && a.damageType === p.type)) {
        return skip('monster-damage-mismatch', `the data says "${a.damageFormula} ${a.damageType}", the text says "${want.damageFormula} ${want.damageType}"`);
      }
      changed = true;
      bump(report, 'monster attack damage completed');
      return { ...a, ...want };
    });
    return changed ? { ...e, activities } : e;
  });
  return { entities: out, report };
}

// ---------------------------------------------------------------------------
// Monster attacks: extra damage the hit forces a save against

const HIT_SAVE = new RegExp(
  String.raw`\btarget must (?:make(?: on)? a DC (\d+) (\w+) saving throw, taking|succeed on a DC (\d+) (\w+) saving throw or take) \d+\s*\((\d*d\d+(?:\s*[+\-–−]\s*\d+)?)\) (${DAMAGE_TYPES.join('|')}) damage(?: on a failed save)?(,? or half as much damage on a successful one)?`,
  'i'
);

/**
 * The save an attack's "Hit:" text forces at once, for damage. Damage over time, disease, lower maximum hit points and
 * conditions are not damage of the hit and give null.
 */
export function parseHitSave(text: string): HitSave | null {
  const at = text.indexOf('Hit:');
  const m = at < 0 ? null : HIT_SAVE.exec(text.slice(at));
  if (!m) return null;
  const cleaned = cleanHitSave({
    ability: m[2] ?? m[4],
    dc: m[1] ?? m[3],
    damageFormula: m[5]!.replace(/[–−]/g, '-'),
    damageType: m[6],
    onSuccess: m[7] ? 'half' : 'none',
  });
  return 'value' in cleaned ? cleaned.value : null;
}

/** A save in the hit text with dice or a lower maximum behind it: something a reader may expect to be rolled. */
const SAVE_WITH_MORE = /saving throw[\s\S]*(?:\(\d*d\d+|hit point maximum)|Saving Throw: DC[\s\S]*(?:\(\d*d\d+|Hit Point maximum)/;

/** Fills `hitSave` on monster attacks from their own text. Idempotent; a field already there is left as it is. */
export function fixHitSaves(entities: readonly CompendiumEntity[]): { entities: CompendiumEntity[]; report: SrdFixReport } {
  const report = emptyReport();
  const out = entities.map((e) => {
    if (e.category !== 'monster') return e;
    let changed = false;
    const activities = (e.activities ?? []).map((a) => {
      if (a.type !== 'attack' || !a.description) return a;
      const found = parseHitSave(a.description);
      if (!found) {
        const at = a.description.indexOf('Hit:');
        if (at >= 0 && SAVE_WITH_MORE.test(a.description.slice(at))) {
          report.unparsed.push({ id: e.id, code: 'hit-save-not-filled', reason: `"${a.name}": a later turn, disease or maximum hit points, not damage of the hit` });
        }
        return a;
      }
      if (a.hitSave) return a;
      changed = true;
      bump(report, 'monster attack hit saves filled');
      return { ...a, hitSave: found };
    });
    return changed ? { ...e, activities } : e;
  });
  return { entities: out, report };
}

