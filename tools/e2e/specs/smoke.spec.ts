// Smoke: app starts, welcome, three layouts x two roles x two widths, every More dialog, reload keeps the character.
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Page } from 'playwright-core';
import {
  check,
  closeSession,
  horizontalOverflow,
  LAYOUT_NAMES,
  openApp,
  openSession,
  setLayout,
  setRole,
  useSession,
  waitForStartup,
  type Layout,
  type Session,
} from '../lib/app';

let s: Session;
beforeAll(async () => {
  s = await openSession();
});
afterAll(async () => {
  await closeSession(s);
});

async function expectShell(page: Page, what: string): Promise<void> {
  await page.locator('header.topbar').waitFor({ state: 'visible', timeout: 15_000 });
  // Modular Grid has no <main>, so the shell is the header plus its More button
  await page.getByRole('button', { name: /^More/ }).waitFor({ state: 'visible', timeout: 15_000 });
  expect(await page.locator('dialog[open]').count(), `${what}: no dialog should be open`).toBe(0);
}

check('app starts and loads the compendium', async () => {
  const page = await openApp(s, { firstRun: true });
  const n = await waitForStartup(page);
  expect(n).toBeGreaterThan(3000);
  await page.close();
});

check('first-run welcome shows once and does not come back', async () => {
  // fresh context so the first-run flag is really unset
  const fresh = await openSession();
  try {
    const page = await openApp(fresh, { firstRun: true });
    const dlg = page.locator('dialog[open]');
    await dlg.getByText('Welcome to Sidereroll').waitFor({ state: 'visible', timeout: 15_000 });
    await dlg.getByRole('button', { name: "I'm the DM" }).click();
    await dlg.waitFor({ state: 'hidden' });
    await waitForStartup(page);
    await page.reload();
    await expectShell(page, 'after reload');
    expect(await page.getByText('Welcome to Sidereroll').count()).toBe(0);
    expect(fresh.problems, 'console problems in the welcome context').toEqual([]);
  } finally {
    await closeSession(fresh);
    useSession(s); // `check` watches the current session; go back to the main one
  }
});

const COMBOS: Array<{ role: 'dm' | 'player'; layout?: Layout }> = [
  { role: 'dm' },
  { role: 'player', layout: 'classic' },
  { role: 'player', layout: 'unified' },
  { role: 'player', layout: 'modular' },
];

for (const combo of COMBOS) {
  const label = combo.role === 'dm' ? 'DM' : `Player, ${LAYOUT_NAMES[combo.layout!]}`;
  check(`renders: ${label}, 1280 px and 375 px, no sideways scroll`, async () => {
    const page = await openApp(s, { role: 'dm', width: 1280 });
    await waitForStartup(page);
    await setRole(page, combo.role);
    if (combo.layout) await setLayout(page, combo.layout);
    await expectShell(page, label);
    expect(await horizontalOverflow(page), `${label} at 1280 px scrolls sideways`).toBeLessThanOrEqual(0);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(400);
    await expectShell(page, `${label} at 375 px`);
    expect(await horizontalOverflow(page), `${label} at 375 px scrolls sideways`).toBeLessThanOrEqual(0);
    await page.close();
  });
}

const MORE_ITEMS: Array<{ name: string | RegExp; players?: true }> = [
  { name: 'Print…' },
  { name: 'Session Replay…' },
  { name: 'Content & packs…' },
  { name: 'Homebrew Builder' },
  { name: 'Battlemap', players: true },
  { name: 'Themes' },
  { name: /^Rules:/ },
  { name: 'Keyboard Shortcuts & Tips' },
  { name: 'Settings' },
];

for (const role of ['dm', 'player'] as const) {
  check(`More menu: every dialog opens and closes with Esc (${role})`, async () => {
    const page = await openApp(s, { role });
    await waitForStartup(page);
    // the context keeps the role/layout the last tab left behind: set them through the real controls
    await setRole(page, role);
    if (role === 'player') await setLayout(page, 'classic');
    await expectShell(page, 'start');
    const failures: string[] = [];
    for (const item of MORE_ITEMS) {
      if (item.players && role !== 'player') continue;
      await page.getByRole('button', { name: /^More/ }).click();
      await page.getByRole('menuitem', { name: item.name }).click();
      try {
        await page.locator('dialog[open]').first().waitFor({ state: 'visible', timeout: 15_000 });
      } catch {
        failures.push(`${String(item.name)}: no dialog opened`);
        continue;
      }
      await page.keyboard.press('Escape');
      try {
        await page.locator('dialog[open]').first().waitFor({ state: 'hidden', timeout: 5_000 });
      } catch {
        failures.push(`${String(item.name)}: Esc did not close it`);
        await page.reload();
        await waitForStartup(page);
      }
    }
    expect(failures, 'dialogs that misbehaved').toEqual([]);
    await page.close();
  });
}

check('reload keeps the active character', async () => {
  const page = await openApp(s, { role: 'player' });
  await waitForStartup(page);
  await setRole(page, 'player');
  const select = page.getByLabel('Active character');
  await select.waitFor({ state: 'visible', timeout: 15_000 });
  const options = await select.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  const other = options.find((v) => v !== (null as unknown as string));
  expect(options.length).toBeGreaterThan(0);
  // pick the last character (a different one when there are several), so the reload proves something
  const target = options[options.length - 1] ?? other!;
  await select.selectOption(target);
  await page.waitForTimeout(500);
  const before = await select.inputValue();
  await page.reload();
  await waitForStartup(page);
  const after = page.getByLabel('Active character');
  await after.waitFor({ state: 'visible', timeout: 15_000 });
  expect(await after.inputValue()).toBe(before);
  await page.close();
});

check('top bar: nothing lies on top of anything else, in both roles, while recording', async () => {
  const page = await openApp(s, { role: 'dm' });
  await waitForStartup(page);
  try {
    if (await page.getByRole('button', { name: 'Start session' }).isVisible()) await page.getByRole('button', { name: 'Start session' }).click();
    for (const role of ['dm', 'player'] as const) {
      await setRole(page, role);
      for (const width of [1100, 1280, 1366, 1500, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(150);
        const r = await page.evaluate(() => {
          const els = [...document.querySelectorAll<HTMLElement>('.topbar button, .topbar select')].filter((e) => e.getClientRects().length > 0);
          const bad: string[] = [];
          const label = (e: HTMLElement) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim();
          els.forEach((a, i) => {
            const p = a.getBoundingClientRect();
            if (p.right > innerWidth + 1) bad.push(label(a) + ' is off the screen');
            for (const b of els.slice(i + 1)) {
              const q = b.getBoundingClientRect();
              if (p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1) bad.push(label(a) + ' x ' + label(b));
            }
          });
          return bad;
        });
        expect(r, role + ' at ' + width).toEqual([]);
      }
    }
  } finally {
    await page.close();
  }
});
