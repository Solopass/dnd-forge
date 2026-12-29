import type { CombatantNode, TerrainCell } from '../types/combat';
import type { CreatureSize } from '../types/compendium';
import { measureGridDistanceFeet } from './vtt-aoe';

const PUSHABLE_SIZES = new Set<string>(['tiny', 'small', 'medium', 'large']);

/** 2024 Push mastery only moves Large or smaller creatures. */
export function canPushSize(size?: CreatureSize): boolean {
  if (!size) return true;
  return PUSHABLE_SIZES.has(size.toLowerCase());
}

/**
 * Computes the farthest legal grid destination up to `maxCells` squares directly away
 * from `attacker`, stopping before map bounds, walls/closed doors, or occupied squares.
 */
export function computePushDestination(
  attacker: Pick<CombatantNode, 'x' | 'y'>,
  target: Pick<CombatantNode, 'id' | 'x' | 'y' | 'size'>,
  maxCells: number,
  cols: number,
  rows: number,
  terrainCells: readonly TerrainCell[] = [],
  combatants: readonly CombatantNode[] = []
): { x: number; y: number; cellsMoved: number } | null {
  if (
    attacker.x === undefined ||
    attacker.y === undefined ||
    target.x === undefined ||
    target.y === undefined ||
    maxCells <= 0 ||
    !canPushSize(target.size)
  ) {
    return null;
  }

  const stepX = Math.sign(target.x - attacker.x);
  const stepY = Math.sign(target.y - attacker.y);
  if (stepX === 0 && stepY === 0) return null;

  const blocked = new Set<string>();
  for (const cell of terrainCells) {
    if (cell.kind === 'wall' || (cell.kind === 'door' && !cell.doorOpen)) {
      blocked.add(`${cell.x},${cell.y}`);
    }
  }
  const occupied = new Set<string>();
  for (const c of combatants) {
    if (c.id === target.id || c.hidden || c.x === undefined || c.y === undefined) continue;
    occupied.add(`${c.x},${c.y}`);
  }

  let curX = target.x;
  let curY = target.y;
  let moved = 0;
  for (let i = 0; i < maxCells; i++) {
    const nx = curX + stepX;
    const ny = curY + stepY;
    if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) break;
    const key = `${nx},${ny}`;
    if (blocked.has(key) || occupied.has(key)) break;
    curX = nx;
    curY = ny;
    moved += 1;
  }

  if (moved === 0) return null;
  return { x: curX, y: curY, cellsMoved: moved };
}

/**
 * 2024 Cleave mastery: returns living, visible enemy combatants within 5 ft of `primaryTarget`
 * and within `reachFeet` of `attacker` (excluding `primaryTarget` and `attacker`).
 */
export function findCleaveCandidates(
  attacker: CombatantNode,
  primaryTarget: CombatantNode,
  combatants: readonly CombatantNode[],
  gridFeet = 5,
  reachFeet = 5
): CombatantNode[] {
  if (
    attacker.x === undefined ||
    attacker.y === undefined ||
    primaryTarget.x === undefined ||
    primaryTarget.y === undefined
  ) {
    return [];
  }
  const isMonster = (c: CombatantNode) =>
    c.kind === 'monster' || (c.kind === 'summon' && combatants.some((o) => o.id === c.ownerId && o.kind === 'monster'));
  const attackerIsMonster = isMonster(attacker);
  return combatants.filter((c) => {
    if (c.id === attacker.id || c.id === primaryTarget.id) return false;
    if (c.hidden || c.hp.current <= 0) return false;
    if (c.x === undefined || c.y === undefined) return false;
    if (isMonster(c) === attackerIsMonster) return false;
    const distToPrimary = measureGridDistanceFeet(primaryTarget, c, gridFeet);
    const distToAttacker = measureGridDistanceFeet(attacker, c, gridFeet);
    return distToPrimary <= 5 && distToAttacker <= Math.max(5, reachFeet);
  });
}

/**
 * Returns true when advancing a turn crosses Initiative 20 (losing ties: fires after >20 and before <=20).
 */
export function shouldTriggerLairAction(
  prevInitiative: number | undefined,
  nextInitiative: number | undefined,
  wrappedNewRound: boolean
): boolean {
  if (nextInitiative === undefined) return false;
  if (wrappedNewRound) {
    // New round started: if nobody is above 20, Lair Action fires before the first <=20 combatant.
    // Also if the previous round ended above 20 (everyone was >20), it fires on wrap.
    return nextInitiative <= 20 || (prevInitiative !== undefined && prevInitiative > 20);
  }
  if (prevInitiative === undefined) return false;
  return prevInitiative > 20 && nextInitiative <= 20;
}
