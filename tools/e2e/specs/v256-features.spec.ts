// E2E coverage for v2.56 features (phases 1-4 & follow-up fixes):
// VTT window/secret brushes + Player View masking, EncounterBuilder sim risk strip,
// Binder wiki backlinks, ReplayModal recap controls, ThemeStudio preview sandbox,
// HP & Inspiration ticker feeds, and Visual Dice Tray overlay.
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Page } from 'playwright-core';
import { check, closeSession, openApp, openSession, setRole, waitForStartup, type Session } from '../lib/app';
import { cellPoint, closeMapTools, mapSvg, openBattlemap, openMapTools } from '../lib/battlemap';
import { setupCombat } from '../lib/combat';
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

check('ticker: HP and Inspiration feeds toggle on and persist after closing Customize', async () => {
  const ticker = page.getByRole('region', { name: 'Character ticker' });
  await ticker.waitFor({ state: 'visible', timeout: 10_000 });

  await page.locator('.topbar-customize').click();
  const bar = page.getByRole('region', { name: 'Customize layout' });
  await bar.waitFor({ state: 'visible', timeout: 10_000 });
  const group = bar.getByRole('group', { name: 'Ticker feeds and speed' });
  await group.waitFor({ state: 'visible', timeout: 5_000 });

  await group.getByRole('button', { name: 'HP', exact: true }).click();
  await group.getByRole('button', { name: 'Inspiration', exact: true }).click();

  const text = await ticker.innerText();
  expect(text).toContain('HP');
  expect(text).toContain('INSP');

  await bar.getByRole('button', { name: 'Done', exact: true }).click();
  await bar.waitFor({ state: 'hidden', timeout: 5_000 });
  const afterDone = await ticker.innerText();
  expect(afterDone).toContain('HP');
  expect(afterDone).toContain('INSP');
});

check('Visual Dice Tray overlay can be enabled in Settings and shows roll results', async () => {
  await closeDialogs(page);
  await page.getByRole('button', { name: /^More/ }).click();
  await page.getByRole('menuitem', { name: /^Settings/ }).click();
  const dlg = page.locator('dialog[open]').last();
  await dlg.waitFor({ state: 'visible', timeout: 10_000 });

  const toggle = dlg.locator('.forge-row-between', { hasText: 'Visual Dice Tray' }).getByRole('button');
  await toggle.waitFor({ state: 'visible', timeout: 5_000 });
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') {
    await toggle.click();
  }
  expect(await toggle.getAttribute('aria-pressed')).toBe('true');
  await closeDialogs(page);

  await page.locator('.dice-tray button', { hasText: /^d20$/ }).click();
  const overlay = page.locator('.dice-tray-overlay');
  await overlay.waitFor({ state: 'visible', timeout: 5_000 });
  expect((await overlay.getAttribute('aria-label')) ?? '').toMatch(/\d+/);
  await overlay.click();
  await overlay.waitFor({ state: 'hidden', timeout: 5_000 });
});

check('Theme Studio preview sandbox cycles sample d20 and updates across tabs', async () => {
  await closeDialogs(page);
  await page.locator('header.topbar button[aria-label="Themes"]').click();
  const dlg = page.locator('dialog[open]').last();
  await dlg.waitFor({ state: 'visible', timeout: 10_000 });

  await dlg.getByRole('button', { name: 'Quick Tweak', exact: true }).click();
  const preview = dlg.getByLabel('Live theme preview');
  await preview.waitFor({ state: 'visible', timeout: 5_000 });

  const d20Btn = preview.getByRole('button', { name: 'Cycle sample d20 roll preview' });
  const beforeText = await d20Btn.innerText();
  await d20Btn.click();
  const afterText = await d20Btn.innerText();
  expect(afterText).not.toBe(beforeText);

  await dlg.getByRole('button', { name: /Customize Anything/ }).click();
  await preview.waitFor({ state: 'visible', timeout: 5_000 });
  expect(await preview.innerText()).toMatch(/Contrast \d+(\.\d+)?:1/);

  await page.keyboard.press('Escape');
  await dlg.waitFor({ state: 'hidden', timeout: 5_000 });
});

check('EncounterBuilder shows Monte Carlo risk strip with finite values', async () => {
  await closeDialogs(page);
  await setRole(page, 'dm');
  await page.getByRole('button', { name: /^Encounter Forge/ }).first().click();
  const dlg = page.locator('dialog[open]').last();
  await dlg.waitFor({ state: 'visible', timeout: 10_000 });

  const search = dlg.getByPlaceholder('Search monsters by name...');
  await search.fill('Goblin');
  await page.waitForTimeout(200);
  const addBtn = dlg.locator('tbody tr').first().getByRole('button', { name: '+ Stage', exact: true });
  await addBtn.click();

  await dlg.getByText(/Sim:\s*(TRIVIAL|EASY|MEDIUM|HARD|DEADLY)/i).waitFor({ state: 'visible', timeout: 5_000 });
  const text = await dlg.innerText();
  expect(text).toContain('Party HP loss:');
  expect(text).toContain('TPK risk:');
  expect(text).not.toContain('NaN');

  await closeDialogs(page);
});

