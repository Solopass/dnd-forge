import type { Ruleset } from '../types/core';

/**
 * Single typed source of truth for every rule where D&D 5e 2014 (SRD 5.1) and 2024 (SRD 5.2) differ.
 * Callers read through `getEditionRule(key, ruleset)` instead of scattering `ruleset === '2024'` checks.
 */
export type Edition = '2014' | '2024';

export interface EditionRulePair<T> {
  readonly '2014': T;
  readonly '2024': T;
}

export const EDITION_RULES = {
  /** Fraction of total Hit Dice restored on a long rest. */
  longRestHitDiceRecovery: {
    '2014': 'half',
    '2024': 'all',
  } as EditionRulePair<'half' | 'all'>,

  /** Uses of Fighter's Second Wind restored on a short rest. */
  secondWindShortRestRecovery: {
    '2014': 'all',
    '2024': 'one',
  } as EditionRulePair<'all' | 'one'>,

  /** How Exhaustion affects rolls and speed. */
  exhaustionMode: {
    '2014': 'disadvantage_levels',
    '2024': 'penalty_per_level',
  } as EditionRulePair<'disadvantage_levels' | 'penalty_per_level'>,

  /** Flat penalty applied per Exhaustion level to d20 Tests & Save DCs. */
  exhaustionD20PenaltyPerLevel: {
    '2014': 0,
    '2024': -2,
  } as EditionRulePair<number>,

  /** Flat speed reduction (feet) per Exhaustion level. */
  exhaustionSpeedPenaltyFeetPerLevel: {
    '2014': 0,
    '2024': -5,
  } as EditionRulePair<number>,

  /** Exhaustion level at which speed is halved (null = never). */
  exhaustionHalvesSpeedAtLevel: {
    '2014': 2,
    '2024': null,
  } as EditionRulePair<number | null>,

  /** How Surprise works at the start of combat. */
  surpriseMode: {
    '2014': 'skip_turn',
    '2024': 'initiative_disadvantage',
  } as EditionRulePair<'skip_turn' | 'initiative_disadvantage'>,

  /** How Grapple and Shove attempts are resolved. */
  grappleShoveMode: {
    '2014': 'contested_check',
    '2024': 'saving_throw',
  } as EditionRulePair<'contested_check' | 'saving_throw'>,

  /** Whether single-class half-casters (Paladin/Ranger) get spell slots at level 1. */
  halfCasterStartsAtLevel1: {
    '2014': false,
    '2024': true,
  } as EditionRulePair<boolean>,

  /** Whether multiclass half-caster levels round up when computing effective caster level. */
  halfCasterMulticlassRoundsUp: {
    '2014': false,
    '2024': true,
  } as EditionRulePair<boolean>,

  /** Whether prepared spell counts come from the class progression table instead of level + mod. */
  usesTablePreparedCounts: {
    '2014': false,
    '2024': true,
  } as EditionRulePair<boolean>,

  /** Where starting ability score bonuses come from in character creation. */
  originAbilityBonuses: {
    '2014': 'species',
    '2024': 'background',
  } as EditionRulePair<'species' | 'background'>,

  /** Whether level 19 grants an Epic Boon feat slot. */
  epicBoonAtLevel19: {
    '2014': false,
    '2024': true,
  } as EditionRulePair<boolean>,

  /** Whether every class chooses its subclass at level 3 (vs 1/2/3 in 2014). */
  uniformSubclassLevel3: {
    '2014': false,
    '2024': true,
  } as EditionRulePair<boolean>,

  /** Whether level 20 Barbarians gain unlimited Rages. */
  barbarianLevel20RagesUnlimited: {
    '2014': true,
    '2024': false,
  } as EditionRulePair<boolean>,

  /** Bonus Channel Divinity uses added to the Cleric base progression (1/2/3). */
  clericChannelDivinityBonus: {
    '2014': 0,
    '2024': 1,
  } as EditionRulePair<number>,

  /** Whether Druid Wild Shape uses scale above 2 at higher levels (3 at 6, 4 at 17). */
  druidWildShapeScales: {
    '2014': false,
    '2024': true,
  } as EditionRulePair<boolean>,

  /** Whether Fighter Second Wind uses scale above 1 (2 at 1, 3 at 4, 4 at 10). */
  fighterSecondWindScales: {
    '2014': false,
    '2024': true,
  } as EditionRulePair<boolean>,

  /** Whether Paladin Channel Divinity uses scale above 1 (2 at 3, 3 at 11). */
  paladinChannelDivinityScales: {
    '2014': false,
    '2024': true,
  } as EditionRulePair<boolean>,

  /** Whether SRD weapons include Weapon Mastery properties. */
  weaponMasteryEnabled: {
    '2014': false,
    '2024': true,
  } as EditionRulePair<boolean>,

  /** Whether +2 / +1+1 ASI choices are recorded as the Ability Score Improvement feat. */
  asiIsFeat: {
    '2014': false,
    '2024': true,
  } as EditionRulePair<boolean>,

  /** Cost and day multiplier for scribing spell scrolls relative to the 2024 table. */
  scrollScribingMultiplier: {
    '2014': 2,
    '2024': 1,
  } as EditionRulePair<number>,
} as const;

export type EditionRuleKey = keyof typeof EDITION_RULES;
export type EditionRuleValue<K extends EditionRuleKey> = (typeof EDITION_RULES)[K][Edition];

/** Normalizes any `Ruleset` value (including `'homebrew'`) to `'2014'` or `'2024'`. */
export function normalizeEdition(ruleset: Ruleset | string | undefined): Edition {
  return ruleset === '2024' ? '2024' : '2014';
}

/** Reads a typed rule value for the given edition/ruleset. */
export function getEditionRule<K extends EditionRuleKey>(
  key: K,
  ruleset: Ruleset | string | undefined
): EditionRuleValue<K> {
  return EDITION_RULES[key][normalizeEdition(ruleset)];
}

/** Computes the exhaustion d20 penalty (checks, attacks, saves, initiative, spell DCs) for an edition. */
export function exhaustionD20Penalty(exhaustion: number, ruleset: Ruleset | string | undefined): number {
  if (!Number.isFinite(exhaustion) || exhaustion <= 0) return 0;
  return getEditionRule('exhaustionD20PenaltyPerLevel', ruleset) * exhaustion;
}
