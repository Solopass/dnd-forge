import { sizeToGridCells } from './dm-tools';
import { evaluateSqueezing } from './environment-rules';
import { cellBlocksSight } from './vtt-vision';
import { CombatantNode, CombatEncounterState } from '../types/combat';

export type AoeShape = 'sphere' | 'cone' | 'line' | 'cube';

export interface ParsedAoeSpec {
  kind: AoeShape;
  radiusFeet: number;
}

export interface AoePlacement {
  kind: AoeShape;
  x: number;
  y: number;
  radiusFeet: number;
  angleDeg?: number;
}

/**
 * Extracts an area-of-effect shape and size in feet from a spell/feature description or range.
 */
export function parseAoeFromActivity(act: {
  name?: string;
  description?: string;
  range?: string;
}): ParsedAoeSpec | null {
  const text = `${act.description ?? ''} ${act.range ?? ''}`;
  const coneMatch = text.match(/(\d+)[\s-]*(?:foot|ft\.?)[\s-]*cone/i);
  if (coneMatch?.[1]) {
    return { kind: 'cone', radiusFeet: Math.max(5, Number.parseInt(coneMatch[1], 10) || 15) };
  }
  const lineMatch =
    text.match(/(\d+)[\s-]*(?:foot|ft\.?)[\s-]*(?:long[,\s]+\d+[\s-]*(?:foot|ft\.?)[\s-]*wide\s+)?line/i);
  if (lineMatch?.[1]) {
    return { kind: 'line', radiusFeet: Math.max(5, Number.parseInt(lineMatch[1], 10) || 30) };
  }
  const cubeMatch = text.match(/(\d+)[\s-]*(?:foot|ft\.?)[\s-]*cube/i);
  if (cubeMatch?.[1]) {
    return { kind: 'cube', radiusFeet: Math.max(5, Number.parseInt(cubeMatch[1], 10) || 20) };
  }
  const sphereMatch =
    text.match(/(\d+)[\s-]*(?:foot|ft\.?)[\s-]*(?:radius[,\s]+\d+[\s-]*(?:foot|ft\.?)[\s-]*high\s+)?(?:sphere|cylinder|emanation)/i) ??
    text.match(/(\d+)[\s-]*(?:foot|ft\.?)[\s-]*(?:radius\s+)?(?:sphere|cylinder|emanation)/i) ??
    text.match(/(?:sphere|cylinder|emanation)\s+with\s+a\s+(\d+)[\s-]*(?:foot|ft\.?)[\s-]*radius/i) ??
    text.match(/(?:radius\s+of\s+|within\s+)(\d+)[\s-]*(?:foot|ft\.?)/i);
  if (sphereMatch?.[1]) {
    return { kind: 'sphere', radiusFeet: Math.max(5, Number.parseInt(sphereMatch[1], 10) || 20) };
  }
  return null;
}

/**
 * The direction of a cone or line from its origin cell toward another cell, in degrees (0 = east, 90 = south,
 * the way the map's y axis runs), snapped to `snap` degree steps. Same cell: undefined (keep the old angle).
 */
export function aimAngleDeg(from: { x: number; y: number }, to: { x: number; y: number }, snap = 45): number | undefined {
  if (from.x === to.x && from.y === to.y) return undefined;
  const deg = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
  return ((Math.round(deg / snap) * snap) % 360 + 360) % 360;
}

/**
 * Returns all visible combatants whose grid footprint overlaps the given AoE template.
 */
