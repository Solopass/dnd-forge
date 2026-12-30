import { Activity, HitSave } from '../types/compendium';
import { CombatantNode } from '../types/combat';
import { AbilityKey, RollMode, WeaponMastery } from '../types/core';
import { affectsOf, saveModeFromAffects } from './creature-types';
import { splitAutoHit } from './auto-hit';
import { resolveConditionRollMode } from './conditions';
import { doubleDiceForCrit, evaluateDiceExpression } from './dice';
import { causesOf, explainRollMode, modeWithExtraCauses, rollModeNotes } from './roll-reasons';
import { monsterSaveBonus } from './monster-abilities';
import { isDodgeActive } from './combat-maneuvers';
import { evaluateSqueezing } from './environment-rules';

export interface TargetAttackOutcome {
  targetId: string;
  targetName: string;
  attackTotal: number;
  isCrit: boolean;
  isFumble: boolean;
  hit: boolean;
  rawDamage: number;
  appliedDamage: number;
  modifierNote: string;
  /** What the target's defences did, for the roll card. */
  defenseNote?: string;
  masteryNote: string;
  nextHp: number;
  tempRemaining: number;
  concentrationDc: number | null;
  /** The save the hit forced; its damage is already part of `rawDamage` and `appliedDamage`. */
  hitSave?: HitSaveOutcome;
  /** Per-type applied damage when the attack dealt mixed types (e.g. Vampire Bite piercing + necrotic). */
  damageParts?: DamagePart[];
}

/** How a target's own conditions bear on one saving throw. The roller's hand switch never counts here. */
export interface TargetSaveState {
  mode: RollMode;
  autoFail: boolean;
  /** Why, for the card ("Disadvantage: Restrained", "Automatic failure: Paralyzed"). */
  notes: string[];
}

export function targetSaveState(conditions: readonly string[], ability: AbilityKey | undefined, magicResistance = false): TargetSaveState {
  if (!ability) return { mode: 'normal', autoFail: false, notes: [] };
  const r = resolveConditionRollMode([...conditions], 'save', ability);
  if (r.autoFail) {
    const causes = r.reasons.filter((x) => x.startsWith('AUTO-FAIL: ')).map((x) => x.slice('AUTO-FAIL: '.length));
    return { mode: r.mode, autoFail: true, notes: [`Automatic failure: ${[...new Set(causes)].join(', ')}`] };
  }
  const extraItems: Array<{ kind: 'advantage' | 'disadvantage'; cause: string }> = [];
  if (magicResistance) extraItems.push({ kind: 'advantage', cause: 'Magic Resistance' });
  if (ability === 'dex' && evaluateSqueezing({ conditions: [...conditions] }).dexSaveDisadvantage) {
    extraItems.push({ kind: 'disadvantage', cause: 'Squeezing' });
  }
  if (extraItems.length === 0) return { mode: r.mode, autoFail: false, notes: explainRollMode(r.sources, r.mode) };
  const extra = causesOf(extraItems);
  const own = causesOf(r.sources);
  const mode = modeWithExtraCauses(own, r.mode, extra);
  return {
    mode,
    autoFail: false,
    notes: rollModeNotes(
      {
        advantage: [...own.advantage, ...extra.advantage],
        disadvantage: [...own.disadvantage, ...extra.disadvantage],
      },
      mode
    ),
  };
}

/** The Magic Resistance trait: advantage on saves against spells. */
export function hasMagicResistance(target: CombatantNode): boolean {
  return (target.monsterMeta?.traits ?? []).some((t) => /^magic resistance\b/i.test(t));
}

export interface HitSaveOutcome {
  ability: AbilityKey;
  dc: number;
  /** The save total; 0 when the save failed automatically (no die was rolled). */
  roll: number;
  /** Set when a condition made the save fail without a roll. */
  autoFail?: boolean;
  /** Why the save was not a plain one. */
  notes?: string[];
  passed: boolean;
  damageType: string;
  appliedDamage: number;
  /** What the target's defences did to this damage. */
  defenseNote: string;
}

