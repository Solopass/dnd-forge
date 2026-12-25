import type { CombatantNode } from '../types/combat';
import { measureGridDistanceFeet } from './vtt-aoe';

const CANNOT_REACT_CONDITIONS = new Set([
  'incapacitated',
  'paralyzed',
  'petrified',
  'stunned',
  'unconscious',
]);

export interface OpportunityAttackTrigger {
  attackerId: string;
  attackerName: string;
  reachFeet: number;
}

/** True when a combatant can still take a Reaction right now. */
export function canTakeReaction(node: CombatantNode): boolean {
  if (node.hp.current <= 0) return false;
  if (node.turnEconomyUsed?.reaction) return false;
  return !node.conditions.some((c) => CANNOT_REACT_CONDITIONS.has(c.trim().toLowerCase()));
}

/** True when a combatant has the Sentinel feat or trait (ignores Disengage on opportunity attacks). */
export function hasSentinelTrait(node: CombatantNode): boolean {
  if (node.hasSentinel) return true;
  return (node.monsterMeta?.traits ?? []).some((t) => /\bsentinel\b/i.test(t));
}

/** True when a character sheet's features/feats include Sentinel. */
export function hasSentinelFeat(items: readonly { name: string }[]): boolean {
  return items.some((item) => /^sentinel\b/i.test(item.name.trim()));
}

/** Sentinel: when an opportunity attack hits, the target's speed drops to 0 for the rest of the turn. */
export function applySentinelStop(
  attacker: CombatantNode,
  target: CombatantNode
): CombatantNode {
  if (!hasSentinelTrait(attacker)) return target;
  return {
    ...target,
    speedBeforeStop: target.speedBeforeStop ?? target.speedFeet ?? 30,
    speedFeet: 0,
  };
}

/**
 * Returns every hostile combatant whose melee reach the moving token is leaving
 * (starting within reach and ending outside reach) while able to take a reaction.
 * Disengaging suppresses opportunity attacks unless the attacker has Sentinel.
 */
export function detectOpportunityAttacks(
  mover: CombatantNode,
  from: { x: number; y: number },
  to: { x: number; y: number },
  combatants: readonly CombatantNode[],
  gridFeet = 5,
  reachFor: (attacker: CombatantNode) => number = () => 5
): OpportunityAttackTrigger[] {
  if (from.x === to.x && from.y === to.y) return [];
  const triggers: OpportunityAttackTrigger[] = [];

  for (const other of combatants) {
    if (other.id === mover.id) continue;
    if (other.kind === mover.kind) continue;
    if (other.hidden) continue;
    if (other.x === undefined || other.y === undefined) continue;
    if (!canTakeReaction(other)) continue;
    if (mover.disengaged && !hasSentinelTrait(other)) continue;

    const reach = reachFor(other);
    const startDist = measureGridDistanceFeet(
      { x: from.x, y: from.y, size: mover.size, elevationFeet: mover.elevationFeet },
      { x: other.x, y: other.y, size: other.size, elevationFeet: other.elevationFeet },
      gridFeet
    );
    const endDist = measureGridDistanceFeet(
      { x: to.x, y: to.y, size: mover.size, elevationFeet: mover.elevationFeet },
      { x: other.x, y: other.y, size: other.size, elevationFeet: other.elevationFeet },
      gridFeet
    );

    if (startDist <= reach && endDist > reach) {
      triggers.push({
        attackerId: other.id,
        attackerName: other.name,
        reachFeet: reach,
      });
    }
  }

  return triggers;
}