export function getCombatantsInAoe(
  tpl: AoePlacement,
  combatants: CombatantNode[],
  gridFeet = 5
): CombatantNode[] {
  const stepFeet = Math.max(1, gridFeet);
  const sizeCells = tpl.radiusFeet / stepFeet;
  const originX = tpl.x + 0.5;
  const originY = tpl.y + 0.5;
  const angleRad = ((tpl.angleDeg ?? 0) * Math.PI) / 180;
  const dirX = Math.cos(angleRad);
  const dirY = Math.sin(angleRad);

  return combatants.filter((node) => {
    if (node.hidden || node.x === undefined || node.y === undefined) return false;
    const span = sizeToGridCells(node.size);
    const nx = node.x;
    const ny = node.y;

    if (tpl.kind === 'sphere') {
      const closestX = Math.max(nx, Math.min(originX, nx + span));
      const closestY = Math.max(ny, Math.min(originY, ny + span));
      const horizCells = Math.hypot(closestX - originX, closestY - originY);
      const dzCells = Math.abs(node.elevationFeet ?? 0) / stepFeet;
      // Match 5e grid Chebyshev 3D metric used by measure3dDistanceFeet.
      const dist = Math.max(horizCells, dzCells);
      return dist <= sizeCells + 0.05;
    }

    if (tpl.kind === 'cube') {
      const elevCells = Math.abs(node.elevationFeet ?? 0) / stepFeet;
      if (elevCells > sizeCells + 0.05) return false;
      return (
        nx + span > tpl.x &&
        nx < tpl.x + sizeCells &&
        ny + span > tpl.y &&
        ny < tpl.y + sizeCells
      );
    }

    // a cone or line starts at its caster, who is not in it: skip the token standing on the starting cell
    if (tpl.x >= nx && tpl.x < nx + span && tpl.y >= ny && tpl.y < ny + span) return false;

    // Check each occupied grid cell so Large/Gargantuan tokens clipped on an edge are hit.
    for (let cy = ny; cy < ny + span; cy++) {
      for (let cx = nx; cx < nx + span; cx++) {
        const dx = cx + 0.5 - originX;
        const dy = cy + 0.5 - originY;
        const proj = dx * dirX + dy * dirY;
        const perp = Math.abs(-dx * dirY + dy * dirX);
        if (tpl.kind === 'line') {
          if (proj >= -0.25 && proj <= sizeCells + 0.25 && perp <= 0.65) return true;
        } else {
          if (proj >= 0 && proj <= sizeCells + 0.25 && perp <= Math.max(0.5, proj * 0.55)) return true;
        }
      }
    }
    return false;
  });
}

/** The range an entry states for itself; undefined when the text names none. */
function statedRange(text: string | undefined): { normalFeet: number; longFeet?: number } | undefined {
  if (!text) return undefined;
  if (/^\s*(self|sight|unlimited|special)\b/i.test(text)) return { normalFeet: Number.POSITIVE_INFINITY };
  if (/^\s*touch\b/i.test(text)) return { normalFeet: 5 };
  const pair = /(\d+)\s*\/\s*(\d+)/.exec(text);
  if (pair) return { normalFeet: Math.max(5, Number(pair[1])), longFeet: Math.max(5, Number(pair[2])) };
  const miles = /(\d+)\s*miles?\b/i.exec(text);
  if (miles) return { normalFeet: Number(miles[1]) * 5280 };
  const feet = /(\d+)\s*(?:ft\.?|feet|foot)/i.exec(text);
  return feet ? { normalFeet: Math.max(5, Number(feet[1])) } : undefined;
}

