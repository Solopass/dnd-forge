// Backup: pick a folder (browser-private, see lib/opfs.ts), back up, change data, replace-restore, with and without replays.
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Locator, Page } from 'playwright-core';
import { check, closeSession, openApp, openSession, waitForStartup, type Session } from '../lib/app';
import { buildTestCharacter } from '../lib/characters';
import { closeAllDialogs, dbCount, importCharacterAsDm } from '../lib/content';
import { FOLDER_NAME, folderFiles, readFolderFile, useOpfsFolderPicker } from '../lib/opfs';
import { installFakeGithub } from '../lib/fake-github';

let s: Session;
let page: Page;

beforeAll(async () => {
  s = await openSession();
  await installFakeGithub(s.ctx, {}); // GitHub answers 404 to everything; the spec never needs it, and nothing reaches the real one
  await useOpfsFolderPicker(s.ctx);
  page = await openApp(s);
  await waitForStartup(page);
  // the app names the file by the browser's local date; `bun test` runs in UTC, so take the date from the page
  pageToday = await page.evaluate(() => {
    const d = new Date();
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()] as [number, number, number];
  });
});
afterAll(async () => {
  await closeSession(s);
});

const hero = (name: string) =>
  buildTestCharacter({ name, className: 'Fighter', speciesName: 'Human', backgroundName: 'Soldier', level: 2, ruleset: '2014' } as never);

async function openBackupSettings(): Promise<Locator> {
  await closeAllDialogs(page);
  await page.getByRole('button', { name: /^More/ }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  const dlg = page.locator('dialog[open]', { hasText: /BACKUPS/ });
  await dlg.waitFor({ state: 'visible' });
  await dlg.getByText('BACKUP FOLDER', { exact: true }).scrollIntoViewIfNeeded();
  return dlg;
}

async function charNames(): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const req = indexedDB.open('dnd-forge-local-db');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const all = req.result.transaction('characters').objectStore('characters').getAll();
          all.onsuccess = () => {
            req.result.close();
            resolve((all.result as { name: string }[]).map((c) => c.name).sort());
          };
        };
      })
  );
}

let pageToday: [number, number, number] = [0, 0, 0];
const todayFile = () => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `sidereroll-backup-${pageToday[0]}-${p(pageToday[1])}-${p(pageToday[2])}.json`;
};

async function backupNow(dlg: Locator): Promise<Record<string, unknown>> {
  await dlg.getByRole('button', { name: 'Back up now' }).click();
  await dlg.getByText(/Last backup/).waitFor({ timeout: 20_000 });
  await page.waitForTimeout(300);
  return JSON.parse(await readFolderFile(page, todayFile())) as Record<string, unknown>;
}

async function restoreReplace(dlg: Locator, json: string): Promise<void> {
  await dlg.locator('input[type="file"][accept*="json"]').setInputFiles({ name: 'restore.json', mimeType: 'application/json', buffer: Buffer.from(json) });
  await dlg.getByRole('button', { name: 'Replace everything...' }).click();
  await dlg.getByRole('alertdialog', { name: 'Confirm replace everything' }).getByRole('button', { name: 'Yes, replace everything' }).click();
  await dlg.getByRole('alertdialog').waitFor({ state: 'hidden', timeout: 30_000 });
}

/** The box is saved asynchronously, so click it and wait for the new state. */
async function setBox(box: Locator, on: boolean): Promise<void> {
  if ((await box.isChecked()) === on) return;
  await box.click({ noWaitAfter: true });
  const t0 = Date.now();
  while ((await box.isChecked()) !== on) {
    if (Date.now() - t0 > 8000) throw new Error('Include replays did not change');
    await page.waitForTimeout(150);
  }
}

check('folder: choosing the folder works through the real picker code, and "Back up now" writes today\'s file there', async () => {
  const dlg = await openBackupSettings();
  expect(await dlg.innerText()).toContain('No folder chosen yet');
  await dlg.getByRole('button', { name: 'Choose backup folder...' }).click();
  await dlg.getByText(`Backing up to "${FOLDER_NAME}"`).waitFor({ timeout: 10_000 });
  const bundle = await backupNow(dlg);
  expect(await folderFiles(page)).toContain(todayFile());
  expect(bundle.app).toBe('dnd-forge');
  expect(Array.isArray(bundle.characters)).toBe(true);
  expect((bundle.characters as { name: string }[]).map((c) => c.name)).toContain('Armorer Artificer');
  // a slim backup leaves out the built-in SRD (thousands of rows)
  expect((bundle.compendium as unknown[]).length).toBeLessThan(200);
  await closeAllDialogs(page);
});

