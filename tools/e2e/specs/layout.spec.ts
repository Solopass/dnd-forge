// Customize mode for Beyond Classic and Unified Command: the layout select, hide / move / resize, Done / Cancel / Reset,
// reload keeps the saved layout, the Classic strip modes, and the narrow-screen rules.
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Page } from 'playwright-core';
import { check, closeSession, horizontalOverflow, openApp, openSession, setLayout, waitForStartup, type Session } from '../lib/app';

let s: Session;
let page: Page;
beforeAll(async () => {
  s = await openSession();
  page = await openApp(s, { role: 'player', width: 1440, height: 850 });
  await waitForStartup(page);
});
afterAll(async () => {
  await closeSession(s);
});

const customize = () => page.locator('.topbar-customize');
const bar = () => page.getByRole('region', { name: 'Customize layout' });
const leftBlocks = () => page.locator('aside[aria-label="Character Vitals"] > .card').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.sheetBlock));
const columns = () => page.locator('.workspace-grid, .unified-sheet-split').first().evaluate((el) => getComputedStyle(el).gridTemplateColumns);

check('one layout select, no pills, Customize beside it', async () => {
  await page.getByLabel('Interface layout', { exact: true }).waitFor({ state: 'visible', timeout: 10_000 });
  expect(await page.getByRole('group', { name: 'Interface layout mode' }).count()).toBe(0);
  await customize().waitFor({ state: 'visible', timeout: 10_000 });
});

check('Classic: hide, move across, resize, Done, reload keeps it', async () => {
  await customize().click();
  await bar().waitFor({ state: 'visible', timeout: 10_000 });
  await bar().getByRole('button', { name: 'Hide Skills' }).click();
  await bar().getByRole('button', { name: 'Move Resources & slots to the right column' }).click();
  expect(await leftBlocks()).toEqual(['hp']);
  await page.locator('aside[aria-label="Sheet blocks, right column"]').waitFor({ state: 'visible', timeout: 10_000 });
  const edge = page.getByRole('separator', { name: 'Resize the left column' });
  const before = Number(await edge.getAttribute('aria-valuenow'));
  await edge.focus();
  await page.keyboard.press('Shift+ArrowLeft');
  await page.waitForTimeout(400);
  expect(Number(await edge.getAttribute('aria-valuenow'))).toBeLessThan(before);
  await page.getByRole('button', { name: 'Done' }).click();
  await bar().waitFor({ state: 'hidden', timeout: 10_000 });
  const saved = await columns();
  await page.reload();
  await waitForStartup(page);
  expect(await leftBlocks()).toEqual(['hp']);
  expect(await columns()).toBe(saved);
});

check('Cancel restores the saved layout, Reset goes to the defaults', async () => {
  await customize().click();
  await bar().getByRole('button', { name: 'Show Skills' }).click();
  await bar().getByRole('button', { name: 'Cancel' }).click();
  expect(await leftBlocks()).toEqual(['hp']);
  await customize().click();
  await bar().getByRole('button', { name: 'Reset' }).click();
  expect(await leftBlocks()).toEqual(['hp', 'resources', 'skills']);
  await bar().getByRole('button', { name: 'Hidden' }).click();
  // the strip is gone: name and AC are back in the left card, the abilities block shows, the tools row keeps Build / Stats
  await page.waitForTimeout(200);
  expect(await page.locator('.beyond-ability-bar').count()).toBe(0);
  expect(await leftBlocks()).toEqual(['hp', 'abilities', 'resources', 'skills']);
  await page.locator('.beyond-tools-bar').getByRole('button', { name: 'Build / Stats' }).waitFor({ state: 'visible', timeout: 10_000 });
  await bar().getByRole('button', { name: 'Cancel' }).click();
  await page.locator('.beyond-ability-bar').waitFor({ state: 'visible', timeout: 10_000 });
});

check('Unified: rail icons and a block moved to the right', async () => {
  await setLayout(page, 'unified');
  await customize().click();
  await bar().getByRole('button', { name: 'Icons' }).click();
  await bar().getByRole('button', { name: 'Move Skills to the right column' }).click();
  await page.locator('aside[aria-label="Sheet blocks, right column"]').waitFor({ state: 'visible', timeout: 10_000 });
  const rail = await page.locator('.unified-shell').evaluate((el) => getComputedStyle(el).gridTemplateColumns);
  expect(rail.startsWith('56px')).toBe(true);
  await bar().getByRole('button', { name: 'Reset' }).click();
  await bar().getByRole('button', { name: 'Done' }).click();
  await page.waitForTimeout(200);
  expect(await page.locator('aside[aria-label="Sheet blocks, right column"]').count()).toBe(0);
});

check('Modular: Customize opens the existing block editor', async () => {
  await setLayout(page, 'modular');
  await customize().click();
  await page.locator('.topbar-customize', { hasText: 'Done editing' }).waitFor({ state: 'visible', timeout: 10_000 });
  await page.locator('.topbar-customize', { hasText: 'Done editing' }).click();
  await setLayout(page, 'classic');
});

check('1280 x 720 has no sideways scroll while customizing; 375 px has no Customize and no overflow', async () => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await customize().click();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await bar().getByRole('button', { name: 'Cancel' }).click();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(200);
  expect(await customize().count()).toBe(0);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