export function parseAttackRangeFeet(act: {
  name?: string;
  description?: string;
  range?: string;
  /** From the entry's own data (`attackRangeOf`): it comes before anything read out of the description. */
  attackRange?: string;
}): { normalFeet: number; longFeet?: number } {
  const stated = statedRange(act.attackRange);
  if (stated) return stated;
  // "reach 5 ft. or range 120 ft.": the longer one
  const either = /reach\s*\d+\s*(?:ft\.?|feet)?,?\s*or\s*range\s*(\d+(?:\s*\/\s*\d+)?\s*(?:ft\.?|feet))/i.exec(act.description ?? '');
  if (either) return statedRange(either[1]) ?? { normalFeet: 5 };
  const rangeStr = act.range ?? '';
  const statedFromRange = statedRange(rangeStr);
  if (statedFromRange) return statedFromRange;
  const descStr = act.description ?? '';
  if (/\bself\b/i.test(rangeStr)) {
    return { normalFeet: Number.POSITIVE_INFINITY };
  }
  const slashMatch =
    rangeStr.match(/(\d+)\s*\/\s*(\d+)\s*(?:ft\.?|feet)?/i) ??
    descStr.match(/(\d+)\s*\/\s*(\d+)\s*(?:ft\.?|feet)\b/i) ??
    descStr.match(/\b(?:ammunition|thrown|range)\b[^\d]{0,12}(\d+)\s*\/\s*(\d+)/i);
  if (slashMatch?.[1] && slashMatch[2]) {
    return {
      normalFeet: Math.max(5, Number.parseInt(slashMatch[1], 10) || 30),
      longFeet: Math.max(5, Number.parseInt(slashMatch[2], 10) || 120),
    };
  }
  const text = `${rangeStr} ${descStr}`;
  const reachMatch = text.match(/reach\s*(\d+)\s*(?:ft\.?|feet)?/i);
  if (reachMatch?.[1]) {
    return { normalFeet: Math.max(5, Number.parseInt(reachMatch[1], 10) || 10) };
  }
  const rangeMatch = text.match(/(\d+)\s*(?:ft\.?|feet)\b/i);
  if (rangeMatch?.[1]) {
    return { normalFeet: Math.max(5, Number.parseInt(rangeMatch[1], 10) || 30) };
  }
  return { normalFeet: 5 };
}

export function measureGridDistanceFeet(
  a: Pick<CombatantNode, 'x' | 'y' | 'size' | 'elevationFeet'>,
  b: Pick<CombatantNode, 'x' | 'y' | 'size' | 'elevationFeet'>,
  gridFeet = 5
): number {
  const ax = a.x ?? 0;
  const ay = a.y ?? 0;
  const aSpan = sizeToGridCells(a.size);
  const bx = b.x ?? 0;
  const by = b.y ?? 0;
  const bSpan = sizeToGridCells(b.size);

  const dx = Math.max(0, bx - (ax + aSpan - 1), ax - (bx + bSpan - 1));
  const dy = Math.max(0, by - (ay + aSpan - 1), ay - (by + bSpan - 1));
  const dz = Math.abs((a.elevationFeet ?? 0) - (b.elevationFeet ?? 0));
  return Math.max(Math.max(dx, dy) * gridFeet, dz);
}

/**
 * Computes movement cost in feet from `from` to `to` along a Chebyshev grid path,
 * charging 2× `gridFeet` for every entered cell whose terrain kind is `'difficult'` or `'water'`.
 */
export function computeMoveCostFeet(
  from: { x: number; y: number },
  to: { x: number; y: number },
  terrainCells: readonly { x: number; y: number; kind: string }[] = [],
  gridFeet = 5,
  elevationFeet = 0,
  hasSwimSpeed = false,
  squeezing = false
): { costFeet: number; difficultSquares: number } {
  if (from.x === to.x && from.y === to.y) {
    return { costFeet: 0, difficultSquares: 0 };
  }
  const ignoreDifficult = elevationFeet > 0;
  const difficultSet = ignoreDifficult
    ? new Set<string>()
    : new Set(
        terrainCells
          .filter((cell) => cell.kind === 'difficult' || (!hasSwimSpeed && cell.kind === 'water'))
          .map((cell) => `${cell.x},${cell.y}`)
      );
  let cx = from.x;
  let cy = from.y;
  let costFeet = 0;
  let difficultSquares = 0;
  const squeezingExtra = squeezing ? gridFeet : 0;
  const maxSteps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
  for (let step = 0; step < maxSteps; step++) {
    cx += Math.sign(to.x - cx);
    cy += Math.sign(to.y - cy);
    if (difficultSet.has(`${cx},${cy}`)) {
      difficultSquares += 1;
      costFeet += gridFeet * 2 + squeezingExtra;
    } else {
      costFeet += gridFeet + squeezingExtra;
    }
  }
  return { costFeet, difficultSquares };
}

