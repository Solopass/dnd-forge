// Smoke E2E for Load Starter Party (2014 + 2024), choice-element upcastStep=2 spell, ItemInspectorPanel damage type, and Base armor picker.
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Page } from 'playwright-core';
import { check, closeSession, openApp, openSession, setLayout, waitForStartup, type Session } from '../lib/app';
import { closeDialogs } from '../lib/live';
import { searchCompendium } from '../lib/content';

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

check('Load Starter Party adds all 4 SRD 2014 and 2024 starter characters and disables independently', async () => {
  await page.getByRole('button', { name: /^Roster/ }).click();
  const dlg = page.locator('dialog[open]', { hasText: /Character Manager/ });
  await dlg.waitFor({ state: 'visible', timeout: 10_000 });

  const loadBtn = dlg.getByRole('button', { name: 'Load Starter Party', exact: true });
  await loadBtn.waitFor({ state: 'visible', timeout: 5_000 });
  await loadBtn.click();

  const doneBtn = dlg.getByRole('button', { name: 'Starter Party Loaded', exact: true });
  await doneBtn.waitFor({ state: 'visible', timeout: 10_000 });
  expect(await doneBtn.isDisabled()).toBe(true);

  const text14 = await dlg.innerText();
  for (const name of ['Bram Ironvale', 'Talia Dawnkeep', 'Wren Quickstep', 'Orin Ashleaf']) {
    expect(text14).toContain(name);
  }

  const rulesetSelect = dlg.getByLabel('Starter party ruleset');
  await rulesetSelect.selectOption('2024');
  const load24Btn = dlg.getByRole('button', { name: 'Load Starter Party', exact: true });
  await load24Btn.waitFor({ state: 'visible', timeout: 5_000 });
  expect(await load24Btn.isDisabled()).toBe(false);
  await load24Btn.click();

  const done24Btn = dlg.getByRole('button', { name: 'Starter Party Loaded', exact: true });
  await done24Btn.waitFor({ state: 'visible', timeout: 10_000 });
  expect(await done24Btn.isDisabled()).toBe(true);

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

check('ItemInspectorPanel reflects picked damage type for Test Step Bolt', async () => {
  await page.getByText('Test Step Bolt', { exact: true }).first().click();
  const inspectorPicker = page.locator('.inspector-upcast-select[aria-label="Damage type for Test Step Bolt"]');
  await inspectorPicker.waitFor({ state: 'visible', timeout: 10_000 });
  await inspectorPicker.selectOption('cold');
  expect(await inspectorPicker.inputValue()).toBe('cold');
  const preview = inspectorPicker.locator('xpath=ancestor::div[contains(@class,"subpanel")][1]/div[1]');
  expect((await preview.innerText()).toLowerCase()).toContain('3d6 cold');
});

check('ItemInspectorPanel shows Base armor picker for Adamantine Armor and saves selection', async () => {
  await closeDialogs(page);
  const { dlg, rows } = await searchCompendium(page, 'Adamantine Armor');
  await rows.first().waitFor({ state: 'visible', timeout: 10_000 });
  await rows.first().click();
  await dlg.getByRole('button', { name: '+ Sheet', exact: true }).click();
  await closeDialogs(page);

  await page.getByRole('tab', { name: /^Inventory$/i }).click();
  await page.getByText('Adamantine Armor', { exact: true }).first().click();
  const baseArmor = page.getByLabel('Base armor');
  await baseArmor.waitFor({ state: 'visible', timeout: 10_000 });
  await baseArmor.selectOption('18:0');
  expect(await baseArmor.inputValue()).toBe('18:0');
});