export interface TargetSaveOutcome {
  targetId: string;
  targetName: string;
  saveRoll: number;
  saveDc: number;
  passed: boolean;
  rawDamage: number;
  appliedDamage: number;
  modifierNote: string;
  nextHp: number;
  tempRemaining: number;
  concentrationDc: number | null;
  /** Set when a condition made the save fail without a roll (`saveRoll` is then 0). */
  autoFail?: boolean;
  /** Set when the save was rolled with advantage or disadvantage. */
  saveMode?: RollMode;
  /** Why the save was not a plain one. */
  saveNotes?: string[];
  /** Per-type applied damage when the save dealt mixed types. */
  damageParts?: DamagePart[];
}

/** Damage defences: a monster's stat block, or a character's own sheet. */
export interface Defenses {
  resistances?: string[];
  immunities?: string[];
  vulnerabilities?: string[];
}

/** "piercing + fire" -> ['piercing', 'fire']. */
export function damageTypesOf(damageType: string | undefined): string[] {
  return (damageType ?? '')
    .toLowerCase()
    .split(/\s*(?:\+|,|\band\b)\s*/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/**
 * One dice group per damage type, when the formula is plainly written that way: `2d10+10+4d6` for "piercing + fire" is
 * `2d10+10` piercing and `4d6` fire (flat bonuses belong to the first part). A formula that starts with a flat number
 * and has one dice group after it is that number and that group (`1+2d4`). When every group has its own flat bonus
 * (`2d10+6+2d10+6`), each keeps it. Anything else: undefined, never a guess.
 */
export function splitDamageFormula(formula: string, types: readonly string[]): string[] | undefined {
  if (types.length < 2) return undefined;
  const compact = formula.replace(/\s+/g, '');
  const flatFirst = /^(\d+)\+(\d*d\d+(?:\+\d+)*)$/i.exec(compact);
  if (flatFirst) return types.length === 2 ? [flatFirst[1]!, flatFirst[2]!] : undefined;
  if (/^\d*d\d+\+\d+(?:\+\d*d\d+\+\d+)+$/i.test(compact)) {
    const groups = compact.match(/\d*d\d+\+\d+/gi)!;
    return groups.length === types.length ? [...groups] : undefined;
  }
  const m = /^(\d*d\d+(?:\+\d+)*)((?:\+\d*d\d+)*)$/i.exec(compact);
  if (!m) return undefined;
  const parts = [m[1]!, ...m[2]!.split('+').filter(Boolean)];
  return parts.length === types.length ? parts : undefined;
}

export interface DamagePart {
  amount: number;
  type: string;
}

/** Rolls the damage, part by part when the split between its types is known (the dice and the total are the same). */
function rollDamageParts(
  formula: string,
  damageType: string | undefined,
  roll: (expr: string) => number,
  asCrit: (expr: string) => string = (expr) => expr
): { total: number; parts?: DamagePart[] } {
  const types = damageTypesOf(damageType);
  const split = splitDamageFormula(formula, types);
  if (!split) return { total: Math.max(0, roll(asCrit(formula))) };
  const parts = split.map((expr, i) => ({ amount: Math.max(0, roll(asCrit(expr))), type: types[i]! }));
  return { total: parts.reduce((sum, p) => sum + p.amount, 0), parts };
}

/** Half damage on a passed save, keeping the parts adding up to half the total. */
function halveParts(parts: DamagePart[], half: number): DamagePart[] {
  const halved = parts.map((p) => ({ ...p, amount: Math.floor(p.amount / 2) }));
  if (halved[0]) halved[0].amount += half - halved.reduce((sum, p) => sum + p.amount, 0);
  return halved;
}

const listsType = (list: string[] | undefined, type: string) =>
  type.length > 0 &&
  (list ?? []).some((item) => {
    const norm = item.trim().toLowerCase();
    return norm.length > 0 && (type.includes(norm) || norm.includes(type));
  });

export function adjustDamageForTargetDefenses(
  rawDamage: number,
  damageType: string | undefined,
  target: CombatantNode,
  defenses: Defenses | undefined = target.monsterMeta,
  parts?: DamagePart[],
  submerged = false
): { appliedDamage: number; note: string; parts?: DamagePart[] } {
  const baseResistances = defenses?.resistances ?? [];
  const effectiveResistances =
    submerged && !listsType(baseResistances, 'fire') ? [...baseResistances, 'fire'] : baseResistances;
  const effectiveDefenses: Defenses | undefined =
    submerged && effectiveResistances !== baseResistances
      ? { ...defenses, resistances: effectiveResistances }
      : defenses;
  const types = damageTypesOf(damageType);
  if (types.length > 1) {
    if (parts) {
      const each = parts.map((p) => ({
        type: p.type,
        ...adjustDamageForTargetDefenses(p.amount, p.type, target, effectiveDefenses, undefined, submerged),
      }));
      return {
        appliedDamage: each.reduce((sum, a) => sum + a.appliedDamage, 0),
        note: each.map((a) => a.note).filter(Boolean).join(' • '),
        parts: each.map((a) => ({ amount: a.appliedDamage, type: a.type })),
      };
    }
    // the split is unknown: a defence counts only when it covers every type in the mix
    const immune = (t: string) => listsType(effectiveDefenses?.immunities, t);
    const resists = (t: string) => listsType(effectiveDefenses?.resistances, t);
    const weak = (t: string) => listsType(effectiveDefenses?.vulnerabilities, t);
    if (types.every(immune)) return { appliedDamage: 0, note: `Immune (${damageType})` };
    if (types.every((t) => immune(t) || resists(t))) return { appliedDamage: Math.floor(rawDamage / 2), note: `Resistant (${damageType}) ½` };
    if (types.every(weak)) return { appliedDamage: rawDamage * 2, note: `Vulnerable (${damageType}) ×2` };
    const partly = types.flatMap((t) => (immune(t) ? [`immune to ${t}`] : resists(t) ? [`resists ${t}`] : weak(t) ? [`weak to ${t}`] : []));
    return { appliedDamage: rawDamage, note: partly.length > 0 ? `Full damage, split unknown (${partly.join(', ')})` : '' };
  }
  const cleanType = (damageType ?? '').toLowerCase().trim();
  const immunities = effectiveDefenses?.immunities ?? [];
  const resistances = effectiveResistances;
  const vulnerabilities = effectiveDefenses?.vulnerabilities ?? [];

  const matches = (list: string[]) =>
    cleanType.length > 0 &&
    list.some((item) => {
      const norm = item.trim().toLowerCase();
      return norm.length > 0 && (cleanType.includes(norm) || norm.includes(cleanType));
    });

  if (matches(immunities)) {
    return { appliedDamage: 0, note: `Immune (${damageType})` };
  }
  const hasResistance = matches(resistances);
  const hasVulnerability = matches(vulnerabilities);
  if (hasResistance && hasVulnerability) {
    const appliedDamage = Math.floor(rawDamage / 2) * 2;
    return { appliedDamage, note: `Resistant ½ + Vulnerable ×2 (${damageType})` };
  }
  if (hasResistance) {
    return { appliedDamage: Math.floor(rawDamage / 2), note: `Resistant (${damageType}) ½` };
  }
  if (hasVulnerability) {
    return { appliedDamage: rawDamage * 2, note: `Vulnerable (${damageType}) ×2` };
  }
  return { appliedDamage: rawDamage, note: '' };
}

function applyDamageToHp(hp: CombatantNode['hp'], damage: number): { nextHp: number; tempRemaining: number } {
  const safeDamage = Number.isFinite(damage) ? Math.max(0, damage) : 0;
  const safeTemp = Number.isFinite(hp.temp) ? Math.max(0, hp.temp) : 0;
  const safeCurrent = Number.isFinite(hp.current) ? Math.max(0, hp.current) : 0;
  const absorbed = Math.min(safeTemp, safeDamage);
  const tempRemaining = Math.max(0, safeTemp - absorbed);
  const rem = Math.max(0, safeDamage - absorbed);
  return { nextHp: Math.max(0, safeCurrent - rem), tempRemaining };
}

const MASTERY_HIT_NOTES: Record<WeaponMastery, string> = {
  Cleave: 'Cleave: Free attack on adjacent enemy',
  Graze: 'Graze',
  Nick: 'Nick: Extra Light attack in Attack action',
  Push: 'Push: Target pushed up to 10 ft',
  Sap: 'Sap: Target has Disadvantage on next attack',
  Slow: 'Slow: Target Speed reduced by 10 ft',
  Topple: 'Topple: CON Save or Prone',
  Vex: 'Vex: Advantage on your next attack vs target',
};

export function resolveTargetAttack(
  activity: Activity,
  target: CombatantNode,
  rollMode: RollMode = 'normal',
  customAttackBonus?: number,
  diceRoller: (expr: string, mode: RollMode, critThreshold?: number) => { total: number; isCrit: boolean; isFumble: boolean } = evaluateDiceExpression,
  weaponMastery?: WeaponMastery,
  attackerAbilityMod = 3,
  critRule: 'standard' | 'crunchy' = 'standard',
  extraAttackBonusExpr = '',
  critThreshold = 20,
  /** A character's own defences (from their sheet); left out, the token's stat block counts. */
  defenses?: Defenses,
  /** A character's own bonus to the save a hit forces (from their sheet); undefined keeps the token's numbers. */
  hitSaveBonus?: number,
  /** The target's conditions for the save a hit forces; a character's sheet may know more than the token. */
  targetConditions: readonly string[] = target.conditions,
  /** The condition that makes any hit a critical one (Paralyzed, Unconscious, from within 5 feet). */
  critCause?: string,
  /** True when the target is submerged in water (grants fire resistance). */
  submerged = false
): TargetAttackOutcome {
  const computedAtk =
    'computedAttackBonus' in activity && typeof activity.computedAttackBonus === 'number'
      ? activity.computedAttackBonus
      : undefined;
  const atkFormulaTrimmed = activity.attackBonusFormula?.trim() ?? '';
  const parsedAtk = /^[+-]?\d+$/.test(atkFormulaTrimmed)
    ? Number.parseInt(atkFormulaTrimmed, 10)
    : undefined;
  const bonus = customAttackBonus ?? computedAtk ?? parsedAtk ?? 0;
  const signStr = bonus >= 0 ? `+${bonus}` : `${bonus}`;
  const d20 = diceRoller(`1d20${signStr}${extraAttackBonusExpr}`, rollMode, critThreshold);
  const hit = !d20.isFumble && (d20.isCrit || d20.total >= target.ac);
  const atkRes = { ...d20, isCrit: d20.isCrit || (hit && critCause !== undefined) };

  let rawDamage = 0;
  let appliedDamage = 0;
  let modifierNote = '';
  let masteryNote = '';

  let defenseNote = '';

  let damageParts: DamagePart[] | undefined;
  if (hit && activity.damageFormula) {
    const rolled = rollDamageParts(
      activity.damageFormula,
      activity.damageType,
      (expr) => diceRoller(expr, 'normal').total,
      (expr) => (atkRes.isCrit ? doubleDiceForCrit(expr, critRule) : expr)
    );
    rawDamage = rolled.total;
    const adjusted = adjustDamageForTargetDefenses(rawDamage, activity.damageType, target, defenses, rolled.parts, submerged);
    appliedDamage = adjusted.appliedDamage;
    damageParts = adjusted.parts;
    modifierNote = adjusted.note;
    defenseNote = adjusted.note;
    if (weaponMastery && weaponMastery !== 'Graze') {
      masteryNote = MASTERY_HIT_NOTES[weaponMastery];
    }
  } else if (!hit && weaponMastery === 'Graze') {
    rawDamage = Math.max(0, attackerAbilityMod);
    const adjusted = adjustDamageForTargetDefenses(rawDamage, activity.damageType, target, defenses, undefined, submerged);
    appliedDamage = adjusted.appliedDamage;
    modifierNote = adjusted.note;
    defenseNote = adjusted.note;
    masteryNote = `Graze: Dealt ${appliedDamage} miss dmg`;
  }

  // The save a hit forces is part of the same hit: one HP change and one concentration check for both.
  let hitSave: HitSaveOutcome | undefined;
  if (hit && activity.hitSave) {
    const forced = resolveHitSave(activity.hitSave, target, diceRoller, defenses, hitSaveBonus, targetConditions, submerged);
    hitSave = forced.outcome;
    if (forced.outcome.appliedDamage > 0) {
      const baseParts =
        damageParts ??
        (appliedDamage > 0 && activity.damageType && damageTypesOf(activity.damageType).length === 1
          ? [{ amount: appliedDamage, type: activity.damageType.trim().toLowerCase() }]
          : undefined);
      if (baseParts) {
        damageParts = [...baseParts, { amount: forced.outcome.appliedDamage, type: forced.outcome.damageType.trim().toLowerCase() }];
      }
    }
    rawDamage += forced.rawDamage;
    appliedDamage += forced.outcome.appliedDamage;
  }

  const hpRes =
    appliedDamage > 0
      ? applyDamageToHp(target.hp, appliedDamage)
      : { nextHp: target.hp.current, tempRemaining: target.hp.temp };
  const concentrationDc =
    appliedDamage > 0 ? Math.min(30, Math.max(10, Math.floor(appliedDamage / 2))) : null;

  return {
    ...(hitSave ? { hitSave } : {}),
    ...(damageParts ? { damageParts } : {}),
    targetId: target.id,
    targetName: target.name,
    attackTotal: atkRes.total,
    isCrit: atkRes.isCrit,
    isFumble: atkRes.isFumble,
    hit,
    rawDamage,
    appliedDamage,
    modifierNote,
    ...(defenseNote ? { defenseNote } : {}),
    masteryNote,
    nextHp: hpRes.nextHp,
    tempRemaining: hpRes.tempRemaining,
    concentrationDc,
  };
}

/** One target's save against a hit's extra damage. The critical hit is not passed in: it never doubles this. */
function resolveHitSave(
  save: HitSave,
  target: CombatantNode,
  diceRoller: (expr: string, mode: RollMode) => { total: number },
  defenses: Defenses | undefined,
  ownBonus: number | undefined,
  conditions: readonly string[],
  submerged = false
): { rawDamage: number; outcome: HitSaveOutcome } {
  const bonus = ownBonus ?? resolveTargetSaveModifier(target, save.ability);
  const state = targetSaveState(conditions, save.ability);
  const dodgeAdv = !state.autoFail && save.ability === 'dex' && isDodgeActive(target, conditions) ? ['Advantage: Dodging'] : [];
  const stateHadAdv = state.mode === 'advantage' || state.notes.some((n) => n.startsWith('Advantage:'));
  const stateHadDis = state.mode === 'disadvantage' || state.notes.some((n) => n.startsWith('Disadvantage:'));
  const notes = [...state.notes, ...dodgeAdv];
  const hasAdv = stateHadAdv || dodgeAdv.length > 0;
  const hasDis = stateHadDis;
  const mode: RollMode = hasAdv && hasDis ? 'normal' : hasAdv ? 'advantage' : hasDis ? 'disadvantage' : 'normal';
  const roll = state.autoFail ? 0 : diceRoller(`1d20${bonus >= 0 ? '+' : ''}${bonus}`, mode).total;
  const passed = !state.autoFail && roll >= save.dc;
  const rolled = Math.max(0, diceRoller(save.damageFormula, 'normal').total);
  const rawDamage = !passed ? rolled : save.onSuccess === 'half' ? Math.floor(rolled / 2) : 0;
  const adjusted = adjustDamageForTargetDefenses(rawDamage, save.damageType, target, defenses, undefined, submerged);
  return {
    rawDamage,
    outcome: {
      ability: save.ability,
      dc: save.dc,
      roll,
      passed,
      ...(state.autoFail ? { autoFail: true } : {}),
      ...(notes.length > 0 ? { notes } : {}),
      damageType: save.damageType,
      appliedDamage: adjusted.appliedDamage,
      defenseNote: rawDamage > 0 ? adjusted.note : '',
    },
  };
}

export interface TargetAutoOutcome {
  targetId: string;
  targetName: string;
  darts: number;
  rawDamage: number;
  appliedDamage: number;
  modifierNote: string;
  nextHp: number;
  tempRemaining: number;
  concentrationDc: number | null;
}

/** Automatic hits: the casting is divided over the targets (see `splitAutoHit`), then each one's defences apply. */
export function resolveTargetAuto(
  activity: Activity,
  targets: CombatantNode[],
  diceRoller: (expr: string, mode: RollMode) => { total: number } = evaluateDiceExpression,
  defensesOf?: (target: CombatantNode) => Defenses | undefined,
  submergedOf?: (target: CombatantNode) => boolean
): TargetAutoOutcome[] {
  const shares = splitAutoHit(activity.damageFormula ?? '', targets.length, (expr) => diceRoller(expr, 'normal').total);
  return targets.map((target, i) => {
    const share = shares[i]!;
    const adjusted = adjustDamageForTargetDefenses(
      share.damage,
      activity.damageType,
      target,
      defensesOf?.(target),
      undefined,
      submergedOf?.(target) ?? false
    );
    const hpRes =
      adjusted.appliedDamage > 0
        ? applyDamageToHp(target.hp, adjusted.appliedDamage)
        : { nextHp: target.hp.current, tempRemaining: target.hp.temp };
    return {
      targetId: target.id,
      targetName: target.name,
      darts: share.darts,
      rawDamage: share.damage,
      appliedDamage: adjusted.appliedDamage,
      modifierNote: share.damage > 0 ? adjusted.note : '',
      nextHp: hpRes.nextHp,
      tempRemaining: hpRes.tempRemaining,
      concentrationDc: adjusted.appliedDamage > 0 ? Math.min(30, Math.max(10, Math.floor(adjusted.appliedDamage / 2))) : null,
    };
  });
}

export function resolveTargetSaveModifier(
  target: CombatantNode,
  saveAbility?: AbilityKey
): number {
  return saveAbility ? monsterSaveBonus(target.monsterMeta, saveAbility, target.dexModifier) : target.dexModifier ?? 0;
}

export function resolveTargetSaves(
  activity: Activity,
  targets: CombatantNode[],
  explicitDc?: number,
  diceRoller: (expr: string, mode: RollMode) => { total: number } = evaluateDiceExpression,
  /** A character's own save bonus (from their sheet); undefined keeps the token's numbers. */
  saveBonusOf?: (target: CombatantNode) => number | undefined,
  defensesOf?: (target: CombatantNode) => Defenses | undefined,
  conditionsOf: (target: CombatantNode) => readonly string[] = (target) => target.conditions,
  submergedOf?: (target: CombatantNode) => boolean
): TargetSaveOutcome[] {
  const computedDc =
    'computedSaveDc' in activity && typeof activity.computedSaveDc === 'number'
      ? activity.computedSaveDc
      : undefined;
  const dcFormulaTrimmed = activity.saveDcFormula?.trim() ?? '';
  const parsedDc = /^[+-]?\d+$/.test(dcFormulaTrimmed)
    ? Number.parseInt(dcFormulaTrimmed, 10)
    : undefined;
  const saveDc = explicitDc ?? computedDc ?? parsedDc ?? 13;
  const base = activity.damageFormula
    ? rollDamageParts(activity.damageFormula, activity.damageType, (expr) => diceRoller(expr, 'normal').total)
    : { total: 0 };
  const baseDmg = base.total;

  return targets.map((target) => {
    const ownBonus = activity.saveAbility ? saveBonusOf?.(target) : undefined;
    const saveMod = ownBonus ?? resolveTargetSaveModifier(target, activity.saveAbility);
    const modStr = saveMod >= 0 ? `+${saveMod}` : `${saveMod}`;
    const state = targetSaveState(conditionsOf(target), activity.saveAbility, activity.spellLevel !== undefined && hasMagicResistance(target));
    const typeMode = saveModeFromAffects(affectsOf(activity), target);
    const dodgeAdv = !state.autoFail && activity.saveAbility === 'dex' && isDodgeActive(target, conditionsOf(target)) ? ['Advantage: Dodging'] : [];
    const advReasons = [...typeMode.adv, ...dodgeAdv];
    let mode: RollMode = state.mode;
    const notes = [...state.notes];
    if (advReasons.length > 0 || typeMode.dis.length > 0) {
      notes.push(...advReasons, ...typeMode.dis);
      const stateHadAdv = state.mode === 'advantage' || state.notes.some((n) => n.startsWith('Advantage:'));
      const stateHadDis = state.mode === 'disadvantage' || state.notes.some((n) => n.startsWith('Disadvantage:'));
      const hasAdv = stateHadAdv || advReasons.length > 0;
      const hasDis = stateHadDis || typeMode.dis.length > 0;
      mode = hasAdv && hasDis ? 'normal' : hasAdv ? 'advantage' : hasDis ? 'disadvantage' : 'normal';
    }
    const saveRoll = state.autoFail ? 0 : diceRoller(`1d20${modStr}`, mode).total;
    const passed = !state.autoFail && saveRoll >= saveDc;
    const noDamageOnSave =
      activity.spellLevel === 0 ||
      /\bno damage\b|\btakes? no damage\b/i.test(activity.description ?? '');
    const rawDamage = passed ? (noDamageOnSave ? 0 : Math.floor(baseDmg / 2)) : baseDmg;
    const parts = base.parts && (rawDamage === baseDmg ? base.parts : rawDamage === 0 ? undefined : halveParts(base.parts, rawDamage));
    const adjusted = adjustDamageForTargetDefenses(
      rawDamage,
      activity.damageType,
      target,
      defensesOf?.(target),
      parts,
      submergedOf?.(target) ?? false
    );
    const hpRes =
      adjusted.appliedDamage > 0
        ? applyDamageToHp(target.hp, adjusted.appliedDamage)
        : { nextHp: target.hp.current, tempRemaining: target.hp.temp };
    const concentrationDc =
      adjusted.appliedDamage > 0 ? Math.min(30, Math.max(10, Math.floor(adjusted.appliedDamage / 2))) : null;

    return {
      targetId: target.id,
      targetName: target.name,
      saveRoll,
      saveDc,
      passed,
      rawDamage,
      appliedDamage: adjusted.appliedDamage,
      modifierNote: adjusted.note,
      nextHp: hpRes.nextHp,
      tempRemaining: hpRes.tempRemaining,
      concentrationDc,
      ...(state.autoFail ? { autoFail: true } : {}),
      ...(mode !== 'normal' ? { saveMode: mode } : {}),
      ...(notes.length > 0 ? { saveNotes: notes } : {}),
      ...(adjusted.parts ? { damageParts: adjusted.parts } : {}),
    };
  });
}
