import { isHealingBlocked } from './curses-and-diseases';
import { getEditionRule } from './edition-rules';
import {
  AbilityKey,
  OverridableStat,
  Ruleset,
  SkillKey,
  StatModifier,
} from '../types/core';
import { type PartInput } from './stat-breakdown';
import { FORMULA_TOKENS, type FormulaToken } from './content-vocabulary';
import { AcFormulaRule, CompendiumEntity } from '../types/compendium';
import { ClassLevel, RawCharacterState, ResourcePool } from '../types/character';

export const SKILL_ABILITY_MAP: Record<SkillKey, AbilityKey> = {
  acrobatics: 'dex',
  animal_handling: 'wis',
  arcana: 'int',
  athletics: 'str',
  deception: 'cha',
  history: 'int',
  insight: 'wis',
  intimidation: 'cha',
  investigation: 'int',
  medicine: 'wis',
  nature: 'int',
  perception: 'wis',
  performance: 'cha',
  persuasion: 'cha',
  religion: 'int',
  sleight_of_hand: 'dex',
  stealth: 'dex',
  survival: 'wis',
};

export const ALL_ABILITIES: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

const MULTICLASS_SLOT_TABLE: Record<number, number[]> = {
  0: [],
  1: [2],
  2: [3],
  3: [4, 2],
  4: [4, 3],
  5: [4, 3, 2],
  6: [4, 3, 3],
  7: [4, 3, 3, 1],
  8: [4, 3, 3, 2],
  9: [4, 3, 3, 3, 1],
  10: [4, 3, 3, 3, 2],
  11: [4, 3, 3, 3, 2, 1],
  12: [4, 3, 3, 3, 2, 1],
  13: [4, 3, 3, 3, 2, 1, 1],
  14: [4, 3, 3, 3, 2, 1, 1],
  15: [4, 3, 3, 3, 2, 1, 1, 1],
  16: [4, 3, 3, 3, 2, 1, 1, 1],
  17: [4, 3, 3, 3, 2, 1, 1, 1, 1],
  18: [4, 3, 3, 3, 3, 1, 1, 1, 1],
  19: [4, 3, 3, 3, 3, 2, 1, 1, 1],
  20: [4, 3, 3, 3, 3, 2, 2, 1, 1],
};

export const CONDITION_RULE_NOTES: Record<string, string> = {
  Blinded: 'Blinded: Attack rolls have Disadvantage; attacks against you have Advantage.',
  Charmed: 'Charmed: Cannot attack or target the charmer with harmful effects.',
  Deafened: 'Deafened: Cannot hear; auto-fails hearing-based checks.',
  Frightened: 'Frightened: Disadvantage on checks & attacks while source is in sight.',
  Grappled: 'Grappled: Speed becomes 0.',
  Incapacitated: 'Incapacitated: Cannot take Actions or Reactions; breaks Concentration.',
  Invisible: 'Invisible: Attack rolls have Advantage; attacks against you have Disadvantage.',
  Paralyzed: 'Paralyzed: Incapacitated; auto-fail STR & DEX saves; hits within 5 ft are Crits.',
  Petrified: 'Petrified: Incapacitated; resistance to all damage; immune to poison/disease.',
  Poisoned: 'Poisoned: Disadvantage on attack rolls and ability checks.',
  Prone: 'Prone: Disadvantage on attacks; melee attacks within 5 ft vs you have Advantage.',
  Restrained: 'Restrained: Speed 0; Disadv. on attacks & DEX saves; attacks vs you have Advantage.',
  Stunned: 'Stunned: Incapacitated; auto-fail STR & DEX saves; breaks Concentration.',
  Unconscious: 'Unconscious: Incapacitated & Prone; auto-fail STR/DEX saves; hits within 5 ft are Crits.',
};

