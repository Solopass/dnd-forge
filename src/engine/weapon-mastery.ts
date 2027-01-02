import type { CombatantNode, TerrainCell } from '../types/combat';
import type { CreatureSize } from '../types/compendium';
import type { WeaponMastery } from '../types/core';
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
    if (c.id === target.id || c.x === undefined || c.y === undefined) continue;
    occupied.add(`${c.x},${c.y}`);
  }

  let curX = target.x;
  let curY = target.y;
  let moved = 0;
  for (let i = 0; i < maxCells; i++) {
    const nx = curX + stepX;
    const ny = curY + stepY;
    if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) break;
    if (stepX !== 0 && stepY !== 0) {
      if (blocked.has(`${curX + stepX},${curY}`) || blocked.has(`${curX},${curY + stepY}`)) break;
    }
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
 * 2024 Cleave mastery: returns living, visible enemy combatants within one square (5 ft on standard grid)
 * of `primaryTarget` and within `reachFeet` of `attacker` (excluding `primaryTarget` and `attacker`).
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
  const byId = new Map(combatants.map((c) => [c.id, c]));
  const isMonster = (c: CombatantNode): boolean => {
    const visited = new Set<string>();
    let cur: CombatantNode | undefined = c;
    while (cur && !visited.has(cur.id)) {
      visited.add(cur.id);
      if (cur.kind === 'monster') return true;
      if (cur.kind !== 'summon' || !cur.ownerId) return false;
      cur = byId.get(cur.ownerId);
    }
    return false;
  };
  const attackerIsMonster = isMonster(attacker);
  const adjacentFeet = Math.max(5, gridFeet);
  return combatants.filter((c) => {
    if (c.id === attacker.id || c.id === primaryTarget.id) return false;
    if (c.hidden || c.hp.current <= 0) return false;
    if (c.x === undefined || c.y === undefined) return false;
    if (isMonster(c) === attackerIsMonster) return false;
    const distToPrimary = measureGridDistanceFeet(primaryTarget, c, gridFeet);
    const distToAttacker = measureGridDistanceFeet(attacker, c, gridFeet);
    return distToPrimary <= adjacentFeet && distToAttacker <= Math.max(adjacentFeet, reachFeet);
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

/**
 * Concise plain-English summaries for the eight 2024 Weapon Mastery properties.
 */
export const WEAPON_MASTERY_DESCRIPTIONS: Record<string, string> = {
  cleave: 'Once per turn on a melee hit, make one extra attack against a second creature within 5 ft (same reach, no ability modifier to damage unless negative).',
  graze: 'On a miss, deal damage equal to the ability modifier used for the attack (same damage type).',
  nick: 'Once per turn, make the extra Light weapon attack as part of the Attack action instead of using a Bonus Action.',
  push: 'On a hit against a Large or smaller creature, push it up to 10 ft straight away from you.',
  sap: 'On a hit, the target has Disadvantage on its next attack roll before the start of your next turn.',
  slow: 'On a hit that deals damage, reduce the target’s Speed by 10 ft until the start of your next turn (does not stack).',
  topple: 'On a hit, the target makes a CON save (DC 8 + attack ability mod + PB) or falls Prone.',
  vex: 'On a hit that deals damage, you have Advantage on your next attack roll against that creature before the end of your next turn.',
};

/** Returns a tooltip string explaining a 2024 Weapon Mastery property. */
export function weaponMasteryTip(mastery: string): string {
  const key = mastery.trim().toLowerCase();
  const desc = WEAPON_MASTERY_DESCRIPTIONS[key];
  return desc ? `2024 Weapon Mastery — ${mastery}: ${desc}` : `2024 Weapon Mastery: ${mastery}`;
}

/** Concise one-click table prompt when a weapon with a 2024 Mastery property hits (or misses for Graze). */
export function formatMasteryApplyPrompt(mastery: string, targetName: string, saveDc?: number): string {
  const key = mastery.trim().toLowerCase();
  const target = targetName.trim() || 'target';
  switch (key) {
    case 'push':
      return `Push ${target} up to 10 ft away`;
    case 'sap':
      return `Sap ${target}: Disadvantage on its next attack`;
    case 'slow':
      return `Slow ${target}: -10 ft Speed until start of your next turn`;
    case 'topple':
      return saveDc !== undefined
        ? `Topple ${target}: CON save DC ${saveDc} or Prone`
        : `Topple ${target}: CON save or Prone`;
    case 'vex':
      return `Vex ${target}: Advantage on your next attack vs ${target}`;
    case 'cleave':
      return `Cleave: extra melee attack on another foe within 5 ft of ${target}`;
    case 'graze':
      return `Graze ${target}: deal ability modifier damage on miss`;
    case 'nick':
      return `Nick: make extra Light weapon attack as part of Attack action`;
    default:
      return `Apply ${mastery} mastery to ${target}`;
  }
}

export interface MasteryAttackOutcomeSummary {
  targetId: string;
  targetName: string;
  hit: boolean;
  appliedDamage: number;
  nextHp: number;
}

export interface ResolveWeaponMasteryInput {
  weaponMastery?: WeaponMastery;
  attacker?: CombatantNode;
  attackerName: string;
  targets: readonly CombatantNode[];
  outcomes: readonly MasteryAttackOutcomeSummary[];
  combatants: readonly CombatantNode[];
  mapCols: number;
  mapRows: number;
  gridFeet: number;
  maxRangeFeet: number;
  terrainCells: readonly TerrainCell[];
  toppleDc: number;
}

export interface WeaponMasteryEffects {
  vexTargetIds: Set<string>;
  consumedVexTargetIds: Set<string>;
  sapTargetIds: Set<string>;
  clearAttackerSapId?: string;
  slowTargetIds: Set<string>;
  pushMoves: Map<string, { x: number; y: number }>;
  markCleaveUsed: boolean;
  markNickUsed: boolean;
  topplePrompts: Array<{
    targetId: string;
    targetName: string;
    prompt: string;
    saveDc: number;
  }>;
  logs: string[];
}

/**
 * Pure 2024 Weapon Mastery effect resolver for a single attack (or multi-target attack).
 * Enforces 2024 rules: Vex and Slow require dealing damage (> 0), Push moves up to 10 ft
 * against Large-or-smaller targets, Cleave/Nick mark once-per-turn usage, Topple queues
 * one-click CON save prompts, and existing Vex/Sap flags consumed by this attack are cleared.
 */
export function resolveWeaponMasteryEffects(input: ResolveWeaponMasteryInput): WeaponMasteryEffects {
  const {
    weaponMastery,
    attacker,
    attackerName,
    targets,
    outcomes,
    combatants,
    mapCols,
    mapRows,
    gridFeet,
    maxRangeFeet,
    terrainCells,
    toppleDc,
  } = input;

  const vexTargetIds = new Set<string>();
  const sapTargetIds = new Set<string>();
  const slowTargetIds = new Set<string>();
  const pushMoves = new Map<string, { x: number; y: number }>();
  const topplePrompts: WeaponMasteryEffects['topplePrompts'] = [];
  const logs: string[] = [];
  let markCleaveUsed = false;
  let markNickUsed = false;

  for (const o of outcomes) {
    if (!o.hit || !weaponMastery) continue;
    const tNode = targets.find((t) => t.id === o.targetId);
    if (!tNode) continue;
    if (weaponMastery === 'Vex' && attacker && o.appliedDamage > 0) {
      vexTargetIds.add(o.targetId);
    } else if (weaponMastery === 'Sap') {
      sapTargetIds.add(o.targetId);
    } else if (weaponMastery === 'Slow' && o.appliedDamage > 0) {
      slowTargetIds.add(o.targetId);
    } else if (weaponMastery === 'Push' && attacker) {
      const dest = computePushDestination(attacker, tNode, 2, mapCols, mapRows, terrainCells, combatants);
      if (dest) {
        pushMoves.set(o.targetId, { x: dest.x, y: dest.y });
        logs.push(`Push: ${o.targetName} pushed ${dest.cellsMoved * gridFeet} ft to (${dest.x + 1}, ${dest.y + 1}).`);
      }
    } else if (weaponMastery === 'Cleave' && attacker && !attacker.cleaveUsedThisTurn && !markCleaveUsed) {
      const candidates = findCleaveCandidates(attacker, tNode, combatants, gridFeet, maxRangeFeet);
      if (candidates.length > 0) {
        markCleaveUsed = true;
        const names = candidates.map((c) => c.name).join(', ');
        logs.push(
          `Cleave: ${attackerName} may make a free weapon attack against an adjacent foe (${names}) without adding ability mod to damage.`
        );
      }
    } else if (weaponMastery === 'Nick' && attacker && !attacker.nickUsedThisTurn && !markNickUsed) {
      markNickUsed = true;
      logs.push(
        `Nick: ${attackerName}'s extra Light weapon attack is part of the Attack action (Bonus Action remains free).`
      );
    } else if (weaponMastery === 'Topple' && (o.nextHp > 0 || tNode.kind === 'pc')) {
      topplePrompts.push({
        targetId: o.targetId,
        targetName: o.targetName,
        prompt: formatMasteryApplyPrompt(weaponMastery, o.targetName, toppleDc),
        saveDc: toppleDc,
      });
    }
  }

  const consumedVexTargetIds = new Set(
    targets
      .filter((t) => attacker && t.vexedBy?.attackerId === attacker.id && !vexTargetIds.has(t.id))
      .map((t) => t.id)
  );
  const clearAttackerSapId = attacker?.sapped ? attacker.id : undefined;

  return {
    vexTargetIds,
    consumedVexTargetIds,
    sapTargetIds,
    clearAttackerSapId,
    slowTargetIds,
    pushMoves,
    markCleaveUsed,
    markNickUsed,
    topplePrompts,
    logs,
  };
}
