import { AmbientLight, CombatantNode, MapLight, TerrainCell } from '../types/combat';
import { sizeToGridCells } from './dm-tools';

function isCellBlocked(x: number, y: number, wallSet: Set<string>): boolean {
  return wallSet.has(`${x},${y}`);
}

/**
 * Supercover / Bresenham-style grid raycast from (x0, y0) to (x1, y1).
 * The origin cell is always visible; any intermediate wall blocks further cells,
 * while the wall cell itself is visible (so players see the wall face).
 */
function hasLineOfSight(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  wallSet: Set<string>
): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  if (steps === 0) return true;

  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const cx = Math.round(x0 + dx * t);
    const cy = Math.round(y0 + dy * t);
    if (cx === x1 && cy === y1) return true;
    if (isCellBlocked(cx, cy, wallSet)) return false;
  }
  return true;
}

export interface VisionOptions {
  /** Light of cells no source reaches. Default `bright` (no lighting rules). */
  ambient?: AmbientLight;
  /** Lights placed on the map itself. Token lights come from the combatants. */
  lights?: MapLight[];
}

/** The lighting part of a battlemap's settings, as `computeVisionField` wants it. */
export function visionOptionsOf(
  map: { ambientLight?: AmbientLight; lights?: MapLight[] } | undefined
): VisionOptions {
  return { ambient: map?.ambientLight, lights: map?.lights };
}

export interface VisionField {
  /** Cells at least one viewer can see. */
  visible: Set<string>;
  /** Subset of `visible` that every viewer sees only as dim light. */
  dim: Set<string>;
}

/** "darkvision 60 ft., passive Perception 14" -> 60 (0 when absent). Also reads "Superior Darkvision". */
export function parseDarkvisionFeet(senses: string | undefined): number {
  if (!senses) return 0;
  const m = /darkvision\s*(\d{1,4})/i.exec(senses);
  return m?.[1] ? Number.parseInt(m[1], 10) : 0;
}

export function darkvisionOf(c: CombatantNode): number {
  return Math.max(0, c.darkvisionFeet ?? parseDarkvisionFeet(c.monsterMeta?.senses));
}

const LEVEL_DARK = 0;
const LEVEL_DIM = 1;
const LEVEL_BRIGHT = 2;
const EDGE = 0.35;

function ambientLevel(a: AmbientLight | undefined): number {
  return a === 'dark' ? LEVEL_DARK : a === 'dim' ? LEVEL_DIM : LEVEL_BRIGHT;
}

interface Source {
  x: number;
  y: number;
  brightCells: number;
  dimCells: number;
}

/** True when a terrain cell blocks line of sight (windows let sight pass; secret doors block until revealed and open). */
export function cellBlocksSight(cell: TerrainCell): boolean {
  if (cell.kind === 'wall') return true;
  if (cell.kind === 'door') return !cell.doorOpen;
  if (cell.kind === 'secret') return !(cell.revealed && cell.doorOpen);
  return false;
}

/** True when a terrain cell blocks token movement (windows block movement even though sight passes). */
export function cellBlocksMovement(cell: TerrainCell): boolean {
  if (cell.kind === 'wall' || cell.kind === 'window') return true;
  if (cell.kind === 'door') return !cell.doorOpen;
  if (cell.kind === 'secret') return !(cell.revealed && cell.doorOpen);
  return false;
}

function buildWallSet(terrainCells: TerrainCell[]): Set<string> {
  const wallSet = new Set<string>();
  for (const cell of terrainCells) {
    if (cellBlocksSight(cell)) {
      wallSet.add(`${cell.x},${cell.y}`);
    }
  }
  return wallSet;
}

function collectSources(combatants: CombatantNode[], lights: MapLight[], safeGridFeet: number): Source[] {
  const out: Source[] = [];
  for (const c of combatants) {
    // a hidden token's torch must not light the map (and so give its position away)
    if (c.hidden) continue;
    const bright = c.lightBrightFeet ?? 0;
    const dim = c.lightDimFeet ?? 0;
    if (bright <= 0 && dim <= 0) continue;
    const span = sizeToGridCells(c.size);
    out.push({
      x: Math.round((c.x ?? 0) + (span - 1) / 2),
      y: Math.round((c.y ?? 0) + (span - 1) / 2),
      brightCells: bright / safeGridFeet,
      dimCells: (bright + dim) / safeGridFeet,
    });
  }
  for (const l of lights) {
    if (l.brightFeet <= 0 && l.dimFeet <= 0) continue;
    out.push({
      x: l.x,
      y: l.y,
      brightCells: l.brightFeet / safeGridFeet,
      dimCells: (l.brightFeet + l.dimFeet) / safeGridFeet,
    });
  }
  return out;
}

let lastSig: string | null = null;
let lastField: VisionField | null = null;

function visionCacheKey(
  combatants: CombatantNode[],
  cols: number,
  rows: number,
  gridFeet: number,
  terrainCells: TerrainCell[],
  options: VisionOptions
): string {
  const cKey = combatants
    .map((c) => `${c.id}:${c.kind}:${c.x ?? 0},${c.y ?? 0}:${c.size ?? ''}:${c.hidden ? 1 : 0}:${c.hp.current}:${c.visionFeet ?? ''}:${c.darkvisionFeet ?? ''}:${c.monsterMeta?.senses ?? ''}:${c.lightBrightFeet ?? 0}:${c.lightDimFeet ?? 0}`)
    .join(';');
  const tKey = terrainCells
    .map((t) => `${t.x},${t.y}:${t.kind}:${t.doorOpen ? 1 : 0}:${t.revealed ? 1 : 0}`)
    .join(';');
  const lKey = (options.lights ?? [])
    .map((l) => `${l.x},${l.y}:${l.brightFeet}:${l.dimFeet}`)
    .join(';');
  return `${cols}x${rows}@${gridFeet}|${options.ambient ?? ''}|${cKey}|${tKey}|${lKey}`;
}

