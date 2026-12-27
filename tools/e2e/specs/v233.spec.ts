// v2.33 smoke checks: off-water Hold Breath / Surface / Gasp toggle and repeat condition save prompt rule persistence.
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Page } from 'playwright-core';
import { check, closeSession, openApp, openSession, setRole, waitForStartup, type Session } from '../lib/app';
import { cellPoint, openBattlemap, tokenCell } from '../lib/battlemap';
import { setupCombat } from '../lib/combat';
import { closeDialogs } from '../lib/live';

let s: Session;
let page: Page;
beforeAll(async () => {
  s = await openSession();
  page = await openApp(s, { role: 'player' });
  await waitForStartup(page);
});
afterAll(async () => {
  await closeSession(s);
});

check('off-water Hold Breath toggle shows Holding Breath badge and Surface / Gasp clears it', async () => {
  await setupCombat(page);
  await setRole(page, 'dm');
  await openBattlemap(page);

  const at = await tokenCell(page, 'Test Paladin');
  if (!at) throw new Error('Test Paladin token not found on battlemap');
  const p = await cellPoint(page, at.col, at.row);
  await page.mouse.click(p.x, p.y);

  const holdBtn = page.getByRole('button', { name: 'Hold Breath', exact: true });
  await holdBtn.waitFor({ state: 'visible', timeout: 10_000 });
  await holdBtn.click();

  await page.getByText(/Holding Breath: \d+r/).waitFor({ state: 'visible', timeout: 5_000 });
  const gaspBtn = page.getByRole('button', { name: 'Surface / Gasp', exact: true });
  await gaspBtn.waitFor({ state: 'visible', timeout: 5_000 });
  await gaspBtn.click();

  await holdBtn.waitFor({ state: 'visible', timeout: 5_000 });
  expect(await page.getByText(/Holding Breath: \d+r/).count()).toBe(0);
});

check('Turn-Start/End Condition Saves house rule toggles and persists across reload', async () => {
  await closeDialogs(page);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^More/ }).click();
  await page.getByRole('menuitem', { name: /^Rules:/ }).click();
  const dlg = page.locator('dialog[open]').last();
  await dlg.waitFor({ state: 'visible', timeout: 10_000 });

  const promptPcs = dlg.getByRole('button', { name: 'Prompt for PCs', exact: true });
  await promptPcs.waitFor({ state: 'visible', timeout: 10_000 });
  await promptPcs.click();
  expect((await promptPcs.getAttribute('class')) ?? '').toContain('active');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForStartup(page);

  const stored = await page.evaluate(() => {
    try {
      return JSON.parse(localStorage.getItem('dnd-forge-house-rules') ?? '{}').repeatSavePrompts;
    } catch {
      return null;
    }
  });
  expect(stored).toBe('prompt_pcs');
});
