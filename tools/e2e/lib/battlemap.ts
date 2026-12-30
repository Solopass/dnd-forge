// Battlemap helpers: the map is an SVG whose viewBox is cols*50 x rows*50 (50 px cells); tokens are <g> with a <title> "Name (SIZE) • HP .. • AC ..".
import type { Locator, Page } from 'playwright-core';

const CELL = 50;

export const mapSvg = (page: Page): Locator => page.locator('svg.battlemap__svg').first();

export interface Grid {
  cols: number;
  rows: number;
  /** Screen pixels per cell. */
  px: number;
  left: number;
  top: number;
}

export async function grid(page: Page): Promise<Grid> {
  const svg = mapSvg(page);
  const vb = (await svg.getAttribute('viewBox'))!.split(' ').map(Number);
  const box = (await svg.boundingBox())!;
  const cols = vb[2]! / CELL;
  const rows = vb[3]! / CELL;
  return { cols, rows, px: box.width / cols, left: box.x, top: box.y };
}

/** Screen point at the centre of a cell. */
export async function cellPoint(page: Page, col: number, row: number): Promise<{ x: number; y: number }> {
  const g = await grid(page);
  return { x: g.left + (col + 0.5) * g.px, y: g.top + (row + 0.5) * g.px };
}

const token = (page: Page, name: string): Locator =>
  mapSvg(page)
    .locator('g:has(> title)')
    .filter({ has: page.locator(`title:text-matches("^${name} (?:\\\\(|•)")`) })
    .first();

/** The cell a token sits on (from its SVG circle coordinates), or null when it is not drawn (hidden by fog / darkness). */
export async function tokenCell(page: Page, name: string): Promise<{ col: number; row: number } | null> {
  const t = token(page, name);
  if ((await t.count()) === 0) return null;
  const attrs = await t.evaluate((el) => {
    const circle = el.querySelector('circle');
    if (circle) {
      const cx = Number(circle.getAttribute('cx'));
      const cy = Number(circle.getAttribute('cy'));
      if (Number.isFinite(cx) && Number.isFinite(cy)) return { cx, cy };
    }
    return null;
  });
  if (attrs) {
    return { col: Math.floor(attrs.cx / CELL), row: Math.floor(attrs.cy / CELL) };
  }
  const g = await grid(page);
  const r = (await t.evaluate((el) => {
    const b = (el.querySelector('text') ?? el).getBoundingClientRect(); // fallback: initials in the middle of the token
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  })) as { x: number; y: number };
  return { col: Math.floor((r.x - g.left) / g.px), row: Math.floor((r.y - g.top) / g.px) };
}

export async function tokenNames(page: Page): Promise<string[]> {
  return (await mapSvg(page).locator('g:has(> title) > title').allTextContents()).map((t) => t.split(' (')[0]!.split(' •')[0]!);
}

/**
 * Press on the token, move to a cell in steps, release. To be safe the target point is measured again after the press.
 */
export async function dragToken(
  page: Page,
  name: string,
  col: number,
  row: number,
  opts?: { altKey?: boolean }
): Promise<void> {
  const from = await tokenCell(page, name);
  if (!from) throw new Error(`token ${name} is not on the map`);
  const a = await cellPoint(page, from.col, from.row);
  if (opts?.altKey) await page.keyboard.down('Alt');
  try {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(a.x + 3, a.y + 3);
    await page.waitForTimeout(150);
    const b = await cellPoint(page, col, row);
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
    await page.mouse.move(b.x, b.y, { steps: 4 });
    await page.mouse.up();
  } finally {
    if (opts?.altKey) await page.keyboard.up('Alt');
  }
}

/** Click the centre of a token on the battlemap to select or target it. */
export async function clickToken(page: Page, name: string): Promise<void> {
  const from = await tokenCell(page, name);
  if (!from) throw new Error(`token ${name} is not on the map`);
  const pt = await cellPoint(page, from.col, from.row);
  await page.mouse.click(pt.x, pt.y);
}

/** Read a token's SVG `<title>` tooltip text (contains name, HP/status, AC on DM view, and effective speed). */
export async function tokenTitle(page: Page, name: string): Promise<string> {
  return (await token(page, name).locator('> title').textContent()) ?? '';
}

/** DM: open the Battlemap from the combat drawer (it shows inline in the DM layout). */
export async function openBattlemap(page: Page): Promise<void> {
  await page.locator('.combat-drawer').getByRole('button', { name: 'Battlemap' }).click();
  await mapSvg(page).waitFor({ state: 'visible', timeout: 10_000 });
}

export const mapToolsPanel = (page: Page): Locator => page.getByRole('group', { name: 'Map tools' });

const BRUSH_LABELS = {
  fog_paint: 'Fog Paint',
  fog_reveal: 'Fog Reveal',
  wall: 'Wall',
  door: 'Door',
  window: 'Window',
  secret: 'Secret Door',
  difficult: 'Difficult',
  water: 'Water',
  erase_terrain: 'Erase',
} as const;

export type TerrainBrush = keyof typeof BRUSH_LABELS;

const LIGHT_BRUSH_LABELS = {
  candle: 'Candle',
  torch: 'Torch',
  lantern: 'Lantern',
  brazier: 'Brazier',
} as const;

export type LightBrush = keyof typeof LIGHT_BRUSH_LABELS;

/** The "Map tools" popover: opens it when it is closed, returns nothing; callers then use the labelled selects and pill buttons in it. */
export async function openMapTools(page: Page): Promise<void> {
  const panel = mapToolsPanel(page);
  if (await panel.isVisible().catch(() => false)) return;
  await page.getByRole('button', { name: /^Map tools/ }).click();
  await panel.waitFor({ state: 'visible', timeout: 5000 });
}

/** Selects a fog or terrain brush pill inside the "Map tools" popover without toggling it off if already active. */
export async function selectBrush(page: Page, brush: TerrainBrush): Promise<void> {
  await openMapTools(page);
  const btn = mapToolsPanel(page).getByRole('button', { name: BRUSH_LABELS[brush], exact: true });
  if ((await btn.getAttribute('aria-pressed')) !== 'true') {
    await btn.click();
  }
}

/** Selects a map light brush pill inside the "Map tools" popover without toggling it off if already active. */
export async function selectLightBrush(page: Page, brush: LightBrush): Promise<void> {
  await openMapTools(page);
  const btn = mapToolsPanel(page).getByRole('button', { name: LIGHT_BRUSH_LABELS[brush], exact: true });
  if ((await btn.getAttribute('aria-pressed')) !== 'true') {
    await btn.click();
  }
}

/** Drag across the empty map from one cell to another (box select, ruler, wall painting). */
export async function dragCells(page: Page, from: [number, number], to: [number, number], steps = 4): Promise<void> {
  const a = await cellPoint(page, from[0], from[1]);
  const b = await cellPoint(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps });
  await page.mouse.move(b.x, b.y, { steps });
  await page.mouse.up();
}

/** Closes the "Map tools" popover (it covers the top right of the map) by clicking its button; the chosen brush stays active. */
export async function closeMapTools(page: Page): Promise<void> {
  const panel = mapToolsPanel(page);
  if (await panel.isVisible().catch(() => false)) {
    await page.getByRole('button', { name: /^Map tools/ }).click();
    await panel.waitFor({ state: 'hidden', timeout: 5000 });
  }
}