export function checkLineOfSightAndCover(
  attacker: Pick<CombatantNode, 'x' | 'y' | 'size' | 'elevationFeet'>,
  target: Pick<CombatantNode, 'x' | 'y' | 'size' | 'elevationFeet'>,
  encounter: CombatEncounterState
): { obscuredOrCover: boolean; reason?: string } {
  if (
    attacker.x === undefined ||
    attacker.y === undefined ||
    target.x === undefined ||
    target.y === undefined
  ) {
    return { obscuredOrCover: false };
  }
  const fogSet = new Set(encounter.map?.fogCells ?? []);
  const wallHeights = new Map<string, number>();
  for (const c of encounter.map?.terrainCells ?? []) {
    if (cellBlocksSight(c)) {
      const h = (c as { heightFeet?: number }).heightFeet ?? 10;
      wallHeights.set(`${c.x},${c.y}`, h);
    }
  }

  const tSpan = sizeToGridCells(target.size);
  for (let dy = 0; dy < tSpan; dy++) {
    for (let dx = 0; dx < tSpan; dx++) {
      if (fogSet.has(`${target.x + dx},${target.y + dy}`)) {
        return { obscuredOrCover: true, reason: 'Obscured' };
      }
    }
  }

  const minElev = Math.min(attacker.elevationFeet ?? 0, target.elevationFeet ?? 0);
  const aSpan = sizeToGridCells(attacker.size);
  const x0 = attacker.x + Math.floor(aSpan / 2);
  const y0 = attacker.y + Math.floor(aSpan / 2);
  const x1 = target.x + Math.floor(tSpan / 2);
  const y1 = target.y + Math.floor(tSpan / 2);
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));

  for (let i = 1; i < steps; i++) {
    const cx = Math.round(x0 + ((x1 - x0) * i) / steps);
    const cy = Math.round(y0 + ((y1 - y0) * i) / steps);
    const wallH = wallHeights.get(`${cx},${cy}`);
    if (wallH !== undefined && minElev < wallH) {
      return { obscuredOrCover: true, reason: 'Cover / Wall' };
    }
  }

  return { obscuredOrCover: false };
}

export function measure3dDistanceFeet(
  a: Pick<CombatantNode, 'x' | 'y' | 'size' | 'elevationFeet'>,
  b: Pick<CombatantNode, 'x' | 'y' | 'size' | 'elevationFeet'>,
  gridFeet = 5
): number {
  const horiz = measureGridDistanceFeet(a, b, gridFeet);
  const vert = Math.abs((a.elevationFeet ?? 0) - (b.elevationFeet ?? 0));
  return Math.max(horiz, vert);
}

export interface RangeAndCoverInfo {
  distanceFeet: number;
  rangeStatus: 'in_range' | 'long_range' | 'out_of_range';
  cover: 'none' | 'half' | 'three_quarters' | 'total';
  acBonus: 0 | 2 | 5;
}

