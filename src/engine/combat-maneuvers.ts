import type { ResolvedCharacterSheet } from '../types/character';
import type { CombatantNode } from '../types/combat';
import type { CreatureSize } from '../types/compendium';
import type { Ruleset } from '../types/core';
import { getEditionRule } from './edition-rules';
import { monsterSaveBonus } from './monster-abilities';
import { measureGridDistanceFeet } from './vtt-aoe';

const SIZE_RANK: Record<CreatureSize, number> = {
  tiny: 0,
  small: 1,
  medium: 2,
  large: 3,
  huge: 4,
  gargantuan: 5,
};

export type ManeuverKind = 'grapple' | 'shove_prone' | 'shove_push';

export interface ManeuverActor {
  name: string;
  size: CreatureSize;
  strMod: number;
  profBonus: number;
  /** Athletics bonus (used in 2014 contested checks). */
  athleticsBonus: number;
  /** Defender's Acrobatics bonus (used in 2014 contested checks). */
  acrobaticsBonus: number;
  /** Defender's STR / DEX save bonuses (used in 2024 saves). */
  strSaveBonus: number;
  dexSaveBonus: number;
}

export interface ManeuverResult {
  kind: ManeuverKind;
  ruleset: Ruleset;
  allowed: boolean;
  reason?: string;
  succeeded: boolean;
  /** Summary text for the roll log. */
  summary: string;
  /** Condition to apply on success (`Grappled` or `Prone`). */
  conditionToApply?: 'Grappled' | 'Prone';
  /** Distance to push the target in feet (for `shove_push`). */
  pushFeet?: number;
}

/** True when `targetSize` is no more than one size category larger than `attackerSize`. */
export function canGrappleOrShoveSize(attackerSize: CreatureSize, targetSize: CreatureSize): boolean {
  return SIZE_RANK[targetSize] <= SIZE_RANK[attackerSize] + 1;
}

/** Builds a `ManeuverActor` from a combatant node, using the active PC sheet when it matches. */
export function buildManeuverActor(
  node: CombatantNode,
  activeSheet?: { id: string; sheet: ResolvedCharacterSheet }
): ManeuverActor {
  const size: CreatureSize = node.size ?? 'medium';
  if (activeSheet && (node.characterId ?? node.id) === activeSheet.id) {
    const s = activeSheet.sheet;
    return {
      name: node.name,
      size,
      strMod: s.abilities.str.modifier,
      profBonus: s.proficiencyBonus.final,
      athleticsBonus: s.skills.athletics.final,
      acrobaticsBonus: s.skills.acrobatics.final,
      strSaveBonus: s.abilities.str.save.final,
      dexSaveBonus: s.abilities.dex.save.final,
    };
  }
  const strScore = node.monsterMeta?.abilities?.str;
  const dexScore = node.monsterMeta?.abilities?.dex;
  const strMod = strScore !== undefined ? Math.floor((strScore - 10) / 2) : 0;
  const dexMod = dexScore !== undefined ? Math.floor((dexScore - 10) / 2) : node.dexModifier;
  return {
    name: node.name,
    size,
    strMod,
    profBonus: 0,
    athleticsBonus: strMod,
    acrobaticsBonus: dexMod,
    strSaveBonus: monsterSaveBonus(node.monsterMeta, 'str', node.dexModifier),
    dexSaveBonus: monsterSaveBonus(node.monsterMeta, 'dex', node.dexModifier),
  };
}

/**
 * Resolves a Grapple or Shove using either:
 * - **2014 rules:** contested Athletics vs. the defender's better of Athletics or Acrobatics (ties go to the defender).
 * - **2024 rules:** the defender makes a STR or DEX saving throw (whichever is better) vs. DC `8 + STR mod + prof bonus`.
 */
