// Battlemap: drag a token, ruler, box select, walls and doors, darkness and vision, reload, and a cone aimed with a spell.
// Map facts (default 20 x 12 grid, 5 ft cells): Test Paladin starts at (1,1), Armorer Artificer (2,3), Dummy (12,2), Steam Mephit next to it.
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Page } from 'playwright-core';
import { check, closeSession, openApp, openSession, setRole, waitForStartup, type Session } from '../lib/app';
import { cellPoint, closeMapTools, dragCells, dragToken, mapSvg, openBattlemap, openMapTools, tokenCell, tokenNames } from '../lib/battlemap';
import { seeText, setRandom, setupCombat } from '../lib/combat';
import { closeDialogs } from '../lib/live';

let s: Session;
let page: Page;
beforeAll(async () => {
  s = await openSession();
  page = await openApp(s, { role: 'player' });
  await waitForStartup(page);
});
afterAll(async () => {
  await closeSession(s);
});

const rulerText = async (p: Page) => (await mapSvg(p).locator('text').allTextContents()).filter((t) => /\d ft$/.test(t));
const modeButton = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const ringCount = (p: Page) => mapSvg(p).locator('.battlemap__group-ring').count();
const terrainButton = (p: Page) => p.getByRole('button', { name: /^Clear Terrain/ });

check('set up: paladin with Burning Hands, a foe and a mephit; open the map as DM', async () => {
  await setupCombat(page, ['srd14-spl-burning-hands']);
  await setRole(page, 'dm');
  await openBattlemap(page);
  expect((await tokenNames(page)).sort()).toEqual(['Armorer Artificer', 'Dummy', 'Steam Mephit', 'Test Paladin']);
  expect(await tokenCell(page, 'Test Paladin')).toEqual({ col: 1, row: 1 });
  expect(await tokenCell(page, 'Dummy')).toEqual({ col: 12, row: 2 });
});

check('grabbing a token does not make the map jump', async () => {
  const before = await mapSvg(page).boundingBox();
  const at = await tokenCell(page, 'Armorer Artificer');
  const p = await cellPoint(page, at!.col, at!.row);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.waitForTimeout(300);
  const during = await mapSvg(page).boundingBox();
  await page.mouse.up();
  expect(Math.round(during!.y), 'the map top moved when a token was pressed').toBe(Math.round(before!.y));
});

check('a selected token shows its light and darkvision settings to the DM', async () => {
  await page.getByLabel('Token light emitter').selectOption('torch');
  await page.waitForTimeout(300);
  expect(await page.getByLabel('Token light emitter').inputValue()).toBe('torch');
  await page.getByLabel('Token light emitter').selectOption('none');
  expect(await page.getByLabel(/^Darkvision \(ft\)/).isVisible()).toBe(true);
});

check('drag the paladin next to the foe: it lands on the cell and the foe stays put', async () => {
  await dragToken(page, 'Test Paladin', 11, 2);
  await page.waitForTimeout(300);
  expect(await tokenCell(page, 'Test Paladin')).toEqual({ col: 11, row: 2 });
  expect(await tokenCell(page, 'Dummy')).toEqual({ col: 12, row: 2 });
});

check('ruler: dragging 5 cells measures 25 ft, it stays after release, Esc clears it', async () => {
  await modeButton(page, 'Measure').click();
  await dragCells(page, [2, 6], [7, 6]);
  expect(await rulerText(page)).toEqual(['25 ft']);
  await page.waitForTimeout(500);
  expect(await rulerText(page)).toEqual(['25 ft']);
  await page.keyboard.press('Escape');
  expect(await rulerText(page)).toEqual([]);
  await expect(mapSvg(page).isVisible()).resolves.toBe(true); // the first Esc must not close the map
  await modeButton(page, 'Move').click();
});

check('box select: an empty box selects nothing, a box round three tokens rings all three', async () => {
  await dragCells(page, [0, 8], [4, 11]);
  expect(await ringCount(page)).toBe(0);
  await dragCells(page, [10, 0], [15, 4]);
  expect(await ringCount(page)).toBe(3); // paladin (11,2), Dummy (12,2), Steam Mephit
  await page.keyboard.press('Escape');
  expect(await ringCount(page)).toBe(0);
});

check('walls: painting a column makes 12 wall cells; a door replaces one and toggles when clicked', async () => {
  await openMapTools(page);
  await page.getByLabel('Fog and terrain brush').selectOption('wall');
  await dragCells(page, [6, 0], [6, 11], 24);
  await openMapTools(page); // painting on the map closes the popover
  await expect(terrainButton(page).innerText()).resolves.toBe('Clear Terrain (12)');
  await page.getByLabel('Fog and terrain brush').selectOption('door');
  await page.keyboard.press('Escape');
  const door = await cellPoint(page, 6, 5);
  await page.mouse.click(door.x, door.y);
  await modeButton(page, 'Move').click();
  const doors = () => mapSvg(page).locator('g.no-pointer rect[stroke-dasharray="4 3"]').count(); // an open door is dashed
  expect(await doors()).toBe(0);
  await page.mouse.click(door.x, door.y);
  await page.waitForTimeout(300);
  expect(await doors()).toBe(1);
  await page.mouse.click(door.x, door.y);
  await page.waitForTimeout(300);
  expect(await doors()).toBe(0);
});

