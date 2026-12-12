/**
 * Riders: the data behind the class quick buttons (Rage, Sneak Attack, Bless, Hex, Smite, ...).
 * A rider is a `RiderDef` on a feature, feat or spell entry (`CompendiumEntity.rider`). This file finds the
 * riders a sheet has, resolves their `@scale` value from class levels, and says which attacks one applies to.
 * Pure: no React, DOM or storage. Randomness is not needed here; the roll code lives in `activity-roll.ts`.
 */
import type { ResolvedActivity } from '../types/character';
import type { CompendiumEntity, RiderDef } from '../types/compendium';
import type { ActiveBuffState, Ruleset } from '../types/core';
import type { ActiveEffect } from '../types/combat';
import type { RawCharacterState } from '../types/character';
import { RIDER_MAX_DICE, riderDiceOk } from './content-vocabulary';

// ---------------------------------------------------------------------------------------------------
// Built-in riders

const ROGUE_SNEAK_TABLE: Record<string, string> = {};
for (let lvl = 1; lvl <= 19; lvl += 2) ROGUE_SNEAK_TABLE[String(lvl)] = `${(lvl + 1) / 2}d6`;

/** One built-in rider and how it is found: by entry name (and ruleset), so old sheet copies without `rider` still work. */
export interface BuiltinRiderRule {
  /** Entry name, lower case, no "(...)" or ": ..." suffix. */
  name: string;
  /** Rulesets the rule applies to (default: all). */
  rulesets?: readonly Ruleset[];
  /** Class whose levels give the button even without a matching entry (a Barbarian without a "Rage" item). */
  className?: string;
  /** Display name of the entry, used on roll cards. */
  sourceName: string;
  rider: RiderDef;
}

/**
 * The built-in riders. The hand-made SRD entries (`srd-packs.ts`) and the SRD JSON (`srd:fix`) both take their
 * `rider` from here, so twins agree. Numbers: Rage +2/+3/+4 at Barbarian level 1/9/16; Sneak Attack 1d6 per two
 * Rogue levels (both SRD 5.1 and 5.2); Bless +1d4 to attack rolls; Hex and Hunter's Mark +1d6; Divine Smite
 * (SRD 5.1 feature) 2d8 for a 1st-level slot, +1d8 per slot level above, at most 5d8. The 2024 Divine Smite is a
 * spell and works as one, so it has no rider.
 */
export const BUILTIN_RIDERS: readonly BuiltinRiderRule[] = [
  {
    name: 'bless',
    sourceName: 'Bless',
    rider: { id: 'bless', label: 'Bless', mode: 'toggle', appliesTo: ['any_attack'], attackBonus: '1d4' },
  },
  {
    name: 'rage',
    className: 'Barbarian',
    sourceName: 'Rage',
    rider: {
      id: 'rage',
      label: 'Rage',
      mode: 'toggle',
      appliesTo: ['melee_weapon_attack'],
      damageBonus: '@scale',
      scale: { className: 'Barbarian', table: { '1': '2', '9': '3', '16': '4' } },
    },
  },
  {
    name: 'sneak attack',
    className: 'Rogue',
    sourceName: 'Sneak Attack',
    rider: {
      id: 'sneak-attack',
      label: 'Sneak',
      mode: 'toggle',
      appliesTo: ['finesse_or_ranged_weapon_attack'],
      damageBonus: '@scale',
      scale: { className: 'Rogue', table: ROGUE_SNEAK_TABLE },
      oncePerTurn: true,
    },
  },
  {
    name: 'hex',
    sourceName: 'Hex',
    rider: { id: 'hex', label: 'Hex', mode: 'toggle', appliesTo: ['any_attack'], damageBonus: '1d6', damageType: 'necrotic' },
  },
  {
    name: "hunter's mark",
    rulesets: ['2014'],
    sourceName: "Hunter's Mark",
    rider: { id: 'hunters-mark', label: "Hunter's Mark", mode: 'toggle', appliesTo: ['weapon_attack'], damageBonus: '1d6' },
  },
  {
    name: "hunter's mark",
    rulesets: ['2024', 'homebrew'],
    sourceName: "Hunter's Mark",
    rider: { id: 'hunters-mark', label: "Hunter's Mark", mode: 'toggle', appliesTo: ['any_attack'], damageBonus: '1d6', damageType: 'force' },
  },
  {
    name: 'divine smite',
    rulesets: ['2014', 'homebrew'],
    className: 'Paladin',
    sourceName: 'Divine Smite',
    rider: {
      id: 'divine-smite',
      label: 'Smite',
      mode: 'spend',
      appliesTo: [],
      spend: { poolPattern: 'spell_slot', baseDice: '2d8', perLevelAbove1: '1d8', maxDice: '5d8', damageType: 'radiant' },
    },
  },
];