export function resolveGrappleOrShove(
  kind: ManeuverKind,
  ruleset: Ruleset,
  attacker: ManeuverActor,
  target: ManeuverActor,
  rollD20: () => number
): ManeuverResult {
  const label = kind === 'grapple' ? 'Grapple' : kind === 'shove_prone' ? 'Shove (Prone)' : 'Shove (Push 5 ft)';
  if (!canGrappleOrShoveSize(attacker.size, target.size)) {
    return {
      kind,
      ruleset,
      allowed: false,
      reason: `${target.name} (${target.size}) is more than one size larger than ${attacker.name} (${attacker.size}).`,
      succeeded: false,
      summary: `${attacker.name} cannot ${label} ${target.name}: target is too large.`,
    };
  }

  const outcomeFields =
    kind === 'grapple'
      ? { conditionToApply: 'Grappled' as const }
      : kind === 'shove_prone'
        ? { conditionToApply: 'Prone' as const }
        : { pushFeet: 5 };

  if (getEditionRule('grappleShoveMode', ruleset) === 'saving_throw') {
    const dc = 8 + attacker.strMod + attacker.profBonus;
    const useDex = target.dexSaveBonus > target.strSaveBonus;
    const bonus = useDex ? target.dexSaveBonus : target.strSaveBonus;
    const ability = useDex ? 'DEX' : 'STR';
    const d20 = rollD20();
    const total = d20 + bonus;
    const succeeded = total < dc;
    return {
      kind,
      ruleset,
      allowed: true,
      succeeded,
      ...(succeeded ? outcomeFields : {}),
      summary: `${attacker.name} ${label} → ${target.name}: ${ability} save ${total} (${d20}${bonus >= 0 ? `+${bonus}` : bonus}) vs DC ${dc} — ${succeeded ? 'SUCCESS' : 'RESISTED'}.`,
    };
  }

  // 2014 contested check: attacker Athletics vs defender max(Athletics, Acrobatics)
  const atkDie = rollD20();
  const atkTotal = atkDie + attacker.athleticsBonus;
  const useAcro = target.acrobaticsBonus > target.athleticsBonus;
  const defSkill = useAcro ? 'Acrobatics' : 'Athletics';
  const defBonus = useAcro ? target.acrobaticsBonus : target.athleticsBonus;
  const defDie = rollD20();
  const defTotal = defDie + defBonus;
  const succeeded = atkTotal > defTotal;

  return {
    kind,
    ruleset,
    allowed: true,
    succeeded,
    ...(succeeded ? outcomeFields : {}),
    summary: `${attacker.name} ${label} → ${target.name}: Athletics ${atkTotal} vs ${defSkill} ${defTotal} — ${succeeded ? 'SUCCESS' : 'RESISTED'}.`,
  };
}

/**
 * Resolves an attempt to escape an active Grapple:
 * - **2014 rules:** contested best of Athletics/Acrobatics vs. the grappler's Athletics (ties keep the grapple).
 * - **2024 rules:** best of Athletics/Acrobatics vs. DC `8 + grappler STR mod + grappler prof bonus`.
 */
export function resolveGrappleEscape(
  ruleset: Ruleset,
  escapee: ManeuverActor,
  grappler: ManeuverActor,
  rollD20: () => number
): { ruleset: Ruleset; escaped: boolean; summary: string } {
  const useAcro = escapee.acrobaticsBonus > escapee.athleticsBonus;
  const skill = useAcro ? 'Acrobatics' : 'Athletics';
  const bonus = useAcro ? escapee.acrobaticsBonus : escapee.athleticsBonus;
  const die = rollD20();
  const total = die + bonus;

  if (getEditionRule('grappleShoveMode', ruleset) === 'saving_throw') {
    const dc = 8 + grappler.strMod + grappler.profBonus;
    const escaped = total >= dc;
    return {
      ruleset,
      escaped,
      summary: `${escapee.name} Escape Grapple (${skill}): ${total} vs DC ${dc} — ${escaped ? 'ESCAPED' : 'STILL GRAPPLED'}.`,
    };
  }

  const grpTotal = rollD20() + grappler.athleticsBonus;
  const escaped = total > grpTotal;
  return {
    ruleset,
    escaped,
    summary: `${escapee.name} Escape Grapple (${skill}): ${total} vs ${grappler.name} Athletics ${grpTotal} — ${escaped ? 'ESCAPED' : 'STILL GRAPPLED'}.`,
  };
}

