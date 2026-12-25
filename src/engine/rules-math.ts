import { attackRangeOf } from './weapon-data';
import { affectsOfItem, inflictsOfItem } from './save-conditions';
import { rollConditionsOf } from './conditions';
import { isAutoHitItem } from './auto-hit';
import { isHealingBlocked } from './curses-and-diseases';
import { formulaParts, type FormulaTokenInfo } from './formula-parts';
import {
  AbilityKey,
  ActionEconomy,
  OverridableStat,
  Ruleset,
  SkillKey,
  StatModifier,
} from '../types/core';
import { displayItemName } from './magic-variants';
import type { StatBreakdown } from '../types/breakdown';
import { startBreakdown, toOverridable, type PartInput } from './stat-breakdown';
import { FORMULA_TOKENS, type FormulaToken } from './content-vocabulary';
import { guessRangedWeapon } from './weapon-data';
import { srdSpellClassesFor } from './srd-spell-class-lookup';
import { spellEffectOf } from './spell-effects';
import type { HouseRulesConfig } from './ruleset-config';
import { isProficientWithWeapon } from './weapon-proficiency';
import { proficiencySourceFor } from './proficiency-ledger';
import { computeSpellLimits, explainPreparedLimit } from './spell-limits';
import { carryLevelLabel, computeCarryLoad, sizeCapacityMultiplier } from './encumbrance';
import { explainFixedMaxHp } from './max-hp';
import { itemSourceText } from './item-sources';
import {
  AcFormulaRule,
  Activity,
  CompendiumEntity,
} from '../types/compendium';
import {
  ClassLevel,
  RawCharacterState,
  ResolvedActivity,
  ResolvedCharacterSheet,
  ResourcePool,
} from '../types/character';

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

const ALL_ABILITIES: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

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
  const halfUp = ruleset === '2024';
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
      if (single) value = cls.level >= 2 || halfUp ? Math.ceil(cls.level / 2) : 0;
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
    return recovers ? { ...pool, current: pool.max } : pool;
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

