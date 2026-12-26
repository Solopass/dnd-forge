// UI flows not covered by content/layout/breakdowns specs: Settings source priority, Theme Studio editing, item magic variants.
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Page } from 'playwright-core';
import { check, closeSession, openApp, openSession, waitForStartup, type Session } from '../lib/app';
import { importCharacter } from '../lib/characters';
import { testPaladin } from '../lib/combat';

let s: Session;
let page: Page;

beforeAll(async () => {
  s = await openSession();
  page = await openApp(s, { role: 'player', width: 1280, height: 850 });
  await waitForStartup(page);
  await importCharacter(page, testPaladin());
});

afterAll(async () => {
  await closeSession(s);
});

async function openMoreDialog(name: string | RegExp): Promise<ReturnType<Page['locator']>> {
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^More/ }).click();
  await page.getByRole('menuitem', { name }).click();
  const dlg = page.locator('dialog[open]').last();
  await dlg.waitFor({ state: 'visible', timeout: 10_000 });
  return dlg;
}

check('Settings source priority: move tier up/down, persists across reload, reset restores default', async () => {
  let dlg = await openMoreDialog('Settings');
  const list = dlg.getByRole('list', { name: 'Source priority, highest first' });
  await list.waitFor({ state: 'visible', timeout: 10_000 });

  const initialOrder = await list.locator('li').evaluateAll((els) => els.map((e) => e.textContent?.trim() ?? ''));
  expect(initialOrder.length).toBeGreaterThanOrEqual(3);
  expect(initialOrder[0]).toContain('Mine');

  await dlg.getByRole('button', { name: 'Move SRD 5.2 (2024) up', exact: true }).click();
  const reordered = await list.locator('li').evaluateAll((els) => els.map((e) => e.textContent?.trim() ?? ''));
  expect(reordered[0]).toContain('SRD 5.2 (2024)');
  await page.keyboard.press('Escape');
  await dlg.waitFor({ state: 'hidden', timeout: 5_000 });

  await page.reload();
  await waitForStartup(page);

  dlg = await openMoreDialog('Settings');
  const afterReload = await dlg.getByRole('list', { name: 'Source priority, highest first' })
    .locator('li').evaluateAll((els) => els.map((e) => e.textContent?.trim() ?? ''));
  expect(afterReload[0]).toContain('SRD 5.2 (2024)');

  await dlg.getByRole('button', { name: 'Reset to default' }).click();
  const resetOrder = await dlg.getByRole('list', { name: 'Source priority, highest first' })
    .locator('li').evaluateAll((els) => els.map((e) => e.textContent?.trim() ?? ''));
  expect(resetOrder[0]).toContain('Mine');
  await page.keyboard.press('Escape');
  await dlg.waitFor({ state: 'hidden', timeout: 5_000 });
});

check('Theme Studio: customize, save custom theme, persists across reload, then delete', async () => {
  let dlg = await openMoreDialog('Themes');
  await dlg.getByRole('button', { name: 'Visual Theme Editor' }).click();
  const nameInput = dlg.getByLabel('Custom theme name');
  await nameInput.fill('E2E Ember Theme');
  await dlg.getByRole('button', { name: 'Save Custom Theme' }).click();
  await dlg.getByText(/Saved "E2E Ember Theme"/).waitFor({ state: 'visible', timeout: 5_000 });
  await page.keyboard.press('Escape');
  await dlg.waitFor({ state: 'hidden', timeout: 5_000 });

  await page.reload();
  await waitForStartup(page);

  dlg = await openMoreDialog('Themes');
  await dlg.getByText('E2E Ember Theme', { exact: true }).waitFor({ state: 'visible', timeout: 10_000 });
  // Active theme card has Delete button for custom themes
  const card = dlg.locator('.card', { hasText: 'E2E Ember Theme' }).first();
  await card.getByRole('button', { name: 'Delete' }).click();
  await card.waitFor({ state: 'hidden', timeout: 5_000 });
  await page.keyboard.press('Escape');
  await dlg.waitFor({ state: 'hidden', timeout: 5_000 });
});

check('Item magic variants: set magic bonus and custom name in inspector, persists across reload', async () => {
  await page.getByRole('tab', { name: /^Inventory$/i }).click();
  const longswordRow = page.getByText('Longsword', { exact: false }).first();
  await longswordRow.waitFor({ state: 'visible', timeout: 10_000 });
  await longswordRow.click();

  const bonusSelect = page.getByLabel('Magic bonus');
  await bonusSelect.waitFor({ state: 'visible', timeout: 10_000 });
  await bonusSelect.selectOption('2');

  const nameInput = page.getByLabel('Custom item name');
  await nameInput.fill('Dawnbreaker');
  await nameInput.blur();
  await page.getByText('Dawnbreaker', { exact: false }).first().waitFor({ state: 'visible', timeout: 10_000 });

  await page.reload();
  await waitForStartup(page);

  await page.getByRole('tab', { name: /^Inventory$/i }).click();
  const customRow = page.getByText('Dawnbreaker', { exact: false }).first();
  await customRow.waitFor({ state: 'visible', timeout: 10_000 });
  await customRow.click();
  expect(await page.getByLabel('Magic bonus').inputValue()).toBe('2');
  expect(await page.getByLabel('Custom item name').inputValue()).toBe('Dawnbreaker');
});
