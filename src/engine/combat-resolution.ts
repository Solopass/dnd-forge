import type { CombatEncounterState, CombatantNode } from '../types/combat';
import type { Activity } from '../types/compendium';
import type { RollMode } from '../types/core';
import { isDodgeActive, isFlanking } from './combat-maneuvers';
import { HAND_CAUSE, attackedConditionSources, critCondition } from './conditions';
import {
  evaluateSqueezing,
  evaluateUnderwaterAttack,
  hasCombatantSwimSpeed,
  isExemptUnderwaterRangedWeapon,
  isTokenInWater,
} from './environment-rules';
import { causesOf, modeWithExtraCauses, rollModeNotes, type ModeCauses } from './roll-reasons';
import {
  checkLineOfSightAndCover,
  isRangedAttack,
  measureGridDistanceFeet,
  parseAttackRangeFeet,
} from './vtt-aoe';

export interface FilterAttackTargetsInput {
  attacker?: CombatantNode;
  attackerName: string;
  targets: readonly CombatantNode[];
  activity: Activity;
  encounter: CombatEncounterState;
}

export interface FilterAttackTargetsResult {
  inRangeTargets: CombatantNode[];
  skippedLogs: string[];
  disadvantageReasonByTarget: Map<string, string>;
  underwaterDisReasonsByTarget: Map<string, string[]>;
  rangeSpec: { normalFeet: number; longFeet?: number };
  maxRangeFeet: number;
  gridFeet: number;
}

/**
 * Pure attack-target eligibility filter: enforces range, line-of-sight/cover,
 * long-range disadvantage, and underwater melee/ranged rules without store side effects.
 */
export function filterAttackTargets(input: FilterAttackTargetsInput): FilterAttackTargetsResult {
  const { attacker, attackerName, targets, activity, encounter } = input;
  const rangeSpec = parseAttackRangeFeet(activity);
  const maxRangeFeet = rangeSpec.longFeet ?? rangeSpec.normalFeet;
  const gridFeet = encounter.map?.gridFeet ?? 5;

  const inRangeTargets: CombatantNode[] = [];
  const skippedLogs: string[] = [];
  const disadvantageReasonByTarget = new Map<string, string>();
  const underwaterDisReasonsByTarget = new Map<string, string[]>();

  const attackerInWater = Boolean(attacker && isTokenInWater(attacker, encounter.map?.terrainCells));
  const attackerHasSwim = Boolean(attacker && hasCombatantSwimSpeed(attacker, encounter.activeEffects));
  const exemptUnderwaterRanged = isExemptUnderwaterRangedWeapon(activity.name, activity.description);

  for (const t of targets) {
    const hasCoords =
      attacker?.x !== undefined &&
      attacker?.y !== undefined &&
      t.x !== undefined &&
      t.y !== undefined;
    let distFeet = 5;
    if (hasCoords && attacker) {
      distFeet = measureGridDistanceFeet(attacker, t, gridFeet);
      if (distFeet > maxRangeFeet) {
        skippedLogs.push(
          `${attackerName} → ${t.name} (${activity.name}): Out of range (${distFeet} ft > ${maxRangeFeet} ft).`
        );
        continue;
      }
      const los = checkLineOfSightAndCover(attacker, t, encounter);
      if (los.obscuredOrCover) {
        disadvantageReasonByTarget.set(t.id, los.reason ?? 'Obscured / Cover');
      } else if (distFeet > rangeSpec.normalFeet) {
        disadvantageReasonByTarget.set(t.id, 'Long Range');
      }
    }
    if (attackerInWater && activity.spellLevel === undefined) {
      const attackKind = isRangedAttack(activity, distFeet) ? 'ranged' : 'melee';
      const uw = evaluateUnderwaterAttack({
        attackKind,
        damageType: activity.damageType,
        hasSwimSpeed: attackerHasSwim,
        isExemptRangedWeapon: exemptUnderwaterRanged,
        beyondNormalRange: hasCoords && distFeet > rangeSpec.normalFeet,
        targetSubmerged: isTokenInWater(t, encounter.map?.terrainCells),
      });
      if (uw.autoMiss) {
        skippedLogs.push(
          `${attackerName} → ${t.name} (${activity.name}): Automatic miss (${uw.reasons.join(', ')}).`
        );
        continue;
      }
      if (uw.disadvantage) {
        underwaterDisReasonsByTarget.set(
          t.id,
          uw.reasons.filter((r) => !r.includes('submerged target resists fire'))
        );
      }
    }
    inRangeTargets.push(t);
  }

  return {
    inRangeTargets,
    skippedLogs,
    disadvantageReasonByTarget,
    underwaterDisReasonsByTarget,
    rangeSpec,
    maxRangeFeet,
    gridFeet,
  };
}