export function computeRangeAndCover(
  attacker: Pick<CombatantNode, 'x' | 'y' | 'size' | 'elevationFeet'>,
  target: Pick<CombatantNode, 'x' | 'y' | 'size' | 'elevationFeet'>,
  encounter: CombatEncounterState,
  activity?: { name?: string; description?: string; range?: string; attackRange?: string }
): RangeAndCoverInfo {
  const gridFeet = encounter.map?.gridFeet ?? 5;
  const distanceFeet = measure3dDistanceFeet(attacker, target, gridFeet);
  let rangeStatus: RangeAndCoverInfo['rangeStatus'] = 'in_range';
  if (activity) {
    const spec = parseAttackRangeFeet(activity);
    if (distanceFeet > (spec.longFeet ?? spec.normalFeet)) {
      rangeStatus = 'out_of_range';
    } else if (spec.longFeet && distanceFeet > spec.normalFeet) {
      rangeStatus = 'long_range';
    }
  }

  let wallHits = 0;
  if (
    attacker.x !== undefined &&
    attacker.y !== undefined &&
    target.x !== undefined &&
    target.y !== undefined
  ) {
    const minElev = Math.min(attacker.elevationFeet ?? 0, target.elevationFeet ?? 0);
    const wallHeights = new Map<string, number>();
    for (const c of encounter.map?.terrainCells ?? []) {
      if (cellBlocksSight(c)) {
        const h = (c as { heightFeet?: number }).heightFeet ?? 10;
        wallHeights.set(`${c.x},${c.y}`, h);
      }
    }
    const aSpan = sizeToGridCells(attacker.size);
    const tSpan = sizeToGridCells(target.size);
    const x0 = attacker.x + Math.floor(aSpan / 2);
    const y0 = attacker.y + Math.floor(aSpan / 2);
    const x1 = target.x + Math.floor(tSpan / 2);
    const y1 = target.y + Math.floor(tSpan / 2);
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    const hitCells = new Set<string>();
    for (let i = 1; i < steps; i++) {
      const cx = Math.round(x0 + ((x1 - x0) * i) / steps);
      const cy = Math.round(y0 + ((y1 - y0) * i) / steps);
      const key = `${cx},${cy}`;
      const wallH = wallHeights.get(key);
      if (wallH !== undefined && minElev < wallH) hitCells.add(key);
    }
    wallHits = hitCells.size;
  }

  const cover: RangeAndCoverInfo['cover'] =
    wallHits >= 3 ? 'total' : wallHits === 2 ? 'three_quarters' : wallHits === 1 ? 'half' : 'none';
  const acBonus: RangeAndCoverInfo['acBonus'] =
    cover === 'three_quarters' ? 5 : cover === 'half' ? 2 : 0;

  return { distanceFeet, rangeStatus, cover, acBonus };
}

export interface DragMovementInfo {
  moveCostFeet: number;
  usedMovementFeet: number;
  totalMoveFeet: number;
  maxSpeedFeet: number;
  overBudget: boolean;
  oaThreats: string[];
}

export interface GridPoint {
  x: number;
  y: number;
}

/**
 * Normalizes a movement path so its first point always matches `start` and its
 * last point always matches `end`. Falls back to `[start, end]` when no
 * multi-point path is provided (or `[]` when `start` equals `end`).
 */
export function resolveMovePath(
  start: GridPoint,
  end: GridPoint,
  rawPath?: readonly GridPoint[]
): GridPoint[] {
  if (rawPath && rawPath.length >= 2) {
    const anchored = [...rawPath];
    if (anchored[0]!.x !== start.x || anchored[0]!.y !== start.y) anchored.unshift(start);
    const last = anchored[anchored.length - 1]!;
    if (last.x !== end.x || last.y !== end.y) anchored.push(end);
    return anchored;
  }
  return start.x !== end.x || start.y !== end.y ? [start, end] : [];
}

/**
 * Computes cumulative movement cost, speed budget, and opportunity attack threats
 * along a multi-leg path of grid points (origin -> waypoint(s) -> destination).
 */
