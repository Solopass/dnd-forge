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
  await bar().getByRole('button', { name: 'Reset', exact: true }).click();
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
  const iconsOn = await page.locator('.unified-shell').evaluate((el) => el.classList.contains('unified-shell--icons'));
  expect(iconsOn).toBe(true);
  const labelWidth = await page.locator('.unified-rail-btn__label').first().evaluate((el) => el.getBoundingClientRect().width);
  expect(labelWidth).toBeLessThanOrEqual(2);
  await bar().getByRole('button', { name: 'Reset', exact: true }).click();
  await bar().getByRole('button', { name: 'Done' }).click();
  await page.waitForTimeout(200);
  expect(await page.locator('aside[aria-label="Sheet blocks, right column"]').count()).toBe(0);
});

const sections = () => page.locator('.modular-canvas > [data-widget-id]');
const visibleIds = () => sections().evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.widgetId));
/** Biggest vertical hole under any block: distance to the nearest block below it with the same left edge (screen px; gap is 10 plus up to 8 of row rounding). */
const biggestHole = () =>
  sections().evaluateAll((els) => {
    const rects = els.map((e) => e.getBoundingClientRect());
    let worst = 0;
    for (const a of rects) {
      let best = Infinity;
      for (const b of rects) if (b !== a && Math.abs(b.left - a.left) < 2 && b.top >= a.bottom - 1) best = Math.min(best, b.top - a.bottom);
      if (best !== Infinity) worst = Math.max(worst, best);
    }
    return worst;
  });
const sizeOf = (id: string) => page.locator(`.modular-canvas > [data-widget-id="${id}"]`).evaluate((el) => ({ attr: (el as HTMLElement).dataset.blockSize ?? '', zoom: getComputedStyle(el).zoom }));

check('Modular: shared Customize bar, no holes, per-block size, hide, Cancel restores, Done and reload keep it', async () => {
  await setLayout(page, 'modular');
  await sections().first().waitFor({ state: 'visible', timeout: 10_000 });
  await page.waitForTimeout(400);
  const before = await visibleIds();
  // packed: every block reserves rows for its own height (a 4 + 6 wide pair cannot share a row, so holes are only checked on a clean layout below)
  const fits = await sections().evaluateAll((els) =>
    els.every((e) => {
      const rows = Number((e as HTMLElement).style.gridRow.replace('span ', ''));
      return rows * 8 >= e.getBoundingClientRect().height;
    })
  );
  expect(fits).toBe(true);
  await customize().click();
  await bar().waitFor({ state: 'visible', timeout: 10_000 });
  expect(await page.locator('[aria-label="Layout editor toolbar"]').count()).toBe(0);
  await page.getByLabel('HP, AC, Init & Speed size', { exact: true }).selectOption('large');
  expect((await sizeOf('vitals')).attr).toBe('large');
  expect(Number.parseFloat((await sizeOf('vitals')).zoom)).toBeCloseTo(1.15, 2);
  await page.getByRole('button', { name: 'Hide' }).first().click();
  expect((await visibleIds()).length).toBe(before.length - 1);
  await bar().getByRole('button', { name: 'Cancel' }).click();
  await bar().waitFor({ state: 'hidden', timeout: 10_000 });
  expect(await visibleIds()).toEqual(before);
  expect((await sizeOf('vitals')).attr).toBe('');
  // Done keeps it across a reload
  await customize().click();
  await page.getByLabel('HP, AC, Init & Speed size', { exact: true }).selectOption('small');
  await bar().getByRole('button', { name: 'Done' }).click();
  await bar().waitFor({ state: 'hidden', timeout: 10_000 });
  await page.reload();
  await waitForStartup(page);
  await sections().first().waitFor({ state: 'visible', timeout: 10_000 });
  expect((await sizeOf('vitals')).attr).toBe('small');
  expect(await visibleIds()).toEqual(before);
});