function buildOverridable(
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

function evaluateAcFormula(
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
    if (!item.alwaysPrepared && item.prepared === false) {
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
  // FORMULA_TOKENS keeps longer tokens before the ones they start with (@spell_dc before @spell).
  return FORMULA_TOKENS.reduce(
    (text, token) => text.replace(new RegExp(`(?<!\\{)${token}`, 'gi'), String(values[token])),
    formula
  );
}

function evaluateSimpleMath(expr: string): number {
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

export function computeCharacterSheet(
  raw: RawCharacterState,
  houseRules?: HouseRulesConfig
): ResolvedCharacterSheet {
  const effectiveExhaustionRule = houseRules?.exhaustionRule ?? raw.ruleset;
  const effectiveWeaponMastery = houseRules?.weaponMastery ?? 'enabled';
  const effectivePotionAction = houseRules?.potionAction;
  const totalLevel = raw.classes.reduce((sum, cls) => sum + cls.level, 0);
  const pbBuilder = startBreakdown('Proficiency bonus', {
    kind: 'base',
    label: 'Level table',
    value: computeProficiencyBonus(totalLevel),
    detail: `level ${totalLevel}`,
    source: { kind: 'rule', name: 'Level table' },
  });
  pbBuilder.applyOverride(raw.overrides.proficiencyBonus);
  const pbBreakdown = pbBuilder.finish();
  const profStat = toOverridable(pbBreakdown);

  const abilityModifiers = {} as Record<AbilityKey, number>;
  const resolvedAbilities = {} as ResolvedCharacterSheet['abilities'];
  const activeItems = raw.items.filter(isEntityActive);
  // What changes the sheet's numbers: worn and owned things, plus spells whose effect the player switched on
  // (a spell's `modifiers` / `acFormula` never count just because the spell is prepared).
  const effectItems: CompendiumEntity[] = [
    ...activeItems.filter((i) => i.category !== 'spell'),
    ...raw.items.flatMap((i) => {
      const effect = i.effectActive ? spellEffectOf(i) : undefined;
      if (!effect) return [];
      const { modifiers: _m, acFormula: _f, ...rest } = i;
      return [{ ...rest, ...effect }];
    }),
  ];

  const breakdowns: Partial<Record<string, StatBreakdown>> = {};
  const ledger = raw.abilityBonusSources ?? [];
  for (const key of ALL_ABILITIES) {
    const base = raw.baseAbilities[key];
    const bd = startBreakdown(key.toUpperCase(), { kind: 'base', label: 'Base score', value: base });
    // where the bonus came from; whatever the ledger does not cover is shown as one honest remainder line
    let recorded = 0;
    for (const e of ledger) {
      if (e.ability !== key) continue;
      recorded += e.value;
      bd.add({
        kind: 'add',
        label: e.label,
        value: e.value,
        ...(e.level ? { detail: `level ${e.level}` } : {}),
        source: { kind: e.kind, name: e.label, ...(e.itemId ? { itemId: e.itemId } : {}) },
        modId: `asi-${key}`,
        modSource: 'Species / ASI / Feats',
      });
    }
    const unrecorded = raw.bonusAbilities[key] - recorded;
    if (unrecorded !== 0) {
      bd.add({
        kind: 'add',
        label: 'Other bonus (not recorded)',
        value: unrecorded,
        modId: `asi-${key}`,
        modSource: 'Species / ASI / Feats',
      });
    }
    // "Your score is N while you wear this" items (Gauntlets of Ogre Power, Belts of Giant Strength...):
    // the best one counts, and only when it beats the score without it; the others stay listed, greyed out.
    const setters: PartInput[] = [];
    for (const item of effectItems) {
      for (const mod of item.modifiers ?? []) {
        if (mod.target !== `ability.${key}.min`) continue;
        setters.push({
          kind: 'set',
          label: item.name,
          value: mod.value,
          source: { kind: 'item', name: item.name, itemId: item.id },
          modId: `set-${key}`,
          modSource: item.name,
        });
      }
    }
    bd.applySets(setters);
    bd.applyOverride(raw.overrides.abilities?.[key]);
    const fin = bd.finish();
    const scoreStat = toOverridable(fin);
    const mod = computeAbilityModifier(scoreStat.final);
    breakdowns[`ability.${key}`] = { ...fin, note: `Modifier ${mod >= 0 ? '+' : '-'}${Math.abs(mod)}` };
    abilityModifiers[key] = mod;
    resolvedAbilities[key] = {
      score: scoreStat,
      modifier: mod,
      save: buildOverridable(mod, [], null),
    };
  }

  const attunementCount = raw.items.filter((i) => i.requiresAttunement && i.attuned).length;
  const wearingArmor = activeItems.some((item) => item.category === 'armor');
  const wearingShield = activeItems.some((item) => item.category === 'shield');

  // The base of AC as labelled parts: the armor (or "Unarmored 10"), then DEX (capped), then an extra ability.
  const dexPart = (cap: number | null | undefined): PartInput | null => {
    const rawDex = abilityModifiers.dex;
    const capped = cap === null || cap === undefined ? rawDex : Math.min(rawDex, cap);
    if (capped === 0 && cap === 0) return null;
    const limited = cap !== null && cap !== undefined && rawDex > cap;
    return {
      kind: 'base',
      label: 'DEX',
      value: capped,
      ...(cap !== null && cap !== undefined ? { detail: limited ? `max +${cap} (your DEX is ${rawDex < 0 ? '' : '+'}${rawDex})` : `max +${cap}` } : {}),
    };
  };
  let bestFormulaParts: PartInput[] = [{ kind: 'base', label: 'Unarmored', value: 10, source: { kind: 'rule', name: 'Unarmored' } }, dexPart(null)!];
  let bestFormulaAc = 10 + abilityModifiers.dex;
  let bestFormulaSource = 'Unarmored (10 + DEX)';

  if (
    !wearingArmor &&
    raw.classes.some(
      (c) =>
        c.className.toLowerCase() === 'sorcerer' &&
        (c.subclassName ?? '').toLowerCase().includes('draconic')
    )
  ) {
    const draconicAc = 13 + abilityModifiers.dex;
    if (draconicAc > bestFormulaAc) {
      bestFormulaAc = draconicAc;
      bestFormulaSource = 'Draconic Resilience (13 + DEX)';
      bestFormulaParts = [{ kind: 'base', label: 'Draconic Resilience', value: 13, source: { kind: 'class', name: 'Draconic Resilience' } }, dexPart(null)!];
    }
  }

  for (const item of effectItems) {
    if (!item.acFormula) continue;
    if (acFormulaBlocker(item, { wearingArmor, wearingShield })) continue;
    const candidateAc = evaluateAcFormula(item.acFormula, abilityModifiers);
    if (candidateAc > bestFormulaAc) {
      bestFormulaAc = candidateAc;
      bestFormulaSource = displayItemName(item);
      const rule = item.acFormula;
      const dex = dexPart(rule.dexCap);
      bestFormulaParts = [
        { kind: 'base', label: displayItemName(item), value: rule.base, source: { kind: 'item', name: item.name, itemId: item.id } },
        ...(dex ? [dex] : []),
        ...(rule.extraAbility ? [{ kind: 'base' as const, label: rule.extraAbility.toUpperCase(), value: abilityModifiers[rule.extraAbility] }] : []),
      ];
    }
  }

  const acFlatParts: PartInput[] = [];
  const saveAllParts: PartInput[] = [];
  const speedParts: PartInput[] = [];
  const initiativeParts: PartInput[] = [];
  const checkAllParts: PartInput[] = [];
  const spellAttackParts: PartInput[] = [];
  const spellDcParts: PartInput[] = [];
  const critParts: PartInput[] = [];
  const itemSource = (item: CompendiumEntity) => ({ kind: 'item' as const, name: item.name, itemId: item.id });
  let attackAllBonus = 0;
  let attackRangedBonus = 0;
  let damageMeleeBonus = 0;
  let critThreshold = 20;
  // the crit range only goes down: a lower threshold counts, one that is not lower stays listed, greyed out
  const lowerCrit = (label: string, to: number, source: PartInput['source']): void => {
    const delta = to - critThreshold;
    if (delta < 0) {
      critParts.push({ kind: 'add', label, value: delta, source });
      critThreshold = to;
    } else {
      critParts.push({ kind: 'add', label, value: delta, applied: 0, ignored: 'The range is already as low', source });
    }
  };

  if (
    raw.classes.some(
      (c) =>
        c.className.toLowerCase() === 'fighter' &&
        c.level >= 3 &&
        (c.subclassName ?? '').toLowerCase().includes('champion')
    )
  ) {
    const hasSuperiorCrit = raw.classes.some(
      (c) =>
        c.className.toLowerCase() === 'fighter' &&
        c.level >= 15 &&
        (c.subclassName ?? '').toLowerCase().includes('champion')
    );
    lowerCrit(hasSuperiorCrit ? 'Superior Critical' : 'Improved Critical', hasSuperiorCrit ? 18 : 19, { kind: 'class', name: 'Champion' });
  }

  if (
    raw.classes.some(
      (c) =>
        c.className.toLowerCase() === 'ranger' &&
        c.level >= 3 &&
        (c.subclassName ?? '').toLowerCase().includes('gloom')
    )
  ) {
    const wisInitBonus = Math.max(0, abilityModifiers.wis);
    if (wisInitBonus > 0) {
      initiativeParts.push({
        kind: 'add',
        label: 'Dread Ambusher (WIS)',
        value: wisInitBonus,
        source: { kind: 'class', name: 'Gloom Stalker' },
        modId: 'gloom-stalker-dread-ambusher',
      });
    }
  }

  for (const item of effectItems) {
    if (item.magicBonus && (item.category === 'armor' || item.category === 'shield')) {
      acFlatParts.push({
        kind: 'add',
        label: displayItemName(item),
        value: item.magicBonus,
        detail: 'magic bonus',
        source: { kind: 'item', name: item.name, itemId: item.id },
        modId: `ac-magic-${item.id}`,
      });
    }
    if (item.acFlatBonus && item.acFlatBonus !== 0) {
      acFlatParts.push({
        kind: 'add',
        label: item.name,
        value: item.acFlatBonus,
        source: { kind: 'item', name: item.name, itemId: item.id },
        modId: `ac-flat-${item.id}`,
      });
    }
    for (const mod of item.modifiers ?? []) {
      if (!modifierConditionMet(mod.condition, { wearingArmor, wearingShield })) continue;
      // a `formula` (for example @prof) replaces the number: Alert adds your proficiency bonus to initiative
      const amount = mod.formula
        ? evaluateSimpleMath(resolveFormulaVariables(mod.formula, abilityModifiers, profStat.final, undefined, 0, totalLevel))
        : mod.value;
      const formulaDetail = mod.formula ? (/@prof/.test(mod.formula) ? 'proficiency bonus' : mod.formula) : undefined;

      if (mod.target === 'ac.bonus') {
        acFlatParts.push({ kind: 'add', label: item.name, value: amount, source: { kind: 'item', name: item.name, itemId: item.id }, modId: `mod-${item.id}-ac` });
      } else if (mod.target === 'save.all') {
        saveAllParts.push({ kind: 'add', label: item.name, value: amount, detail: formulaDetail, source: itemSource(item), modId: `mod-${item.id}-save` });
      } else if (mod.target === 'speed.walk') {
        speedParts.push({ kind: 'add', label: item.name, value: amount, detail: formulaDetail, source: itemSource(item), modId: `mod-${item.id}-speed` });
      } else if (mod.target === 'initiative') {
        initiativeParts.push({ kind: 'add', label: item.name, value: amount, detail: formulaDetail, source: itemSource(item), modId: `mod-${item.id}-init` });
      } else if (mod.target === 'attack.all') {
        attackAllBonus += amount;
      } else if (mod.target === 'attack.ranged') {
        attackRangedBonus += amount;
      } else if (mod.target === 'damage.melee') {
        damageMeleeBonus += amount;
      } else if (mod.target === 'spell.attack') {
        spellAttackParts.push({ kind: 'add', label: item.name, value: amount, detail: formulaDetail, source: itemSource(item), modId: 'spell-attack-item', modSource: 'Items & Features' });
      } else if (mod.target === 'spell.dc') {
        spellDcParts.push({ kind: 'add', label: item.name, value: amount, detail: formulaDetail, source: itemSource(item), modId: 'spell-dc-item', modSource: 'Items & Features' });
      } else if (mod.target === 'check.all') {
        checkAllParts.push({ kind: 'add', label: item.name, value: amount, detail: formulaDetail, source: itemSource(item), modId: 'check-all-items', modSource: 'Items & Features' });
      } else if (mod.target === 'crit.threshold') {
        lowerCrit(item.name, mod.value, itemSource(item));
      }
    }
  }

  const spellAttackItemBonus = spellAttackParts.reduce((n, p) => n + p.value, 0);
  const spellDcItemBonus = spellDcParts.reduce((n, p) => n + p.value, 0);
  const exhaustion2024Penalty =
    effectiveExhaustionRule === '2024' && raw.exhaustion > 0 ? -2 * raw.exhaustion : 0;

  // "AC can't be less than N" (Barkskin): the best floor tops the total up, shown as its own line.
  const acFloors: PartInput[] = [];
  for (const item of effectItems) {
    for (const mod of item.modifiers ?? []) {
      if (mod.target === 'ac.min') {
        acFloors.push({
          kind: 'min',
          label: item.name,
          value: mod.value,
          source: { kind: 'item', name: item.name, itemId: item.id },
          modId: 'ac-floor',
          modSource: `${item.name}: AC at least ${mod.value}`,
        });
      }
    }
  }

  const acBuilder = startBreakdown('Armor Class', bestFormulaParts);
  for (const part of acFlatParts) acBuilder.add(part);
  acBuilder.applyMin(acFloors);
  acBuilder.applyOverride(raw.overrides.ac);
  const acBreakdown = acBuilder.finish();
  const acStat = {
    ...toOverridable(acBreakdown),
    activeFormulaSource: bestFormulaSource,
  };
  breakdowns.ac = acBreakdown;

  const exhaustionPart = (): PartInput => ({
    kind: 'add',
    label: `Exhaustion (${raw.exhaustion})`,
    value: exhaustion2024Penalty,
    source: { kind: 'condition', name: `Exhaustion (${raw.exhaustion})` },
    modId: 'exhaustion-2024',
  });
  for (const key of ALL_ABILITIES) {
    const label = key.toUpperCase();
    // ability checks: the modifier and the 2024 exhaustion penalty (items' check bonuses are for skills)
    const chk = startBreakdown(`${label} check`, { kind: 'base', label, value: abilityModifiers[key], detail: 'modifier' });
    if (exhaustion2024Penalty !== 0) chk.add(exhaustionPart());
    breakdowns[`check.${key}`] = chk.finish();

    const sv = startBreakdown(`${label} save`, { kind: 'base', label, value: abilityModifiers[key], detail: 'modifier' });
    for (const part of saveAllParts) sv.add(part);
    if (raw.saveProficiencies.includes(key)) {
      sv.add({ kind: 'add', label: 'Proficiency', value: profStat.final, detail: 'proficiency bonus', source: proficiencySourceFor(raw.proficiencySources, 'save', key, 1), modId: `save-prof-${key}` });
    }
    if (exhaustion2024Penalty !== 0) sv.add(exhaustionPart());
    sv.applyOverride(raw.overrides.saves?.[key]);
    const saveBreakdown = sv.finish();
    breakdowns[`save.${key}`] = saveBreakdown;
    resolvedAbilities[key].save = toOverridable(saveBreakdown);
  }

  const resolvedSkills = {} as Record<SkillKey, OverridableStat<number>>;
  (Object.keys(SKILL_ABILITY_MAP) as SkillKey[]).forEach((skillKey) => {
    const abilityKey = SKILL_ABILITY_MAP[skillKey];
    const profMultiplier = raw.skillProficiencies[skillKey] ?? 0;
    const skillName = skillKey.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
    const sk = startBreakdown(skillName, { kind: 'base', label: abilityKey.toUpperCase(), value: abilityModifiers[abilityKey], detail: 'modifier' });
    if (profMultiplier > 0) {
      const word = profMultiplier === 2 ? 'Expertise' : profMultiplier === 0.5 ? 'Half-Proficiency' : 'Proficiency';
      sk.add({
        kind: 'add',
        label: word,
        value: Math.floor(profStat.final * profMultiplier),
        detail: profMultiplier === 1 ? 'proficiency bonus' : `proficiency bonus × ${profMultiplier}`,
        ...(profMultiplier === 1 || profMultiplier === 2 ? { source: proficiencySourceFor(raw.proficiencySources, 'skill', skillKey, profMultiplier) } : {}),
        modId: `skill-prof-${skillKey}`,
      });
    }
    for (const part of checkAllParts) sk.add(part);
    if (exhaustion2024Penalty !== 0) sk.add(exhaustionPart());
    sk.applyOverride(raw.overrides.skills?.[skillKey]);
    const skillBreakdown = sk.finish();
    breakdowns[`skill.${skillKey}`] = skillBreakdown;
    resolvedSkills[skillKey] = toOverridable(skillBreakdown);
  });

  // passive scores: 10 + the skill's parts
  for (const [name, skillKey] of [['perception', 'perception'], ['investigation', 'investigation'], ['insight', 'insight']] as const) {
    const skillBreakdown = breakdowns[`skill.${skillKey}`]!;
    const ps = startBreakdown(`Passive ${skillBreakdown.label}`, { kind: 'base', label: 'Passive base', value: 10 });
    for (const p of skillBreakdown.parts) {
      ps.add(p.kind === 'override' ? { kind: 'add', label: 'Skill override', value: p.applied, source: p.source } : { ...p, kind: 'add', modId: undefined, modSource: undefined });
    }
    breakdowns[`passive.${name}`] = ps.finish();
  }

  // Each class's casting ability: the stamped field first, else the class name (older sheets). With several
  // casting classes the old priority holds (INT, then WIS, then CHA), so a level-up that stamps one class
  // never switches a multiclass caster's ability.
  const castingAbilityOf = (c: (typeof raw.classes)[number]): AbilityKey | null => {
    if (c.spellcastingAbility) return c.spellcastingAbility;
    const name = c.className.toLowerCase();
    if (name === 'artificer' || name === 'wizard' || /eldritch knight|arcane trickster/i.test(c.subclassName ?? '')) return 'int';
    if (['cleric', 'druid', 'ranger', 'wodewose'].includes(name)) return 'wis';
    if (['bard', 'paladin', 'sorcerer', 'warlock'].includes(name) || /profane soul/i.test(c.subclassName ?? '')) return 'cha';
    return null;
  };
  const classCastingAbilities = new Set(raw.classes.map(castingAbilityOf).filter((k): k is AbilityKey => k !== null));
  const declaredCastingAbility = (['int', 'wis', 'cha'] as const).find((k) => classCastingAbilities.has(k))
    ?? raw.classes.map(castingAbilityOf).find((k): k is AbilityKey => k !== null);
  const primaryCastingAbility: AbilityKey | null = declaredCastingAbility
    ? declaredCastingAbility
    : raw.classes.some((c) => c.casterProgression !== 'none')
      ? (['int', 'wis', 'cha'] as const).reduce((best, k) =>
          abilityModifiers[k] > abilityModifiers[best] ? k : best
        )
      : null;

  const castingMod = primaryCastingAbility ? abilityModifiers[primaryCastingAbility] : 0;
  // A multiclass caster with two casting abilities (Cleric / Wizard): a spell uses the ability of the class whose
  // list it is on. On several of the sheet's lists, the best of them; on none (or no class list), the sheet's main one.
  const castingClassAbilities = raw.classes
    .map((c) => ({ name: c.className.trim().toLowerCase(), ability: castingAbilityOf(c) }))
    .filter((c): c is { name: string; ability: AbilityKey } => c.ability !== null);
  const castingModForItem = (item: CompendiumEntity): number => {
    // a spell a feat granted (Magic Initiate) is cast with the ability the player chose for it
    if (item.category === 'spell' && item.castingAbility) return abilityModifiers[item.castingAbility];
    if (item.category !== 'spell' || classCastingAbilities.size < 2) return castingMod;
    // an older sheet copy of a hand-made SRD spell has no class list of its own: look it up by name
    const classes = item.classes?.length ? item.classes : srdSpellClassesFor(item.name, item.ruleset);
    if (!classes?.length) return castingMod;
    const lists = new Set(classes.map((c) => c.trim().toLowerCase()));
    const mods = castingClassAbilities.filter((c) => lists.has(c.name)).map((c) => abilityModifiers[c.ability]);
    return mods.length > 0 ? Math.max(...mods) : castingMod;
  };
  const effectiveLevel = Math.max(1, totalLevel);

  const actionsByEconomy: Record<ActionEconomy, ResolvedActivity[]> = {
    action: [],
    bonus_action: [],
    reaction: [],
    free: [],
    special: [],
  };

  const isRangedWeaponItem = (item: CompendiumEntity, act: Activity): boolean => {
    if (item.weapon) return item.weapon.ranged;
    return guessRangedWeapon(item.name, `${act.description ?? ''} ${item.entries.join(' ')}`);
  };

  const isTwoHandedWeapon = (item: CompendiumEntity, act: Activity): boolean => {
    if (item.weapon) return item.weapon.properties.includes('two-handed');
    const text = `${act.description ?? ''} ${item.entries.join(' ')}`.toLowerCase();
    return text.includes('two-handed');
  };

  for (const item of activeItems) {
    const itemCastingMod = castingModForItem(item);
    for (const act of item.activities) {
      const isWeaponAttack = item.category === 'weapon' && act.type === 'attack';
      const isRanged = isRangedWeaponItem(item, act);
      const isMeleeOneHanded = isWeaponAttack && !isRanged && !isTwoHandedWeapon(item, act);
      // Finesse: the better of STR and DEX, and the activity records which one it used.
      const usesFinesse = isWeaponAttack && Boolean(item.weapon?.properties.includes('finesse'));
      const attackAbility: AbilityKey | undefined = usesFinesse
        ? abilityModifiers.dex > abilityModifiers.str
          ? 'dex'
          : abilityModifiers.str > abilityModifiers.dex
          ? 'str'
          : act.attackAbility === 'str' || act.attackAbility === 'dex'
          ? act.attackAbility
          : 'str'
        : act.attackAbility;

      // No proficiency bonus on attacks with a weapon the character is not proficient with.
      const notProficient = isWeaponAttack && !isProficientWithWeapon(raw, item);
      const baseAttack = act.attackBonusFormula
        ? evaluateSimpleMath(
            resolveFormulaVariables(
              act.attackBonusFormula,
              abilityModifiers,
              notProficient ? 0 : profStat.final,
              attackAbility,
              itemCastingMod,
              effectiveLevel,
              {
                saveDc: raw.overrides.spellSaveDc ?? undefined,
                attackBonus: raw.overrides.spellAttackBonus ?? undefined,
              }
            )
          )
        : null;
      const magicWeaponBonus = isWeaponAttack ? item.magicBonus ?? 0 : 0;
      const weaponAttackBonus = isWeaponAttack
        ? attackAllBonus + (isRanged ? attackRangedBonus : 0) + magicWeaponBonus
        : item.category === 'spell' && act.type === 'attack'
        ? spellAttackItemBonus
        : 0;
      const resolvedAttack =
        baseAttack !== null ? baseAttack + weaponAttackBonus + exhaustion2024Penalty : null;
      const termResolver = (prof: number) => (term: string): string =>
        resolveFormulaVariables(term, abilityModifiers, prof, attackAbility, itemCastingMod, effectiveLevel, {
          saveDc: raw.overrides.spellSaveDc ?? undefined,
          attackBonus: raw.overrides.spellAttackBonus ?? undefined,
        });
      const casterLabel = item.castingAbility ? item.castingAbility.toUpperCase() : primaryCastingAbility ? primaryCastingAbility.toUpperCase() : 'Spellcasting ability';
      const describeToken = (token: FormulaToken): FormulaTokenInfo | undefined => {
        if (token === '@prof') return { label: 'Proficiency bonus' };
        if (token === '@mod') return attackAbility ? { label: attackAbility.toUpperCase() } : undefined;
        if (token === '@spell') return { label: casterLabel, detail: 'spellcasting ability' };
        if (token === '@lvl') return { label: 'Level' };
        if (token === '@spell_dc') return { label: 'Spell save DC' };
        if (token === '@spell_atk') return { label: 'Spell attack bonus' };
        if (token === '@cantrip') return { label: 'Cantrip dice' };
        return { label: token.slice(1).toUpperCase() };
      };
      const fromFormula = (title: string, formula: string, prof: number, expected: number): StatBreakdown => {
        const parts = formulaParts(formula, termResolver(prof), evaluateSimpleMath, describeToken);
        const sum = parts.reduce((n, p) => n + (p.applied ?? p.value), 0);
        if (sum !== expected) parts.push({ kind: 'base', label: 'Other', value: expected - sum });
        if (notProficient) for (const p of parts) if (p.label === 'Proficiency bonus') Object.assign(p, { applied: 0, ignored: 'Not proficient with this weapon' });
        return startBreakdown(title, parts).finish();
      };
      const attackBreakdown: StatBreakdown | undefined =
        act.attackBonusFormula && baseAttack !== null
          ? (() => {
              const base = fromFormula('Attack bonus', act.attackBonusFormula, notProficient ? 0 : profStat.final, baseAttack);
              const b = startBreakdown('Attack bonus', base.parts.map((p) => ({ ...p })));
              const extra = isWeaponAttack ? attackAllBonus + (isRanged ? attackRangedBonus : 0) : 0;
              if (extra !== 0) b.add({ kind: 'add', label: 'Items & features', value: extra, source: { kind: 'item', name: 'Items & features' } });
              if (magicWeaponBonus !== 0) b.add({ kind: 'add', label: 'Magic bonus', value: magicWeaponBonus, source: { kind: 'item', name: displayItemName(item), itemId: item.id } });
              if (!isWeaponAttack && item.category === 'spell' && act.type === 'attack' && spellAttackItemBonus !== 0) b.add({ kind: 'add', label: 'Spell attack items', value: spellAttackItemBonus, source: { kind: 'item', name: 'Items & features' } });
              if (exhaustion2024Penalty !== 0) b.add(exhaustionPart());
              return b.finish();
            })()
          : undefined;

      const baseDc = act.saveDcFormula
        ? evaluateSimpleMath(
            resolveFormulaVariables(
              act.saveDcFormula,
              abilityModifiers,
              profStat.final,
              attackAbility,
              itemCastingMod,
              effectiveLevel,
              {
                saveDc: raw.overrides.spellSaveDc ?? undefined,
                attackBonus: raw.overrides.spellAttackBonus ?? undefined,
              }
            )
          )
        : null;
      const resolvedDc =
        baseDc !== null
          ? baseDc + exhaustion2024Penalty + (item.category === 'spell' ? spellDcItemBonus : 0)
          : null;
      const saveDcBreakdown: StatBreakdown | undefined =
        act.saveDcFormula && baseDc !== null
          ? (() => {
              const base = fromFormula('Save DC', act.saveDcFormula, profStat.final, baseDc);
              const b = startBreakdown('Save DC', base.parts.map((p) => ({ ...p })));
              if (item.category === 'spell' && spellDcItemBonus !== 0) b.add({ kind: 'add', label: 'Spell DC items', value: spellDcItemBonus, source: { kind: 'item', name: 'Items & features' } });
              if (exhaustion2024Penalty !== 0) b.add(exhaustionPart());
              return b.finish();
            })()
          : undefined;

      const rawResolvedDamage = act.damageFormula
        ? resolveFormulaVariables(
            act.damageFormula,
            abilityModifiers,
            profStat.final,
            attackAbility,
            itemCastingMod,
            effectiveLevel
          )
        : null;
      const meleeDamage =
        rawResolvedDamage && isMeleeOneHanded && damageMeleeBonus !== 0
          ? appendFlatBonus(rawResolvedDamage, damageMeleeBonus)
          : rawResolvedDamage;
      const resolvedDamage =
        meleeDamage && magicWeaponBonus !== 0 ? appendFlatBonus(meleeDamage, magicWeaponBonus) : meleeDamage;
      // damage: the dice are listed, the flat part is broken down (its total is the flat number in `computedDamage`)
      const damageBreakdown: StatBreakdown | undefined =
        act.damageFormula && resolvedDamage
          ? (() => {
              const parts = formulaParts(act.damageFormula, termResolver(profStat.final), evaluateSimpleMath, describeToken);
              const b = startBreakdown('Damage', parts);
              if (rawResolvedDamage && isMeleeOneHanded && damageMeleeBonus !== 0) b.add({ kind: 'add', label: 'Items & features', value: damageMeleeBonus, source: { kind: 'item', name: 'Items & features' } });
              if (magicWeaponBonus !== 0) b.add({ kind: 'add', label: 'Magic bonus', value: magicWeaponBonus, source: { kind: 'item', name: displayItemName(item), itemId: item.id } });
              return { ...b.finish(), note: resolvedDamage };
            })()
          : undefined;

      const resolvedDescription = act.description
        ? resolveFormulaVariables(
            act.description,
            abilityModifiers,
            profStat.final,
            attackAbility,
            itemCastingMod,
            effectiveLevel
          )
        : undefined;
      const versatileNote =
        isWeaponAttack && item.weapon?.versatileDamage
          ? `Versatile (two hands): ${item.weapon.versatileDamage}`
          : undefined;
      const resolvedDescriptionWithVersatile = versatileNote
        ? [resolvedDescription, versatileNote].filter(Boolean).join(' ')
        : resolvedDescription;

      const spellMeta =
        item.category === 'spell' &&
        (item.castingTime || item.range || item.components || item.duration)
          ? {
              castingTime: item.castingTime,
              range: item.range,
              components: item.components,
              duration: item.duration,
            }
          : undefined;

      const isHealingPotion =
        item.name.toLowerCase().includes('potion of') && item.name.toLowerCase().includes('healing');
      const inferredSpellEconomy: ActionEconomy =
        item.category === 'spell' && act.actionEconomy === 'action' && item.castingTime
          ? item.castingTime.toLowerCase().includes('bonus')
            ? 'bonus_action'
            : item.castingTime.toLowerCase().includes('reaction')
              ? 'reaction'
              : 'action'
          : act.actionEconomy;
      const targetEconomy: ActionEconomy =
        isHealingPotion && effectivePotionAction ? effectivePotionAction : inferredSpellEconomy;

      actionsByEconomy[targetEconomy].push({
        ...act,
        ...(attackAbility ? { attackAbility } : {}),
        ...(item.weapon && isWeaponAttack ? { weaponRanged: item.weapon.ranged, weaponProperties: [...item.weapon.properties] } : {}),
        ...(notProficient ? { notProficient: true } : {}),
        ...(act.autoHit === undefined && act.damageFormula && isAutoHitItem(item) ? { autoHit: true } : {}),
        ...(item.weapon?.versatileDamage && isWeaponAttack ? { versatileDamage: item.weapon.versatileDamage } : {}),
        actionEconomy: targetEconomy,
        ...(attackRangeOf(item) ? { attackRange: attackRangeOf(item) } : {}),
        ...(inflictsOfItem(item, act) ? { inflicts: inflictsOfItem(item, act)! } : {}),
        ...(affectsOfItem(item, act) ? { affects: affectsOfItem(item, act)! } : {}),
        parentItemId: item.id,
        parentItemName: displayItemName(item),
        ...(itemSourceText(item, raw.items, raw.itemSources) ? { sourceNote: itemSourceText(item, raw.items, raw.itemSources) } : {}),
        ...(item.freeCast ? { freeCastPoolId: item.freeCast.poolId } : {}),
        weaponMastery: effectiveWeaponMastery === 'enabled' ? item.weaponMastery : undefined,
        concentration: Boolean(item.concentration),
        ritual: Boolean(item.ritual),
        spellLevel: item.category === 'spell' ? item.spellLevel : undefined,
        spellMeta,
        computedAttackBonus: resolvedAttack,
        computedSaveDc: resolvedDc,
        computedDamage: resolvedDamage,
        ...(attackBreakdown || saveDcBreakdown || damageBreakdown
          ? { breakdowns: { ...(attackBreakdown ? { attack: attackBreakdown } : {}), ...(saveDcBreakdown ? { saveDc: saveDcBreakdown } : {}), ...(damageBreakdown ? { damage: damageBreakdown } : {}) } }
          : {}),
        resolvedDescription: resolvedDescriptionWithVersatile,
      });
    }
  }

  if (raw.wildShapeForm) {
    const beast = raw.wildShapeForm;
    const wildActions: ResolvedActivity[] = beast.attacks.map((atk) => ({
      ...atk,
      parentItemId: 'wild-shape',
      parentItemName: beast.name,
      concentration: false,
      ritual: false,
      computedAttackBonus: atk.attackBonusFormula
        ? evaluateSimpleMath(atk.attackBonusFormula.replace(/^\+/, ''))
        : null,
      computedSaveDc: atk.saveDcFormula ? evaluateSimpleMath(atk.saveDcFormula) : null,
      computedDamage: atk.damageFormula ?? null,
      resolvedDescription: atk.description,
    }));
    actionsByEconomy.action = [...wildActions, ...actionsByEconomy.action];
  }

  const baseWalkSpeed = raw.speeds?.walk ?? 30;
  if (raw.exhaustion > 0) {
    if (effectiveExhaustionRule === '2024') {
      speedParts.push({
        kind: 'add',
        label: `Exhaustion (${raw.exhaustion})`,
        value: -5 * raw.exhaustion,
        source: { kind: 'condition', name: `Exhaustion (${raw.exhaustion})` },
        modId: 'exhaustion-speed-2024',
      });
    } else if (raw.exhaustion >= 2) {
      const preExhaustionWalk =
        baseWalkSpeed + speedParts.reduce((acc, m) => acc + m.value, 0);
      speedParts.push({
        kind: 'add',
        label: `Exhaustion (${raw.exhaustion})`,
        value: -Math.ceil(preExhaustionWalk / 2),
        detail: 'speed halved',
        source: { kind: 'condition', name: `Exhaustion (${raw.exhaustion})` },
        modId: 'exhaustion-speed-2014',
      });
    }
  }

  const carry = computeCarryLoad(
    raw.items,
    raw.currency,
    resolvedAbilities.str.score.final,
    raw.details?.size,
    houseRules?.encumbrance ?? 'off'
  );
  if (carry.speedPenalty > 0) {
    speedParts.push({
      kind: 'add',
      label: carryLevelLabel(carry.level),
      value: -carry.speedPenalty,
      source: { kind: 'rule', name: 'Carrying capacity' },
      modId: 'encumbrance-speed',
    });
  }

  let finalAcStat = acStat;
  if (raw.wildShapeForm) {
    const wsAc = startBreakdown('Armor Class', { kind: 'base', label: `Wild Shape: ${raw.wildShapeForm.name}`, value: raw.wildShapeForm.ac, source: { kind: 'rule', name: 'Wild Shape' } });
    wsAc.applyOverride(raw.overrides.ac);
    const fin = wsAc.finish();
    breakdowns.ac = fin;
    finalAcStat = { ...toOverridable(fin), activeFormulaSource: `Wild Shape: ${raw.wildShapeForm.name}` };
  }
  const speedBuilder = raw.wildShapeForm
    ? startBreakdown('Speed', { kind: 'base', label: `Wild Shape: ${raw.wildShapeForm.name}`, value: raw.wildShapeForm.speed, source: { kind: 'rule', name: 'Wild Shape' } }, 'ft')
    : startBreakdown('Speed', { kind: 'base', label: 'Walking speed', value: baseWalkSpeed, source: { kind: 'species', name: raw.species || 'Species' } }, 'ft');
  if (!raw.wildShapeForm) for (const part of speedParts) speedBuilder.add(part);
  // speed never goes below 0: the floor is its own line so the parts still add up
  if (speedBuilder.total() < 0) speedBuilder.applyMin([{ kind: 'min', label: 'Speed cannot be negative', value: 0, modId: 'speed-floor' }]);
  speedBuilder.applyOverride(raw.overrides.speed);
  const speedBreakdown = speedBuilder.finish();
  breakdowns.speed = speedBreakdown;
  const rawSpeedStat = toOverridable(speedBreakdown);
  const finalSpeedStat = {
    ...rawSpeedStat,
    modifiers: rawSpeedStat.modifiers.filter((m) => m.id !== 'speed-floor'),
    final: Math.max(0, rawSpeedStat.final),
  };

  const spellLimits = computeSpellLimits(raw.classes, abilityModifiers, raw.ruleset);
  // hit point maximum: the fixed-HP parts, then whatever was rolled or typed in by hand so the total is the stored maximum
  {
    const hpCon = raw.baseAbilities.con + (raw.bonusAbilities?.con ?? 0);
    const hpParts = explainFixedMaxHp(raw.classes, hpCon, raw.items);
    const hpSum = hpParts.reduce((n, p) => n + p.value, 0);
    const hpBuilder = startBreakdown('Hit point maximum', hpParts.map((p, i) => ({ ...p, kind: i === 0 ? ('base' as const) : ('add' as const) })));
    if (hpParts.length === 0) hpBuilder.add({ kind: 'base', label: 'Stored maximum', value: raw.hp.max });
    else if (raw.hp.max !== hpSum) hpBuilder.add({ kind: 'add', label: 'Rolled or edited by hand', value: raw.hp.max - hpSum, detail: 'not from the fixed-HP rule' });
    breakdowns['hp.max'] = hpBuilder.finish();
  }
  {
    const prepared = explainPreparedLimit(raw.classes, abilityModifiers, raw.ruleset);
    if (prepared.length > 0) breakdowns['spells.prepared'] = startBreakdown('Prepared spells limit', prepared.map((p, i) => ({ ...p, kind: i === 0 ? ('base' as const) : ('add' as const) }))).finish();
    const caster = explainCasterLevel(raw.classes, raw.ruleset);
    if (caster.length > 0) {
      const b = startBreakdown('Caster level (spell slots)', caster.map((p, i) => ({ ...p, kind: i === 0 ? ('base' as const) : ('add' as const) })));
      const total = b.total();
      if (total > 20) b.add({ kind: 'add', label: 'Capped at 20', value: 20 - total });
      breakdowns['caster.level'] = b.finish();
    }
    const strFinal = Math.max(0, resolvedAbilities.str.score.final);
    const sizeMult = sizeCapacityMultiplier(raw.details?.size);
    const carryB = startBreakdown('Carrying capacity', { kind: 'base', label: 'STR × 15', value: strFinal * 15, detail: `${strFinal} × 15` }, 'lb');
    if (sizeMult !== 1) carryB.add({ kind: 'add', label: `Size (${raw.details?.size}) ×${sizeMult}`, value: strFinal * 15 * sizeMult - strFinal * 15 });
    breakdowns['carry.capacity'] = carryB.finish();
  }
  const maxPrepared = spellLimits.maxPrepared;
  const preparedCount = raw.items.filter(
    (i) =>
      i.category === 'spell' &&
      (i.spellLevel ?? 0) > 0 &&
      i.prepared !== false &&
      !i.alwaysPrepared
  ).length;

  const countedSpells = raw.items.filter((i) => i.category === 'spell' && !i.alwaysPrepared);
  const knownCount = countedSpells.filter((i) => (i.spellLevel ?? 0) > 0).length;
  const cantripCount = countedSpells.filter((i) => (i.spellLevel ?? 0) === 0).length;

  // spell save DC / spell attack: 8 + proficiency + the casting ability (shown with its class), then exhaustion and items
  const casterNames = (ability: AbilityKey | null): string =>
    ability ? raw.classes.filter((c) => castingAbilityOf(c) === ability).map((c) => c.className).join(' / ') : '';
  const spellBreakdown = (label: string, withBase: boolean, ability: AbilityKey | null, itemParts: PartInput[]): StatBreakdown => {
    const base: PartInput[] = [
      ...(withBase ? [{ kind: 'base' as const, label: 'Base', value: 8 }] : []),
      { kind: 'base' as const, label: 'Proficiency bonus', value: profStat.final },
      ...(ability ? [{ kind: 'base' as const, label: ability.toUpperCase(), value: abilityModifiers[ability], ...(casterNames(ability) ? { detail: casterNames(ability) } : {}) }] : []),
    ];
    const b = startBreakdown(label, base);
    if (exhaustion2024Penalty !== 0) b.add(exhaustionPart());
    for (const part of itemParts) b.add(part);
    return b.finish();
  };
  const spellDcBreakdown = spellBreakdown('Spell save DC', true, primaryCastingAbility, spellDcParts);
  const spellAttackBreakdown = spellBreakdown('Spell attack bonus', false, primaryCastingAbility, spellAttackParts);
  const withOverride = (b: StatBreakdown, value: number | null | undefined): StatBreakdown => {
    if (value === null || value === undefined) return b;
    const parts = [...b.parts, { kind: 'override' as const, label: 'Override', value, applied: value - b.total, source: { kind: 'manual' as const, name: 'Set by hand' } }];
    return { ...b, parts, total: value };
  };
  const dcFinal = withOverride(spellDcBreakdown, raw.overrides.spellSaveDc);
  const attackFinal = withOverride(spellAttackBreakdown, raw.overrides.spellAttackBonus);
  if (primaryCastingAbility) {
    breakdowns['spell.dc'] = dcFinal;
    breakdowns['spell.attack'] = attackFinal;
  }
  // One spell DC per casting ability (Cleric / Wizard has two); empty unless the sheet has two or more abilities.
  const dcByAbility = (): { ability: AbilityKey; classNames: string[]; dc: number; breakdown: StatBreakdown }[] => {
    const rows: { ability: AbilityKey; classNames: string[]; dc: number; breakdown: StatBreakdown }[] = [];
    for (const c of raw.classes) {
      const ability = castingAbilityOf(c);
      if (!ability) continue;
      const row = rows.find((r) => r.ability === ability);
      if (row) row.classNames.push(c.className);
      else {
        const breakdown = spellBreakdown(`Spell save DC (${ability.toUpperCase()})`, true, ability, spellDcParts);
        rows.push({ ability, classNames: [c.className], dc: breakdown.total, breakdown });
      }
    }
    return rows.length >= 2 ? rows : [];
  };
  const dcRows = dcByAbility();
  for (const row of dcRows) breakdowns[`spell.dc.${row.ability}`] = row.breakdown;

  const CONDITION_RULE_NOTES: Record<string, string> = {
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

  const conditionWarnings = raw.conditions
    .map((cond) => CONDITION_RULE_NOTES[cond] ?? `${cond}: Active condition.`)
    .slice();
  if (raw.exhaustion > 0) {
    if (effectiveExhaustionRule === '2024') {
      conditionWarnings.push(
        `Exhaustion ${raw.exhaustion}: ${-2 * raw.exhaustion} to d20 Tests & Save DCs; -${5 * raw.exhaustion} ft Speed.`
      );
    } else {
      conditionWarnings.push(
        `Exhaustion ${raw.exhaustion}: Disadvantage on ability checks${raw.exhaustion >= 2 ? '; Speed halved' : ''}${raw.exhaustion >= 3 ? '; Disadv. on attacks/saves' : ''}.`
      );
    }
  }

  if (carry.level === 'encumbered' || carry.level === 'heavy' || carry.level === 'over') {
    conditionWarnings.push(
      `${carryLevelLabel(carry.level)}: carrying ${Math.round(carry.total)} lb` +
        (carry.speedPenalty > 0 ? `; -${carry.speedPenalty} ft Speed` : '') +
        (carry.disadvantage ? '; Disadv. on ability checks, attack rolls and STR/DEX/CON saves' : '') +
        '.'
    );
  }

  const initBuilder = startBreakdown('Initiative', { kind: 'base', label: 'DEX', value: abilityModifiers.dex, detail: 'modifier' });
  for (const part of initiativeParts) initBuilder.add(part);
  if (exhaustion2024Penalty !== 0) initBuilder.add(exhaustionPart());
  initBuilder.applyOverride(raw.overrides.initiative);
  const initiativeBreakdown = initBuilder.finish();
  const initiativeStat = toOverridable(initiativeBreakdown);
  breakdowns.initiative = initiativeBreakdown;
  breakdowns.prof = pbBreakdown;
  const critBuilder = startBreakdown('Critical hit range', { kind: 'base', label: 'Natural 20', value: 20 });
  for (const part of critParts) critBuilder.add(part);
  breakdowns.crit = { ...critBuilder.finish(), note: critThreshold < 20 ? `Crits on ${critThreshold}-20` : 'Crits on 20' };

  return {
    id: raw.id,
    name: raw.name,
    ruleset: raw.ruleset,
    totalLevel,
    proficiencyBonus: profStat,
    abilities: resolvedAbilities,
    skills: resolvedSkills,
    passivePerception: 10 + resolvedSkills.perception.final,
    passiveInvestigation: 10 + resolvedSkills.investigation.final,
    passiveInsight: 10 + resolvedSkills.insight.final,
    ac: finalAcStat,
    breakdowns,
    initiative: initiativeStat,
    speed: finalSpeedStat,
    speeds: {
      walk: finalSpeedStat.final,
      fly: raw.speeds?.fly ?? 0,
      swim: raw.speeds?.swim ?? 0,
      climb: raw.speeds?.climb ?? 0,
      burrow: raw.speeds?.burrow ?? 0,
    },
    senses: {
      darkvision: raw.senses?.darkvision ?? 0,
      blindsight: raw.senses?.blindsight ?? 0,
      tremorsense: raw.senses?.tremorsense ?? 0,
      truesight: raw.senses?.truesight ?? 0,
    },
    attunementCount,
    spellcasting: {
      primaryAbility: primaryCastingAbility,
      effectiveCasterLevel: computeEffectiveCasterLevel(raw.classes, raw.ruleset),
      saveDc: toOverridable(dcFinal),
      attackBonus: toOverridable(attackFinal),
      dcByAbility: dcRows,
      preparedCount,
      maxPrepared,
      knownCount,
      maxKnown: spellLimits.maxKnown,
      cantripCount,
      maxCantrips: spellLimits.maxCantrips,
    },
    wildShapeForm: raw.wildShapeForm ?? null,
    hp: raw.hp,
    deathSaves: raw.deathSaves,
    exhaustion: raw.exhaustion,
    inspiration: Boolean(raw.inspiration),
    critThreshold,
    carry,
    conditions: raw.conditions,
    rollConditions: rollConditionsOf(raw.conditions, raw.exhaustion, effectiveExhaustionRule),
    defenses: {
      resistances: [...(raw.defenses?.resistances ?? [])],
      immunities: [...(raw.defenses?.immunities ?? [])],
      vulnerabilities: [...(raw.defenses?.vulnerabilities ?? [])],
    },
    conditionWarnings,
    resources: raw.resources,
    actionsByEconomy,
  };
}
