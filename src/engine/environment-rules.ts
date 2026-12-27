import { sizeToGridCells } from './dm-tools';
import type { ActiveEffect, CombatantNode, TerrainCell } from '../types/combat';

/** True when a grounded token's footprint overlaps any `'water'` terrain cell. */
export function isTokenInWater(
  node: Pick<CombatantNode, 'x' | 'y' | 'elevationFeet' | 'size'>,
  terrainCells: readonly TerrainCell[] = []
): boolean {
  if ((node.elevationFeet ?? 0) > 0) return false;
  if (node.x === undefined || node.y === undefined) return false;
  const span = sizeToGridCells(node.size);
  const nx = node.x;
  const ny = node.y;
  return terrainCells.some(
    (c) => c.kind === 'water' && c.x >= nx && c.x < nx + span && c.y >= ny && c.y < ny + span
  );
}

/** Conditions that cause a flying creature without Hover to fall in D&D 5e. */
export const FALL_RISK_CONDITIONS = new Set([
  'prone',
  'incapacitated',
  'paralyzed',
  'petrified',
  'stunned',
  'unconscious',
  'grappled',
  'restrained',
]);

/** True when a creature has the Hover trait or `(hover)` flying speed in its stat block. */
export function hasHoverTrait(node: Pick<CombatantNode, 'monsterMeta'>): boolean {
  const speeds = node.monsterMeta?.speeds ?? '';
  if (/\bhover\b/i.test(speeds)) return true;
  return (node.monsterMeta?.traits ?? []).some((t) => /\bhover\b/i.test(t));
}

/** True when an airborne token is at risk of falling (no Feather Fall, no Hover, speed 0 or fall condition). */
export function isTokenAtFallRisk(
  node: Pick<CombatantNode, 'id' | 'elevationFeet' | 'monsterMeta' | 'speedBeforeStop' | 'conditions'>,
  activeEffects: readonly Pick<ActiveEffect, 'name' | 'targetCombatantId'>[] = []
): boolean {
  if ((node.elevationFeet ?? 0) <= 0) return false;
  const hasFeatherFall = activeEffects.some(
    (e) => /feather\s*fall/i.test(e.name) && e.targetCombatantId === node.id
  );
  if (hasFeatherFall || hasHoverTrait(node)) return false;
  if (node.speedBeforeStop !== undefined) return true;
  return node.conditions.some((cond) => FALL_RISK_CONDITIONS.has(cond.trim().toLowerCase()));
}

export interface UnderwaterAttackAdjustment {
  disadvantage: boolean;
  autoMiss: boolean;
  targetFireResistance: boolean;
  reasons: string[];
}

/**
 * D&D 5e underwater combat rules:
 * - Melee weapon attacks without a swimming speed have disadvantage unless the weapon deals piercing damage.
 * - Ranged weapon attacks automatically miss beyond normal range, and have disadvantage within normal range unless using a crossbow, net, or thrown weapon like a javelin/spear/trident/dart.
 * - Creatures fully immersed in water have resistance to fire damage.
 */
/** True when a weapon is exempt from underwater ranged disadvantage within normal range. */
export function isExemptUnderwaterRangedWeapon(name: string, description = ''): boolean {
  return /\b(crossbow|net|javelin|spear|trident|dart)\b/i.test(`${name} ${description}`);
}

export function evaluateUnderwaterAttack(opts: {
  attackKind: 'melee' | 'ranged';
  damageType?: string;
  hasSwimSpeed?: boolean;
  isExemptRangedWeapon?: boolean;
  beyondNormalRange?: boolean;
  targetSubmerged?: boolean;
}): UnderwaterAttackAdjustment {
  const reasons: string[] = [];
  let disadvantage = false;
  let autoMiss = false;
  const isPiercing = /^piercing$/i.test((opts.damageType ?? '').trim());

  if (opts.attackKind === 'melee') {
    if (!opts.hasSwimSpeed && !isPiercing) {
      disadvantage = true;
      reasons.push('underwater melee (non-piercing, no swim speed)');
    }
  } else if (opts.beyondNormalRange) {
    autoMiss = true;
    reasons.push('underwater ranged beyond normal range');
  } else if (!opts.isExemptRangedWeapon) {
    disadvantage = true;
    reasons.push('underwater ranged weapon');
  }

  const targetFireResistance = Boolean(opts.targetSubmerged);
  if (targetFireResistance) {
    reasons.push('submerged target resists fire');
  }

  return { disadvantage, autoMiss, targetFireResistance, reasons };
}

export interface SqueezingEffects {
  active: boolean;
  moveCostMultiplier: 1 | 2;
  attackDisadvantage: boolean;
  dexSaveDisadvantage: boolean;
  attackersHaveAdvantage: boolean;
}

