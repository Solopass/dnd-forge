// Constants, small math, CR suggestion, draft types, and blank draft factories for homebrew builders.
import type { HitSave } from '../types/compendium';
import type { Activity, CompendiumEntity, CreatureSize, FeatMeta, RiderDef } from '../types/compendium';
import { DAMAGE_TYPES, RIDER_TARGETS, WEAPON_PROPERTIES, type FeatType, type RiderTarget, type WeaponKind, type WeaponProperty } from './content-vocabulary';
import type { AbilityKey } from '../types/core';
import { normalizeCr, normalizeFormula, slugifyText } from './import-normalize';
import { CR_XP_TABLE } from './encounter-math';

export const ABILITY_KEYS: readonly AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
export const ABILITY_NAMES: Record<AbilityKey, string> = {
  str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma',
};
export const AB_LABEL: Record<AbilityKey, string> = { str: 'Str', dex: 'Dex', con: 'Con', int: 'Int', wis: 'Wis', cha: 'Cha' };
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

export const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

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
  artCredit?: string;
  icon?: string;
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
  /** Optional selectable damage types at cast time (e.g. ["acid", "cold", "fire"]). */
  damageTypeOptions?: string[];
  /** Extra dice per slot level above the spell's level ("1d6"). */
  upcast: string;
  upcastStep?: string;
  description: string;
  imageUrl: string;
  artCredit?: string;
  icon?: string;
  rider: RiderDraft;
  /** Activities after the first (carried through unchanged on save). */
  extraActivities?: Activity[];
  /** Modifiers the form does not edit (carried through unchanged on save). */
  keptModifiers?: CompendiumEntity['modifiers'];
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
  artCredit?: string;
  icon?: string;
  rider: RiderDraft;
  /** Feat data (used when `category` is 'feat'). */
  feat: FeatDraft;
  /** Activities the form does not edit (carried through unchanged on save). */
  keptActivities?: Activity[];
  /** Modifiers the form does not edit (carried through unchanged on save). */
  keptModifiers?: CompendiumEntity['modifiers'];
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
  category: 'weapon' | 'armor' | 'shield' | 'gear' | 'infusion';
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
  /** When false, weapon damage omits `+@mod` (preserved when editing such an item). */
  weaponUsesMod?: boolean;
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
  artCredit?: string;
  icon?: string;
  /** Activities the form does not edit (non-weapon items or extra weapon activities). */
  keptActivities?: Activity[];
  /** Modifiers the form does not edit (carried through unchanged on save). */
  keptModifiers?: CompendiumEntity['modifiers'];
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

// ------------------------------------------------------------------ shared helpers

export const trim = (s: string) => s.trim();
export const intOf = (s: string): number | null => (/^[+-]?\d+$/.test(s.trim()) ? Number.parseInt(s.trim(), 10) : null);
export const signed = (n: number) => (n >= 0 ? `+${n}` : String(n));
export const spaced = (formula: string) => formula.replace(/\s+/g, '').replace(/([+-])/g, ' $1 ').trim();
export const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);
/** "bludgeoning, piercing, and slashing from nonmagical attacks" is one entry, not three. */
export const csv = (s: string) => (s.match(/\s*bludgeoning, piercing,? and slashing[^,;]*|[^,;]+/gi) ?? []).map(trim).filter(Boolean);
export const lines = (s: string) => s.split(/\n+/).map(trim).filter(Boolean);
export const ordinal = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;

export function checkFormula(raw: string, field: string, errors: FieldErrors, required: boolean): string | undefined {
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
