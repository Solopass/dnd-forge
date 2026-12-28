// Smoke E2E for Load Starter Party (Character Manager) and authoring/casting a choice-element upcastStep=2 spell.
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Page } from 'playwright-core';
import { check, closeSession, openApp, openSession, setLayout, waitForStartup, type Session } from '../lib/app';
import { closeDialogs } from '../lib/live';

let s: Session;
let page: Page;
beforeAll(async () => {
  s = await openSession();
  page = await openApp(s, { role: 'player' });
  await waitForStartup(page);
  await setLayout(page, 'classic');
});
afterAll(async () => {
  await closeSession(s);
});

check('Load Starter Party adds all 4 SRD starter characters and disables when loaded', async () => {
  await page.getByRole('button', { name: /^Roster/ }).click();
  const dlg = page.locator('dialog[open]', { hasText: /Character Manager/ });
  await dlg.waitFor({ state: 'visible', timeout: 10_000 });

  const loadBtn = dlg.getByRole('button', { name: 'Load Starter Party', exact: true });
  await loadBtn.waitFor({ state: 'visible', timeout: 5_000 });
  await loadBtn.click();

  const doneBtn = dlg.getByRole('button', { name: 'Starter Party Loaded', exact: true });
  await doneBtn.waitFor({ state: 'visible', timeout: 10_000 });
  expect(await doneBtn.isDisabled()).toBe(true);

  const text = await dlg.innerText();
  for (const name of ['Bram Ironvale', 'Talia Dawnkeep', 'Wren Quickstep', 'Orin Ashleaf']) {
    expect(text).toContain(name);
  }
  await closeDialogs(page);
});

check('Homebrew Spell Builder saves a choice-element upcastStep=2 spell and sheet casts with picked damage type', async () => {
  await closeDialogs(page);
  await page.getByRole('button', { name: /^More/ }).click();
  await page.getByRole('menuitem', { name: 'Homebrew Builder' }).click();
  const hb = page.locator('dialog[open]', { hasText: /^\s*Homebrew Builder/ });
  await hb.waitFor({ state: 'visible', timeout: 10_000 });
  await hb.getByRole('tab', { name: 'Spell', exact: true }).click();

  await hb.getByLabel('Name', { exact: true }).fill('Test Step Bolt');
  await hb.getByLabel('Level (0 = cantrip)').fill('2');
  await hb.getByLabel(/^Effect/).selectOption('attack');
  await hb.getByLabel('Damage dice', { exact: true }).fill('3d6');
  await hb.getByLabel('Extra dice per slot level above', { exact: true }).fill('1d6');
  await hb.getByLabel('Every N slot levels', { exact: true }).fill('2');
  await hb.getByLabel('Fire', { exact: true }).check();
  await hb.getByLabel('Cold', { exact: true }).check();
  await hb.getByLabel('Wizard', { exact: true }).check();
  await hb.getByLabel('Description', { exact: true }).fill('Scales by 1d6 per 2 slot levels above 2nd.');
  await hb.getByRole('button', { name: 'Save and add to sheet' }).click();

  await hb.getByRole('status').waitFor({ timeout: 10_000 });
  const status = await hb.getByRole('status').innerText();
  expect(status.toLowerCase()).toContain('saved');
  await closeDialogs(page);

  const picker = page.getByLabel('Damage type for Test Step Bolt');
  await picker.waitFor({ state: 'visible', timeout: 10_000 });
  await picker.selectOption('cold');

  const slotPicker = page.getByLabel('Cast level for Test Step Bolt');
  if (await slotPicker.isVisible()) {
    const stepBoltRow = slotPicker.locator('xpath=ancestor::div[contains(@class,"action-row")][1]');
    const rowScope = (await stepBoltRow.count()) > 0 ? stepBoltRow : slotPicker.locator('xpath=..');
    await slotPicker.selectOption('3');
    // +1 slot level with upcastStep=2 must stay at 3d6 (0 extra increments).
    expect(await rowScope.innerText()).toContain('3d6');
    const l4Count = await slotPicker.locator('option[value="4"]').count();
    if (l4Count > 0) {
      await slotPicker.selectOption('4');
      // +2 slot levels with upcastStep=2 adds 1 increment -> 4d6.
      expect(await rowScope.innerText()).toContain('4d6');
    }
  }
});