export function computePathMovementAndOa(
  node: CombatantNode,
  points: readonly GridPoint[],
  encounter: CombatEncounterState,
  baseSpeedFeet?: number
): DragMovementInfo {
  const gridFeet = encounter.map?.gridFeet ?? 5;
  const maxSpeedFeet = (baseSpeedFeet ?? node.speedFeet ?? 30) * (node.dashed ? 2 : 1);
  const ignoreDifficult = (node.elevationFeet ?? 0) > 0;
  const hasSwimSpeed = /\bswim\b/i.test(node.monsterMeta?.speeds ?? '');
  const difficultSet = ignoreDifficult
    ? new Set<string>()
    : new Set(
        (encounter.map?.terrainCells ?? [])
          .filter((c) => c.kind === 'difficult' || (!hasSwimSpeed && c.kind === 'water'))
          .map((c) => `${c.x},${c.y}`)
      );

  let moveCostFeet = 0;
  const squeezingMult = evaluateSqueezing(node).moveCostMultiplier;
  const oaThreatIds = new Set<string>();
  const oaThreats: string[] = [];
  const moverIsMonster = isMonsterSide(node, encounter.combatants);
  const eligibleReactors = encounter.combatants.filter((other) => {
    if (
      other.id === node.id ||
      other.hidden ||
      other.hp.current <= 0 ||
      other.x === undefined ||
      other.y === undefined ||
      other.turnEconomyUsed?.reaction
    ) {
      return false;
    }
    if (moverIsMonster === isMonsterSide(other, encounter.combatants)) return false;
    return !other.conditions.some((c) =>
      /blinded|incapacitated|stunned|paralyzed|unconscious|petrified/i.test(c)
    );
  });

  for (let p = 0; p + 1 < points.length; p++) {
    const from = points[p]!;
    const to = points[p + 1]!;
    let cx = from.x;
    let cy = from.y;
    const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
    const wasInReach = new Set<string>();
    for (const other of eligibleReactors) {
      if (measureGridDistanceFeet({ ...node, x: cx, y: cy }, other, gridFeet) <= gridFeet) {
        wasInReach.add(other.id);
      }
    }
    for (let i = 1; i <= steps; i++) {
      cx += Math.sign(to.x - cx);
      cy += Math.sign(to.y - cy);
      const difficultExtra = difficultSet.has(`${cx},${cy}`) ? gridFeet : 0;
      const squeezingExtra = (squeezingMult - 1) * gridFeet;
      moveCostFeet += gridFeet + difficultExtra + squeezingExtra;
      for (const other of eligibleReactors) {
        const dist = measureGridDistanceFeet({ ...node, x: cx, y: cy }, other, gridFeet);
        if (dist <= gridFeet) {
          wasInReach.add(other.id);
        } else if (wasInReach.has(other.id)) {
          wasInReach.delete(other.id);
          if (!oaThreatIds.has(other.id)) {
            oaThreatIds.add(other.id);
            oaThreats.push(other.name);
          }
        }
      }
    }
  }

  const usedMovementFeet = node.movementUsedFeet ?? 0;
  const totalMoveFeet = usedMovementFeet + moveCostFeet;

  return {
    moveCostFeet,
    usedMovementFeet,
    totalMoveFeet,
    maxSpeedFeet,
    overBudget: totalMoveFeet > maxSpeedFeet,
    oaThreats,
  };
}

export function computeDragMovementAndOa(
  node: CombatantNode,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  encounter: CombatEncounterState,
  baseSpeedFeet?: number
): DragMovementInfo {
  return computePathMovementAndOa(
    node,
    [
      { x: fromX, y: fromY },
      { x: toX, y: toY },
    ],
    encounter,
    baseSpeedFeet
  );
}

/** Characters, their companions and NPCs on one side, monsters on the other. */
const isMonsterSide = (c: CombatantNode, all: readonly CombatantNode[]): boolean => {
  if (c.kind === 'monster') return true;
  if (c.kind === 'summon' && c.ownerId) {
    const owner = all.find((o) => o.id === c.ownerId);
    if (owner) return owner.kind === 'monster';
  }
  return false;
};

/**
 * Odd-r offset hex grid distance in feet (for hex-crawl and hex tactical maps).
 */
export function measureHexDistanceFeet(
  a: { x: number; y: number },
  b: { x: number; y: number },
  gridFeet = 5
): number {
  const toCube = (col: number, row: number) => {
    const x = col - Math.floor((row - (row & 1)) / 2);
    const z = row;
    const y = -x - z;
    return { x, y, z };
  };
  const ca = toCube(a.x, a.y);
  const cb = toCube(b.x, b.y);
  const hexSteps = Math.max(Math.abs(ca.x - cb.x), Math.abs(ca.y - cb.y), Math.abs(ca.z - cb.z));
  return hexSteps * Math.max(1, gridFeet);
}

/**
 * Returns persistent hazard templates triggered when `node` moves into a zone (`timing === 'move'`)
 * or starts/ends its turn inside one (`timing === 'start_turn' | 'end_turn'`).
 */
