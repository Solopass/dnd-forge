// Homebrew builders: form-state drafts <-> compendium entities (pure: no React, no DOM, no storage).
// Every result goes through sanitizeEntity, so builder output is exactly what an import would produce.
import type { HitSave } from '../types/compendium';
import { cleanHitSave } from './hit-save';
import { inflictsOf } from './save-conditions';
import { abilityScoresFromText } from './monster-abilities';
import type { Activity, CompendiumEntity, CreatureSize, FeatMeta, FeatPrerequisite, ItemCategory, RiderDef, WeaponData } from '../types/compendium';
import { DAMAGE_TYPES, FEAT_TYPES, RIDER_TARGETS, WEAPON_PROPERTIES, isKnownDamageType, isRiderTarget, isWeaponProperty, riderDiceOk, type FeatType, type RiderTarget, type WeaponKind, type WeaponProperty } from './content-vocabulary';
import type { AbilityKey, ActionEconomy } from '../types/core';
import { normalizeCr, normalizeFormula, sanitizeEntity, slugifyText } from './import-normalize';
import { CR_XP_TABLE } from './encounter-math';
import { guessRangedWeapon } from './weapon-data';
import { parseFeatPrerequisiteText } from './feat-prerequisite-text';

export const ABILITY_KEYS: readonly AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
export const ABILITY_NAMES: Record<AbilityKey, string> = {
  str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma',
};
export const CREATURE_SIZES: readonly CreatureSize[] = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];
export const SPELL_SCHOOLS = ['Abjuration', 'Conjuration', 'Divination', 'Enchantment', 'Evocation', 'Illusion', 'Necromancy', 'Transmutation'] as const;
export const ITEM_RARITIES = ['none', 'common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact'] as const;
export { DAMAGE_TYPES, WEAPON_PROPERTIES };
export const BUILDER_SPELL_CLASSES = ['Artificer', 'Bard', 'Cleric', 'Druid', 'Paladin', 'Ranger', 'Sorcerer', 'Warlock', 'Wizard'] as const;

export type FieldErrors = Record<string, string>;
export type BuilderKind = 'monster' | 'spell' | 'item' | 'feature';
export { RIDER_TARGETS };

// ------------------------------------------------------------------ small math

export function abilityMod(score: number): number {
  return Math.floor((score - 10) / 2);
}

const CR_ORDER: readonly string[] = [
  '0', '1/8', '1/4', '1/2', ...Array.from({ length: 30 }, (_, i) => String(i + 1)),
];

export function crToNumber(cr: string): number {
  if (cr === '1/8') return 0.125;
  if (cr === '1/4') return 0.25;
  if (cr === '1/2') return 0.5;
  const n = Number.parseFloat(cr);
  return Number.isFinite(n) ? n : 0;
}

/** Proficiency bonus by challenge rating (+2 up to CR 4, then +1 every four CRs). */
export function proficiencyBonusForCr(cr: string | number): number {
  const n = typeof cr === 'number' ? cr : crToNumber(normalizeCr(cr) ?? '0');
  if (n < 5) return 2;
  return 2 + Math.floor((Math.min(n, 30) - 1) / 4);
}

/**
 * Average of a dice formula, rounded down the way stat blocks print it: "8d8+16" -> 52, "2d6 + 4" -> 11, "7" -> 7.
 * Null when the text is not plain dice and numbers.
 */
export function averageFormula(expr: string): number | null {
  const compact = expr.replace(/\s+/g, '').toLowerCase();
  if (!compact || !/^[+-]?(?:\d*d\d+|\d+)(?:[+-](?:\d*d\d+|\d+))*$/.test(compact)) return null;
  let total = 0;
  for (const m of compact.matchAll(/([+-]?)(\d*)(?:d(\d+))?/g)) {
    if (!m[0]) continue;
    const sign = m[1] === '-' ? -1 : 1;
    if (m[3] !== undefined) {
      const count = m[2] === '' ? 1 : Number.parseInt(m[2]!, 10);
      total += sign * (count * (Number.parseInt(m[3], 10) + 1)) / 2;
    } else if (m[2]) {
      total += sign * Number.parseInt(m[2], 10);
    }
  }
  return Math.floor(total);
}

// ------------------------------------------------------------------ CR suggestion

/**
 * Anchor creatures from SRD 5.1 stat blocks: [CR, hit points, armor class, attack bonus, damage per round when all
 * attacks hit]. The suggestion interpolates between them. It is a ROUGH ESTIMATE, not the book's CR table.
 */
const CR_ANCHORS: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [0.125, 7, 12, 4, 4.5], // giant rat
  [0.25, 9, 14, 4, 6], // goblin / wolf
  [0.5, 15, 13, 5, 9.5], // orc
  [1, 30, 14, 4, 12], // bugbear
  [2, 59, 12, 6, 15], // ogre
  [3, 68, 15, 6, 22], // owlbear / knight
  [5, 84, 15, 7, 29], // troll
  [10, 178, 18, 10, 43], // young red dragon
  [17, 256, 19, 14, 60], // adult red dragon
  [24, 546, 22, 17, 75], // ancient red dragon
  [30, 676, 25, 19, 148], // tarrasque
];

type Baseline = { hp: number; ac: number; atk: number; dpr: number };

function baselineAt(cr: number): Baseline {
  const first = CR_ANCHORS[0]!;
  const last = CR_ANCHORS[CR_ANCHORS.length - 1]!;
  if (cr <= 0) return { hp: Math.max(1, first[1] * (cr / first[0] || 0.2)), ac: first[2] - 1, atk: first[3] - 1, dpr: first[4] * 0.5 };
  if (cr <= first[0]) return { hp: first[1], ac: first[2], atk: first[3], dpr: first[4] };
  if (cr >= last[0]) return { hp: last[1], ac: last[2], atk: last[3], dpr: last[4] };
  for (let i = 1; i < CR_ANCHORS.length; i++) {
    const a = CR_ANCHORS[i - 1]!;
    const b = CR_ANCHORS[i]!;
    if (cr <= b[0]) {
      const t = (cr - a[0]) / (b[0] - a[0]);
      const geo = (x: number, y: number) => Math.exp(Math.log(x) + (Math.log(y) - Math.log(x)) * t);
      const lin = (x: number, y: number) => x + (y - x) * t;
      return { hp: geo(a[1], b[1]), ac: lin(a[2], b[2]), atk: lin(a[3], b[3]), dpr: geo(a[4], b[4]) };
    }
  }
  return { hp: last[1], ac: last[2], atk: last[3], dpr: last[4] };
}

function nearestCr(value: number, pick: 'hp' | 'dpr'): number {
  if (value <= 0) return 0;
  let best = 0;
  let bestDiff = Infinity;
  for (const step of CR_ORDER) {
    const n = crToNumber(step);
    const base = baselineAt(n)[pick];
    const diff = Math.abs(Math.log(value / base));
    if (diff < bestDiff - 1e-9) {
      best = n;
      bestDiff = diff;
    }
  }
  return best;
}

function snapCr(n: number): string {
  let best = '0';
  let bestDiff = Infinity;
  for (const step of CR_ORDER) {
    const diff = Math.abs(crToNumber(step) - n);
    if (diff < bestDiff - 1e-9) {
      best = step;
      bestDiff = diff;
    }
  }
  return best;
}

export interface CrSuggestInput {
  ac: number;
  hp: number;
  attackBonus?: number;
  dpr: number;
  saveDc?: number;
}

