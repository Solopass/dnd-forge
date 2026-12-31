// E2E coverage for v2.62 features: Ctrl+K > DM live commands, Travel Calculator Apply Day to Table,
// Saved Location Shops (save, custom item, buy stock decrement, restock all), and Battlemap Hazard brush.
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Page } from 'playwright-core';
import { check, closeSession, openApp, openSession, setRole, waitForStartup, type Session } from '../lib/app';
import { mapToolsPanel, openBattlemap, openMapTools } from '../lib/battlemap';
import { closeDialogs } from '../lib/live';

let s: Session;
let page: Page;

beforeAll(async () => {
  s = await openSession();
  page = await openApp(s, { role: 'dm', width: 1280 });
  await waitForStartup(page);
});

afterAll(async () => {
  await closeSession(s);
});

check('DM: Command Palette Actions Mode exposes Weather and Clock live commands', async () => {
  await setRole(page, 'dm');
  await page.keyboard.press('Control+k');
  const input = page.getByPlaceholder(/Search|Type '>'|Find/i).first();
  await input.waitFor({ state: 'visible', timeout: 5_000 });
  await input.fill('>Weather: Storm');
  await page.getByRole('button', { name: /Weather: Storm/i }).first().waitFor({ state: 'visible', timeout: 5_000 });
  await input.fill('>Clock: Advance +1 hour');
  await page.getByRole('button', { name: /Clock: Advance \+1 hour/i }).first().waitFor({ state: 'visible', timeout: 5_000 });
  await closeDialogs(page);
});

check('DM: Travel Calculator Apply Day to Table updates weather', async () => {
  await page.getByRole('button', { name: /World Map/i }).first().click();
  const weatherSelect = page.getByLabel('Travel weather');
  await weatherSelect.waitFor({ state: 'visible', timeout: 5_000 });
  await weatherSelect.selectOption('Storm');
  await page.getByTestId('travel-apply-table-btn').click();
  await expect(page.getByTestId('travel-apply-table-btn').innerText()).resolves.toContain('Applied');
});

check('DM: Saved Location Shops support saving, custom items, and restocking', async () => {
  await page.getByRole('button', { name: /Loot & Shops/i }).first().click();
  const card = page.getByTestId('saved-shops-card');
  await card.waitFor({ state: 'visible', timeout: 5_000 });
  await card.getByPlaceholder('Shop name (e.g. Harbor Smithy)').fill('E2E Smithy');
  await card.getByRole('button', { name: 'Save Current Shop', exact: true }).click();

  await card.getByLabel('Custom shop item name').fill('Silvered Dagger');
  await card.getByLabel('Custom shop item price GP').fill('100');
  await card.getByLabel('Custom shop item stock').fill('2');
  await card.getByRole('button', { name: '+ Add Item', exact: true }).click();
  await expect(card.innerText()).resolves.toContain('Silvered Dagger');

  await card.getByLabel('Decrease stock for Silvered Dagger').click();
  await card.getByTestId('shop-restock-all-btn').click();
  await expect(card.innerText()).resolves.toContain('Stock: 3');
});

check('DM: Battlemap Map tools popover includes Hazard brush pill', async () => {
  await openBattlemap(page);
  await openMapTools(page);
  const hazardBtn = mapToolsPanel(page).getByRole('button', { name: 'Hazard', exact: true });
  await hazardBtn.waitFor({ state: 'visible', timeout: 5_000 });
  await hazardBtn.click();
  expect(await hazardBtn.getAttribute('aria-pressed')).toBe('true');
});