export interface PerTargetAttackModifiersInput {
  attacker?: CombatantNode;
  target: CombatantNode;
  targetConditions: readonly string[];
  activity: Activity;
  combatants: readonly CombatantNode[];
  gridFeet: number;
  maxRangeFeet: number;
  enemyBesideAttacker?: CombatantNode;
  disadvantageReason?: string;
  underwaterDisReasons?: readonly string[];
  flankingRule: 'off' | 'advantage' | 'plus2';
  effectiveRollMode: RollMode;
  rollModeOverride?: RollMode;
  modeCauses?: ModeCauses;
  extraAttackBonusExpr?: string;
}

export interface PerTargetAttackModifiersResult {
  perTargetMode: RollMode;
  critCause?: string;
  flankBonusExpr: string;
  causes: ModeCauses;
  baseNotes: string[];
}

/**
 * Pure per-target attack-roll modifier resolver: merges attacker/target conditions,
 * Dodge, Help, 2024 Vex/Sap, Squeezing, underwater, cover/long range, enemy-within-5ft,
 * and Flanking house rules into a deterministic RollMode and RollCard explanation notes.
 */
export function computePerTargetAttackModifiers(
  input: PerTargetAttackModifiersInput
): PerTargetAttackModifiersResult {
  const {
    attacker,
    target,
    targetConditions,
    activity,
    combatants,
    gridFeet,
    maxRangeFeet,
    enemyBesideAttacker,
    disadvantageReason,
    underwaterDisReasons = [],
    flankingRule,
    effectiveRollMode,
    rollModeOverride,
    modeCauses,
    extraAttackBonusExpr,
  } = input;

  const placed =
    attacker?.x !== undefined &&
    attacker.y !== undefined &&
    target.x !== undefined &&
    target.y !== undefined;
  const within5 = placed
    ? measureGridDistanceFeet(attacker, target, gridFeet) <= 5
    : maxRangeFeet <= 10 || /\b(reach|melee)\b/i.test(activity.attackRange ?? activity.description ?? '');
  const state =
    target.kind === 'pc' && target.hp.current <= 0
      ? [...new Set([...targetConditions, 'Unconscious'])]
      : [...targetConditions];
  const critCause = critCondition(state, within5);
  const onTarget = causesOf(attackedConditionSources(state, within5));
  const shot =
    enemyBesideAttacker &&
    placed &&
    isRangedAttack(activity, measureGridDistanceFeet(attacker, target, gridFeet))
      ? [`enemy within 5 ft (${enemyBesideAttacker.name})`]
      : [];
  const dodgeDis = isDodgeActive(target, state) ? ['Dodging'] : [];
  const helpAdv = target.helped ? ['Help'] : [];
  const vexAdv = attacker && target.vexedBy?.attackerId === attacker.id ? ['Vex'] : [];
  const sapDis = attacker?.sapped ? ['Sap'] : [];
  const attackerSqueezingDis =
    attacker && evaluateSqueezing(attacker).attackDisadvantage ? ['Squeezing'] : [];
  const targetSqueezingAdv = evaluateSqueezing({ conditions: state }).attackersHaveAdvantage
    ? ['Squeezing']
    : [];
  const flanked = Boolean(flankingRule !== 'off' && attacker && isFlanking(attacker, target, combatants));
  const flankAdv = flankingRule === 'advantage' && flanked ? ['Flanking'] : [];
  const flankBonusExpr =
    flankingRule === 'plus2' && flanked
      ? extraAttackBonusExpr
        ? `${extraAttackBonusExpr}+2`
        : '+2'
      : (extraAttackBonusExpr ?? '');

  const extra: ModeCauses = {
    advantage: [...onTarget.advantage, ...helpAdv, ...vexAdv, ...flankAdv, ...targetSqueezingAdv],
    disadvantage: [
      ...onTarget.disadvantage,
      ...sapDis,
      ...(disadvantageReason ? [disadvantageReason] : []),
      ...shot,
      ...dodgeDis,
      ...attackerSqueezingDis,
      ...underwaterDisReasons,
    ],
  };

  const base =
    modeCauses ??
    causesOf(
      rollModeOverride === undefined && effectiveRollMode !== 'normal'
        ? [{ kind: effectiveRollMode, cause: HAND_CAUSE }]
        : []
    );
  const perTargetMode: RollMode =
    extra.advantage.length + extra.disadvantage.length > 0
      ? modeWithExtraCauses(base, effectiveRollMode, extra)
      : effectiveRollMode;
  const causes: ModeCauses = {
    advantage: [...base.advantage, ...extra.advantage],
    disadvantage: [...base.disadvantage, ...extra.disadvantage],
  };

  return {
    perTargetMode,
    critCause,
    flankBonusExpr,
    causes,
    baseNotes: rollModeNotes(causes, perTargetMode),
  };
}