export interface CrSuggestion {
  cr: string;
  defensiveCr: string;
  offensiveCr: string;
  xp: number;
  proficiencyBonus: number;
  /** Always true: the numbers come from a few SRD creatures, not from a published table. */
  roughEstimate: true;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** Rough CR from the stat line: defensive CR (HP adjusted for AC) averaged with offensive CR (damage adjusted for to-hit / save DC). */
export function suggestCr(input: CrSuggestInput): CrSuggestion {
  const hp = Math.max(1, input.hp);
  const cr0 = nearestCr(hp, 'hp');
  const acDelta = input.ac - baselineAt(cr0).ac;
  const defNum = nearestCr(hp * clamp(1 + 0.08 * acDelta, 0.5, 2), 'hp');

  let offNum = 0;
  if (input.dpr > 0) {
    const o0 = nearestCr(input.dpr, 'dpr');
    const hit = Math.max(input.attackBonus ?? -Infinity, input.saveDc !== undefined ? input.saveDc - 8 : -Infinity);
    const hitDelta = Number.isFinite(hit) ? hit - baselineAt(o0).atk : 0;
    offNum = nearestCr(input.dpr * clamp(1 + 0.08 * hitDelta, 0.5, 2), 'dpr');
  }
  const cr = snapCr((defNum + offNum) / 2);
  return {
    cr,
    defensiveCr: snapCr(defNum),
    offensiveCr: snapCr(offNum),
    xp: CR_XP_TABLE[cr] ?? 0,
    proficiencyBonus: proficiencyBonusForCr(cr),
    roughEstimate: true,
  };
}

// ------------------------------------------------------------------ drafts

/** The save a hit forces for extra damage (a spider's poison); off = the attack has none. */
export interface HitSaveDraft {
  enabled: boolean;
  ability: AbilityKey;
  dc: string;
  damage: string;
  damageType: string;
  onSuccess: HitSave['onSuccess'];
}

export interface MonsterActionDraft {
  key: string;
  kind: 'attack' | 'save' | 'multiattack' | 'other';
  name: string;
  economy: 'action' | 'bonus_action' | 'reaction';
  /** Attack */
  ranged: boolean;
  toHit: string;
  reach: string;
  /** Attack and save */
  damage: string;
  damageType: string;
  /** Save */
  saveDc: string;
  saveAbility: AbilityKey;
  halfOnSave: boolean;
  /** Multiattack / other: the whole text. Attack / save: extra effect text after the generated line. */
  text: string;
  /** Attack only. */
  hitSave: HitSaveDraft;
  /** Conditions and limits stored as data; they ride along while the text stays as it was (an edited text is read again). */
  kept?: { text: string } & Pick<Activity, 'inflicts' | 'affects'>;
}

export interface MonsterDraft {
  kind: 'monster';
  /** Present when editing an existing entry in place; absent for a new one. */
  id?: string;
  name: string;
  size: CreatureSize;
  creatureType: string;
  alignment: string;
  ac: string;
  /** A number ("45") or hit dice ("6d10+12"). */
  hp: string;
  speeds: string;
  abilities: Record<AbilityKey, string>;
  saveProfs: AbilityKey[];
  skills: string;
  senses: string;
  resistances: string;
  immunities: string;
  conditionImmunities: string;
  vulnerabilities: string;
  cr: string;
  traits: Array<{ key: string; name: string; text: string }>;
  actions: MonsterActionDraft[];
  legendaryActionsMax: string;
  imageUrl: string;
}

export interface SpellDraft {
  kind: 'spell';
  id?: string;
  name: string;
  level: string;
  school: string;
  castingTime: string;
  range: string;
  components: string;
  duration: string;
  concentration: boolean;
  ritual: boolean;
  classes: string[];
  effect: 'none' | 'attack' | 'save' | 'heal';
  saveAbility: AbilityKey;
  damage: string;
  damageType: string;
  /** Extra dice per slot level above the spell's level ("1d6"). */
  upcast: string;
  description: string;
  imageUrl: string;
  rider: RiderDraft;
}

/**
 * The "class button" part of a spell or feature form: a toggle that adds to attack rolls or damage while it is on.
 * A rider the form cannot show (level scaling, or one that spends a slot) is carried unchanged in `kept`.
 */
export interface RiderDraft {
  enabled: boolean;
  label: string;
  appliesTo: RiderTarget[];
  attackBonus: string;
  damageBonus: string;
  /** A note on the roll card only: the extra damage uses the attack's own type. */
  damageType: string;
  oncePerTurn: boolean;
  kept?: RiderDef;
}

/** A class feature or feat: name, text and an optional class button. */
export interface FeatureDraft {
  kind: 'feature';
  id?: string;
  name: string;
  category: 'feature' | 'feat';
  description: string;
  imageUrl: string;
  rider: RiderDraft;
  /** Feat data (used when `category` is 'feat'). */
  feat: FeatDraft;
}

/** The feat fields of the builder. What the form has no field for (grants other than skills, repeatKey, caps) rides along in `kept`. */
export interface FeatDraft {
  type: FeatType;
  /** "Strength 13 or higher", "Level 4+": read by `parseFeatPrerequisiteText`; text it cannot read is kept as the reason shown. */
  prerequisite: string;
  repeatable: boolean;
  /** Ability points to hand out (empty = none) and which abilities they may go to. */
  abilityPoints: string;
  abilityFrom: AbilityKey[];
  /** Skills the player picks (empty = none). */
  skillsChoose: string;
  kept?: FeatMeta;
}

export function blankFeatDraft(): FeatDraft {
  return { type: 'general', prerequisite: '', repeatable: false, abilityPoints: '', abilityFrom: [], skillsChoose: '' };
}

export type ItemRarity = (typeof ITEM_RARITIES)[number];

export interface ItemDraft {
  kind: 'item';
  id?: string;
  name: string;
  category: 'weapon' | 'armor' | 'shield' | 'gear';
  weight: string;
  cost: string;
  rarity: ItemRarity;
  attunement: boolean;
  /** Weapon */
  weaponAbility: 'str' | 'dex';
  weaponKind: WeaponKind;
  weaponRanged: boolean;
  weaponProperties: WeaponProperty[];
  /** Ranged / thrown range in feet, as typed. */
  rangeNormal: string;
  rangeLong: string;
  /** Two-handed damage for a versatile weapon, e.g. 1d10. */
  versatileDamage: string;
  damage: string;
  damageType: string;
  /** +0..+3 on attack and damage rolls. */
  magicBonus: string;
  /** Armor */
  armorBase: string;
  armorKind: 'light' | 'medium' | 'heavy';
  /** Shield and gear: flat AC bonus. */
  acBonus: string;
  charges: string;
  description: string;
  imageUrl: string;
}

export type BuilderDraft = MonsterDraft | SpellDraft | ItemDraft | FeatureDraft;

let keyCounter = 0;
const nextKey = (prefix: string) => `${prefix}${++keyCounter}`;

export function blankHitSave(): HitSaveDraft {
  return { enabled: false, ability: 'con', dc: '11', damage: '2d6', damageType: 'poison', onSuccess: 'half' };
}

export function blankMonsterAction(kind: MonsterActionDraft['kind'] = 'attack'): MonsterActionDraft {
  return {
    key: nextKey('act'),
    kind,
    name: '',
    economy: 'action',
    ranged: false,
    toHit: '4',
    reach: '5 ft.',
    damage: '1d6+2',
    damageType: 'slashing',
    saveDc: '12',
    saveAbility: 'dex',
    halfOnSave: true,
    text: '',
    hitSave: blankHitSave(),
  };
}

export function blankMonsterDraft(): MonsterDraft {
  return {
    kind: 'monster',
    name: '',
    size: 'medium',
    creatureType: 'humanoid',
    alignment: 'unaligned',
    ac: '12',
    hp: '2d8+2',
    speeds: 'walk 30 ft.',
    abilities: { str: '10', dex: '10', con: '10', int: '10', wis: '10', cha: '10' },
    saveProfs: [],
    skills: '',
    senses: 'passive Perception 10',
    resistances: '',
    immunities: '',
    conditionImmunities: '',
    vulnerabilities: '',
    cr: '1/4',
    traits: [],
    actions: [],
    legendaryActionsMax: '',
    imageUrl: '',
  };
}

export function blankSpellDraft(): SpellDraft {
  return {
    kind: 'spell',
    name: '',
    level: '1',
    school: 'Evocation',
    castingTime: '1 action',
    range: '60 feet',
    components: 'V, S',
    duration: 'Instantaneous',
    concentration: false,
    ritual: false,
    classes: [],
    effect: 'none',
    saveAbility: 'dex',
    damage: '',
    damageType: '',
    upcast: '',
    description: '',
    imageUrl: '',
    rider: blankRiderDraft(),
  };
}

export function blankRiderDraft(): RiderDraft {
  return { enabled: false, label: '', appliesTo: ['melee_weapon_attack'], attackBonus: '', damageBonus: '', damageType: '', oncePerTurn: false };
}

export function blankFeatureDraft(): FeatureDraft {
  return { kind: 'feature', name: '', category: 'feature', description: '', imageUrl: '', rider: blankRiderDraft(), feat: blankFeatDraft() };
}

export function blankItemDraft(): ItemDraft {
  return {
    kind: 'item',
    name: '',
    category: 'weapon',
    weight: '',
    cost: '',
    rarity: 'none',
    attunement: false,
    weaponAbility: 'str',
    weaponKind: 'simple',
    weaponRanged: false,
    weaponProperties: [],
    rangeNormal: '',
    rangeLong: '',
    versatileDamage: '',
    damage: '1d8',
    damageType: 'slashing',
    magicBonus: '0',
    armorBase: '14',
    armorKind: 'medium',
    acBonus: '',
    charges: '',
    description: '',
    imageUrl: '',
  };
}

export function blankDraft(kind: BuilderKind): BuilderDraft {
  return kind === 'monster' ? blankMonsterDraft() : kind === 'spell' ? blankSpellDraft() : kind === 'feature' ? blankFeatureDraft() : blankItemDraft();
}

// ------------------------------------------------------------------ helpers

const trim = (s: string) => s.trim();
const intOf = (s: string): number | null => (/^[+-]?\d+$/.test(s.trim()) ? Number.parseInt(s.trim(), 10) : null);
const signed = (n: number) => (n >= 0 ? `+${n}` : String(n));
const spaced = (formula: string) => formula.replace(/\s+/g, '').replace(/([+-])/g, ' $1 ').trim();
const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);
/** "bludgeoning, piercing, and slashing from nonmagical attacks" is one entry, not three. */
const csv = (s: string) => (s.match(/\s*bludgeoning, piercing,? and slashing[^,;]*|[^,;]+/gi) ?? []).map(trim).filter(Boolean);
const lines = (s: string) => s.split(/\n+/).map(trim).filter(Boolean);
const ordinal = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;
const AB_LABEL: Record<AbilityKey, string> = { str: 'Str', dex: 'Dex', con: 'Con', int: 'Int', wis: 'Wis', cha: 'Cha' };