const DODGE_BLOCKING_CONDITIONS = /^(incapacitated|paralyzed|petrified|stunned|unconscious|grappled|restrained)$/i;

/** True when a combatant's Dodge benefits apply (not incapacitated and speed not reduced to 0). */
export function isDodgeActive(
  node: Pick<CombatantNode, 'dodging' | 'conditions' | 'speedFeet'>,
  conditions: readonly string[] = node.conditions
): boolean {
  if (!node.dodging) return false;
  if (node.speedFeet === 0) return false;
  return !conditions.some((c) => DODGE_BLOCKING_CONDITIONS.test(c.trim()));
}

/** Computes a 1-square (5 ft) push destination directly away from `attacker`, or null if unplaced. */
export function computeShovePushDestination(
  attacker: Pick<CombatantNode, 'x' | 'y'>,
  target: Pick<CombatantNode, 'x' | 'y'>
): { x: number; y: number } | null {
  if (attacker.x === undefined || attacker.y === undefined || target.x === undefined || target.y === undefined) {
    return null;
  }
  const dx = Math.sign(target.x - attacker.x);
  const dy = Math.sign(target.y - attacker.y);
  if (dx === 0 && dy === 0) return null;
  return { x: target.x + dx, y: target.y + dy };
}

const CANNOT_FLANK_CONDITIONS = /^(incapacitated|paralyzed|petrified|stunned|unconscious)$/i;

/**
 * Optional DMG flanking rule: true when a living, non-incapacitated ally of `attacker`
 * stands directly opposite `attacker` across `target` (adjacent to `target`).
 */
export function isFlanking(
  attacker: CombatantNode,
  target: CombatantNode,
  combatants: readonly CombatantNode[]
): boolean {
  if (
    attacker.x === undefined ||
    attacker.y === undefined ||
    target.x === undefined ||
    target.y === undefined
  ) {
    return false;
  }
  const dx = target.x - attacker.x;
  const dy = target.y - attacker.y;
  if (Math.abs(dx) > 1 || Math.abs(dy) > 1 || (dx === 0 && dy === 0)) return false;
  const oppX = target.x + dx;
  const oppY = target.y + dy;
  return combatants.some(
    (c) =>
      c.id !== attacker.id &&
      c.id !== target.id &&
      c.kind === attacker.kind &&
      !c.hidden &&
      c.hp.current > 0 &&
      c.x === oppX &&
      c.y === oppY &&
      !c.conditions.some((cond) => CANNOT_FLANK_CONDITIONS.test(cond.trim()))
  );
}

/** Releases every combatant whose `grappledById` points to `grapplerId` (or only `captiveId` when specified). */
export function releaseGrapplesHeldBy(
  combatants: CombatantNode[],
  grapplerId: string,
  captiveId?: string
): { combatants: CombatantNode[]; releasedNames: string[] } {
  const releasedNames: string[] = [];
  const next = combatants.map((c) => {
    if (c.grappledById !== grapplerId) return c;
    if (captiveId !== undefined && c.id !== captiveId) return c;
    releasedNames.push(c.name);
    return {
      ...c,
      grappledById: undefined,
      conditions: c.conditions.filter((cond) => cond.trim().toLowerCase() !== 'grappled'),
    };
  });
  return { combatants: next, releasedNames };
}

/** Returns compact status labels for active tactical states on a token. */
export function formatTokenTacticalBadges(
  node: CombatantNode,
  combatants: readonly CombatantNode[] = []
): string[] {
  const badges: string[] = [];
  if (node.disengaged) badges.push('Disengaged');
  if (node.dodging) badges.push('Dodging');
  if (node.helped) badges.push('Helped');
  if (node.hidden) badges.push('Hidden');
  if (node.readiedAction) badges.push('Readied');
  if (node.speedBeforeStop !== undefined) badges.push('Stopped (0 ft)');
  if ((node.elevationFeet ?? 0) > 0) badges.push(`Elev ${node.elevationFeet} ft`);
  if (node.grappledById) {
    const grappler = combatants.find((c) => c.id === node.grappledById);
    if (grappler) badges.push(`Held by ${grappler.name}`);
  }
  return badges;
}