export function createBlankCharacter(id: string, name: string): RawCharacterState {
  return {
    id,
    name,
    ruleset: '2014',
    species: 'Human',
    background: 'Adventurer',
    classes: [{ className: 'Fighter', level: 1, hitDie: 10, casterProgression: 'none' }],
    baseAbilities: { str: 15, dex: 14, con: 14, int: 10, wis: 12, cha: 8 },
    bonusAbilities: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
    saveProficiencies: ['str', 'con'],
    skillProficiencies: {
      acrobatics: 0, animal_handling: 0, arcana: 0, athletics: 1, deception: 0,
      history: 0, insight: 0, intimidation: 0, investigation: 0, medicine: 0,
      nature: 0, perception: 1, performance: 0, persuasion: 0, religion: 0,
      sleight_of_hand: 0, stealth: 0, survival: 0,
    },
    hp: { current: 12, max: 12, temp: 0 },
    deathSaves: { successes: 0, failures: 0 },
    exhaustion: 0,
    inspiration: false,
    conditions: [],
    defenses: { resistances: [], immunities: [], vulnerabilities: [] },
    resources: [
      {
        id: 'auto_class_second_wind',
        name: 'Second Wind',
        current: 1,
        max: 1,
        recovery: 'short_rest',
        isAutoClassPool: true,
      },
    ],
    items: [],
    overrides: {},
  };
}

/**
 * Caster level for the shared spell slot table. SRD 5.1: a single Paladin or Ranger has no slots at level 1
 * and half levels round down when multiclassing. SRD 5.2: they cast from level 1 and half levels round up.
 */
export function explainCasterLevel(classes: ClassLevel[], ruleset: Ruleset = '2014'): PartInput[] {
  const halfUp = getEditionRule('halfCasterMulticlassRoundsUp', ruleset);
  const halfAtLevel1 = getEditionRule('halfCasterStartsAtLevel1', ruleset);
  const nonPactClasses = classes.filter((c) => c.casterProgression !== 'pact' && c.casterProgression !== 'none');
  const single = nonPactClasses.length === 1;
  const parts: PartInput[] = [];
  for (const cls of nonPactClasses) {
    let value = 0;
    let how = '';
    if (cls.casterProgression === 'full') {
      value = cls.level;
      how = 'full caster: its level';
    } else if (cls.casterProgression === 'half_up') {
      value = Math.ceil(cls.level / 2);
      how = 'half caster: half its level, rounded up';
    } else if (cls.casterProgression === 'half') {
      if (single) value = cls.level >= 2 || halfAtLevel1 ? Math.ceil(cls.level / 2) : 0;
      else value = halfUp ? Math.ceil(cls.level / 2) : Math.floor(cls.level / 2);
      how = halfUp || single ? 'half caster: half its level, rounded up' : 'half caster: half its level, rounded down';
    } else if (cls.casterProgression === 'third') {
      value = single ? (cls.level >= 3 ? Math.ceil(cls.level / 3) : 0) : Math.floor(cls.level / 3);
      how = 'third caster: a third of its level';
    }
    parts.push({ kind: 'add', label: `${cls.className} ${cls.level}`, value, detail: how, source: { kind: 'class', name: cls.className } });
  }
  return parts;
}

export function computeEffectiveCasterLevel(classes: ClassLevel[], ruleset: Ruleset = '2014'): number {
  return Math.min(20, explainCasterLevel(classes, ruleset).reduce((n, p) => n + p.value, 0));
}

/**
 * What is left of a pool when its maximum changes: uses already spent stay spent, and uses gained
 * (a new level's hit die or spell slot) are usable at once instead of after the next long rest.
 */
export function carriedCurrent(prev: { current: number; max: number }, newMax: number): number {
  return Math.max(0, Math.min(newMax, prev.current + Math.max(0, newMax - prev.max)));
}

