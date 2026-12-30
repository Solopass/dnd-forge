// E2E coverage for v2.61: restoring the passives ticker when OFF via right-click,
// and global fallback context menu in DM Studio.
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Page } from 'playwright-core';
import { check, closeSession, openApp, openSession, setRole, waitForStartup, type Session } from '../lib/app';
import { mapSvg } from '../lib/battlemap';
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

check('ticker: turning passives bar Off can be restored via right-click on hero banner', async () => {
  const ticker = page.getByRole('region', { name: 'Character ticker' });
  await ticker.waitFor({ state: 'visible', timeout: 10_000 });

  await ticker.click({ button: 'right' });
  const tickerMenu = page.getByRole('menu', { name: 'Ticker settings' });
  await tickerMenu.waitFor({ state: 'visible', timeout: 5_000 });
  await tickerMenu.getByRole('menuitem', { name: 'Off', exact: true }).click();
  await ticker.waitFor({ state: 'hidden', timeout: 5_000 });

  const heroBanner = page.locator('.beyond-hero-banner');
  await heroBanner.waitFor({ state: 'visible', timeout: 5_000 });
  await heroBanner.click({ button: 'right' });

  const restoreMenu = page.getByRole('menu', { name: 'Passives bar settings' });
  await restoreMenu.waitFor({ state: 'visible', timeout: 5_000 });
  expect(await restoreMenu.getByRole('menuitem', { name: 'Off', exact: true }).getAttribute('aria-pressed')).toBe('true');

  await restoreMenu.getByRole('menuitem', { name: 'Ticker', exact: true }).click();
  await ticker.waitFor({ state: 'visible', timeout: 5_000 });
});

check('context menu: global fallback opens DM Studio menu with quick-jump pills', async () => {
  await closeDialogs(page);
  await setRole(page, 'dm');

  const topbar = page.locator('.dm-left-rail');
  await topbar.waitFor({ state: 'visible', timeout: 10_000 });
  await topbar.click({ button: 'right', position: { x: 12, y: 500 } });

  const menu = page.getByRole('menu', { name: 'DM Studio menu' });
  await menu.waitFor({ state: 'visible', timeout: 5_000 });
  await menu.getByRole('menuitem', { name: 'Battlemap', exact: true }).click();

  await mapSvg(page).waitFor({ state: 'visible', timeout: 10_000 });
});
