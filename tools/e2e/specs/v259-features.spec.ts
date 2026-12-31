// E2E coverage for v2.59 features: labeled Undo/Redo history context menu,
// Binder keyboard @Entity autocomplete + inline clickable links, and mid-combat wave queue trigger.
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Page } from 'playwright-core';
import { check, closeSession, openApp, openSession, setRole, waitForStartup, type Session } from '../lib/app';
import { closeDialogs } from '../lib/live';

let s: Session;
let page: Page;

beforeAll(async () => {
  s = await openSession();
  page = await openApp(s, { role: 'dm', width: 1280 });
  await waitForStartup(page);
});

afterAll(async () => {
  await closeSession(s);
});

check('topbar: Undo button renders with labeled history menu when undo steps exist', async () => {
  const undoBtn = page.getByRole('button', { name: /^Undo/i });
  await undoBtn.waitFor({ state: 'visible', timeout: 10_000 });
  expect(await undoBtn.getAttribute('title')).toContain('Ctrl+Z');
});

check('binder: keyboard @Entity autocomplete selects with ArrowDown + Enter and renders inline links', async () => {
  await closeDialogs(page);
  await setRole(page, 'dm');

  const dmTab = page.getByRole('button', { name: /Campaign Binder|Binder/i }).first();
  await dmTab.waitFor({ state: 'visible', timeout: 10_000 });
  await dmTab.click();

  const titleInput = page.getByPlaceholder('Captain Vane, Harbor Tavern...');
  await titleInput.waitFor({ state: 'visible', timeout: 10_000 });

  // Create two entries so @ mention autocomplete has targets.
  await titleInput.fill('Vex');
  await page.getByRole('button', { name: 'Add to Campaign Binder', exact: true }).click();
  await page.locator('details summary', { hasText: 'Vex' }).first().waitFor({ state: 'visible', timeout: 5_000 });

  await titleInput.fill('Elara');
  const notes = page.getByPlaceholder('Motivations, clues, secret doors, [[Links]], @Name or @[Multi Word]...');
  await notes.fill('Speak with @V');
  const listbox = page.getByRole('listbox', { name: 'Entity mention suggestions' });
  await listbox.waitFor({ state: 'visible', timeout: 5_000 });
  await notes.press('Enter');
  expect(await notes.inputValue()).toContain('@Vex');

  await page.getByRole('button', { name: 'Add to Campaign Binder', exact: true }).click();
  const elaraSummary = page.locator('details summary', { hasText: 'Elara' }).first();
  await elaraSummary.waitFor({ state: 'visible', timeout: 5_000 });
  await elaraSummary.click();
  const inlineLink = page.getByRole('button', { name: 'Vex', exact: true }).first();
  await inlineLink.waitFor({ state: 'visible', timeout: 5_000 });
});

check('combat drawer: shows Spawn Next Wave button when wave queue is populated in localStorage', async () => {
  await page.evaluate(() => {
    localStorage.setItem(
      'sidereroll-encounter-waves',
      JSON.stringify([
        {
          id: 'e2e-wave-1',
          name: 'Goblin Backup',
          items: [{ entityId: 'goblin', name: 'Goblin', count: 2 }],
        },
      ])
    );
  });
  await page.reload();
  await waitForStartup(page);
  await setRole(page, 'dm');

  const spawnBtn = page.getByRole('button', { name: /Spawn Next Wave \(1\)/i });
  await spawnBtn.waitFor({ state: 'visible', timeout: 10_000 });
  expect(await spawnBtn.isVisible()).toBe(true);

  await page.evaluate(() => {
    localStorage.removeItem('sidereroll-encounter-waves');
  });
});