/** "Rage (2/day)" -> "rage", "Sneak Attack: Rogue" -> "sneak attack". */
export function riderBaseName(name: string): string {
  return name.toLowerCase().replace(/\s*\(.*\)\s*$/, '').replace(/\s*:.*$/, '').trim();
}

function ruleFits(rule: BuiltinRiderRule, ruleset: Ruleset | undefined): boolean {
  return !rule.rulesets || ruleset === undefined || rule.rulesets.includes(ruleset);
}

/** The built-in rider an entry gets by name (and ruleset), or undefined. */
export function builtinRiderFor(name: string, ruleset?: Ruleset): RiderDef | undefined {
  const base = riderBaseName(name);
  return BUILTIN_RIDERS.find((r) => r.name === base && ruleFits(r, ruleset))?.rider;
}

/** Entries the SRD data may carry a built-in rider on. */
export const RIDER_CATEGORIES: ReadonlySet<string> = new Set(['feature', 'feat', 'spell']);

// ---------------------------------------------------------------------------------------------------
// Resolving

export interface ClassLevelLike {
  className: string;
  level: number;
}

/** A rider with `@scale` filled in for one character, ready for the roll code and the buttons. */
export interface ResolvedRider {
  id: string;
  label: string;
  mode: RiderDef['mode'];
  appliesTo: RiderDef['appliesTo'];
  /** Added to the attack roll, e.g. "1d4". */
  attackBonus?: string;
  /** Added to the damage with `@scale` replaced, e.g. "3" (Rage at level 9) or "3d6". */
  damageBonus?: string;
  damageType?: string;
  oncePerTurn?: boolean;
  spend?: RiderDef['spend'];
  /** Button suffix such as "+3", "+3d6", "+1d4" (empty for a spend rider). */
  valueText: string;
  /** Name of the entry the rider came from (roll card label for spend riders). */
  sourceName: string;
}

/** Riders that keep their on/off state in `ActiveBuffState` (older saved layouts and the table CLI use those keys). */
/** Damage types a raging barbarian resists (both rulesets). */
export const RAGE_RESISTANCES: readonly string[] = ['bludgeoning', 'piercing', 'slashing'];

export const LEGACY_RIDER_BUFFS: Readonly<Record<string, 'bless' | 'rage' | 'sneakAttack'>> = {
  bless: 'bless',
  rage: 'rage',
  'sneak-attack': 'sneakAttack',
};

/** Riders whose scale falls back to the total character level when the character has no levels in the scale's class. */
const TOTAL_LEVEL_FALLBACK = new Set(['sneak-attack']);

/** Sum of the levels in one class, over all entries of that class. */
export function classLevelOf(classes: readonly ClassLevelLike[], className: string): number {
  const want = className.toLowerCase();
  return classes.filter((c) => c.className.toLowerCase() === want).reduce((sum, c) => sum + c.level, 0);
}

/** The value of `@scale` for these class levels: the highest table level at or below the class level (the lowest if none). */
export function scaleValue(rider: RiderDef, classes: readonly ClassLevelLike[], totalLevel?: number): string | undefined {
  const scale = rider.scale;
  if (!scale) return undefined;
  const levels = Object.keys(scale.table).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  if (levels.length === 0) return undefined;
  let level = classLevelOf(classes, scale.className);
  if (level === 0 && totalLevel !== undefined && TOTAL_LEVEL_FALLBACK.has(rider.id)) level = totalLevel;
  const pick = [...levels].reverse().find((l) => l <= level) ?? levels[0]!;
  return scale.table[String(pick)];
}

/** `formula` with `@scale` replaced by the rider's value for these class levels. */
export function resolveRiderFormula(rider: RiderDef, formula: string, classes: readonly ClassLevelLike[], totalLevel?: number): string {
  if (!formula.includes('@scale')) return formula;
  return formula.replace(/@scale/g, scaleValue(rider, classes, totalLevel) ?? '0');
}

function plus(value: string): string {
  return /^[+-]/.test(value) ? value : `+${value}`;
}

export function resolveRider(def: RiderDef, classes: readonly ClassLevelLike[], sourceName: string, totalLevel?: number): ResolvedRider {
  const attackBonus = def.attackBonus ? resolveRiderFormula(def, def.attackBonus, classes, totalLevel) : undefined;
  const damageBonus = def.damageBonus ? resolveRiderFormula(def, def.damageBonus, classes, totalLevel) : undefined;
  const shown = damageBonus ?? attackBonus;
  return {
    id: def.id,
    label: def.label,
    mode: def.mode,
    appliesTo: def.appliesTo,
    ...(attackBonus ? { attackBonus } : {}),
    ...(damageBonus ? { damageBonus } : {}),
    ...(def.damageType ? { damageType: def.damageType } : {}),
    ...(def.oncePerTurn ? { oncePerTurn: true } : {}),
    ...(def.spend ? { spend: def.spend } : {}),
    valueText: def.mode === 'toggle' && shown ? plus(shown) : '',
    sourceName,
  };
}

