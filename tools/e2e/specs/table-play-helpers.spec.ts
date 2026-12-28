// Smoke tests for PartyTab Coin Split/XP Divider, DmScreenTab Travel/Scroll/Bastion calculator,
// and ItemInspectorPanel costly spell component reminder.
import { afterAll, beforeAll } from 'bun:test';
import type { Page } from 'playwright-core';
import { check, closeSession, openApp, openSession, setRole, waitForStartup, type Session } from '../lib/app';
import { closeDialogs } from '../lib/live';

let s: Session;
let page: Page;
beforeAll(async () => {
  s = await openSession();
  page = await openApp(s, { role: 'dm' });
  await waitForStartup(page);
});
afterAll(async () => {
  await closeSession(s);
});

check('PartyTab Coin Split & XP Divider expands and splits evenly', async () => {
  await setRole(page, 'dm');
  const partyNav = page.getByRole('button', { name: /Party & Sync/i }).first();
  await partyNav.waitFor({ state: 'visible', timeout: 10_000 });
  await partyNav.click();

  const summary = page.getByText(/COIN SPLIT & XP DIVIDER/i).first();
  await summary.waitFor({ state: 'visible', timeout: 10_000 });
  await summary.click();

  await page.getByText(/Each:/i).first().waitFor({ state: 'visible', timeout: 5_000 });
});

check('DmScreenTab Travel, Scroll Scribing & 2024 Bastion Calculator updates output', async () => {
  await setRole(page, 'dm');
  const screenNav = page.getByRole('button', { name: /DM Screen/i }).first();
  await screenNav.waitFor({ state: 'visible', timeout: 10_000 });
  await screenNav.click();

  const summary = page.getByText(/TRAVEL, SCROLL SCRIBING & 2024 BASTION CALCULATOR/i).first();
  await summary.waitFor({ state: 'visible', timeout: 10_000 });
  await summary.click();

  const levelInput = page.getByLabel('Bastion character level');
  await levelInput.waitFor({ state: 'visible', timeout: 5_000 });
  await levelInput.fill('9');
  await page.getByText(/4 special facilities/i).first().waitFor({ state: 'visible', timeout: 5_000 });
});

check('ItemInspectorPanel displays costly spell component warning for Revivify', async () => {
  await closeDialogs(page);
  await setRole(page, 'player');

  await page.getByRole('tab', { name: /Spells/i }).first().click();
  await page.getByRole('button', { name: /\+ Add Spell/i }).first().click();
  const dlg = page.locator('dialog[open]').last();
  await dlg.waitFor({ state: 'visible', timeout: 10_000 });

  const search = dlg.getByLabel('Search compendium');
  const classFilter = dlg.getByRole('button', { name: /Artificer/i });
  if (await classFilter.isVisible()) await classFilter.click();
  await search.fill('Revivify');
  await dlg.locator('.compendium__row', { hasText: 'Revivify' }).first().click();
  await dlg.getByRole('button', { name: '+ Sheet', exact: true }).click();
  await closeDialogs(page);

  await page.getByText('Revivify').first().click();
  await page.getByText(/300 gp/i).first().waitFor({ state: 'visible', timeout: 5_000 });
});