check('replace-restore: data changed after the backup is swapped back to what the file holds', async () => {
  await closeAllDialogs(page);
  await importCharacterAsDm(page, hero('Backup Alpha'));
  let dlg = await openBackupSettings();
  const file = await backupNow(dlg);
  expect((file.characters as { name: string }[]).map((c) => c.name)).toContain('Backup Alpha');
  const saved = await readFolderFile(page, todayFile());
  await closeAllDialogs(page);

  // change data: a new character appears
  await importCharacterAsDm(page, hero('Backup Beta'));
  expect(await charNames()).toEqual(['Armorer Artificer', 'Backup Alpha', 'Backup Beta']);

  dlg = await openBackupSettings();
  await restoreReplace(dlg, saved);
  expect(await dlg.innerText()).toMatch(/Restored|restored|replaced/);
  expect(await charNames()).toEqual(['Armorer Artificer', 'Backup Alpha']);
  // a safety file of what was there before the restore was written to the folder first
  const files = await folderFiles(page);
  expect(files.length).toBeGreaterThanOrEqual(2);
  await closeAllDialogs(page);
});

check('replays: included by default, left out when the box is off, and a restore keeps or brings back what the file holds', async () => {
  await closeAllDialogs(page);
  // the session recorder notes every encounter change: add a creature, then step the turn
  await page.getByRole('button', { name: 'Quick Demo: Spawn 2× Goblin' }).click();
  await page.getByRole('button', { name: 'Start combat' }).click();
  await page.getByRole('button', { name: 'Next Turn' }).click();
  await page.waitForFunction(() => document.body.innerText.includes('REC'), undefined, { timeout: 5000 });
  const t0 = Date.now();
  while ((await dbCount(page, 'replayFrames')) === 0 && Date.now() - t0 < 15_000) await page.waitForTimeout(500);
  // the recorder flushes in small batches: wait until the count stops growing
  let frames = await dbCount(page, 'replayFrames');
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(700);
    const n = await dbCount(page, 'replayFrames');
    if (n === frames) break;
    frames = n;
  }
  expect(frames).toBeGreaterThan(0);

  const dlg = await openBackupSettings();
  const box = dlg.getByLabel('Include replays');
  expect(await box.isChecked()).toBe(true);
  const withReplays = await backupNow(dlg);
  const fileFrames = (withReplays.replayFrames as unknown[]).length;
  expect(fileFrames).toBe(frames);
  const withJson = await readFolderFile(page, todayFile());

  await setBox(box, false);
  expect(await box.isChecked()).toBe(false);
  const without = await backupNow(dlg);
  expect(without.replayFrames).toBeUndefined();
  expect(without.replayAssets).toBeUndefined();
  expect(Array.isArray(without.characters)).toBe(true);
  const withoutJson = await readFolderFile(page, todayFile());
  expect(withoutJson.length).toBeLessThan(withJson.length);

  // replace-restore of a file with no replay data leaves the local replays alone
  await restoreReplace(dlg, withoutJson);
  // (a restore changes the encounter, which the recorder may note as one more frame, so this is 'at least')
  expect(await dbCount(page, 'replayFrames')).toBeGreaterThanOrEqual(frames);

  // replace-restore of a file that has them brings them back after they were deleted
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('dnd-forge-local-db');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction('replayFrames', 'readwrite');
          tx.objectStore('replayFrames').clear();
          tx.oncomplete = () => {
            req.result.close();
            resolve();
          };
        };
      })
  );
  expect(await dbCount(page, 'replayFrames')).toBe(0);
  await restoreReplace(dlg, withJson);
  expect(await dbCount(page, 'replayFrames')).toBeGreaterThanOrEqual(fileFrames);
  await setBox(box, true);
  await closeAllDialogs(page);
});