function checkFormula(raw: string, field: string, errors: FieldErrors, required: boolean): string | undefined {
  const t = trim(raw);
  if (!t) {
    if (required) errors[field] = 'Enter dice like 2d6+3.';
    return undefined;
  }
  const res = normalizeFormula(t);
  if (res.kind === 'invalid') {
    errors[field] = 'Use dice and numbers only, like 2d6+3.';
    return undefined;
  }
  return res.value;
}

export function newHomebrewId(name: string, draftId: string | undefined, now: number = Date.now()): string {
  if (draftId) return draftId;
  return `hb-${slugifyText(name) || 'entry'}-${now.toString(36)}`;
}

export type DraftResult =
  | { ok: true; entity: CompendiumEntity; notes: string[] }
  | { ok: false; errors: FieldErrors };

export interface DraftOptions {
  /** Used for the id suffix of a new entry (tests pass a fixed value). */
  now?: number;
}

// ------------------------------------------------------------------ monsters

/** The generated line of an attack; without damage it stops after "Hit:" and the effect text follows. */
function attackBase(a: MonsterActionDraft, toHit: number, damage: string | undefined): string {
  const line = `${a.ranged ? 'Ranged' : 'Melee'} Weapon Attack: ${signed(toHit)} to hit, ${a.ranged ? 'range' : 'reach'} ${trim(a.reach) || '5 ft.'}, one target. Hit:`;
  if (!damage) return line;
  const avg = averageFormula(damage);
  return `${line} ${avg === null ? '' : `${avg} (${spaced(damage)}) `}${trim(a.damageType) ? `${trim(a.damageType).toLowerCase()} ` : ''}damage.`;
}

/** The SRD wording of a forced save, so a copied monster's own sentence is recognised. */
function hitSaveSentence(s: HitSave): string {
  const damage = `${averageFormula(s.damageFormula) ?? 0} (${spaced(s.damageFormula)}) ${s.damageType} damage`;
  const save = `DC ${s.dc} ${ABILITY_NAMES[s.ability]} saving throw`;
  return s.onSuccess === 'half'
    ? `The target must make a ${save}, taking ${damage} on a failed save, or half as much damage on a successful one.`
    : `The target must succeed on a ${save} or take ${damage}.`;
}

/** Reads the forced save off the draft. `undefined` = none, `null` = a field is wrong (see `errors`). */
function hitSaveFromDraft(d: HitSaveDraft, p: string, errors: FieldErrors): HitSave | null | undefined {
  if (!d.enabled) return undefined;
  const dc = intOf(d.dc);
  const dcOk = dc !== null && dc >= 1 && dc <= 40;
  if (!dcOk) errors[`${p}.dc`] = 'DC must be a whole number from 1 to 40.';
  const typeOk = isKnownDamageType(trim(d.damageType).toLowerCase());
  if (!typeOk) errors[`${p}.damageType`] = 'Pick a damage type such as poison.';
  const damage = checkFormula(d.damage, `${p}.damage`, errors, true);
  if (!dcOk || !typeOk || !damage) return null;
  const cleaned = cleanHitSave({ ability: d.ability, dc, damageFormula: damage, damageType: d.damageType, onSuccess: d.onSuccess });
  if ('value' in cleaned) return cleaned.value;
  errors[`${p}.damage`] = 'Use dice and numbers only, like 2d8.';
  return null;
}

