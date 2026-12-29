// Showcase replay generator: records a full combat + battlemap session (walls, door, window,
// secret door, darkness + torch, token drag, combat rolls, AoE), ends the session, and saves:
//   1. showcase-backup.json  (Sidereroll backup with replays included — restore in Settings > Backups)
//   2. showcase-recap.md     (Markdown session recap — optionally feed to tools/e2e/local-ai-recap.ts)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Page } from 'playwright-core';
import { check, closeSession, openApp, openSession, setRole, waitForStartup, type Session } from '../lib/app';
import { cellPoint, closeMapTools, dragCells, dragToken, mapSvg, openBattlemap, openMapTools, tokenCell } from '../lib/battlemap';
import { setRandom, setupCombat } from '../lib/combat';
import { closeDialogs } from '../lib/live';
import { folderFiles, readFolderFile, useOpfsFolderPicker } from '../lib/opfs';

let s: Session;
let page: Page;

const outDir = process.env.E2E_RUN_DIR ?? join(import.meta.dir, '../runs/showcase-manual');

async function openReplayDialog(p: Page) {
  await closeDialogs(p);
  await p.getByRole('button', { name: /^More/ }).click();
  await p.getByRole('menuitem', { name: /^Session Replay/ }).click();
  const dlg = p.locator('dialog[open]').last();
  await dlg.waitFor({ state: 'visible', timeout: 10_000 });
  return dlg;
}

beforeAll(async () => {
  mkdirSync(outDir, { recursive: true });
  s = await openSession();
  await useOpfsFolderPicker(s.ctx);
  page = await openApp(s, { role: 'player', width: 1280 });
  await waitForStartup(page);
});

afterAll(async () => {
  await closeSession(s);
});