export function syncSpellSlotPools(classes: ClassLevel[], existingPools: ResourcePool[], ruleset: Ruleset = '2014'): ResourcePool[] {
  const casterLevel = computeEffectiveCasterLevel(classes, ruleset);
  const slotCounts = MULTICLASS_SLOT_TABLE[casterLevel] ?? [];
  const preservedCustom = existingPools.filter((p) => !p.isAutoSpellSlot);
  const previousSlotMap = new Map(
    existingPools.filter((p) => p.isAutoSpellSlot).map((p) => [p.id, p])
  );

  const generatedSlots: ResourcePool[] = slotCounts.map((maxCount, idx) => {
    const level = idx + 1;
    const id = `spell_slot_${level}`;
    const prev = previousSlotMap.get(id);
    const ordinal = level === 1 ? '1st' : level === 2 ? '2nd' : level === 3 ? '3rd' : `${level}th`;
    return {
      id,
      name: `${ordinal}-Level Slots`,
      current: prev ? carriedCurrent(prev, maxCount) : maxCount,
      max: maxCount,
      recovery: 'long_rest',
      isAutoSpellSlot: true,
      maxSource: `Caster level ${casterLevel} (slot table)`,
    };
  });

  const pactLevel = classes
    .filter((c) => c.casterProgression === 'pact')
    .reduce((sum, c) => sum + c.level, 0);

  if (pactLevel > 0) {
    const pactCount = pactLevel >= 17 ? 4 : pactLevel >= 11 ? 3 : pactLevel >= 2 ? 2 : 1;
    const pactSlotRank = Math.min(5, Math.ceil(pactLevel / 2));
    const prevPact =
      previousSlotMap.get('pact_slot') ??
      previousSlotMap.get('pact_magic') ??
      previousSlotMap.get('auto_class_pact_magic');
    generatedSlots.push({
      id: 'pact_slot',
      name: `Pact Slots (Lvl ${pactSlotRank})`,
      current: prevPact ? carriedCurrent(prevPact, pactCount) : pactCount,
      max: pactCount,
      recovery: 'short_rest',
      isAutoSpellSlot: true,
    });
  }

  return [...generatedSlots, ...preservedCustom];
}

export function isPactMagicPoolId(id: string): boolean {
  return id === 'pact_slot' || id === 'pact_magic' || id === 'auto_class_pact_magic';
}

export function resolveResourcePoolForCost(
  resources: ResourcePool[],
  classes: ClassLevel[],
  requestedPoolId: string,
  amount: number
): { poolId: string; note?: string } | { error: string } {
  const spellMatch = requestedPoolId.match(/^spell_slot_(\d+)$/);
  if (spellMatch && spellMatch[1]) {
    const levelNeeded = Number.parseInt(spellMatch[1], 10);
    const exact = resources.find((r) => r.id === requestedPoolId);
    if (exact && exact.current >= amount) {
      return { poolId: exact.id };
    }

    const pactLevel = classes
      .filter((c) => c.casterProgression === 'pact')
      .reduce((sum, c) => sum + c.level, 0);
    const pactSlotRank = pactLevel > 0 ? Math.min(5, Math.ceil(pactLevel / 2)) : 0;
    const pactPool = resources.find((r) => isPactMagicPoolId(r.id));
    if (pactPool && pactSlotRank >= levelNeeded && pactPool.current >= amount) {
      return { poolId: pactPool.id, note: `via Pact Slot Lvl ${pactSlotRank}` };
    }

    for (let lvl = levelNeeded + 1; lvl <= 9; lvl++) {
      const upcast = resources.find((r) => r.id === `spell_slot_${lvl}`);
      if (upcast && upcast.current >= amount) {
        return { poolId: upcast.id, note: `upcast with Level ${lvl} slot` };
      }
    }

    return { error: `No Level ${levelNeeded}+ spell slot or Pact Slot remaining.` };
  }

  const pool = resources.find((r) => r.id === requestedPoolId);
  if (pool && pool.current < amount) {
    return { error: `Insufficient ${pool.name}.` };
  }
  return { poolId: requestedPoolId };
}

