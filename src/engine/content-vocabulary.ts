/**
 * The one list of values content may use: modifier targets and conditions, formula `@tokens`, damage
 * types, weapon properties and built-in resource pool ids. The resolver (`rules-math.ts`), the quality
 * checks (`content-quality.ts`) and the docs read from here, so a value the resolver understands is a
 * value the checks accept. Pure data and helpers; no React, DOM or storage.
 */

/** Fixed modifier targets the resolver reads (`PassiveModifierRule.target`). */
export const MODIFIER_TARGETS = [
  'ac.bonus',
  'ac.min',
  'save.all',
  'speed.walk',
  'initiative',
  'attack.all',
  'attack.ranged',
  'damage.melee',
  'spell.attack',
  'spell.dc',
  'check.all',
  'crit.threshold',
  'hp.perLevel',
] as const;
export type ModifierTarget = (typeof MODIFIER_TARGETS)[number];

/** Pattern target: "your score is N while you wear this" (`ability.str.min`, ...). */
export const ABILITY_MIN_TARGET_PATTERN = /^ability\.(str|dex|con|int|wis|cha)\.min$/;

export const MODIFIER_CONDITIONS = ['wearing_armor', 'unarmored_no_shield'] as const;
export type ModifierCondition = (typeof MODIFIER_CONDITIONS)[number];

/** Targets whose number may come from a `formula` instead of `value`. */
export const FORMULA_MODIFIER_TARGETS = [
  'ac.bonus',
  'save.all',
  'speed.walk',
  'initiative',
  'attack.all',
  'attack.ranged',
  'damage.melee',
  'spell.attack',
  'spell.dc',
  'check.all',
] as const;

export function isFormulaModifierTarget(target: string): boolean {
  return (FORMULA_MODIFIER_TARGETS as readonly string[]).includes(target);
}

/** A modifier formula: formula tokens, whole numbers, + and - only (no dice, no parentheses). */
export const MODIFIER_FORMULA_PATTERN = /^[@a-z0-9_+\-\s]{1,60}$/i;

export function isModifierFormula(formula: string): boolean {
  return MODIFIER_FORMULA_PATTERN.test(formula) && unknownFormulaTokens(formula).length === 0 && /^[0-9+\-\s]+$/.test(formula.replace(/@[a-z_]+/gi, '0'));
}

export function isKnownModifierTarget(target: string): boolean {
  return (MODIFIER_TARGETS as readonly string[]).includes(target) || ABILITY_MIN_TARGET_PATTERN.test(target);
}

export function isKnownModifierCondition(condition: string): boolean {
  return (MODIFIER_CONDITIONS as readonly string[]).includes(condition);
}

/**
 * Formula tokens, in the order the resolver replaces them. Replacement is by prefix, so
 * `@cantripd10` is `@cantrip` followed by `d10`; longer tokens (`@spell_dc`, `@spell_atk`) must come
 * before `@spell`.
 */
export const FORMULA_TOKENS = [
  '@spell_dc',
  '@spell_atk',
  '@prof',
  '@mod',
  '@spell',
  '@lvl',
  '@cantrip',
  '@str',
  '@dex',
  '@con',
  '@int',
  '@wis',
  '@cha',
] as const;
export type FormulaToken = (typeof FORMULA_TOKENS)[number];

/**
 * `@tokens` in a formula that the resolver would not replace. Uses the resolver's own rule: a token
 * matches when it starts with a known token (case-insensitive), and `{@...` (a roll-tag brace) is skipped.
 */