check('record showcase battlemap + combat session and export replay backup + recap', async () => {
  await setupCombat(page, ['srd14-spl-burning-hands']);
  await setRole(page, 'dm');
  await openBattlemap(page);

  // Start Session Replay recording
  const startDlg = await openReplayDialog(page);
  const startBtn = startDlg.getByRole('button', { name: 'Start session', exact: true });
  if (await startBtn.isVisible()) await startBtn.click();
  await startDlg.getByRole('button', { name: 'End session', exact: true }).waitFor({ state: 'visible', timeout: 5_000 });
  await closeDialogs(page);

  // 1. Build a small dungeon slice: wall, toggleable door, window, secret door
  await openMapTools(page);
  await page.getByLabel('Fog and terrain brush').selectOption('wall');
  await dragCells(page, [6, 1], [6, 6], 12);

  await openMapTools(page);
  await page.getByLabel('Fog and terrain brush').selectOption('door');
  await closeMapTools(page);
  const doorPt = await cellPoint(page, 6, 3);
  await page.mouse.click(doorPt.x, doorPt.y);

  await openMapTools(page);
  await page.getByLabel('Fog and terrain brush').selectOption('window');
  await closeMapTools(page);
  const winPt = await cellPoint(page, 6, 4);
  await page.mouse.click(winPt.x, winPt.y);

  await openMapTools(page);
  await page.getByLabel('Fog and terrain brush').selectOption('secret');
  await closeMapTools(page);
  const secPt = await cellPoint(page, 6, 5);
  await page.mouse.click(secPt.x, secPt.y);

  // 2. Switch to Move, open the door, drag Test Paladin near the foes
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  await page.mouse.click(doorPt.x, doorPt.y);
  await dragToken(page, 'Test Paladin', 10, 2);
  expect(await tokenCell(page, 'Test Paladin')).toEqual({ col: 10, row: 2 });

  // 3. Darkness + torch so the replay shows lighting/vision contrast
  await openMapTools(page);
  const visionBtn = page.getByRole('button', { name: /^Vision (ON|OFF)$/ });
  if ((await visionBtn.innerText()).includes('OFF')) await visionBtn.click();
  await page.getByLabel('Ambient light').selectOption('dark');
  await page.getByLabel('Map light brush').selectOption('torch');
  await closeMapTools(page);
  const torchPt = await cellPoint(page, 10, 3);
  await page.mouse.click(torchPt.x, torchPt.y);

  // 4. Roll a dramatic critical hit in the status console (shows up in replay log)
  await setRandom(page, 0.999);
  await page.locator('.dice-tray button', { hasText: /^d20$/ }).click();
  await page.waitForTimeout(250);
  await setRandom(page, 0.5);
  await page.locator('.dice-tray button', { hasText: /^d8$/ }).click();
  await page.waitForTimeout(250);

  // 5. Cast Burning Hands cone east across Dummy and Steam Mephit
  await closeDialogs(page);
  await setRole(page, 'player');
  await page.locator('.combat-drawer').getByRole('button', { name: 'Battlemap' }).click();
  await mapSvg(page).waitFor({ state: 'visible', timeout: 10_000 });
  const picker = page.getByLabel('Choose attack or spell on battlemap');
  await picker.waitFor({ state: 'visible', timeout: 10_000 });
  const bhLabel = (await picker.locator('option').allTextContents()).find((o) => o.startsWith('Burning Hands'));
  if (bhLabel) {
    await picker.selectOption({ label: bhLabel });
    const east = await cellPoint(page, 14, 2);
    await page.mouse.click(east.x, east.y);
    await page.waitForTimeout(250);
    const applyAoe = page.getByRole('button', { name: /^Apply AoE \(\d\)$/ });
    if (await applyAoe.isVisible()) await applyAoe.click();
    await page.waitForTimeout(400);
  }

  // 6. Stop recording and grab the Recap .md download
  const endDlg = await openReplayDialog(page);
  await endDlg.getByRole('button', { name: 'End session', exact: true }).click();
  const watchBtn = endDlg.getByRole('button', { name: 'Watch', exact: true }).first();
  await watchBtn.waitFor({ state: 'visible', timeout: 10_000 });
  await watchBtn.click();

  const dlPromise = page.waitForEvent('download', { timeout: 10_000 });
  await endDlg.getByRole('button', { name: 'Recap .md', exact: true }).click();
  const dl = await dlPromise;
  const recapPath = join(outDir, 'showcase-recap.md');
  await dl.saveAs(recapPath);

  // 7. Export a full Sidereroll backup JSON (with replays included) via OPFS folder picker
  await closeDialogs(page);
  await page.getByRole('button', { name: /^More/ }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  const settings = page.locator('dialog[open]', { hasText: /BACKUPS/ });
  await settings.waitFor({ state: 'visible', timeout: 10_000 });
  await settings.getByText('BACKUP FOLDER', { exact: true }).scrollIntoViewIfNeeded();
  await settings.getByRole('button', { name: 'Choose backup folder...' }).click();
  await settings.getByText(/Backing up to "/).waitFor({ timeout: 10_000 });

  const includeReplays = settings.getByLabel(/Include replays/i);
  if ((await includeReplays.count()) > 0 && !(await includeReplays.isChecked())) {
    await includeReplays.click();
    await page.waitForTimeout(300);
  }

  await settings.getByRole('button', { name: 'Back up now' }).click();
  await settings.getByText(/Last backup/).waitFor({ timeout: 20_000 });
  await page.waitForTimeout(300);

  const files = await folderFiles(page);
  const backupName = files.find((f) => f.endsWith('.json'));
  if (!backupName) throw new Error('No backup JSON file written to OPFS folder');
  const backupJson = await readFolderFile(page, backupName);
  const backupPath = join(outDir, 'showcase-backup.json');
  writeFileSync(backupPath, backupJson, 'utf8');

  const parsed = JSON.parse(backupJson) as { app?: string; replayFrames?: unknown[] };
  expect(parsed.app).toBe('dnd-forge');
  expect((parsed.replayFrames ?? []).length).toBeGreaterThan(0);

  console.log(`[showcase] Saved backup: ${backupPath}`);
  console.log(`[showcase] Saved recap:  ${recapPath}`);
});