/** Releases any grapple whose linked grappler is placed farther than `reachFeet` away (3D Chebyshev). */
export function releaseOutOfReachGrapples(
  combatants: CombatantNode[],
  gridFeet = 5,
  reachFeet = 5
): { combatants: CombatantNode[]; releasedNames: string[] } {
  const releasedNames: string[] = [];
  const next = combatants.map((c) => {
    if (!c.grappledById) return c;
    const grappler = combatants.find((g) => g.id === c.grappledById);
    if (
      !grappler ||
      grappler.x === undefined ||
      grappler.y === undefined ||
      c.x === undefined ||
      c.y === undefined
    ) {
      return c;
    }
    const dist = measureGridDistanceFeet(c, grappler, gridFeet);
    if (dist <= reachFeet) return c;
    releasedNames.push(c.name);
    return {
      ...c,
      grappledById: undefined,
      conditions: c.conditions.filter((cond) => cond.trim().toLowerCase() !== 'grappled'),
    };
  });
  return { combatants: next, releasedNames };
}

const STAND_UP_BLOCKING_CONDITIONS = new Set([
  'grappled',
  'restrained',
  'paralyzed',
  'petrified',
  'stunned',
  'unconscious',
]);

/** Returns a human-readable reason why a Prone combatant cannot stand up, or null if standing is allowed. */
export function standUpBlockedReason(
  node: CombatantNode,
  speed: number,
  remainingFeet?: number
): string | null {
  const blockingCond = node.conditions.find((cond) =>
    STAND_UP_BLOCKING_CONDITIONS.has(cond.trim().toLowerCase())
  );
  if (blockingCond) return `${node.name} cannot stand up while ${blockingCond}.`;
  if (speed <= 0 || node.speedBeforeStop !== undefined) {
    return `${node.name} cannot stand up while speed is 0.`;
  }
  const cost = Math.floor(speed / 2);
  if (remainingFeet !== undefined && remainingFeet < cost) {
    return `${node.name} needs ${cost} ft to stand up (${Math.max(0, remainingFeet)} ft remaining).`;
  }
  return null;
}

/**
 * Computes effective movement speed in feet for a combatant after applying
 * Sentinel/zero-speed stops, conditions, and active spell effects (Slow, Plant Growth,
 * Ray of Frost, or explicit "-N ft" speed penalties).
 */
export function effectiveSpeedFeet(
  node: CombatantNode,
  baseSpeed?: number,
  activeEffects: readonly { name: string; notes?: string; targetCombatantId: string }[] = []
): number {
  const start = Math.max(0, baseSpeed ?? node.speedFeet ?? 30);
  if (node.speedBeforeStop !== undefined || start === 0) return 0;
  if (node.conditions.some((c) => STAND_UP_BLOCKING_CONDITIONS.has(c.trim().toLowerCase()))) {
    return 0;
  }

  let speed = start;
  const targetedEffects = activeEffects.filter((e) => e.targetCombatantId === node.id);
  const labels = [
    ...node.conditions,
    ...targetedEffects.map((e) => `${e.name} ${e.notes ?? ''}`),
  ];

  let halved = false;
  let quartered = false;
  let flatPenalty = 0;

  for (const raw of labels) {
    const text = raw.trim().toLowerCase();
    if (!text) continue;
    if (/\bplant growth\b/.test(text)) {
      quartered = true;
      continue;
    }
    if (/\bslow(ed)?\b/.test(text)) {
      halved = true;
    }
    if (/\bray of frost\b/.test(text)) {
      const m = text.match(/-\s*(\d+)\s*ft\b/);
      flatPenalty += m ? Number(m[1]) : 10;
      continue;
    }
    const reducedMatch = text.match(/speed(?:\s+is)?\s+reduced\s+by\s+(\d+)\s*ft\b/);
    if (reducedMatch) {
      flatPenalty += Number(reducedMatch[1]);
      continue;
    }
    const minusMatch = text.match(/(?:^|\s)-\s*(\d+)\s*ft\s*(?:speed)?\b/);
    if (minusMatch) {
      flatPenalty += Number(minusMatch[1]);
    }
  }

  if (node.slowPenaltyFeet && node.slowPenaltyFeet > 0) {
    flatPenalty += node.slowPenaltyFeet;
  }

  if (quartered) speed = Math.floor(speed / 4);
  else if (halved) speed = Math.floor(speed / 2);
  if (flatPenalty > 0) speed = Math.max(0, speed - flatPenalty);
  return speed;
}