export function unknownFormulaTokens(formula: string): string[] {
  const out: string[] = [];
  const re = /(?<!\{)@[a-z_]+/gi;
  for (const m of formula.matchAll(re)) {
    const word = m[0].toLowerCase();
    if (!FORMULA_TOKENS.some((t) => word.startsWith(t))) out.push(m[0]);
  }
  return out;
}

/**
 * Formula tokens only a rider (`CompendiumEntity.rider`) may use. They are not in FORMULA_TOKENS because the
 * sheet resolver does not replace them: `@scale` is filled in from the rider's own class-level table.
 */
export const RIDER_FORMULA_TOKENS = ['@scale'] as const;

/** What a rider adds to: the attack kinds it applies to (`RiderDef.appliesTo`). */
export const RIDER_TARGETS = [
  'weapon_attack',
  'melee_weapon_attack',
  'ranged_weapon_attack',
  'finesse_or_ranged_weapon_attack',
  'spell_attack',
  'any_attack',
] as const;
export type RiderTarget = (typeof RIDER_TARGETS)[number];

export function isRiderTarget(value: string): value is RiderTarget {
  return (RIDER_TARGETS as readonly string[]).includes(value);
}

/** toggle = stays on until switched off; spend = a one-off button that spends a resource (Divine Smite). */
export const RIDER_MODES = ['toggle', 'spend'] as const;
export type RiderMode = (typeof RIDER_MODES)[number];

/** Feat kinds (`CompendiumEntity.feat.type`). */
export const FEAT_TYPES = ['origin', 'general', 'fighting_style', 'epic_boon', 'other'] as const;
export type FeatType = (typeof FEAT_TYPES)[number];

export function isFeatType(value: unknown): value is FeatType {
  return typeof value === 'string' && (FEAT_TYPES as readonly string[]).includes(value);
}

/** Skill keys (`RawCharacterState.skillProficiencies`), for feat grants. */
export const SKILL_KEYS = [
  'acrobatics', 'animal_handling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation',
  'investigation', 'medicine', 'nature', 'perception', 'performance', 'persuasion', 'religion', 'sleight_of_hand',
  'stealth', 'survival',
] as const;

/** Caps for feat choice data: pack data is untrusted. */
export const FEAT_MAX_ABILITY_POINTS = 6;
export const FEAT_MAX_CHOOSE = 18;

/** Training a feat prerequisite may ask for (`feat.prerequisite.proficiency`). */
export const FEAT_PROFICIENCIES = ['light_armor', 'medium_armor', 'heavy_armor', 'shield', 'martial_weapons'] as const;
export type FeatProficiency = (typeof FEAT_PROFICIENCIES)[number];

/** Caps for dice in a rider formula: pack data is untrusted and the dice roller loops once per die. */
export const RIDER_MAX_DICE = 100;
export const RIDER_MAX_SIDES = 1000;

/** True when every NdX in the formula stays within RIDER_MAX_DICE dice of at most RIDER_MAX_SIDES sides. */
export function riderDiceOk(formula: string): boolean {
  for (const m of formula.matchAll(/(\d*)d(\d+)/gi)) {
    const count = m[1] ? Number.parseInt(m[1], 10) : 1;
    const sides = Number.parseInt(m[2] ?? '0', 10);
    if (!(count >= 1 && count <= RIDER_MAX_DICE && sides >= 1 && sides <= RIDER_MAX_SIDES)) return false;
  }
  return true;
}

export const DAMAGE_TYPES = [
  'acid',
  'bludgeoning',
  'cold',
  'fire',
  'force',
  'lightning',
  'necrotic',
  'piercing',
  'poison',
  'psychic',
  'radiant',
  'slashing',
  'thunder',
] as const;
/** Damage types plus `healing` (heal activities). */
export const ACTIVITY_DAMAGE_TYPES: readonly string[] = [...DAMAGE_TYPES, 'healing'];

/** A damage type may name two types joined by "+", "," or "and" ("piercing + acid", for monster bites). */
function splitDamageTypes(type: string): string[] {
  return type.split(/\s*(?:\+|,|\band\b)\s*/i);
}

export function isKnownDamageType(type: string): boolean {
  const parts = splitDamageTypes(type).map((p) => p.trim().toLowerCase());
  return parts.length > 0 && parts.every((p) => ACTIVITY_DAMAGE_TYPES.includes(p));
}

export const WEAPON_PROPERTIES = [
  'ammunition',
  'finesse',
  'heavy',
  'light',
  'loading',
  'reach',
  'special',
  'thrown',
  'two-handed',
  'versatile',
] as const;
export type WeaponProperty = (typeof WEAPON_PROPERTIES)[number];

export function isWeaponProperty(value: string): value is WeaponProperty {
  return (WEAPON_PROPERTIES as readonly string[]).includes(value);
}

export const WEAPON_KINDS = ['simple', 'martial'] as const;
export type WeaponKind = (typeof WEAPON_KINDS)[number];

/** Resource pool ids the app creates itself (class pools); packs may also declare their own. */
export const BUILTIN_POOL_IDS = [
  'auto_class_action_surge',
  'auto_class_arcane_recovery',
  'auto_class_bardic_insp',
  'auto_class_blood_maledict',
  'auto_class_channel_divinity',
  'auto_class_defensive_field',
  'auto_class_ki',
  'auto_class_lay_on_hands',
  'auto_class_pact_magic',
  'auto_class_rage',
  'auto_class_second_wind',
  'auto_class_sorcery_points',
  'auto_class_wild_shape',
] as const;
export const BUILTIN_POOL_PATTERNS: readonly RegExp[] = [/^spell_slot_[1-9]$/, /^pact_slot$/];

/**
 * Import notes that mean "a value outside the vocabulary": the entry still installs (the bad part is dropped or
 * left unreplaced), but the content does not do what its author meant. `content:validate --pack` fails on these;
 * an in-app import only shows them. Matches the note texts written by `sanitizeEntity`.
 */
const VOCABULARY_NOTE_PATTERNS: readonly RegExp[] = [
  /^modifier target ".*" is unknown/,
  /^modifier condition ".*" is unknown/,
  /has unknown token /,
  /damage type ".*" is not a known damage type/,
  /^rider ".*": appliesTo ".*" unknown/,
];

export function isVocabularyNote(note: string): boolean {
  return VOCABULARY_NOTE_PATTERNS.some((p) => p.test(note));
}

/** Pools every sheet has besides the class pools. */
export const SHEET_POOL_IDS: readonly string[] = ['hit_dice', 'pact_magic'];

export interface UnknownPoolUse {
  entityId: string;
  entityName: string;
  activityName: string;
  poolId: string;
}

/**
 * Activities that spend a resource pool nothing defines: not a built-in pool, not a sheet pool, and not one of
 * `declared` (the `resourcePools` ids of a pack's own classes and subclasses). On a sheet such an activity can
 * never be paid for. One row per entry and pool id.
 */
export function unknownPoolUses(
  entities: ReadonlyArray<{ id: string; name: string; activities?: ReadonlyArray<{ name: string; resourceCost?: { poolId: string } }> }>,
  declared: Iterable<string> = []
): UnknownPoolUse[] {
  const known = new Set(declared);
  const out: UnknownPoolUse[] = [];
  for (const e of entities) {
    const seen = new Set<string>();
    for (const a of e.activities ?? []) {
      const id = a.resourceCost?.poolId;
      if (!id || seen.has(id) || known.has(id) || isBuiltinPoolId(id) || SHEET_POOL_IDS.includes(id)) continue;
      seen.add(id);
      out.push({ entityId: e.id, entityName: e.name, activityName: a.name, poolId: id });
    }
  }
  return out;
}

export function isBuiltinPoolId(id: string): boolean {
  return (BUILTIN_POOL_IDS as readonly string[]).includes(id) || BUILTIN_POOL_PATTERNS.some((p) => p.test(id));
}