function saveBase(a: MonsterActionDraft, dc: number, damage: string | undefined): string {
  const avg = damage ? averageFormula(damage) : null;
  const dmg = damage
    ? `, taking ${avg === null ? '' : `${avg} (${spaced(damage)}) `}${trim(a.damageType) ? `${trim(a.damageType).toLowerCase()} ` : ''}damage on a failed save${a.halfOnSave ? ', or half as much damage on a successful one' : ''}`
    : '';
  return `Each target must make a DC ${dc} ${ABILITY_NAMES[a.saveAbility]} saving throw${dmg}.`;
}

function monsterActivity(a: MonsterActionDraft, i: number, id: string, errors: FieldErrors): Activity | null {
  const p = `actions.${i}`;
  const name = trim(a.name);
  if (!name) errors[`${p}.name`] = 'Name this action.';
  const economy: ActionEconomy = a.economy;
  if (a.kind === 'multiattack' || a.kind === 'other') {
    const text = trim(a.text);
    if (!text) errors[`${p}.text`] = a.kind === 'multiattack' ? 'Describe the multiattack ("The dragon makes three attacks...").' : 'Describe what this does.';
    return { id: `act-${id}-${i}`, name, type: 'utility', actionEconomy: economy, description: text };
  }
  if (a.kind === 'attack') {
    const toHit = intOf(a.toHit);
    if (toHit === null) errors[`${p}.toHit`] = 'To-hit must be a whole number like 6.';
    const damage = checkFormula(a.damage, `${p}.damage`, errors, false);
    const hitSave = hitSaveFromDraft(a.hitSave, `${p}.hitSave`, errors);
    const text = trim(a.text);
    // a web or a tendril deals no damage, but then the hit has to do something else
    if (!trim(a.damage) && !text && !a.hitSave.enabled) errors[`${p}.damage`] = 'Enter dice like 2d6+3, or describe below what a hit does.';
    if (toHit === null || hitSave === null || (!damage && (trim(a.damage) || (!text && !hitSave)))) return null;
    // a text that already has this save in its own words is not said twice
    const saveLine = hitSave && !text.includes(`DC ${hitSave.dc} ${ABILITY_NAMES[hitSave.ability]} saving throw`) ? hitSaveSentence(hitSave) : '';
    return {
      id: `act-${id}-${i}`,
      name,
      type: 'attack',
      actionEconomy: economy,
      attackBonusFormula: String(toHit),
      ...(damage ? { damageFormula: damage } : {}),
      ...(damage && trim(a.damageType) ? { damageType: trim(a.damageType).toLowerCase() } : {}),
      ...(hitSave ? { hitSave } : {}),
      ...keptOf(a),
      description: [attackBase(a, toHit, damage), saveLine, text].filter(Boolean).join(' '),
    };
  }
  const dc = intOf(a.saveDc);
  if (dc === null || dc < 1 || dc > 30) errors[`${p}.saveDc`] = 'DC must be a whole number from 1 to 30.';
  const damage = checkFormula(a.damage, `${p}.damage`, errors, false);
  if (dc === null || dc < 1 || dc > 30 || (trim(a.damage) && !damage)) return null;
  return {
    id: `act-${id}-${i}`,
    name,
    type: 'save',
    actionEconomy: economy,
    saveAbility: a.saveAbility,
    saveDcFormula: String(dc),
    ...(damage ? { damageFormula: damage } : {}),
    ...(damage && trim(a.damageType) ? { damageType: trim(a.damageType).toLowerCase() } : {}),
    ...keptOf(a),
    description: trim(a.text) || saveBase(a, dc, damage),
  };
}

/** The stored conditions and limits of an action whose text was not edited. */
function keptOf(a: MonsterActionDraft): Pick<Activity, 'inflicts' | 'affects'> {
  if (!a.kept || trim(a.kept.text) !== trim(a.text)) return {};
  const { inflicts, affects } = a.kept;
  return { ...(inflicts ? { inflicts } : {}), ...(affects ? { affects } : {}) };
}

/** Saves text ("Dex +5, Wis +3") from the proficient abilities. */
export function formatSaves(abilities: Record<AbilityKey, string>, profs: readonly AbilityKey[], cr: string): string {
  const pb = proficiencyBonusForCr(cr);
  return ABILITY_KEYS.filter((k) => profs.includes(k))
    .map((k) => `${AB_LABEL[k]} ${signed(abilityMod(intOf(abilities[k]) ?? 10) + pb)}`)
    .join(', ');
}

/** Offense numbers read off the draft for the "suggested CR" hint. */
export function monsterDraftStats(d: MonsterDraft): CrSuggestInput | null {
  const ac = intOf(d.ac);
  const hp = averageFormula(d.hp);
  if (ac === null || hp === null || hp < 1) return null;
  const attacks = d.actions.filter((a) => a.kind === 'attack');
  const attackDamage = attacks.map(
    (a) => (averageFormula(a.damage) ?? 0) + (a.hitSave.enabled ? (averageFormula(a.hitSave.damage) ?? 0) * (a.hitSave.onSuccess === 'half' ? 0.75 : 1) : 0)
  );
  const hasMulti = d.actions.some((a) => a.kind === 'multiattack');
  const melee = hasMulti ? attackDamage.reduce((s, x) => s + x, 0) : Math.max(0, ...attackDamage);
  const saves = d.actions.filter((a) => a.kind === 'save' && trim(a.damage));
  const saveDamage = Math.max(0, ...saves.map((a) => (averageFormula(a.damage) ?? 0) * (a.halfOnSave ? 0.75 : 1)));
  const toHits = attacks.map((a) => intOf(a.toHit)).filter((n): n is number => n !== null);
  const dcs = d.actions.filter((a) => a.kind === 'save').map((a) => intOf(a.saveDc)).filter((n): n is number => n !== null);
  return {
    ac,
    hp,
    dpr: Math.max(melee, saveDamage),
    ...(toHits.length ? { attackBonus: Math.max(...toHits) } : {}),
    ...(dcs.length ? { saveDc: Math.max(...dcs) } : {}),
  };
}