/** The built-in rider with this id, resolved (used by the old `bless` / `rage` / `sneakAttack` switches). */
export function builtinResolvedById(id: string, classes: readonly ClassLevelLike[], totalLevel?: number): ResolvedRider | undefined {
  const rule = BUILTIN_RIDERS.find((r) => r.rider.id === id);
  return rule ? resolveRider(rule.rider, classes, rule.sourceName, totalLevel) : undefined;
}

// ---------------------------------------------------------------------------------------------------
// Which attacks a rider applies to

const RANGED_WEAPON = /\b(longbow|shortbow|crossbow|sling|dart|blowgun)\b/i;

/** True for a ranged weapon attack: the weapon's own flag, else a guess from the name (old copies and pack weapons). */
export function isRangedWeaponActivity(activity: ResolvedActivity): boolean {
  return activity.weaponRanged !== undefined ? activity.weaponRanged : RANGED_WEAPON.test(activity.name);
}

/**
 * Whether a rider's attack bonus or damage bonus applies to this activity.
 * A thrown melee weapon counts as melee (the sheet has no thrown mode). A weapon with no `weapon` data (old copies,
 * pack weapons) counts as finesse for "finesse_or_ranged_weapon_attack", as before.
 */
export function riderApplies(rider: Pick<RiderDef, 'appliesTo'>, activity: ResolvedActivity): boolean {
  const isAttack = activity.type === 'attack';
  const weaponAttack = isAttack && !activity.spellMeta;
  const ranged = weaponAttack && isRangedWeaponActivity(activity);
  const finesse = activity.weaponProperties === undefined ? true : activity.weaponProperties.includes('finesse');
  return rider.appliesTo.some((target) => {
    switch (target) {
      case 'any_attack':
        return isAttack || activity.computedAttackBonus !== null;
      case 'weapon_attack':
        return weaponAttack;
      case 'melee_weapon_attack':
        return weaponAttack && !ranged;
      case 'ranged_weapon_attack':
        return ranged;
      case 'finesse_or_ranged_weapon_attack':
        return weaponAttack && (ranged || finesse);
      case 'spell_attack':
        return isAttack && activity.spellMeta !== undefined;
      default:
        return false;
    }
  });
}

// ---------------------------------------------------------------------------------------------------
// The riders of a sheet

export interface RidersContext {
  /** Active effects: a "Bless" effect on this character shows the Bless toggle. */
  activeEffects?: readonly ActiveEffect[];
  /** Rider ids whose toggle is on right now (they stay visible so they can be turned off). */
  activeIds?: readonly string[];
}

const BUILTIN_ORDER = ['bless', 'rage', 'sneak-attack'];

const SAFE_RIDER_FORMULA = /^(?:\d*d\d+|\d+|@scale)(?:[+-](?:\d*d\d+|\d+|@scale))*$/i;
const formulaOk = (v: unknown): boolean =>
  v === undefined || (typeof v === 'string' && v.length <= 60 && SAFE_RIDER_FORMULA.test(v.replace(/\s+/g, '')) && riderDiceOk(v));

/** Light shape check for a rider read from a sheet (not cleaned by `sanitizeEntity`): the fields the roll code touches. */
export function isUsableRider(v: unknown): v is RiderDef {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id || r.id.length > 80 || typeof r.label !== 'string' || r.label.length > 60) return false;
  if (r.mode !== 'toggle' && r.mode !== 'spend') return false;
  if (!Array.isArray(r.appliesTo) || !r.appliesTo.every((a) => typeof a === 'string')) return false;
  if (!formulaOk(r.attackBonus) || !formulaOk(r.damageBonus)) return false;
  if (r.damageType !== undefined && typeof r.damageType !== 'string') return false;
  if (r.scale !== undefined) {
    const s = r.scale as Record<string, unknown> | null;
    if (typeof s !== 'object' || s === null || typeof s.className !== 'string' || typeof s.table !== 'object' || s.table === null) return false;
    if (!Object.values(s.table as Record<string, unknown>).every((x) => typeof x === 'string' && formulaOk(x))) return false;
  }
  if (r.spend !== undefined) {
    const sp = r.spend as Record<string, unknown> | null;
    if (typeof sp !== 'object' || sp === null || typeof sp.damageType !== 'string') return false;
    if (typeof sp.baseDice !== 'string' || !formulaOk(sp.baseDice) || typeof sp.perLevelAbove1 !== 'string' || !formulaOk(sp.perLevelAbove1)) return false;
    if (sp.maxDice !== undefined && (typeof sp.maxDice !== 'string' || !formulaOk(sp.maxDice))) return false;
  }
  return true;
}