check('Modular: an old saved layout loads with the same blocks and order, and the packing holds at 85% sheet size', async () => {
  await page.evaluate(() => {
    localStorage.setItem(
      'dnd-forge-active-layout',
      JSON.stringify({ id: 'layout-user-old', name: 'Old', gap: 'tight', widgets: [
        { id: 'spells', label: 'x', colSpan: 8, heightPreset: 'tall', visible: true },
        { id: 'vitals', label: 'x', colSpan: 4, heightPreset: 'auto', visible: true },
        { id: 'skills', label: 'x', colSpan: 4, heightPreset: 'compact', visible: true },
      ] })
    );
    localStorage.setItem('sidereroll-ui-size', '85');
  });
  await page.reload();
  await waitForStartup(page);
  await sections().first().waitFor({ state: 'visible', timeout: 10_000 });
  await page.waitForTimeout(400);
  expect(await visibleIds()).toEqual(['spells', 'vitals', 'skills']);
  expect(await biggestHole()).toBeLessThanOrEqual(6 + 8 + 2);
  await page.evaluate(() => {
    localStorage.removeItem('dnd-forge-active-layout');
    localStorage.removeItem('sidereroll-ui-size');
  });
  await page.reload();
  await waitForStartup(page);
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

// ---- Presets: save, use, share, import, delete with Undo ----
const dialog = () => page.getByRole('dialog', { name: 'Layout presets' });
const openPresets = async () => {
  await page.getByLabel('Interface layout', { exact: true }).selectOption('__manage');
  await dialog().waitFor({ state: 'visible', timeout: 10_000 });
};
const storedPresets = () => page.evaluate(() => JSON.parse(localStorage.getItem('sidereroll-layout-presets') ?? '[]') as Array<{ name: string; id: string }>);

check('presets: save the layout in use, it survives a reload and the select lists it', async () => {
  await page.setViewportSize({ width: 1440, height: 850 });
  await page.reload();
  await waitForStartup(page);
  await setLayout(page, 'classic');
  await openPresets();
  await dialog().getByLabel('Preset name').fill('E2E night');
  await dialog().getByRole('button', { name: 'Save preset' }).click();
  expect((await storedPresets()).map((p) => p.name)).toEqual(['E2E night']);
  await page.keyboard.press('Escape');
  await dialog().waitFor({ state: 'hidden', timeout: 10_000 });
  await page.reload();
  await waitForStartup(page);
  expect(await page.getByLabel('Interface layout', { exact: true }).locator('option', { hasText: 'Saved: E2E night' }).count()).toBe(1);
});

check('presets: using a built-in and a saved preset switches the layout', async () => {
  await page.getByLabel('Interface layout', { exact: true }).selectOption({ label: 'Unified Command: Map first' });
  await page.waitForFunction(() => document.documentElement.dataset.uiMode === 'unified', undefined, { timeout: 10_000 });
  await page.getByLabel('Interface layout', { exact: true }).selectOption({ label: 'Saved: E2E night' });
  await page.waitForFunction(() => document.documentElement.dataset.uiMode === 'classic', undefined, { timeout: 10_000 });
});

check('presets: import only previews; Save and use applies; a bad code changes nothing', async () => {
  await openPresets();
  await dialog().getByRole('button', { name: 'Copy code' }).first().click();
  const code = await dialog().getByLabel('Layout code', { exact: true }).inputValue();
  expect(code.startsWith('SRL1:')).toBe(true);
  const before = (await storedPresets()).length;
  await dialog().getByLabel('Layout code or file text').fill('SRL1:!!!');
  await dialog().getByRole('button', { name: 'Preview' }).click();
  await dialog().getByRole('alert').waitFor({ state: 'visible', timeout: 10_000 });
  await dialog().getByLabel('Layout code or file text').fill(code);
  await dialog().getByRole('button', { name: 'Preview' }).click();
  await dialog().getByLabel('Import preview').waitFor({ state: 'visible', timeout: 10_000 });
  expect((await storedPresets()).length).toBe(before); // a preview saves nothing
  await dialog().getByRole('button', { name: 'Save and use' }).click();
  expect((await storedPresets()).length).toBe(before + 1);
  const ids = (await storedPresets()).map((p) => p.id);
  expect(new Set(ids).size).toBe(ids.length); // the import got its own id
});

check('presets: delete offers Undo', async () => {
  const before = (await storedPresets()).length;
  await dialog().getByRole('region', { name: 'Your presets' }).getByRole('button', { name: 'Delete' }).first().click();
  expect((await storedPresets()).length).toBe(before - 1);
  await dialog().getByRole('button', { name: 'Undo' }).click();
  expect((await storedPresets()).length).toBe(before);
  await page.keyboard.press('Escape');
});

check('presets: the dialog fits a 375 px screen', async () => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openPresets();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    localStorage.removeItem('sidereroll-layout-presets');
  });
});

check('presets: using one offers Undo that restores the arrangement and size; a later change withdraws it', async () => {
  await page.setViewportSize({ width: 1440, height: 850 });
  await page.evaluate(() => {
    localStorage.removeItem('sidereroll-layout-presets');
    localStorage.removeItem('sidereroll-ui-size');
    localStorage.removeItem('sidereroll-column-layout-classic');
  });
  await page.reload();
  await waitForStartup(page);
  await setLayout(page, 'classic');
  // an arrangement that was never saved as a preset
  await customize().click();
  await bar().getByRole('button', { name: 'Hide Skills' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await bar().waitFor({ state: 'hidden', timeout: 10_000 });
  const arranged = await page.evaluate(() => localStorage.getItem('sidereroll-column-layout-classic'));
  await page.getByLabel('Interface layout', { exact: true }).selectOption({ label: 'Beyond Classic: Big text' });
  await page.waitForFunction(() => localStorage.getItem('sidereroll-ui-size') === '115', undefined, { timeout: 10_000 });
  await page.locator('[data-toast-undo]').click();
  await page.waitForFunction(() => localStorage.getItem('sidereroll-ui-size') === null, undefined, { timeout: 10_000 });
  expect(await page.evaluate(() => localStorage.getItem('sidereroll-column-layout-classic'))).toBe(arranged);
  // a later change: the old offer must not undo it
  await page.getByLabel('Interface layout', { exact: true }).selectOption({ label: 'Beyond Classic: Big text' });
  await page.waitForFunction(() => localStorage.getItem('sidereroll-ui-size') === '115', undefined, { timeout: 10_000 });
  await page.evaluate(() => localStorage.setItem('sidereroll-ui-size', '90'));
  await page.locator('[data-toast-undo]').click();
  expect(await page.evaluate(() => localStorage.getItem('sidereroll-ui-size'))).toBe('90');
  await page.evaluate(() => {
    localStorage.removeItem('sidereroll-ui-size');
    localStorage.removeItem('sidereroll-column-layout-classic');
  });
});