function monsterToEntity(d: MonsterDraft, opts: DraftOptions): DraftResult {
  const errors: FieldErrors = {};
  const name = trim(d.name);
  if (!name) errors.name = 'Give the monster a name.';
  const ac = intOf(d.ac);
  if (ac === null || ac < 0 || ac > 50) errors.ac = 'Armor class must be a whole number from 0 to 50.';
  const hpAvg = averageFormula(d.hp);
  if (hpAvg === null || hpAvg < 1) errors.hp = 'Enter hit points as a number (45) or hit dice (6d10+12).';
  const scores = {} as Record<AbilityKey, number>;
  for (const k of ABILITY_KEYS) {
    const n = intOf(d.abilities[k]);
    if (n === null || n < 1 || n > 30) errors[`abilities.${k}`] = 'Score must be a whole number from 1 to 30.';
    scores[k] = n ?? 10;
  }
  const cr = normalizeCr(d.cr);
  if (cr === undefined || !(cr in CR_XP_TABLE)) errors.cr = 'Challenge rating must be 0, 1/8, 1/4, 1/2 or a whole number up to 30.';
  const legendary = trim(d.legendaryActionsMax) ? intOf(d.legendaryActionsMax) : 0;
  if (legendary === null || legendary < 0 || legendary > 10) errors.legendaryActionsMax = 'Use a whole number from 0 to 10.';

  const id = newHomebrewId(name, d.id, opts.now);
  const activities: Activity[] = [];
  d.actions.forEach((a, i) => {
    const act = monsterActivity(a, i, id, errors);
    if (act) activities.push(act);
  });
  d.traits.forEach((t, i) => {
    if (!trim(t.name)) errors[`traits.${i}.name`] = 'Name this trait.';
    if (!trim(t.text)) errors[`traits.${i}.text`] = 'Describe this trait.';
  });
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const type = [cap(d.size), trim(d.creatureType).toLowerCase()].filter(Boolean).join(' ');
  const header = trim(d.alignment) ? `${type}, ${trim(d.alignment).toLowerCase()}` : type;
  const hpText = /^\d+$/.test(trim(d.hp)) ? trim(d.hp) : `${hpAvg} (${spaced(trim(d.hp))})`;
  const abilityLine = ABILITY_KEYS.map((k) => `${k.toUpperCase()} ${scores[k]} (${signed(abilityMod(scores[k]))})`).join(' ');
  const saves = formatSaves(d.abilities, d.saveProfs, cr!);
  const raw = {
    id,
    name,
    source: 'Homebrew',
    ruleset: 'homebrew',
    category: 'monster',
    ...(trim(d.imageUrl) ? { imageUrl: trim(d.imageUrl) } : {}),
    entries: [header, `Hit Points: ${hpText}`, abilityLine],
    activities,
    monsterMeta: {
      ac,
      hp: hpAvg,
      dexModifier: abilityMod(scores.dex),
      abilities: scores,
      cr,
      size: d.size,
      ...(trim(d.creatureType) ? { creatureType: trim(d.creatureType).toLowerCase() } : {}),
      ...(trim(d.speeds) ? { speeds: trim(d.speeds) } : {}),
      ...(saves ? { saves } : {}),
      ...(trim(d.skills) ? { skills: trim(d.skills) } : {}),
      ...(trim(d.senses) ? { senses: trim(d.senses) } : {}),
      resistances: csv(d.resistances),
      immunities: csv(d.immunities),
      ...(trim(d.conditionImmunities) ? { conditionImmunities: csv(d.conditionImmunities) } : {}),
      vulnerabilities: csv(d.vulnerabilities),
      traits: d.traits.map((t) => `${trim(t.name)}: ${trim(t.text)}`),
      ...(legendary ? { legendaryActionsMax: legendary } : {}),
    },
  };
  return finish(raw);
}

function finish(raw: unknown): DraftResult {
  const res = sanitizeEntity(raw, { defaultRuleset: 'homebrew', sourceLabel: 'Homebrew' });
  if (!res.ok) return { ok: false, errors: { form: res.reason } };
  return { ok: true, entity: res.entity, notes: res.notes };
}

// ------------------------------------------------------------------ riders (class buttons)

/** The rider of a draft, or undefined when the section is off. Errors are keyed `rider.<field>`. */
function riderFromDraft(r: RiderDraft, entityName: string, entityId: string, errors: FieldErrors): RiderDef | undefined {
  if (!r.enabled) return undefined;
  if (r.kept) return r.kept.id ? r.kept : { ...r.kept, id: entityId };
  const appliesTo = r.appliesTo.filter(isRiderTarget);
  if (appliesTo.length === 0) errors['rider.appliesTo'] = 'Pick at least one kind of attack the button applies to.';
  const attackBonus = checkFormula(r.attackBonus, 'rider.attackBonus', errors, false);
  const damageBonus = checkFormula(r.damageBonus, 'rider.damageBonus', errors, false);
  if (!trim(r.attackBonus) && !trim(r.damageBonus)) errors['rider.damageBonus'] = 'Enter an attack bonus or a damage bonus, like 1d6.';
  for (const [field, value] of [['rider.attackBonus', attackBonus], ['rider.damageBonus', damageBonus]] as const) {
    if (value && !riderDiceOk(value)) errors[field] = 'Too many dice: at most 100 dice of up to 1000 sides.';
  }
  const damageType = trim(r.damageType).toLowerCase();
  if (damageType && !isKnownDamageType(damageType)) errors['rider.damageType'] = 'Pick a damage type from the list, or leave it empty.';
  return {
    id: entityId,
    label: trim(r.label) || entityName,
    mode: 'toggle',
    appliesTo,
    ...(attackBonus ? { attackBonus } : {}),
    ...(damageBonus ? { damageBonus } : {}),
    ...(damageType ? { damageType } : {}),
    ...(r.oncePerTurn ? { oncePerTurn: true } : {}),
  };
}

function riderToDraft(rider: RiderDef | undefined, copy: boolean): RiderDraft {
  const d = blankRiderDraft();
  if (!rider) return d;
  // Level scaling and spend riders have no form fields: keep them whole (a copy takes the new entry's id on save).
  if (rider.mode !== 'toggle' || rider.scale) return { ...d, enabled: true, label: rider.label, kept: copy ? { ...rider, id: '' } : rider };
  return {
    enabled: true,
    label: rider.label,
    appliesTo: rider.appliesTo.filter(isRiderTarget),
    attackBonus: rider.attackBonus ?? '',
    damageBonus: rider.damageBonus ?? '',
    damageType: rider.damageType ?? '',
    oncePerTurn: Boolean(rider.oncePerTurn),
  };
}

/** `finish`, plus: a rider the form asked for must survive the cleaning. */
function finishWithRider(raw: Record<string, unknown>, rider: RiderDef | undefined): DraftResult {
  const res = finish(rider ? { ...raw, rider } : raw);
  if (res.ok && rider && !res.entity.rider) return { ok: false, errors: { 'rider.form': `The class button could not be saved: ${res.notes.filter((n) => n.startsWith('rider')).join('; ') || 'check its fields'}.` } };
  return res;
}

// ------------------------------------------------------------------ features

/** The FeatMeta a feat draft stands for (field errors keyed `feat.<field>`). */
function featFromDraft(d: FeatDraft, errors: FieldErrors): FeatMeta {
  const feat: FeatMeta = { ...(d.kept ?? {}), type: d.type };
  delete feat.repeatable;
  delete feat.prerequisite;
  if (d.repeatable) feat.repeatable = true;
  else delete feat.repeatKey;
  const pre = parseFeatPrerequisiteText(d.prerequisite);
  if (pre) feat.prerequisite = pre;
  const points = trim(d.abilityPoints);
  if (points) {
    const n = intOf(points);
    if (n === null || n < 1 || n > 6) errors['feat.abilityPoints'] = 'Ability points must be a whole number from 1 to 6.';
    else if (d.abilityFrom.length === 0) errors['feat.abilityFrom'] = 'Tick the abilities the points may go to.';
    else feat.abilityIncrease = { points: n, from: [...d.abilityFrom], maxPerAbility: d.kept?.abilityIncrease?.maxPerAbility ?? 1, cap: d.kept?.abilityIncrease?.cap ?? 20 };
  } else delete feat.abilityIncrease;
  const sk = trim(d.skillsChoose);
  const grants = { ...(d.kept?.grants ?? {}) };
  if (sk) {
    const n = intOf(sk);
    if (n === null || n < 1 || n > 18) errors['feat.skillsChoose'] = 'Skills to pick must be a whole number from 1 to 18.';
    else grants.skills = { choose: n, ...(d.kept?.grants?.skills?.from ? { from: d.kept.grants.skills.from } : {}) };
  } else delete grants.skills;
  if (Object.keys(grants).length > 0) feat.grants = grants;
  else delete feat.grants;
  return feat;
}