export function collectTriggeredHazards(
  node: CombatantNode,
  prevPos: { x: number; y: number } | undefined,
  templates: readonly NonNullable<CombatEncounterState['map']>['templates'][number][],
  gridFeet = 5,
  timing: 'move' | 'start_turn' | 'end_turn' = 'move'
): Array<NonNullable<CombatEncounterState['map']>['templates'][number]> {
  if (node.hidden || node.hp.current <= 0 || node.x === undefined || node.y === undefined) return [];
  const out: Array<NonNullable<CombatEncounterState['map']>['templates'][number]> = [];
  for (const tpl of templates) {
    const h = tpl.hazard;
    if (!h) continue;
    if (timing === 'move' && h.triggerOn !== 'enter_or_start') continue;
    if (timing === 'start_turn' && h.triggerOn !== 'enter_or_start' && h.triggerOn !== 'start_turn') continue;
    if (timing === 'end_turn' && h.triggerOn !== 'end_turn') continue;
    const nowInside = getCombatantsInAoe(tpl, [node], gridFeet).length > 0;
    if (!nowInside) continue;
    if (timing === 'move' && prevPos) {
      const wasInside = getCombatantsInAoe(tpl, [{ ...node, x: prevPos.x, y: prevPos.y }], gridFeet).length > 0;
      if (wasInside) continue;
    }
    out.push(tpl);
  }
  return out;
}

/** Whether this attack on this target is a ranged one: a thrown weapon within reach is swung, not thrown. */
export function isRangedAttack(activity: { name?: string; description?: string; attackRange?: string }, distanceFeet: number): boolean {
  const text = activity.attackRange ?? activity.description ?? '';
  const reach = /\breach\s*(\d+)/i.exec(text);
  if (reach) return distanceFeet > Number(reach[1]) && /\brange\b/i.test(text);
  return parseAttackRangeFeet(activity).normalFeet > 5;
}

/** The enemy within 5 feet that makes a ranged attack hard: one that can see the attacker and can act. */
export function enemyBeside(
  attacker: CombatantNode,
  combatants: readonly CombatantNode[],
  gridFeet = 5,
  encounter?: CombatEncounterState
): CombatantNode | undefined {
  if (attacker.x === undefined || attacker.y === undefined) return undefined;
  const side = isMonsterSide(attacker, combatants);
  return combatants.find(
    (c) =>
      c.id !== attacker.id &&
      c.x !== undefined &&
      c.y !== undefined &&
      c.hp.current > 0 &&
      !c.hidden &&
      isMonsterSide(c, combatants) !== side &&
      !c.conditions.some((x) => /^(blinded|incapacitated|paralyzed|petrified|stunned|unconscious)$/i.test(x)) &&
      measureGridDistanceFeet(attacker, c, gridFeet) <= 5 &&
      (!encounter || !checkLineOfSightAndCover(c, attacker, encounter).obscuredOrCover)
  );
}

/** "Out of range (65 ft > 60 ft)" when the target is too far for the activity; undefined when in range or not on the map. */
export function outOfRange(
  attacker: CombatantNode | undefined,
  target: CombatantNode,
  activity: { name?: string; description?: string; attackRange?: string },
  gridFeet = 5
): string | undefined {
  if (!attacker || attacker.x === undefined || attacker.y === undefined || target.x === undefined || target.y === undefined) return undefined;
  const spec = parseAttackRangeFeet(activity);
  const max = spec.longFeet ?? spec.normalFeet;
  const dist = measure3dDistanceFeet(attacker, target, gridFeet);
  return dist > max ? `Out of range (${dist} ft > ${max} ft)` : undefined;
}

/** A feat that says shooting beside an enemy is no trouble ("Being within 5 feet of a hostile creature doesn't impose disadvantage"). */
export function ignoresEnemyBeside(items: ReadonlyArray<{ category: string; entries: unknown[] }>): boolean {
  return items.some((i) => (i.category === 'feat' || i.category === 'feature') && i.entries.some((e) => typeof e === 'string' && /within 5 (?:feet|ft\.?) of (?:a hostile creature|an enemy)[^.]*(?:doesn['’]t|does not)[^.]*disadvantage/i.test(e)));
}
