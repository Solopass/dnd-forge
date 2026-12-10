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
import { computeSpellLimits } from './spell-limits';
import { carryLevelLabel, computeCarryLoad } from './encumbrance';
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
export function computeEffectiveCasterLevel(classes: ClassLevel[], ruleset: Ruleset = '2014'): number {
  const halfUp = ruleset === '2024';
  const nonPactClasses = classes.filter((c) => c.casterProgression !== 'pact' && c.casterProgression !== 'none');
  if (nonPactClasses.length === 1) {
    const single = nonPactClasses[0]!;
    if (single.casterProgression === 'full') return single.level;
    if (single.casterProgression === 'half_up') return Math.ceil(single.level / 2);
    if (single.casterProgression === 'half') return single.level >= 2 || halfUp ? Math.ceil(single.level / 2) : 0;
    if (single.casterProgression === 'third') return single.level >= 3 ? Math.ceil(single.level / 3) : 0;
  }

  let total = 0;
  for (const cls of nonPactClasses) {
    if (cls.casterProgression === 'full') total += cls.level;
    else if (cls.casterProgression === 'half_up') total += Math.ceil(cls.level / 2);
    else if (cls.casterProgression === 'half') total += halfUp ? Math.ceil(cls.level / 2) : Math.floor(cls.level / 2);
    else if (cls.casterProgression === 'third') total += Math.floor(cls.level / 3);
  }
  return Math.min(20, total);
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
  const nextHp =
    restType === 'long_rest'
      ? { ...raw.hp, current: raw.hp.max }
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
  const profStat = buildOverridable(
    computeProficiencyBonus(totalLevel),
    [],
    raw.overrides.proficiencyBonus
  );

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
    if (item.acFormula.requiresUnarmored && wearingArmor) continue;
    // Monk Unarmored Defense: older sheets carry the feature without the flag, so the id counts too.
    if ((item.acFormula.requiresNoShield || item.id === 'feat-unarmored-monk') && wearingShield) continue;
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
  const saveAllModifiers: StatModifier[] = [];
  const speedModifiers: StatModifier[] = [];
  const initiativeModifiers: StatModifier[] = [];
  let attackAllBonus = 0;
  let attackRangedBonus = 0;
  let damageMeleeBonus = 0;
  let spellAttackItemBonus = 0;
  let spellDcItemBonus = 0;
  let checkAllBonus = 0;
  let critThreshold = 20;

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
    critThreshold = Math.min(critThreshold, hasSuperiorCrit ? 18 : 19);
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
      initiativeModifiers.push({
        id: 'gloom-stalker-dread-ambusher',
        source: 'Dread Ambusher (WIS)',
        value: wisInitBonus,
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
      if (mod.condition === 'wearing_armor' && !wearingArmor) continue;
      if (mod.condition === 'unarmored_no_shield' && (wearingArmor || wearingShield)) continue;
      // a `formula` (for example @prof) replaces the number: Alert adds your proficiency bonus to initiative
      const amount = mod.formula
        ? evaluateSimpleMath(resolveFormulaVariables(mod.formula, abilityModifiers, profStat.final, undefined, 0, totalLevel))
        : mod.value;

      if (mod.target === 'ac.bonus') {
        acFlatParts.push({ kind: 'add', label: item.name, value: amount, source: { kind: 'item', name: item.name, itemId: item.id }, modId: `mod-${item.id}-ac` });
      } else if (mod.target === 'save.all') {
        saveAllModifiers.push({ id: `mod-${item.id}-save`, source: item.name, value: amount });
      } else if (mod.target === 'speed.walk') {
        speedModifiers.push({ id: `mod-${item.id}-speed`, source: item.name, value: amount });
      } else if (mod.target === 'initiative') {
        initiativeModifiers.push({ id: `mod-${item.id}-init`, source: item.name, value: amount });
      } else if (mod.target === 'attack.all') {
        attackAllBonus += amount;
      } else if (mod.target === 'attack.ranged') {
        attackRangedBonus += amount;
      } else if (mod.target === 'damage.melee') {
        damageMeleeBonus += amount;
      } else if (mod.target === 'spell.attack') {
        spellAttackItemBonus += amount;
      } else if (mod.target === 'spell.dc') {
        spellDcItemBonus += amount;
      } else if (mod.target === 'check.all') {
        checkAllBonus += amount;
      } else if (mod.target === 'crit.threshold') {
        critThreshold = Math.min(critThreshold, mod.value);
      }
    }
  }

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

  for (const key of ALL_ABILITIES) {
    const isProf = raw.saveProficiencies.includes(key);
    const saveMods: StatModifier[] = [...saveAllModifiers];
    if (isProf) {
      saveMods.push({
        id: `save-prof-${key}`,
        source: 'Proficiency',
        value: profStat.final,
      });
    }
    if (exhaustion2024Penalty !== 0) {
      saveMods.push({
        id: 'exhaustion-2024',
        source: `Exhaustion (${raw.exhaustion})`,
        value: exhaustion2024Penalty,
      });
    }
    resolvedAbilities[key].save = buildOverridable(
      abilityModifiers[key],
      saveMods,
      raw.overrides.saves?.[key]
    );
  }

  const resolvedSkills = {} as Record<SkillKey, OverridableStat<number>>;
  (Object.keys(SKILL_ABILITY_MAP) as SkillKey[]).forEach((skillKey) => {
    const abilityKey = SKILL_ABILITY_MAP[skillKey];
    const profMultiplier = raw.skillProficiencies[skillKey] ?? 0;
    const skillMods: StatModifier[] = [];
    if (profMultiplier > 0) {
      skillMods.push({
        id: `skill-prof-${skillKey}`,
        source: profMultiplier === 2 ? 'Expertise' : profMultiplier === 0.5 ? 'Half-Proficiency' : 'Proficiency',
        value: Math.floor(profStat.final * profMultiplier),
      });
    }
    if (checkAllBonus !== 0) {
      skillMods.push({ id: 'check-all-items', source: 'Items & Features', value: checkAllBonus });
    }
    if (exhaustion2024Penalty !== 0) {
      skillMods.push({
        id: 'exhaustion-2024',
        source: `Exhaustion (${raw.exhaustion})`,
        value: exhaustion2024Penalty,
      });
    }
    resolvedSkills[skillKey] = buildOverridable(
      abilityModifiers[abilityKey],
      skillMods,
      raw.overrides.skills?.[skillKey]
    );
  });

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
        ...(item.weapon?.versatileDamage && isWeaponAttack ? { versatileDamage: item.weapon.versatileDamage } : {}),
        actionEconomy: targetEconomy,
        parentItemId: item.id,
        parentItemName: displayItemName(item),
        ...(item.freeCast ? { freeCastPoolId: item.freeCast.poolId } : {}),
        weaponMastery: effectiveWeaponMastery === 'enabled' ? item.weaponMastery : undefined,
        concentration: Boolean(item.concentration),
        ritual: Boolean(item.ritual),
        spellLevel: item.category === 'spell' ? item.spellLevel : undefined,
        spellMeta,
        computedAttackBonus: resolvedAttack,
        computedSaveDc: resolvedDc,
        computedDamage: resolvedDamage,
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
      speedModifiers.push({
        id: 'exhaustion-speed-2024',
        source: `Exhaustion (${raw.exhaustion})`,
        value: -5 * raw.exhaustion,
      });
    } else if (raw.exhaustion >= 2) {
      const preExhaustionWalk =
        baseWalkSpeed + speedModifiers.reduce((acc, m) => acc + m.value, 0);
      speedModifiers.push({
        id: 'exhaustion-speed-2014',
        source: `Exhaustion (${raw.exhaustion})`,
        value: -Math.ceil(preExhaustionWalk / 2),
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
    speedModifiers.push({
      id: 'encumbrance-speed',
      source: carryLevelLabel(carry.level),
      value: -carry.speedPenalty,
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
  const rawSpeedStat = raw.wildShapeForm
    ? buildOverridable(raw.wildShapeForm.speed, [], raw.overrides.speed)
    : buildOverridable(baseWalkSpeed, speedModifiers, raw.overrides.speed);
  const finalSpeedStat = {
    ...rawSpeedStat,
    final: Math.max(0, rawSpeedStat.final),
  };

  const spellLimits = computeSpellLimits(raw.classes, abilityModifiers, raw.ruleset);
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

  const spellExhaustionMods: StatModifier[] =
    exhaustion2024Penalty !== 0
      ? [{ id: 'exhaustion-2024', source: `Exhaustion (${raw.exhaustion})`, value: exhaustion2024Penalty }]
      : [];
  const spellDcMods: StatModifier[] = [...spellExhaustionMods];
  if (spellDcItemBonus !== 0) {
    spellDcMods.push({ id: 'spell-dc-item', source: 'Items & Features', value: spellDcItemBonus });
  }
  // One spell DC per casting ability (Cleric / Wizard has two); empty unless the sheet has two or more abilities.
  const dcByAbility = (): { ability: AbilityKey; classNames: string[]; dc: number }[] => {
    const rows: { ability: AbilityKey; classNames: string[]; dc: number }[] = [];
    const modsTotal = spellDcMods.reduce((sum, m) => sum + m.value, 0);
    for (const c of raw.classes) {
      const ability = castingAbilityOf(c);
      if (!ability) continue;
      const row = rows.find((r) => r.ability === ability);
      if (row) row.classNames.push(c.className);
      else rows.push({ ability, classNames: [c.className], dc: 8 + profStat.final + abilityModifiers[ability] + modsTotal });
    }
    return rows.length >= 2 ? rows : [];
  };
  const spellAttackMods: StatModifier[] = [...spellExhaustionMods];
  if (spellAttackItemBonus !== 0) {
    spellAttackMods.push({ id: 'spell-attack-item', source: 'Items & Features', value: spellAttackItemBonus });
  }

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
    initiative: buildOverridable(abilityModifiers.dex, initiativeModifiers, raw.overrides.initiative),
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
      saveDc: buildOverridable(
        8 + profStat.final + castingMod,
        spellDcMods,
        raw.overrides.spellSaveDc
      ),
      attackBonus: buildOverridable(
        profStat.final + castingMod,
        spellAttackMods,
        raw.overrides.spellAttackBonus
      ),
      dcByAbility: dcByAbility(),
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