function prerequisiteToText(p: FeatPrerequisite | undefined): string {
  if (!p) return '';
  if (p.text) return p.text;
  const parts: string[] = [];
  if (p.level) parts.push(`Level ${p.level}+`);
  if (p.abilities) parts.push(`${p.abilities.anyOf.map((a) => a.ability.toUpperCase()).join(' or ')} ${p.abilities.anyOf[0]?.min ?? ''}`);
  if (p.spellcasting) parts.push('The ability to cast at least one spell');
  if (p.proficiency) parts.push(`Proficiency with ${p.proficiency.replace('_', ' ')}`);
  return parts.join(', ');
}

function featToDraft(f: FeatMeta | undefined): FeatDraft {
  if (!f) return blankFeatDraft();
  return {
    type: (FEAT_TYPES as readonly string[]).includes(f.type) ? f.type : 'other',
    prerequisite: prerequisiteToText(f.prerequisite),
    repeatable: Boolean(f.repeatable),
    abilityPoints: f.abilityIncrease ? String(f.abilityIncrease.points) : '',
    abilityFrom: f.abilityIncrease ? [...f.abilityIncrease.from] : [],
    skillsChoose: f.grants?.skills ? String(f.grants.skills.choose) : '',
    kept: f,
  };
}

function featureToEntity(d: FeatureDraft, opts: DraftOptions): DraftResult {
  const errors: FieldErrors = {};
  const name = trim(d.name);
  if (!name) errors.name = 'Give the feature a name.';
  const id = newHomebrewId(name, d.id, opts.now);
  const rider = riderFromDraft(d.rider, name, id, errors);
  const feat = d.category === 'feat' ? featFromDraft(d.feat, errors) : undefined;
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return finishWithRider(
    {
      id,
      name,
      source: 'Homebrew',
      ruleset: 'homebrew',
      category: d.category,
      ...(trim(d.imageUrl) ? { imageUrl: trim(d.imageUrl) } : {}),
      entries: lines(d.description),
      activities: [],
      ...(feat ? { feat } : {}),
    },
    rider
  );
}

// ------------------------------------------------------------------ spells

function economyOfCastingTime(t: string): ActionEconomy {
  if (/bonus action/i.test(t)) return 'bonus_action';
  if (/reaction/i.test(t)) return 'reaction';
  return 'action';
}

function spellToEntity(d: SpellDraft, opts: DraftOptions): DraftResult {
  const errors: FieldErrors = {};
  const name = trim(d.name);
  if (!name) errors.name = 'Give the spell a name.';
  const level = intOf(d.level);
  if (level === null || level < 0 || level > 9) errors.level = 'Level must be 0 (cantrip) to 9.';
  const damage = checkFormula(d.damage, 'damage', errors, false);
  if (d.effect === 'heal' && !trim(d.damage)) errors.damage = 'Enter the healing dice, like 1d8.';
  const upcast = checkFormula(d.upcast, 'upcast', errors, false);
  const id = newHomebrewId(name, d.id, opts.now);
  const rider = riderFromDraft(d.rider, name, id, errors);
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const lvl = level!;
  const description = lines(d.description);
  const schoolLine = trim(d.school) ? (lvl === 0 ? `${cap(trim(d.school))} cantrip` : `${ordinal(lvl)}-level ${trim(d.school).toLowerCase()}`) : '';
  const activity: Activity = {
    id: `act-${id}`,
    name,
    type: d.effect === 'none' ? 'utility' : d.effect,
    actionEconomy: economyOfCastingTime(d.castingTime),
    ...(d.effect === 'attack' ? { attackBonusFormula: '@prof+@spell' } : {}),
    ...(d.effect === 'save' ? { saveAbility: d.saveAbility, saveDcFormula: '8+@prof+@spell' } : {}),
    ...(damage ? { damageFormula: damage } : {}),
    ...(damage && trim(d.damageType) ? { damageType: trim(d.damageType).toLowerCase() } : {}),
    ...(upcast ? { upcastDicePerLevel: upcast } : {}),
    ...(lvl >= 1 ? { resourceCost: { poolId: `spell_slot_${lvl}`, amount: 1 } } : {}),
    description: description.join('\n') || name,
  };
  return finishWithRider({
    id,
    name,
    source: 'Homebrew',
    ruleset: 'homebrew',
    category: 'spell',
    ...(trim(d.imageUrl) ? { imageUrl: trim(d.imageUrl) } : {}),
    spellLevel: lvl,
    ...(trim(d.castingTime) ? { castingTime: trim(d.castingTime) } : {}),
    ...(trim(d.range) ? { range: trim(d.range) } : {}),
    ...(trim(d.components) ? { components: trim(d.components) } : {}),
    ...(trim(d.duration) ? { duration: trim(d.duration) } : {}),
    concentration: d.concentration,
    ritual: d.ritual,
    classes: d.classes,
    entries: [...(schoolLine ? [schoolLine] : []), ...description],
    activities: [activity],
  }, rider);
}

// ------------------------------------------------------------------ items

