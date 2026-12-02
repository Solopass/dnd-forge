/** Moving several tokens at once on the battlemap. Pure engine file. */

export interface GroupMember {
  id: string;
  x: number;
  y: number;
  /** Grid cells the token covers per side (1 medium, 2 large, ...). */
  span: number;
}

/**
 * Clamps one shared offset so that every member stays on the grid: the group keeps its shape and stops
 * when its edge token reaches the border. Returns whole cells.
 */
export function clampGroupMove(
  members: readonly GroupMember[],
  dx: number,
  dy: number,
  cols: number,
  rows: number
): { dx: number; dy: number } {
  if (members.length === 0) return { dx: 0, dy: 0 };
  let minDx = Number.NEGATIVE_INFINITY;
  let maxDx = Number.POSITIVE_INFINITY;
  let minDy = Number.NEGATIVE_INFINITY;
  let maxDy = Number.POSITIVE_INFINITY;
  for (const m of members) {
    minDx = Math.max(minDx, -m.x);
    maxDx = Math.min(maxDx, cols - m.span - m.x);
    minDy = Math.max(minDy, -m.y);
    maxDy = Math.min(maxDy, rows - m.span - m.y);
  }
  // a group wider than the grid cannot move on that axis
  const clamp = (v: number, lo: number, hi: number): number =>
    lo > hi ? 0 : Math.max(lo, Math.min(hi, Math.round(v)));
  return { dx: clamp(dx, minDx, maxDx), dy: clamp(dy, minDy, maxDy) };
}

/** Ids of the tokens inside a drag box (cell coordinates, inclusive); a token counts when any of its cells is inside. */
export function membersInBox(
  members: readonly GroupMember[],
  box: { x0: number; y0: number; x1: number; y1: number }
): string[] {
  const left = Math.min(box.x0, box.x1);
  const right = Math.max(box.x0, box.x1);
  const top = Math.min(box.y0, box.y1);
  const bottom = Math.max(box.y0, box.y1);
  return members
    .filter((m) => m.x <= right && m.x + m.span - 1 >= left && m.y <= bottom && m.y + m.span - 1 >= top)
    .map((m) => m.id);
}
