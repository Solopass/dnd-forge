/**
 * Pure grid spawn-formation calculator for the Encounter Builder.
 * Computes collision-free battlemap coordinates for newly spawned monsters.
 */

export type SpawnFormation = 'cluster' | 'line' | 'ambush' | 'flank';

export interface GridPoint {
  x: number;
  y: number;
}

export interface SpawnFormationOptions {
  count: number;
  formation: SpawnFormation;
  cols?: number;
  rows?: number;
  occupied?: readonly GridPoint[];
  /** Approximate center of the party (used by ambush & flank formations). */
  partyAnchor?: GridPoint;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function keyOf(x: number, y: number): string {
  return `${x},${y}`;
}

/**
 * Finds the nearest unoccupied in-bounds cell to `(idealX, idealY)` using
 * deterministic Chebyshev ring expansion. Falls back to the clamped ideal cell
 * only when the entire board is full.
 */
function claimNearestFree(
  idealX: number,
  idealY: number,
  cols: number,
  rows: number,
  used: Set<string>
): GridPoint {
  const cx = clamp(Math.round(idealX), 0, cols - 1);
  const cy = clamp(Math.round(idealY), 0, rows - 1);
  if (!used.has(keyOf(cx, cy))) {
    used.add(keyOf(cx, cy));
    return { x: cx, y: cy };
  }
  const maxRadius = Math.max(cols, rows);
  for (let r = 1; r <= maxRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
        const k = keyOf(nx, ny);
        if (!used.has(k)) {
          used.add(k);
          return { x: nx, y: ny };
        }
      }
    }
  }
  return { x: cx, y: cy };
}

/**
 * Computes deterministic, collision-free grid coordinates for `count` spawned monsters
 * in one of four tactical formations:
 * - `cluster`: tight pack on the monster side of the map
 * - `line`: vertical battle line facing the party
 * - `ambush`: ring surrounding `partyAnchor`
 * - `flank`: split pincer squads above and below the party's side
 */
export function computeSpawnFormation(opts: SpawnFormationOptions): GridPoint[] {
  const count = Math.max(0, Math.floor(opts.count));
  if (count === 0) return [];

  const cols = Math.max(2, Math.floor(opts.cols ?? 20));
  const rows = Math.max(2, Math.floor(opts.rows ?? 12));
  const used = new Set<string>();
  for (const p of opts.occupied ?? []) {
    used.add(keyOf(Math.round(p.x), Math.round(p.y)));
  }

  const partyX = clamp(Math.round(opts.partyAnchor?.x ?? Math.floor(cols * 0.2)), 0, cols - 1);
  const partyY = clamp(Math.round(opts.partyAnchor?.y ?? Math.floor(rows / 2)), 0, rows - 1);
  const monsterSideX = partyX < cols / 2 ? Math.floor(cols * 0.7) : Math.floor(cols * 0.25);
  const midY = Math.floor(rows / 2);

  const out: GridPoint[] = [];

  if (opts.formation === 'cluster') {
    const width = Math.max(2, Math.ceil(Math.sqrt(count)));
    const startX = clamp(monsterSideX - Math.floor(width / 2), 0, cols - 1);
    const height = Math.ceil(count / width);
    const startY = clamp(midY - Math.floor(height / 2), 0, rows - 1);
    for (let i = 0; i < count; i++) {
      const ix = startX + (i % width);
      const iy = startY + Math.floor(i / width);
      out.push(claimNearestFree(ix, iy, cols, rows, used));
    }
    return out;
  }

  if (opts.formation === 'line') {
    const stepDir = partyX < cols / 2 ? 1 : -1;
    for (let i = 0; i < count; i++) {
      const colOffset = Math.floor(i / rows) * stepDir;
      const rowIdx = i % rows;
      // Alternating center-outward vertical placement: 0, -1, +1, -2, +2...
      const signedOffset = rowIdx === 0 ? 0 : Math.ceil(rowIdx / 2) * (rowIdx % 2 === 1 ? -1 : 1);
      out.push(claimNearestFree(monsterSideX + colOffset, midY + signedOffset, cols, rows, used));
    }
    return out;
  }

  if (opts.formation === 'ambush') {
    const radius = Math.max(2, Math.min(4, Math.floor(Math.min(cols, rows) / 3)));
    for (let i = 0; i < count; i++) {
      const angle = (2 * Math.PI * i) / count;
      const ix = partyX + Math.round(Math.cos(angle) * radius);
      const iy = partyY + Math.round(Math.sin(angle) * radius);
      out.push(claimNearestFree(ix, iy, cols, rows, used));
    }
    return out;
  }

  // 'flank': two pincer squads positioned above and below the party's side
  const topY = clamp(Math.floor(rows * 0.15), 0, rows - 1);
  const botY = clamp(Math.floor(rows * 0.85), 0, rows - 1);
  const flankX = clamp(Math.round((partyX + monsterSideX) / 2), 0, cols - 1);
  for (let i = 0; i < count; i++) {
    const isTop = i % 2 === 0;
    const squadIdx = Math.floor(i / 2);
    const ix = flankX + (squadIdx % 3) - 1;
    const iy = isTop ? topY + Math.floor(squadIdx / 3) : botY - Math.floor(squadIdx / 3);
    out.push(claimNearestFree(ix, iy, cols, rows, used));
  }
  return out;
}