check('reload: tokens, walls and the door are still there', async () => {
  await page.waitForTimeout(800); // let the debounced save finish
  await page.reload();
  await waitForStartup(page);
  await page.getByRole('button', { name: 'Tactical Battlemap' }).click().catch(() => undefined);
  await mapSvg(page).waitFor({ state: 'visible', timeout: 10_000 });
  expect(await tokenCell(page, 'Test Paladin')).toEqual({ col: 11, row: 2 });
  await openMapTools(page);
  await expect(terrainButton(page).innerText()).resolves.toBe('Clear Terrain (12)');
});

check('darkness: with vision on and the ambient light dark, a player sees no foe until a torch lights it', async () => {
  await openMapTools(page);
  await page.getByRole('button', { name: /^Vision (ON|OFF)$/ }).click();
  await expect(page.getByRole('button', { name: /^Vision ON$/ }).isVisible()).resolves.toBe(true);
  await page.getByLabel('Ambient light').selectOption('dark');
  await page.getByRole('button', { name: /^Preview as player/ }).click();
  await page.waitForTimeout(500);
  const dark = await tokenNames(page);
  expect(dark, 'the foe is drawn in the dark').not.toContain('Dummy');
  expect(dark, 'the player cannot see its own token').toContain('Test Paladin');
  // back to the DM view, put a torch (20 ft bright) on the paladin's cell, look again as the player
  await openMapTools(page);
  await page.getByRole('button', { name: /^Preview as player/ }).click();
  await openMapTools(page);
  await page.getByLabel('Map light brush').selectOption('torch');
  await closeMapTools(page);
  const at = await cellPoint(page, 11, 3); // an empty cell next to the paladin and the foe
  await page.mouse.click(at.x, at.y);
  await openMapTools(page);
  await expect(page.getByRole('button', { name: /^Clear Lights \(1\)$/ }).isVisible(), 'the torch was not placed').resolves.toBe(true);
  await page.getByRole('button', { name: /^Preview as player/ }).click();
  await page.waitForTimeout(500);
  expect(await tokenNames(page), 'the torch should show the foe next to it').toContain('Dummy');
  await openMapTools(page);
  await page.getByRole('button', { name: /^Preview as player/ }).click();
  await openMapTools(page);
  await page.getByLabel('Ambient light').selectOption('bright');
});

const coneBadge = (p: Page) => p.locator('.badge.tabular').filter({ hasText: 'CONE' }).first();
const hitNames = async (p: Page): Promise<string[]> => {
  const m = /Hits \d+(?:: (.*))?$/.exec((await coneBadge(p).innerText()).trim());
  return m?.[1] ? m[1].split(', ').sort() : [];
};

check('cone: Burning Hands picked on the map; aimed east it catches the foe and the mephit, aimed west neither', async () => {
  await setRole(page, 'player');
  await page.locator('.combat-drawer').getByRole('button', { name: 'Battlemap' }).click();
  const picker = page.getByLabel('Choose attack or spell on battlemap');
  await picker.waitFor({ state: 'visible', timeout: 10_000 });
  const want = (await picker.locator('option').allTextContents()).find((o) => o.startsWith('Burning Hands'));
  if (!want) throw new Error('Burning Hands is not in the map action picker');
  await picker.selectOption({ label: want });
  await seeText(page, /CONE 15ft/);
  const east = await cellPoint(page, 14, 2);
  await page.mouse.click(east.x, east.y);
  await page.waitForTimeout(300);
  const eastHits = await hitNames(page);
  expect(eastHits).toContain('Dummy');
  expect(eastHits).toContain('Steam Mephit');
  const west = await cellPoint(page, 5, 2);
  await page.mouse.click(west.x, west.y);
  await page.waitForTimeout(300);
  const westHits = await hitNames(page);
  expect(westHits).not.toContain('Dummy');
  expect(westHits).not.toContain('Steam Mephit');
});

check('cone: the caster is not in its own cone', async () => {
  const east = await cellPoint(page, 14, 2);
  await page.mouse.click(east.x, east.y);
  await page.waitForTimeout(300);
  expect(await hitNames(page)).not.toContain('Test Paladin');
});

check('cone: Apply AoE rolls a DEX save for the foe and the mephit and spends a slot', async () => {
  await setRandom(page, 0.5);
  await page.getByRole('button', { name: /^Apply AoE \(\d\)$/ }).click();
  await seeText(page, /Test Paladin → Dummy \(Burning Hands DC \d+\)/);
  await seeText(page, /Test Paladin → Steam Mephit \(Burning Hands DC \d+\)/);
});

