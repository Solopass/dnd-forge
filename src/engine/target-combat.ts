import { Activity } from '../types/compendium';
import { CombatantNode } from '../types/combat';
import { AbilityKey, RollMode, WeaponMastery } from '../types/core';
import { splitAutoHit } from './auto-hit';
import { doubleDiceForCrit, evaluateDiceExpression } from './dice';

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
  masteryNote: string;
  nextHp: number;
  tempRemaining: number;
  concentrationDc: number | null;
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
}

/** Damage defences: a monster's stat block, or a character's own sheet. */
export interface Defenses {
  resistances?: string[];
  immunities?: string[];
  vulnerabilities?: string[];
}

export function adjustDamageForTargetDefenses(
  rawDamage: number,
  damageType: string | undefined,
  target: CombatantNode,
  defenses: Defenses | undefined = target.monsterMeta
): { appliedDamage: number; note: string } {
  const cleanType = (damageType ?? '').toLowerCase().trim();
  const immunities = defenses?.immunities ?? [];
  const resistances = defenses?.resistances ?? [];
  const vulnerabilities = defenses?.vulnerabilities ?? [];

  const matches = (list: string[]) =>
    cleanType.length > 0 &&
    list.some((item) => {
      const norm = item.trim().toLowerCase();
      return norm.length > 0 && (cleanType.includes(norm) || norm.includes(cleanType));
    });

  if (matches(immunities)) {
    return { appliedDamage: 0, note: `Immune (${damageType})` };
  }
  if (matches(resistances)) {
    return { appliedDamage: Math.floor(rawDamage / 2), note: `Resistant (${damageType}) ½` };
  }
  if (matches(vulnerabilities)) {
    return { appliedDamage: rawDamage * 2, note: `Vulnerable (${damageType}) ×2` };
  }
  return { appliedDamage: rawDamage, note: '' };
}

function applyDamageToHp(hp: CombatantNode['hp'], damage: number): { nextHp: number; tempRemaining: number } {
  const absorbed = Math.min(hp.temp, damage);
  const tempRemaining = Math.max(0, hp.temp - absorbed);
  const rem = Math.max(0, damage - absorbed);
  return { nextHp: Math.max(0, hp.current - rem), tempRemaining };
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
  defenses?: Defenses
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
  const atkRes = diceRoller(`1d20${signStr}${extraAttackBonusExpr}`, rollMode, critThreshold);
  const hit = !atkRes.isFumble && (atkRes.isCrit || atkRes.total >= target.ac);

  let rawDamage = 0;
  let appliedDamage = 0;
  let modifierNote = '';
  let masteryNote = '';

  if (hit && activity.damageFormula) {
    const dmgExpr = atkRes.isCrit
      ? doubleDiceForCrit(activity.damageFormula, critRule)
      : activity.damageFormula;
    rawDamage = Math.max(0, diceRoller(dmgExpr, 'normal').total);
    const adjusted = adjustDamageForTargetDefenses(rawDamage, activity.damageType, target, defenses);
    appliedDamage = adjusted.appliedDamage;
    modifierNote = adjusted.note;
    if (weaponMastery && weaponMastery !== 'Graze') {
      masteryNote = MASTERY_HIT_NOTES[weaponMastery];
    }
  } else if (!hit && weaponMastery === 'Graze') {
    rawDamage = Math.max(1, attackerAbilityMod);
    const adjusted = adjustDamageForTargetDefenses(rawDamage, activity.damageType, target, defenses);
    appliedDamage = adjusted.appliedDamage;
    modifierNote = adjusted.note;
    masteryNote = `Graze: Dealt ${appliedDamage} miss dmg`;
  }

  const hpRes =
    appliedDamage > 0
      ? applyDamageToHp(target.hp, appliedDamage)
      : { nextHp: target.hp.current, tempRemaining: target.hp.temp };
  const concentrationDc =
    appliedDamage > 0 ? Math.max(10, Math.floor(appliedDamage / 2)) : null;

  return {
    targetId: target.id,
    targetName: target.name,
    attackTotal: atkRes.total,
    isCrit: atkRes.isCrit,
    isFumble: atkRes.isFumble,
    hit,
    rawDamage,
    appliedDamage,
    modifierNote,
    masteryNote,
    nextHp: hpRes.nextHp,
    tempRemaining: hpRes.tempRemaining,
    concentrationDc,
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
  defensesOf?: (target: CombatantNode) => Defenses | undefined
): TargetAutoOutcome[] {
  const shares = splitAutoHit(activity.damageFormula ?? '', targets.length, (expr) => diceRoller(expr, 'normal').total);
  return targets.map((target, i) => {
    const share = shares[i]!;
    const adjusted = adjustDamageForTargetDefenses(share.damage, activity.damageType, target, defensesOf?.(target));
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
      concentrationDc: adjusted.appliedDamage > 0 ? Math.max(10, Math.floor(adjusted.appliedDamage / 2)) : null,
    };
  });
}

export function resolveTargetSaveModifier(
  target: CombatantNode,
  saveAbility?: AbilityKey
): number {
  if (saveAbility && target.monsterMeta?.saves) {
    const match = target.monsterMeta.saves.match(
      new RegExp(`\\b${saveAbility}\\s*([+-]?\\d+)`, 'i')
    );
    if (match?.[1]) {
      const parsed = Number.parseInt(match[1], 10);
      if (!Number.isNaN(parsed)) return parsed;
    }
  }
  if (!saveAbility || saveAbility === 'dex') {
    return target.dexModifier ?? 0;
  }
  return 0;
}

export function resolveTargetSaves(
  activity: Activity,
  targets: CombatantNode[],
  explicitDc?: number,
  diceRoller: (expr: string, mode: RollMode) => { total: number } = evaluateDiceExpression,
  /** A character's own save bonus (from their sheet); undefined keeps the token's numbers. */
  saveBonusOf?: (target: CombatantNode) => number | undefined,
  defensesOf?: (target: CombatantNode) => Defenses | undefined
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
  const baseDmg = activity.damageFormula ? Math.max(0, diceRoller(activity.damageFormula, 'normal').total) : 0;

  return targets.map((target) => {
    const ownBonus = activity.saveAbility ? saveBonusOf?.(target) : undefined;
    const saveMod = ownBonus ?? resolveTargetSaveModifier(target, activity.saveAbility);
    const modStr = saveMod >= 0 ? `+${saveMod}` : `${saveMod}`;
    const saveRoll = diceRoller(`1d20${modStr}`, 'normal').total;
    const passed = saveRoll >= saveDc;
    const noDamageOnSave =
      activity.spellLevel === 0 ||
      /\bno damage\b|\btakes? no\b/i.test(activity.description ?? '');
    const rawDamage = passed ? (noDamageOnSave ? 0 : Math.floor(baseDmg / 2)) : baseDmg;
    const adjusted = adjustDamageForTargetDefenses(rawDamage, activity.damageType, target, defensesOf?.(target));
    const hpRes =
      adjusted.appliedDamage > 0
        ? applyDamageToHp(target.hp, adjusted.appliedDamage)
        : { nextHp: target.hp.current, tempRemaining: target.hp.temp };
    const concentrationDc =
      adjusted.appliedDamage > 0 ? Math.max(10, Math.floor(adjusted.appliedDamage / 2)) : null;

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
    };
  });
}