export function applyRestRecovery(
  raw: RawCharacterState,
  restType: 'short_rest' | 'long_rest'
): RawCharacterState {
  const healingBlocked = isHealingBlocked(raw.conditions);
  const nextHp =
    restType === 'long_rest'
      ? healingBlocked
        ? { ...raw.hp }
        : { current: raw.hp.max, max: raw.hp.max, temp: raw.hp.temp }
      : raw.hp;

  const nextExhaustion =
    restType === 'long_rest' && raw.exhaustion > 0
      ? raw.exhaustion - 1
      : raw.exhaustion;

  const nextResources = raw.resources.map((pool) => {
    const recovers =
      pool.recovery === 'short_rest' ||
      (restType === 'long_rest' && (pool.recovery === 'long_rest' || pool.recovery === 'dawn'));
    if (!recovers) return pool;

    // Long rest Hit Dice recovery: 2014 restores half (min 1), 2024 restores all.
    if (pool.id === 'hit_dice' && restType === 'long_rest' && getEditionRule('longRestHitDiceRecovery', raw.ruleset) === 'half') {
      const gained = Math.max(1, Math.floor(pool.max / 2));
      return { ...pool, current: Math.min(pool.max, pool.current + gained) };
    }

    // Short rest Second Wind recovery: 2024 restores 1 use, 2014 restores all uses.
    if (pool.id === 'auto_class_second_wind' && restType === 'short_rest' && getEditionRule('secondWindShortRestRecovery', raw.ruleset) === 'one') {
      return { ...pool, current: Math.min(pool.max, pool.current + 1) };
    }

    return { ...pool, current: pool.max };
  });

  // No SRD spell with a sheet effect lasts past a long rest (Mage Armor: 8 hours).
  const nextItems =
    restType === 'long_rest' && raw.items.some((i) => i.effectActive)
      ? raw.items.map((i) => (i.effectActive ? { ...i, effectActive: false } : i))
      : raw.items;

  return {
    ...raw,
    items: nextItems,
    hp: nextHp,
    deathSaves: { successes: 0, failures: 0 },
    exhaustion: nextExhaustion,
    resources: nextResources,
  };
}

export function computeAbilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function computeProficiencyBonus(totalLevel: number): number {
  if (totalLevel < 1) return 2;
  return Math.floor((totalLevel - 1) / 4) + 2;
}

export function buildOverridable(
  base: number,
  modifiers: StatModifier[],
  override: number | null | undefined
): OverridableStat<number> {
  const modSum = modifiers.reduce((sum, m) => sum + m.value, 0);
  const computed = base + modSum;
  const resolvedOverride = override ?? null;
  return {
    base,
    modifiers,
    override: resolvedOverride,
    final: resolvedOverride !== null ? resolvedOverride : computed,
  };
}

export function evaluateAcFormula(
  rule: AcFormulaRule,
  abilityMods: Record<AbilityKey, number>
): number {
  const rawDex = abilityMods.dex;
  const cappedDex =
    rule.dexCap === null ? rawDex : Math.min(rawDex, rule.dexCap);
  const extraMod = rule.extraAbility ? abilityMods[rule.extraAbility] : 0;
  return rule.base + cappedDex + extraMod;
}

export function isEntityActive(item: CompendiumEntity): boolean {
  if (item.category === 'armor' || item.category === 'shield' || item.category === 'weapon') {
    return Boolean(item.equipped);
  }
  if (item.category === 'spell' && (item.spellLevel ?? 0) > 0) {
    if (!item.alwaysPrepared && !item.excludeFromSpellLimits && item.prepared === false) {
      return false;
    }
  }
  if (item.requiresAttunement && !item.attuned) {
    return false;
  }
  return item.equipped !== false;
}

/** What the character wears right now: the facts the modifier and AC-formula conditions ask about. */
export interface WornContext {
  wearingArmor: boolean;
  wearingShield: boolean;
}

export function wornContextOf(items: readonly CompendiumEntity[]): WornContext {
  const active = items.filter(isEntityActive);
  return {
    wearingArmor: active.some((i) => i.category === 'armor'),
    wearingShield: active.some((i) => i.category === 'shield'),
  };
}

/** Whether a modifier's `condition` holds. The resolver and `itemInactiveReasons` both ask this. */
export function modifierConditionMet(condition: string | undefined, worn: WornContext): boolean {
  if (condition === 'wearing_armor') return worn.wearingArmor;
  if (condition === 'unarmored_no_shield') return !worn.wearingArmor && !worn.wearingShield;
  return true;
}