function itemToEntity(d: ItemDraft, opts: DraftOptions): DraftResult {
  const errors: FieldErrors = {};
  const name = trim(d.name);
  if (!name) errors.name = 'Give the item a name.';
  if (trim(d.weight) && !(Number(d.weight) >= 0)) errors.weight = 'Weight is a number of pounds.';
  const bonus = trim(d.magicBonus) ? intOf(d.magicBonus) : 0;
  if (bonus === null || bonus < 0 || bonus > 3) errors.magicBonus = 'Magic bonus is 0 to 3.';
  const acBonus = trim(d.acBonus) ? intOf(d.acBonus) : null;
  if (trim(d.acBonus) && acBonus === null) errors.acBonus = 'AC bonus must be a whole number.';
  const charges = trim(d.charges) ? intOf(d.charges) : null;
  if (trim(d.charges) && (charges === null || charges < 1)) errors.charges = 'Charges must be a whole number of 1 or more.';
  let damage: string | undefined;
  let versatile: string | undefined;
  let armorBase: number | null = null;
  let range: WeaponData['range'];
  if (d.category === 'weapon') {
    damage = checkFormula(d.damage, 'damage', errors, true);
    versatile = checkFormula(d.versatileDamage, 'versatileDamage', errors, false);
    if (trim(d.rangeNormal) || trim(d.rangeLong)) {
      const normal = intOf(d.rangeNormal);
      const long = intOf(d.rangeLong);
      if (normal === null || long === null || normal < 1 || long < normal) {
        errors.rangeNormal = 'Range is two whole numbers of feet, the long range at least the normal one.';
      } else range = { normal, long };
    }
  }
  if (d.category === 'armor') {
    armorBase = intOf(d.armorBase);
    if (armorBase === null || armorBase < 1 || armorBase > 30) errors.armorBase = 'Base AC must be a whole number from 1 to 30.';
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const id = newHomebrewId(name, d.id, opts.now);
  const b = bonus ?? 0;
  const activities: Activity[] =
    d.category === 'weapon' && damage
      ? [{
          id: `act-${id}`,
          name,
          type: 'attack',
          actionEconomy: 'action',
          attackAbility: d.weaponAbility,
          attackBonusFormula: `@mod+@prof${b ? `+${b}` : ''}`,
          damageFormula: `${damage}+@mod${b ? `+${b}` : ''}`,
          ...(trim(d.damageType) ? { damageType: trim(d.damageType).toLowerCase() } : {}),
        }]
      : [];
  const rarityLine = d.rarity === 'none' ? '' : `${cap(d.rarity)}${d.attunement ? ' (requires attunement)' : ''}`;
  const entries = [
    ...(rarityLine ? [rarityLine] : []),
    ...(trim(d.cost) ? [`Cost: ${trim(d.cost)}`] : []),
    ...(charges ? [`Charges: ${charges}`] : []),
    ...lines(d.description),
  ];
  const flat = d.category === 'shield' ? (acBonus ?? 2) : d.category === 'gear' || d.category === 'armor' ? acBonus : null;
  return finish({
    id,
    name,
    source: 'Homebrew',
    ruleset: 'homebrew',
    category: d.category,
    ...(trim(d.imageUrl) ? { imageUrl: trim(d.imageUrl) } : {}),
    ...(trim(d.weight) ? { weight: Number(d.weight) } : {}),
    ...(d.attunement ? { requiresAttunement: true } : {}),
    ...(d.category === 'weapon'
      ? {
          weapon: {
            kind: d.weaponKind,
            ranged: d.weaponRanged,
            properties: [...new Set<WeaponProperty>([...d.weaponProperties, ...(versatile ? (['versatile'] as const) : [])])],
            ...(range ? { range } : {}),
            ...(versatile ? { versatileDamage: versatile } : {}),
          },
        }
      : {}),
    ...(d.category === 'armor' && armorBase !== null
      ? { acFormula: { base: armorBase, dexCap: d.armorKind === 'light' ? null : d.armorKind === 'medium' ? 2 : 0 } }
      : {}),
    ...(flat !== null && flat !== undefined ? { acFlatBonus: flat } : {}),
    entries,
    activities,
  });
}

// ------------------------------------------------------------------ public

/** Checks a draft and builds the entity (cleaned by sanitizeEntity). Field errors are keyed like "name", "actions.0.damage"; `form` is a whole-entry problem. */
export function draftToEntity(draft: BuilderDraft, opts: DraftOptions = {}): DraftResult {
  if (draft.kind === 'monster') return monsterToEntity(draft, opts);
  if (draft.kind === 'spell') return spellToEntity(draft, opts);
  if (draft.kind === 'feature') return featureToEntity(draft, opts);
  return itemToEntity(draft, opts);
}

/** "Melee Weapon Attack: +5 to hit, reach 5 ft., ..." (2014) and "Melee Attack Roll: +5, reach 5 ft. Hit:" (2024). */
const ATTACK_LINE = /^(Melee or Ranged|Melee|Ranged) (?:(?:Weapon|Spell) )?Attack(?: Roll)?: [+-]?\d+(?: to hit)?(?: \([^)]*\))?, (?:reach|range) (.+?)(?=,|\s+Hit:)/i;

/** What an attack's text says beyond the part the builder writes itself (to hit, reach, damage, forced save). */
function attackExtraText(a: Activity): string {
  const desc = (a.description ?? '').trim();
  const at = desc.indexOf('Hit:');
  if (at < 0 || !ATTACK_LINE.test(desc)) return desc;
  let rest = desc.slice(at + 4).trim();
  if (a.damageFormula) {
    const first = /^\d+(?:\s*\([^)]*\))?(?:\s+[a-z]+(?: \+ [a-z]+)*)?\s+damage/i.exec(rest);
    if (first) {
      rest = rest.slice(first[0].length);
      // "plus 3 (1d6) fire damage" is in the damage fields too when the type names both
      for (let n = (a.damageType ?? '').split(' + ').length; n > 1; n--) rest = rest.replace(/^,?\s*plus\s+\d+(?:\s*\([^)]*\))?\s+[a-z]+\s+damage/i, '');
      if (rest.startsWith('.')) rest = rest.slice(1).trim();
      else {
        // "..., and the target is grappled" becomes its own sentence
        rest = rest.replace(/^[\s,;\u2014]+/, '').replace(/^and\s+/i, '');
        rest = rest.charAt(0).toUpperCase() + rest.slice(1);
      }
    }
  }
  if (a.hitSave) {
    const sentence = hitSaveSentence(a.hitSave);
    if (rest.startsWith(sentence)) rest = rest.slice(sentence.length).trim();
  }
  return rest;
}

function monsterActionFromActivity(a: Activity, i: number): MonsterActionDraft {
  const base = blankMonsterAction('other');
  const economy = a.actionEconomy === 'bonus_action' || a.actionEconomy === 'reaction' ? a.actionEconomy : 'action';
  const out: MonsterActionDraft = { ...base, key: `a${i}`, name: a.name, economy, damage: a.damageFormula ?? '', damageType: a.damageType ?? '', text: a.description ?? '' };
  if (a.type === 'attack') {
    const hit = a.attackBonusFormula ? intOf(a.attackBonusFormula) : null;
    out.kind = 'attack';
    if (a.hitSave) {
      const { ability, dc, damageFormula, damageType, onSuccess } = a.hitSave;
      out.hitSave = { enabled: true, ability, dc: String(dc), damage: damageFormula, damageType, onSuccess };
    }
    out.toHit = hit === null ? '0' : String(hit);
    const m = ATTACK_LINE.exec(a.description ?? '');
    out.ranged = m?.[1]?.toLowerCase() === 'ranged';
    out.reach = m?.[2]?.trim() ?? '5 ft.';
    out.text = attackExtraText(a);
    // hand-made monsters write an effect as "0 restrained" damage: in the builder that is no damage and a text
    if (a.damageFormula?.trim() === '0') {
      out.damage = '';
      out.damageType = '';
      if (!out.text && a.damageType && !isKnownDamageType(a.damageType)) out.text = `The target is ${a.damageType}.`;
    }
  } else if (a.type === 'save') {
    out.kind = 'save';
    out.saveAbility = a.saveAbility ?? 'dex';
    out.saveDc = a.saveDcFormula && intOf(a.saveDcFormula) !== null ? a.saveDcFormula : '12';
    out.halfOnSave = /half as much damage/i.test(a.description ?? '');
    const dc = intOf(out.saveDc) ?? 12;
    if ((a.description ?? '') === saveBase(out, dc, a.damageFormula)) out.text = '';
  } else if (a.type === 'utility' && /^multiattack$/i.test(a.name.trim())) {
    out.kind = 'multiattack';
  }
  // "one Medium or smaller creature" is in the part of the line the builder writes anew
  const read = a.inflicts ? null : inflictsOf(a);
  const inflicts = a.inflicts ?? (read?.maxSize ? read : undefined);
  if (inflicts || a.affects) out.kept = { text: out.text, ...(inflicts ? { inflicts } : {}), ...(a.affects ? { affects: a.affects } : {}) };
  return out;
}

/**
 * Opens an existing entry as a draft. With `copy`, the id is dropped and the name gets " (copy)" so saving makes a new
 * homebrew entry. Returns null for categories the builders do not cover (class features, backgrounds...).
 */
