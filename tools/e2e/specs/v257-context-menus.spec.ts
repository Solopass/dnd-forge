// E2E coverage for v2.57 right-click context menus, ticker/bar/compact settings menus,
// live pill toggles + minActive guard, Shift+Right-Click native passthrough, and Settings deep links.
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Page } from 'playwright-core';
import { check, closeSession, openApp, openSession, waitForStartup, type Session } from '../lib/app';
import { closeDialogs } from '../lib/live';

let s: Session;
let page: Page;

beforeAll(async () => {
  s = await openSession();
  page = await openApp(s, { role: 'player', width: 1280 });
  await waitForStartup(page);
});

afterAll(async () => {
  await closeSession(s);
});

check('ticker: right-click settings menu toggles multiple feeds live, enforces min-1 guard, and switches speed/style', async () => {
  const ticker = page.getByRole('region', { name: 'Character ticker' });
  await ticker.waitFor({ state: 'visible', timeout: 10_000 });

  await ticker.click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Ticker settings' });
  await menu.waitFor({ state: 'visible', timeout: 5_000 });

  // Toggle two feeds in the same open menu; both stay highlighted and persist.
  const passivesPill = menu.getByRole('menuitem', { name: 'Passives', exact: true });
  const skillsPill = menu.getByRole('menuitem', { name: 'Skills', exact: true });
  const goldPill = menu.getByRole('menuitem', { name: 'Gold', exact: true });
  const hpPill = menu.getByRole('menuitem', { name: 'HP', exact: true });
  await goldPill.click();
  await hpPill.click();
  expect(await goldPill.getAttribute('aria-pressed')).toBe('true');
  expect(await hpPill.getAttribute('aria-pressed')).toBe('true');

  // Verify min-1 guard: turn off Skills, Gold, and HP so only Passives remains active, then clicking Passives keeps it on.
  await skillsPill.click();
  await goldPill.click();
  await hpPill.click();
  expect(await passivesPill.getAttribute('aria-pressed')).toBe('true');
  await passivesPill.click();
  expect(await passivesPill.getAttribute('aria-pressed')).toBe('true');

  // Restore Skills for the rest of the session.
  await skillsPill.click();
  expect(await skillsPill.getAttribute('aria-pressed')).toBe('true');

  // Speed closes the menu and applies the class immediately.
  await menu.getByRole('menuitem', { name: 'Fast', exact: true }).click();
  await menu.waitFor({ state: 'hidden', timeout: 5_000 });
  expect(await ticker.getAttribute('class')).toContain('beyond-ticker--fast');

  // Switch Style to Bar, verify ticker-only rows disappear, then switch to Compact and back to Ticker.
  await ticker.click({ button: 'right' });
  await menu.waitFor({ state: 'visible', timeout: 5_000 });
  await menu.getByRole('menuitem', { name: 'Bar', exact: true }).click();
  const bar = page.getByRole('region', { name: 'Passives and proficient skills' });
  await bar.waitFor({ state: 'visible', timeout: 5_000 });

  await bar.click({ button: 'right' });
  const barMenu = page.getByRole('menu', { name: 'Passives bar settings' });
  await barMenu.waitFor({ state: 'visible', timeout: 5_000 });
  expect(await barMenu.getByText('Show in ticker').count()).toBe(0);
  expect(await barMenu.getByText('Scroll speed').count()).toBe(0);
  await barMenu.getByRole('menuitem', { name: 'Compact', exact: true }).click();

  const compact = page.locator('.beyond-compact-passives');
  await compact.waitFor({ state: 'visible', timeout: 5_000 });
  await compact.click({ button: 'right' });
  const compactMenu = page.getByRole('menu', { name: 'Passives strip settings' });
  await compactMenu.waitFor({ state: 'visible', timeout: 5_000 });
  await compactMenu.getByRole('menuitem', { name: 'Ticker', exact: true }).click();
  await ticker.waitFor({ state: 'visible', timeout: 5_000 });
});

check('ticker: Interface layout settings deep link opens and highlights the layout section', async () => {
  await closeDialogs(page);
  const ticker = page.getByRole('region', { name: 'Character ticker' });
  await ticker.click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Ticker settings' });
  await menu.waitFor({ state: 'visible', timeout: 5_000 });
  await menu.getByRole('menuitem', { name: 'Interface layout settings…' }).click();

  const dlg = page.locator('dialog[open]').last();
  await dlg.waitFor({ state: 'visible', timeout: 10_000 });
  const layoutCard = dlg.locator('[data-settings-section="layout"]');
  await layoutCard.waitFor({ state: 'visible', timeout: 5_000 });
  expect(await layoutCard.getAttribute('class')).toContain('settings-section-highlight');
  await closeDialogs(page);
});

check('context menu: Shift+Right-Click preserves native menu (does not open app menu)', async () => {
  const ticker = page.getByRole('region', { name: 'Character ticker' });
  await ticker.click({ button: 'right', modifiers: ['Shift'] });
  expect(await page.getByRole('menu').count()).toBe(0);
});

check('context menu: sheet Skills row opens actions and closes on Escape', async () => {
  const skillRow = page.locator('.skill-row').first();
  await skillRow.waitFor({ state: 'visible', timeout: 10_000 });
  await skillRow.click({ button: 'right' });
  const menu = page.getByRole('menu');
  await menu.waitFor({ state: 'visible', timeout: 5_000 });
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden', timeout: 5_000 });
});