check('DM: Dash doubles speed, Reset Move clears spent movement, and + Condition toggles Restrained', async () => {
  await closeDialogs(page);
  await setRole(page, 'dm');
  if (!(await mapSvg(page).isVisible().catch(() => false))) await openBattlemap(page);
  const pal = await cellPoint(page, 11, 2);
  await page.mouse.click(pal.x, pal.y);
  await page.waitForTimeout(200);

  const condSelect = page.getByLabel('Toggle additional condition on selected token');
  await condSelect.selectOption('Restrained');
  await seeText(page, /Restrained/);
  await condSelect.selectOption('Restrained');

  await dragToken(page, 'Test Paladin', 10, 2);
  await page.waitForTimeout(300);
  const resetBtn = page.getByRole('button', { name: /^Reset Move \(\d+ ft\)$/ });
  await expect(resetBtn.isVisible()).resolves.toBe(true);
  await resetBtn.click();
  await page.waitForTimeout(200);
  await expect(resetBtn.isVisible()).resolves.toBe(false);

  await closeDialogs(page);
  await setRole(page, 'player');
  await page.getByRole('button', { name: 'Battlemap', exact: true }).click();
  await mapSvg(page).waitFor({ state: 'visible', timeout: 10_000 });
  const palPlayer = await cellPoint(page, 10, 2);
  await page.mouse.click(palPlayer.x, palPlayer.y);
  await page.waitForTimeout(200);
  const dashBtn = page.locator('dialog[open]').getByRole('button', { name: 'Dash (2× Move)' });
  await dashBtn.click();
  await page.waitForTimeout(200);
  expect(await dashBtn.getAttribute('class')).toContain('active');
  await seeText(page, /Speed: 60 ft/);
  await closeDialogs(page);
});

check('DM: mount a token, toggle Controlled/Independent, verify M badge, and dismount', async () => {
  await setRole(page, 'dm');
  if (!(await mapSvg(page).isVisible().catch(() => false))) await openBattlemap(page);
  const pal = await tokenCell(page, 'Test Paladin');
  const p = await cellPoint(page, pal!.col, pal!.row);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(200);

  await page.getByLabel('Mount Test Paladin on another token').selectOption({ label: 'Armorer Artificer' });
  await page.waitForTimeout(200);
  await seeText(page, /Mounted: Armorer Artificer/);
  expect(await mapSvg(page).locator('text').allTextContents()).toContain('M');

  const ctrlBtn = page.getByRole('button', { name: 'Independent', exact: true });
  await expect(ctrlBtn.isVisible()).resolves.toBe(true);
  await ctrlBtn.click();
  await page.waitForTimeout(200);
  await expect(page.getByRole('button', { name: 'Controlled', exact: true }).isVisible()).resolves.toBe(true);
  await expect(page.getByRole('button', { name: 'Mount Dash', exact: true }).isVisible()).resolves.toBe(true);
  await expect(page.getByRole('button', { name: 'Mount Disengage', exact: true }).isVisible()).resolves.toBe(true);
  await expect(page.getByRole('button', { name: 'Mount Dodge', exact: true }).isVisible()).resolves.toBe(true);

  await page.getByRole('button', { name: 'Dismount', exact: true }).click();
  await page.waitForTimeout(200);
  await expect(page.getByRole('button', { name: 'Dismount', exact: true }).isVisible()).resolves.toBe(false);
});

check('DM: Fog All covers the grid and Clear Fog removes it; Fog Paint adds fog cells', async () => {
  await openMapTools(page);
  await page.getByRole('button', { name: 'Fog All', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Clear Fog \(240\)$/ }).isVisible()).resolves.toBe(true);
  await page.getByRole('button', { name: /^Clear Fog \(240\)$/ }).click();
  await expect(page.getByRole('button', { name: /^Clear Fog \(/ }).isVisible()).resolves.toBe(false);

  await page.getByLabel('Fog and terrain brush').selectOption('fog_paint');
  await dragCells(page, [0, 0], [2, 0], 6);
  await openMapTools(page);
  await expect(page.getByRole('button', { name: /^Clear Fog \([1-9]\d*\)$/ }).isVisible()).resolves.toBe(true);
  await page.getByRole('button', { name: /^Clear Fog \(/ }).click();
  await closeMapTools(page);
  await modeButton(page, 'Move').click();
});

check('DM: save, load, and delete a battlemap scene', async () => {
  await openMapTools(page);
  await page.getByRole('button', { name: 'Map, Scenes & Grid', exact: true }).click();
  await page.getByPlaceholder('Scene name...').fill('E2E Tavern');
  await page.getByRole('button', { name: 'Save Scene', exact: true }).click();

  const sceneSelect = page.getByLabel('Select battlemap scene');
  await sceneSelect.waitFor({ state: 'visible', timeout: 5_000 });
  await sceneSelect.selectOption({ label: 'E2E Tavern' });
  await page.getByRole('button', { name: 'Load Scene', exact: true }).click();

  await page.getByRole('button', { name: 'Del Scene', exact: true }).click();
  await sceneSelect.waitFor({ state: 'hidden', timeout: 5_000 });
});