/**
 * When a grappler moves by `(dx, dy)`, pulls any linked grappled captive (`grappledById === grapplerId`)
 * along by the same offset when the destination square is in bounds, not a wall, and unoccupied.
 */
export function computeGrappleDragAlong(
  combatants: readonly CombatantNode[],
  grapplerId: string,
  dx: number,
  dy: number,
  map?: { cols?: number; rows?: number; terrainCells?: readonly { x: number; y: number; kind: string }[] }
): { movedIds: string[]; draggedNames: string[]; combatants: CombatantNode[] } {
  if (dx === 0 && dy === 0) {
    return { movedIds: [], draggedNames: [], combatants: [...combatants] };
  }
  const captives = combatants.filter(
    (c) => c.grappledById === grapplerId && c.x !== undefined && c.y !== undefined && c.hp.current > 0
  );
  if (captives.length === 0) {
    return { movedIds: [], draggedNames: [], combatants: [...combatants] };
  }
  const canMove = new Set(captives.map((c) => c.id));
  const staticBlocked = (x: number, y: number) =>
    x < 0 ||
    y < 0 ||
    (map?.cols !== undefined && x >= map.cols) ||
    (map?.rows !== undefined && y >= map.rows) ||
    (map?.terrainCells ?? []).some((cell) => cell.x === x && cell.y === y && cell.kind === 'wall');

  // Drop captives whose destination is blocked by bounds, wall, or an unmoving combatant until stable.
  let changed = true;
  while (changed) {
    changed = false;
    for (const cap of captives) {
      if (!canMove.has(cap.id)) continue;
      const nx = cap.x! + dx;
      const ny = cap.y! + dy;
      const blockedByOther = combatants.some(
        (other) =>
          other.id !== cap.id &&
          other.id !== grapplerId &&
          other.hp.current > 0 &&
          other.x === nx &&
          other.y === ny &&
          !canMove.has(other.id)
      );
      if (staticBlocked(nx, ny) || blockedByOther) {
        canMove.delete(cap.id);
        changed = true;
      }
    }
  }

  const movedIds: string[] = [];
  const draggedNames: string[] = [];
  const dests = new Map<string, { x: number; y: number }>();
  for (const cap of captives) {
    if (!canMove.has(cap.id)) continue;
    movedIds.push(cap.id);
    draggedNames.push(cap.name);
    dests.set(cap.id, { x: cap.x! + dx, y: cap.y! + dy });
  }
  if (dests.size === 0) {
    return { movedIds: [], draggedNames: [], combatants: [...combatants] };
  }
  return {
    movedIds,
    draggedNames,
    combatants: combatants.map((c) => {
      const d = dests.get(c.id);
      return d ? { ...c, x: d.x, y: d.y } : c;
    }),
  };
}

/**
 * 5e fall damage formula: 1d6 bludgeoning per 10 ft fallen, capped at 20d6.
 * Falling less than 10 ft deals 0 damage.
 */
export function computeFallDamageDice(elevationFeet: number): {
  fallFeet: number;
  diceCount: number;
  formula: string;
} {
  const fallFeet = Math.max(0, Math.floor(elevationFeet));
  const diceCount = Math.min(20, Math.floor(fallFeet / 10));
  return {
    fallFeet,
    diceCount,
    formula: diceCount > 0 ? `${diceCount}d6` : '0',
  };
}
