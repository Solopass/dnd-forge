// E2E smoke checks for Phase 1 scriptable macros (MacroBar) and Replay-to-Script (Session Replay).
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Page } from 'playwright-core';
import { check, closeSession, openApp, openSession, setRole, waitForStartup, type Session } from '../lib/app';
import { cellPoint, openBattlemap, tokenCell } from '../lib/battlemap';
import { setupCombat } from '../lib/combat';
import { closeDialogs } from '../lib/live';

let s: Session;
let page: Page;

async function openReplayDialog(p: Page) {
  await closeDialogs(p);
  await p.getByRole('button', { name: /^More/ }).click();
  await p.getByRole('menuitem', { name: /^Session Replay/ }).click();
  const dlg = p.locator('dialog[open]').last();
  await dlg.waitFor({ state: 'visible', timeout: 10_000 });
  return dlg;
}

beforeAll(async () => {
  s = await openSession();
  page = await openApp(s, { role: 'player' });
  await waitForStartup(page);
});

afterAll(async () => {
  await closeSession(s);
});

check('MacroBar script validates, runs, saves, and persists across reload', async () => {
  await closeDialogs(page);
  await page.getByRole('button', { name: 'Run Script', exact: true }).click();
  await page.getByRole('button', { name: 'Hold breath & Dodge', exact: true }).click();

  await page.getByRole('button', { name: 'Validate', exact: true }).click();
  await page.getByText('Valid: 3 commands.').waitFor({ state: 'visible', timeout: 5_000 });

  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await page.getByText('Done: 3 steps.').waitFor({ state: 'visible', timeout: 5_000 });
  const log = page.getByLabel('Script execution log');
  expect(await log.locator('li').count()).toBe(3);

  await page.getByRole('button', { name: 'Save as Macro', exact: true }).click();
  await page.getByText('Saved as script macro.').waitFor({ state: 'visible', timeout: 5_000 });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForStartup(page);

  const chip = page.getByRole('button', { name: /^Hold breath & Dodge/ });
  await chip.waitFor({ state: 'visible', timeout: 10_000 });
  expect((await chip.textContent()) ?? '').toContain('script');
});

check('MacroBar rejects invalid scripts and cancels mid-wait runs', async () => {
  await closeDialogs(page);
  const openBtn = page.getByRole('button', { name: 'Run Script', exact: true });
  if ((await openBtn.count()) > 0) await openBtn.click();

  const editor = page.getByLabel('Command script');
  await editor.fill('invalid_cmd self');
  await page.getByRole('button', { name: 'Validate', exact: true }).click();
  await page.getByText(/Unknown command/i).waitFor({ state: 'visible', timeout: 5_000 });

  await editor.fill('wait 4000\nlog "Should not run"');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  const stopBtn = page.getByRole('button', { name: 'Stop', exact: true });
  await stopBtn.waitFor({ state: 'visible', timeout: 5_000 });
  await stopBtn.click();

  await page.getByText(/cancelled/i).waitFor({ state: 'visible', timeout: 5_000 });
  expect(await page.getByText(/Done:/).count()).toBe(0);
});

check('Session Replay extracts a command script from a recorded session and saves it to MacroBar', async () => {
  await setupCombat(page);
  await setRole(page, 'dm');
  await openBattlemap(page);

  const startDlg = await openReplayDialog(page);
  const endExisting = startDlg.getByRole('button', { name: 'End session', exact: true });
  if (await endExisting.isVisible()) {
    await endExisting.click();
    await startDlg.getByRole('button', { name: 'Start session', exact: true }).waitFor({ state: 'visible', timeout: 5_000 });
  }
  await startDlg.getByRole('button', { name: 'Start session', exact: true }).click();
  await startDlg.getByRole('button', { name: 'End session', exact: true }).waitFor({ state: 'visible', timeout: 5_000 });
  await closeDialogs(page);

  const at = await tokenCell(page, 'Test Paladin');
  if (!at) throw new Error('Test Paladin token not found on battlemap');
  const pt = await cellPoint(page, at.col, at.row);
  await page.mouse.click(pt.x, pt.y);

  const holdBtn = page.getByRole('button', { name: 'Hold Breath', exact: true });
  await holdBtn.waitFor({ state: 'visible', timeout: 10_000 });
  await holdBtn.click();
  await page.getByText(/Holding Breath: \d+r/).waitFor({ state: 'visible', timeout: 5_000 });

  const replayDlg = await openReplayDialog(page);
  await replayDlg.getByRole('button', { name: 'End session', exact: true }).click();
  const watchBtn = replayDlg.getByRole('button', { name: 'Watch', exact: true }).first();
  await watchBtn.waitFor({ state: 'visible', timeout: 10_000 });
  await watchBtn.click();

  const createBtn = replayDlg.getByRole('button', { name: 'Create script', exact: true });
  await createBtn.waitFor({ state: 'visible', timeout: 10_000 });
  await createBtn.click();

  const panel = replayDlg.getByRole('region', { name: 'Create script from replay' });
  await panel.waitFor({ state: 'visible', timeout: 5_000 });
  await panel.getByLabel('Script actor').selectOption('');
  await panel.getByRole('button', { name: 'Whole session', exact: true }).click();

  const scriptBox = panel.getByLabel('Generated command script');
  await page.waitForFunction(
    () => {
      const el = document.querySelector('textarea[aria-label="Generated command script"]') as HTMLTextAreaElement | null;
      return Boolean(el && el.value.includes('hold_breath'));
    },
    null,
    { timeout: 10_000 }
  );
  const dsl = await scriptBox.inputValue();
  expect(dsl).toContain('hold_breath');
  expect(await panel.getByRole('button', { name: 'Copy DSL', exact: true }).isEnabled()).toBe(true);
  expect(await panel.getByRole('button', { name: 'Copy JSON', exact: true }).isEnabled()).toBe(true);

  await panel.getByLabel('Replay script macro name').fill('Recorded Brace');
  await panel.getByRole('button', { name: 'Save as Script Macro', exact: true }).click();
  await panel.getByText('Saved as script macro.').waitFor({ state: 'visible', timeout: 5_000 });

  await closeDialogs(page);
  await setRole(page, 'player');
  const savedChip = page.getByRole('button', { name: /^Recorded Brace/ });
  await savedChip.waitFor({ state: 'visible', timeout: 10_000 });
  expect((await savedChip.textContent()) ?? '').toContain('script');
});