/**
 * The riders a character has, de-duplicated by id: from the entries on the sheet (`rider`, else the built-in
 * rider for the entry's name), from class levels (a Barbarian without a "Rage" item still gets Rage), from a
 * Bless effect, and from toggles that are on. Toggles first (Bless, Rage, Sneak, then the rest), spend riders last.
 */
export function ridersFor(char: RawCharacterState, ctx: RidersContext = {}): ResolvedRider[] {
  const totalLevel = char.classes.reduce((sum, c) => sum + c.level, 0);
  const found = new Map<string, ResolvedRider>();
  const add = (def: RiderDef, sourceName: string) => {
    if (!found.has(def.id)) found.set(def.id, resolveRider(def, char.classes, sourceName, totalLevel));
  };

  for (const item of char.items as readonly CompendiumEntity[]) {
    // Shared and imported sheets are not cleaned item by item, so a rider is checked before it is used;
    // a broken one is ignored and the entry falls back to the built-in rider for its name.
    if (item.rider !== undefined && isUsableRider(item.rider)) {
      add(item.rider, item.customName ?? item.name);
      continue;
    }
    const base = riderBaseName(item.name);
    const rule = BUILTIN_RIDERS.find((r) => r.name === base && ruleFits(r, item.ruleset));
    if (rule) add(rule.rider, rule.sourceName);
  }
  for (const rule of BUILTIN_RIDERS) {
    if (rule.className && ruleFits(rule, char.ruleset) && classLevelOf(char.classes, rule.className) > 0) add(rule.rider, rule.sourceName);
  }
  const blessed = (ctx.activeEffects ?? []).some((e) => e.targetCombatantId === char.id && riderBaseName(e.name) === 'bless');
  const wanted = new Set(ctx.activeIds ?? []);
  if (blessed) wanted.add('bless');
  for (const id of wanted) {
    const rule = BUILTIN_RIDERS.find((r) => r.rider.id === id);
    if (rule) add(rule.rider, rule.sourceName);
  }

  const all = [...found.values()];
  const rank = (r: ResolvedRider): number => {
    if (r.mode === 'spend') return 1000;
    const i = BUILTIN_ORDER.indexOf(r.id);
    return i >= 0 ? i : 100;
  };
  return all
    .map((r, i) => ({ r, i }))
    .sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i)
    .map((x) => x.r);
}

/** Whether a toggle rider is on: its legacy `ActiveBuffState` switch for Bless / Rage / Sneak, else `activeRiders`. */
export function riderIsOn(id: string, buffs: Partial<ActiveBuffState> | undefined, activeRiders: Readonly<Record<string, boolean>> | undefined): boolean {
  const legacy = LEGACY_RIDER_BUFFS[id];
  if (legacy) return !!buffs?.[legacy];
  return !!activeRiders?.[id];
}

/** The ids of every toggle that is on. */
export function activeRiderIds(buffs: Partial<ActiveBuffState> | undefined, activeRiders: Readonly<Record<string, boolean>> | undefined): string[] {
  const ids = new Set<string>();
  for (const [id, key] of Object.entries(LEGACY_RIDER_BUFFS)) if (buffs?.[key]) ids.add(id);
  for (const [id, on] of Object.entries(activeRiders ?? {})) if (on) ids.add(id);
  return [...ids];
}

// ---------------------------------------------------------------------------------------------------
// Spend riders

function diceParts(dice: string): { count: number; sides: number } | undefined {
  const m = /^(\d*)d(\d+)$/i.exec(dice.trim());
  return m ? { count: m[1] ? Number.parseInt(m[1], 10) : 1, sides: Number.parseInt(m[2]!, 10) } : undefined;
}

/** The dice a spend rider rolls for a spell slot of this level: base + perLevelAbove1 per level above 1st, capped at maxDice. */
export function spendDice(spend: NonNullable<RiderDef['spend']>, slotLevel: number): string {
  const base = diceParts(spend.baseDice);
  const per = diceParts(spend.perLevelAbove1);
  if (!base) return spend.baseDice;
  let count = base.count + (per ? per.count * Math.max(0, slotLevel - 1) : 0);
  const max = spend.maxDice ? diceParts(spend.maxDice) : undefined;
  if (max) count = Math.min(count, max.count);
  count = Math.min(count, RIDER_MAX_DICE);
  return `${count}d${base.sides}`;
}