function cloneField(field: VisionField): VisionField {
  return { visible: new Set(field.visible), dim: new Set(field.dim) };
}

/**
 * What the party can see. A cell is seen when a viewer has line of sight to it, it is within the viewer's
 * range, and it is lit: by the ambient level, by a token or map light with line of sight to the cell (walls
 * and closed doors block light as well as sight), or within the viewer's darkvision (darkness reads as dim,
 * dim reads as bright). With ambient `bright` (the default) this is plain line-of-sight vision.
 * The last result is cached by input content signature and cloned on return so callers cannot mutate the cache.
 */
export function computeVisionField(
  combatants: CombatantNode[],
  cols: number,
  rows: number,
  gridFeet: number,
  terrainCells: TerrainCell[] = [],
  options: VisionOptions = {}
): VisionField {
  const sig = visionCacheKey(combatants, cols, rows, gridFeet, terrainCells, options);
  if (lastSig === sig && lastField) {
    return cloneField(lastField);
  }
  const field = computeVisionFieldUncached(combatants, cols, rows, gridFeet, terrainCells, options);
  lastSig = sig;
  lastField = cloneField(field);
  return field;
}

function computeVisionFieldUncached(
  combatants: CombatantNode[],
  cols: number,
  rows: number,
  gridFeet: number,
  terrainCells: TerrainCell[],
  options: VisionOptions
): VisionField {
  const visible = new Set<string>();
  const dim = new Set<string>();
  const viewers = combatants.filter(
    (c) => (c.kind === 'pc' || c.kind === 'summon') && !c.hidden && c.hp.current > 0
  );
  if (viewers.length === 0 || cols <= 0 || rows <= 0) return { visible, dim };

  const wallSet = buildWallSet(terrainCells);
  const safeGridFeet = Math.max(5, gridFeet || 5);
  const ambient = ambientLevel(options.ambient);

  // light level of every cell
  const light = new Uint8Array(cols * rows).fill(ambient);
  if (ambient < LEVEL_BRIGHT) {
    for (const src of collectSources(combatants, options.lights ?? [], safeGridFeet)) {
      const r = Math.ceil(src.dimCells + EDGE);
      const minX = Math.max(0, src.x - r);
      const maxX = Math.min(cols - 1, src.x + r);
      const minY = Math.max(0, src.y - r);
      const maxY = Math.min(rows - 1, src.y + r);
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const idx = y * cols + x;
          const current = light[idx] ?? LEVEL_DARK;
          if (current >= LEVEL_BRIGHT) continue;
          const dist = Math.hypot(x - src.x, y - src.y);
          let level = LEVEL_DARK;
          if (src.brightCells > 0 && dist <= src.brightCells + EDGE) level = LEVEL_BRIGHT;
          else if (dist <= src.dimCells + EDGE) level = LEVEL_DIM;
          if (level <= current) continue;
          if (hasLineOfSight(src.x, src.y, x, y, wallSet)) light[idx] = level;
        }
      }
    }
  }

  const best = new Uint8Array(cols * rows);
  for (const viewer of viewers) {
    const span = sizeToGridCells(viewer.size);
    const vx = (viewer.x ?? 0) + (span - 1) / 2;
    const vy = (viewer.y ?? 0) + (span - 1) / 2;
    const effectiveVisionFeet = Math.max(
      viewer.visionFeet ?? 60,
      darkvisionOf(viewer),
      (viewer.lightBrightFeet ?? 0) + (viewer.lightDimFeet ?? 0)
    );
    const radiusCells = Math.max(1, Math.ceil(effectiveVisionFeet / safeGridFeet));
    const darkvisionCells = darkvisionOf(viewer) / safeGridFeet;

    const minX = Math.max(0, Math.floor(vx - radiusCells));
    const maxX = Math.min(cols - 1, Math.ceil(vx + radiusCells));
    const minY = Math.max(0, Math.floor(vy - radiusCells));
    const maxY = Math.min(rows - 1, Math.ceil(vy + radiusCells));

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const dist = Math.hypot(x - vx, y - vy);
        if (dist > radiusCells + EDGE) continue;
        const idx = y * cols + x;
        let level = light[idx] ?? LEVEL_DARK;
        if (darkvisionCells > 0 && dist <= darkvisionCells + EDGE) level = Math.min(LEVEL_BRIGHT, level + 1);
        if (level === LEVEL_DARK || level <= (best[idx] ?? 0)) continue;
        if (hasLineOfSight(Math.round(vx), Math.round(vy), x, y, wallSet)) best[idx] = level;
      }
    }
  }

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const level = best[y * cols + x] ?? 0;
      if (level === LEVEL_DARK) continue;
      visible.add(`${x},${y}`);
      if (level === LEVEL_DIM) dim.add(`${x},${y}`);
    }
  }
  return { visible, dim };
}

/** Plain set of visible cells (see `computeVisionField`). Kept for callers that only need the set. */
export function computeVisibleCells(
  combatants: CombatantNode[],
  cols: number,
  rows: number,
  gridFeet: number,
  terrainCells: TerrainCell[] = [],
  options: VisionOptions = {}
): Set<string> {
  return computeVisionField(combatants, cols, rows, gridFeet, terrainCells, options).visible;
}