export function entityToDraft(entity: CompendiumEntity, opts: { copy?: boolean } = {}): BuilderDraft | null {
  const common = {
    ...(opts.copy ? {} : { id: entity.id }),
    name: opts.copy ? `${entity.name} (copy)` : entity.name,
    imageUrl: entity.imageUrl ?? '',
  };
  if (entity.category === 'monster') {
    const meta = entity.monsterMeta;
    const d = blankMonsterDraft();
    const dexScore = meta ? clamp(10 + 2 * meta.dexModifier, 1, 30) : 10;
    const header = entity.entries[0] ?? '';
    const hm = header.match(/^(\w+)\s+([^,]*?)(?:,\s*(.+))?$/);
    const sizeWord = hm?.[1]?.toLowerCase();
    const hasHeader = Boolean(sizeWord && (CREATURE_SIZES as readonly string[]).includes(sizeWord));
    const hpLine = entity.entries.find((e) => /^Hit Points:/i.test(e));
    const hpDice = hpLine?.match(/\(([^)]+)\)/)?.[1]?.replace(/\s+/g, '');
    const abilities = { ...d.abilities, dex: String(dexScore) };
    for (const [k, score] of Object.entries(meta?.abilities ?? abilityScoresFromText(entity.entries) ?? {})) abilities[k as AbilityKey] = String(score);
    const cr = meta?.cr ? normalizeCr(meta.cr) ?? d.cr : d.cr;
    const saveProfs = ABILITY_KEYS.filter((k) => new RegExp(`\\b${AB_LABEL[k]}\\s*[+-]\\d`, 'i').test(meta?.saves ?? ''));
    return {
      ...d,
      ...common,
      kind: 'monster',
      size: meta?.size ?? (hasHeader ? (sizeWord as CreatureSize) : d.size),
      creatureType: meta?.creatureType ?? (hasHeader ? (hm?.[2]?.trim() ?? '') : ''),
      alignment: hasHeader ? (hm?.[3]?.trim() ?? '') : '',
      ac: String(meta?.ac ?? d.ac),
      hp: hpDice && averageFormula(hpDice) !== null ? hpDice : String(meta?.hp ?? d.hp),
      speeds: meta?.speeds ?? '',
      abilities,
      saveProfs,
      skills: meta?.skills ?? '',
      senses: meta?.senses ?? '',
      resistances: (meta?.resistances ?? []).join(', '),
      immunities: (meta?.immunities ?? []).join(', '),
      conditionImmunities: (meta?.conditionImmunities ?? []).join(', '),
      vulnerabilities: (meta?.vulnerabilities ?? []).join(', '),
      cr,
      traits: (meta?.traits ?? []).map((t, i) => {
        const at = t.indexOf(': ');
        return at > 0 ? { key: `t${i}`, name: t.slice(0, at), text: t.slice(at + 2) } : { key: `t${i}`, name: t, text: t };
      }),
      actions: entity.activities.map(monsterActionFromActivity),
      legendaryActionsMax: meta?.legendaryActionsMax ? String(meta.legendaryActionsMax) : '',
    };
  }
  if (entity.category === 'spell') {
    const d = blankSpellDraft();
    const act = entity.activities[0];
    const schoolRe = new RegExp(`^(?:(${SPELL_SCHOOLS.join('|')}) cantrip|\\d(?:st|nd|rd|th)-level (${SPELL_SCHOOLS.join('|')}))$`, 'i');
    const sm = entity.entries[0]?.match(schoolRe);
    const school = sm ? cap((sm[1] ?? sm[2] ?? '').toLowerCase()) : '';
    const body = sm ? entity.entries.slice(1) : entity.entries;
    const description = (act?.upcastDicePerLevel ? body.filter((e) => !/^At Higher Levels/i.test(e)) : body).join('\n');
    return {
      ...d,
      ...common,
      kind: 'spell',
      level: String(entity.spellLevel ?? 0),
      school,
      castingTime: entity.castingTime ?? '',
      range: entity.range ?? '',
      components: entity.components ?? '',
      duration: entity.duration ?? '',
      concentration: Boolean(entity.concentration),
      ritual: Boolean(entity.ritual),
      classes: entity.classes ?? [],
      effect: act?.type === 'attack' || act?.type === 'save' || act?.type === 'heal' ? act.type : 'none',
      saveAbility: act?.saveAbility ?? 'dex',
      damage: act?.damageFormula ?? '',
      damageType: act?.damageType ?? '',
      upcast: act?.upcastDicePerLevel ?? '',
      description,
      rider: riderToDraft(entity.rider, Boolean(opts.copy)),
    };
  }
  if (entity.category === 'feature' || entity.category === 'feat') {
    return {
      ...common,
      kind: 'feature',
      category: entity.category,
      description: entity.entries.join('\n'),
      rider: riderToDraft(entity.rider, Boolean(opts.copy)),
      feat: entity.category === 'feat' ? featToDraft(entity.feat) : blankFeatDraft(),
    };
  }
  const itemCategories: readonly ItemCategory[] = ['weapon', 'armor', 'shield', 'gear'];
  const category = (itemCategories as readonly string[]).includes(entity.category) ? (entity.category as ItemDraft['category']) : 'gear';
  if (!['weapon', 'armor', 'shield', 'gear', 'feat', 'feature', 'infusion'].includes(entity.category)) return null;
  const d = blankItemDraft();
  const rest = [...entity.entries];
  let rarity: ItemRarity = 'none';
  let attunement = Boolean(entity.requiresAttunement);
  const rm = rest[0]?.match(/^(Common|Uncommon|Rare|Very rare|Legendary|Artifact)(?: \(requires attunement\))?$/i);
  if (rm) {
    rarity = rm[1]!.toLowerCase() as ItemRarity;
    attunement = attunement || /requires attunement/i.test(rest[0]!);
    rest.shift();
  }
  let cost = '';
  let charges = '';
  while (rest[0] && /^(?:Cost|Charges): /.test(rest[0])) {
    const line = rest.shift()!;
    if (line.startsWith('Cost: ')) cost = line.slice(6);
    else charges = line.slice(9);
  }
  const act = entity.activities[0];
  const bonusMatch = act?.attackBonusFormula?.match(/\+(\d)$/);
  const dmgMatch = act?.damageFormula?.match(/^(.*?)\+@mod(?:\+\d)?$/);
  const base = entity.acFormula?.base;
  return {
    ...d,
    ...common,
    kind: 'item',
    category,
    weight: entity.weight !== undefined ? String(entity.weight) : '',
    cost,
    rarity,
    attunement,
    weaponAbility: act?.attackAbility === 'dex' ? 'dex' : 'str',
    weaponKind: entity.weapon?.kind ?? d.weaponKind,
    // Older homebrew has no `weapon` field: keep it ranged when the old name/text guess says so.
    weaponRanged: entity.weapon?.ranged ?? (category === 'weapon' && guessRangedWeapon(entity.name, `${act?.description ?? ''} ${entity.entries.join(' ')}`)),
    weaponProperties: (entity.weapon?.properties ?? []).filter(isWeaponProperty),
    rangeNormal: entity.weapon?.range ? String(entity.weapon.range.normal) : '',
    rangeLong: entity.weapon?.range ? String(entity.weapon.range.long) : '',
    versatileDamage: entity.weapon?.versatileDamage ?? '',
    damage: dmgMatch?.[1] ?? act?.damageFormula ?? d.damage,
    damageType: act?.damageType ?? '',
    magicBonus: bonusMatch?.[1] ?? '0',
    armorBase: base !== undefined ? String(base) : d.armorBase,
    armorKind: entity.acFormula?.dexCap === null ? 'light' : entity.acFormula?.dexCap === 0 ? 'heavy' : 'medium',
    acBonus: entity.acFlatBonus !== undefined ? String(entity.acFlatBonus) : '',
    charges,
    description: rest.join('\n'),
  };
}
