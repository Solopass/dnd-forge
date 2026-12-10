/**
 * Fit zoom for the battlemap. The map's zoom scales the grid's width as a fraction of the scroll area's width
 * (1 = grid as wide as the area), but a cell is never drawn narrower than `MIN_CELL_PX` at zoom 1, so the grid's
 * width at zoom 1 is `max(areaWidth, cols * MIN_CELL_PX)`. The grid keeps its cols:rows shape, so the whole grid
 * is visible when both its width and its height fit the area. Capped at 1 and at `MIN_FIT_ZOOM`; floored to
 * 2 decimals so it never rounds up into a scrollbar.
 */
export const MIN_FIT_ZOOM = 0.25;
export const MAX_FIT_ZOOM = 1;
export const MIN_CELL_PX = 32;

export function fitZoom(areaWidth: number, areaHeight: number, cols: number, rows: number): number {
  if (!(areaWidth > 0) || !(areaHeight > 0) || !(cols > 0) || !(rows > 0)) return MAX_FIT_ZOOM;
  const baseWidth = Math.max(areaWidth, cols * MIN_CELL_PX);
  const byWidth = areaWidth / baseWidth;
  const byHeight = (areaHeight * cols) / (rows * baseWidth);
  const zoom = Math.floor(Math.min(MAX_FIT_ZOOM, byWidth, byHeight) * 100) / 100;
  return Math.max(MIN_FIT_ZOOM, zoom);
}