/** What blocks an AC formula, if anything: "armor" (it needs you unarmored) or "shield". Shared with the resolver. */
export function acFormulaBlocker(
  item: Pick<CompendiumEntity, 'id' | 'acFormula'>,
  worn: WornContext
): 'armor' | 'shield' | null {
  if (!item.acFormula) return null;
  if (item.acFormula.requiresUnarmored && worn.wearingArmor) return 'armor';
  // Monk Unarmored Defense: older sheets carry the feature without the flag, so the id counts too.
  if ((item.acFormula.requiresNoShield || item.id === 'feat-unarmored-monk') && worn.wearingShield) return 'shield';
  return null;
}

export function computeCantripDiceTier(totalLevel: number): number {
  if (totalLevel >= 17) return 4;
  if (totalLevel >= 11) return 3;
  if (totalLevel >= 5) return 2;
  return 1;
}

export function resolveFormulaVariables(
  formula: string,
  abilityMods: Record<AbilityKey, number>,
  profBonus: number,
  attackAbility?: AbilityKey,
  castingMod = 0,
  totalLevel = 1,
  spellOverrides?: { saveDc?: number; attackBonus?: number }
): string {
  const modVal = attackAbility ? abilityMods[attackAbility] : 0;
  const cantripDice = computeCantripDiceTier(totalLevel);
  const spellAttackBonus = spellOverrides?.attackBonus ?? profBonus + castingMod;
  const spellSaveDc = spellOverrides?.saveDc ?? 8 + profBonus + castingMod;
  const values: Record<FormulaToken, number> = {
    '@spell_dc': spellSaveDc,
    '@spell_atk': spellAttackBonus,
    '@prof': profBonus,
    '@mod': modVal,
    '@spell': castingMod,
    '@lvl': totalLevel,
    '@cantrip': cantripDice,
    '@str': abilityMods.str,
    '@dex': abilityMods.dex,
    '@con': abilityMods.con,
    '@int': abilityMods.int,
    '@wis': abilityMods.wis,
    '@cha': abilityMods.cha,
  };
  // Resolve tiered cantrip expressions (@cantrip(1d8|1d10|1d12|2d6)) before prefix token replacement.
  const tiered = formula.replace(
    /(?<!\{)@cantrip\(([^)|]+)\|([^)|]+)\|([^)|]+)\|([^)|]+)\)/gi,
    (_m, t1: string, t2: string, t3: string, t4: string) => {
      const idx = Math.max(0, Math.min(3, Math.floor(cantripDice) - 1));
      return [t1, t2, t3, t4][idx]!.trim();
    }
  );
  // FORMULA_TOKENS keeps longer tokens before the ones they start with (@spell_dc before @spell).
  return FORMULA_TOKENS.reduce(
    (text, token) => text.replace(new RegExp(`(?<!\\{)${token}`, 'gi'), String(values[token])),
    tiered
  )
    .replace(/\+-/g, '-')
    .replace(/-\+/g, '-')
    .replace(/--/g, '+');
}

export function evaluateSimpleMath(expr: string): number {
  const normalized = expr
    .replace(/\s+/g, '')
    .replace(/--/g, '+')
    .replace(/\+-|-\+/g, '-');
  const tokens = normalized.match(/[+-]?\d+/g);
  if (!tokens) return 0;
  return tokens.reduce((sum, tok) => sum + Number.parseInt(tok, 10), 0);
}

export function appendFlatBonus(formula: string, bonus: number): string {
  if (bonus === 0) return formula;
  const clean = formula
    .replace(/\s+/g, ' ')
    .replace(/\+\s*-/g, '- ')
    .replace(/-\s*\+/g, '- ')
    .replace(/-\s*-/g, '+ ')
    .trim();
  const tail = /([+-])\s*(\d+)\s*$/.exec(clean);
  if (tail) {
    const current = (tail[1] === '-' ? -1 : 1) * Number.parseInt(tail[2] ?? '0', 10);
    const next = current + bonus;
    const head = clean.slice(0, tail.index).trim();
    if (next === 0) return head;
    // always "head + n" with spaces, so "1d8+3" never turns into "1d8+ 4"
    return `${head} ${next > 0 ? `+ ${next}` : `- ${Math.abs(next)}`}`.trim();
  }
  return `${clean} ${bonus > 0 ? `+ ${bonus}` : `- ${Math.abs(bonus)}`}`;
}