check('Campaign Binder renders Referenced by backlinks and filters to the referencing entry', async () => {
  await closeDialogs(page);
  await setRole(page, 'dm');

  const dmTab = page.getByRole('button', { name: /Campaign Binder|Binder/i }).first();
  await dmTab.waitFor({ state: 'visible', timeout: 10_000 });
  await dmTab.click();

  const titleInput = page.getByPlaceholder('Captain Vane, Harbor Tavern...');
  await titleInput.waitFor({ state: 'visible', timeout: 10_000 });
  await titleInput.fill('Elder Oak');
  await page.getByRole('button', { name: 'Add to Campaign Binder', exact: true }).click();

  await titleInput.fill('Moonwell');
  await page.getByPlaceholder('Motivations, clues, secret doors, [[Links]], @Name or @[Multi Word]...').fill('Located beside the [[Elder Oak]].');
  await page.getByRole('button', { name: 'Add to Campaign Binder', exact: true }).click();

  const elderSummary = page.locator('details summary', { hasText: 'Elder Oak' }).first();
  await elderSummary.waitFor({ state: 'visible', timeout: 5_000 });
  await elderSummary.click();
  const refSection = page.getByLabel('Referenced by').first();
  await refSection.waitFor({ state: 'visible', timeout: 5_000 });
  const pill = refSection.getByRole('button', { name: 'Moonwell', exact: true });
  await pill.click();

  expect(await page.getByLabel('Search campaign binder').inputValue()).toBe('Moonwell');
});

check('VTT window and secret door brushes work and Player View hides secret door styling', async () => {
  await closeDialogs(page);
  await setRole(page, 'player');
  await setupCombat(page);
  await setRole(page, 'dm');
  await openBattlemap(page);

  await openMapTools(page);
  await page.getByLabel('Fog and terrain brush').selectOption('window');
  await closeMapTools(page);
  const winPt = await cellPoint(page, 5, 4);
  await page.mouse.click(winPt.x, winPt.y);

  await openMapTools(page);
  await page.getByLabel('Fog and terrain brush').selectOption('secret');
  await closeMapTools(page);
  const secPt = await cellPoint(page, 5, 5);
  await page.mouse.click(secPt.x, secPt.y);

  await openMapTools(page);
  const clearBtn = page.getByRole('button', { name: /^Clear Terrain \(/ });
  expect(await clearBtn.innerText()).toMatch(/Clear Terrain \([2-9]\d*\)/);

  // DM sees secret door marker 'S' before switching to player preview
  const dmTexts = await mapSvg(page).locator('text').allTextContents();
  expect(dmTexts).toContain('S');

  await page.getByRole('button', { name: /^Preview as player/ }).click();
  await page.waitForTimeout(300);
  const playerTexts = await mapSvg(page).locator('text').allTextContents();
  expect(playerTexts).not.toContain('S');

  // Toggle back to DM view cleanly
  await openMapTools(page);
  await page.getByRole('button', { name: /^Preview as player/ }).click();
  await closeMapTools(page);
});

check('ReplayModal shows Copy recap and Recap .md buttons for a recorded session', async () => {
  await closeDialogs(page);
  await page.getByRole('button', { name: /^More/ }).click();
  await page.getByRole('menuitem', { name: /^Session Replay/ }).click();
  const dlg = page.locator('dialog[open]').last();
  await dlg.waitFor({ state: 'visible', timeout: 10_000 });

  const startBtn = dlg.getByRole('button', { name: 'Start session', exact: true });
  if (await startBtn.isVisible()) await startBtn.click();
  const endBtn = dlg.getByRole('button', { name: 'End session', exact: true });
  await endBtn.waitFor({ state: 'visible', timeout: 5_000 });
  await endBtn.click();

  const watchBtn = dlg.getByRole('button', { name: 'Watch', exact: true }).first();
  await watchBtn.waitFor({ state: 'visible', timeout: 10_000 });
  await watchBtn.click();

  await dlg.getByRole('button', { name: 'Copy recap', exact: true }).waitFor({ state: 'visible', timeout: 5_000 });
  await dlg.getByRole('button', { name: 'Recap .md', exact: true }).waitFor({ state: 'visible', timeout: 5_000 });
  await closeDialogs(page);
});