/** D&D 5e squeezing rules when a creature has the `Squeezing` condition. */
export function evaluateSqueezing(node: Pick<CombatantNode, 'conditions'>): SqueezingEffects {
  const active = node.conditions.some((c) => /^squeezing$/i.test(c.trim()));
  return {
    active,
    moveCostMultiplier: active ? 2 : 1,
    attackDisadvantage: active,
    dexSaveDisadvantage: active,
    attackersHaveAdvantage: active,
  };
}

/** D&D 5e long and high jump distances in feet from Strength score. */
export function computeJumpDistances(strengthScore: number, hasRunningStart = true): {
  longJumpFeet: number;
  highJumpFeet: number;
} {
  const score = Math.max(0, Math.floor(strengthScore));
  const strMod = Math.floor((score - 10) / 2);
  const runningLong = score;
  const runningHigh = Math.max(0, 3 + strMod);
  return {
    longJumpFeet: hasRunningStart ? runningLong : Math.floor(runningLong / 2),
    highJumpFeet: hasRunningStart ? runningHigh : Math.floor(runningHigh / 2),
  };
}

/** D&D 5e holding breath and suffocation limits from Constitution modifier. */
export function computeBreathLimits(constitutionModifier: number): {
  holdMinutes: number;
  chokeRounds: number;
} {
  const conMod = Math.floor(constitutionModifier);
  return {
    holdMinutes: Math.max(0.5, 1 + conMod),
    chokeRounds: Math.max(1, conMod),
  };
}

/** D&D 5e mounted combat helpers: mount/dismount cost and forced-dismount Dex save DC. */
export function computeDismountCostFeet(speedFeet: number): number {
  return Math.max(0, Math.floor(speedFeet / 2));
}

export function computeMountFallSaveDc(): number {
  return 10;
}

const MOUNT_FALL_CONDITIONS = new Set(['prone', 'unconscious', 'paralyzed', 'stunned', 'petrified']);

/** True when a mount is downed or knocked prone/incapacitated, risking a forced dismount. */
export function isMountAtFallRisk(mount: Pick<CombatantNode, 'hp' | 'conditions'>): boolean {
  if (mount.hp.current <= 0) return true;
  return mount.conditions.some((c) => MOUNT_FALL_CONDITIONS.has(c.trim().toLowerCase()));
}

/** Moves a mount and any tokens mounted on it (directly or indirectly) to `(x, y)`. */
export function computeMoveWithRiders<T extends Pick<CombatantNode, 'id' | 'x' | 'y' | 'mountedOnId'>>(
  combatants: readonly T[],
  moverId: string,
  x: number,
  y: number
): T[] {
  const movingIds = new Set<string>([moverId]);
  const queue = [moverId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const c of combatants) {
      if (c.mountedOnId === current && !movingIds.has(c.id)) {
        movingIds.add(c.id);
        queue.push(c.id);
      }
    }
  }
  return combatants.map((c) => (movingIds.has(c.id) ? { ...c, x, y } : c));
}

/** True when a creature has the Amphibious or Water Breathing trait/condition. */
export function canBreatheUnderwater(
  node: Pick<CombatantNode, 'conditions' | 'monsterMeta'>
): boolean {
  const traits = node.monsterMeta?.traits ?? [];
  return (
    traits.some((t) => /amphibious|water\s+breathing/i.test(t)) ||
    node.conditions.some((c) => /water\s+breathing/i.test(c))
  );
}

/** Holding-breath duration in combat rounds (6 seconds per round, 10 rounds per minute). */
export function computeHoldBreathRounds(constitutionModifier: number): number {
  return Math.max(5, Math.round(computeBreathLimits(constitutionModifier).holdMinutes * 10));
}

/** True when a combatant has a swim speed from its stat block, condition, or an active effect. */
export function hasCombatantSwimSpeed(
  node: Pick<CombatantNode, 'id' | 'conditions' | 'monsterMeta'>,
  activeEffects: readonly Pick<ActiveEffect, 'name' | 'targetCombatantId'>[] = []
): boolean {
  if (/\bswim\b/i.test(node.monsterMeta?.speeds ?? '')) return true;
  if (node.conditions.some((c) => /\bswim(ming)?\s+speed\b/i.test(c))) return true;
  return activeEffects.some(
    (e) =>
      e.targetCombatantId === node.id &&
      /\b(swim(ming)?\s+speed|water\s+walk)\b/i.test(e.name)
  );
}

/** Steps a token's breath/choking round countdown while submerged; clears when out of water. */
export function stepBreathCounter(
  currentRounds: number | undefined,
  constitutionModifier: number,
  inWater: boolean
): number | undefined {
  if (!inWater) return undefined;
  if (currentRounds === undefined) return computeBreathLimits(constitutionModifier).chokeRounds;
  return Math.max(0, currentRounds - 1);
}
