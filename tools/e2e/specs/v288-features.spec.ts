// E2E coverage for v2.88 features: Encounter Forge spawn formations and opt-in Local AI Co-DM
// (off by default in Improv & Campaign Binder; mocked local OpenAI-compatible endpoint when enabled).
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Page } from 'playwright-core';
import { check, closeSession, openApp, openSession, setRole, waitForStartup, type Session } from '../lib/app';
import { mapSvg, openBattlemap } from '../lib/battlemap';
import { closeDialogs } from '../lib/live';

// Minimal valid 1x1 PNG (blue pixel) for synthetic portrait upload testing.
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkWPjfDwAEfQHzbZ7rFQAAAABJRU5ErkJggg==',
  'base64'
);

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

check('DM: Encounter Forge exposes cluster, line, ambush, and flank spawn formations', async () => {
  await setRole(page, 'dm');
  await page.getByRole('button', { name: /^Encounter Forge/i }).first().click();
  try {
    await page.getByRole('button', { name: '+ Stage' }).first().click();
    const select = page.getByLabel('Spawn formation');
    await select.waitFor({ state: 'visible', timeout: 5_000 });
    const values = await select.locator('option').evaluateAll((opts) =>
      opts.map((o) => (o as HTMLOptionElement).value)
    );
    expect(values).toEqual(['cluster', 'line', 'ambush', 'flank']);
    await select.selectOption('flank');
    expect(await select.inputValue()).toBe('flank');
  } finally {
    await closeDialogs(page);
  }
});

check('DM: Local AI Co-DM is off by default and drafts in Improv and Campaign Binder when enabled', async () => {
  await page.route('http://127.0.0.1:11434/v1/chat/completions', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        model: 'llama3.2',
        choices: [{ message: { content: 'A hooded courier leaves a wax-sealed key under the hearth.' } }],
      }),
    });
  });

  try {
    // Off by default in Campaign Binder.
    await page.getByRole('button', { name: /Campaign Binder/i }).first().click();
    expect(await page.getByRole('button', { name: 'Draft Notes (Local AI)' }).count()).toBe(0);

    // Off by default in Improv, then enable and draft via mocked local endpoint.
    await page.getByRole('button', { name: 'Improv', exact: true }).first().click();
    const toggle = page.getByLabel('Enable Local AI Co-DM');
    await toggle.waitFor({ state: 'visible', timeout: 5_000 });
    expect(await toggle.isChecked()).toBe(false);
    await toggle.check();

    await page.getByLabel('Co-DM prompt focus').fill('Stonehill Inn');
    await page.getByRole('button', { name: 'Draft with Local AI' }).click();
    await page.getByText('A hooded courier leaves a wax-sealed key under the hearth.').waitFor({
      state: 'visible',
      timeout: 5_000,
    });

    // Switch back to Campaign Binder (mounts fresh with enabled config) and draft into notes.
    await page.getByRole('button', { name: /Campaign Binder/i }).first().click();
    const draftBtn = page.getByRole('button', { name: 'Draft Notes (Local AI)' });
    await draftBtn.waitFor({ state: 'visible', timeout: 5_000 });
    await page.getByLabel('TITLE').fill('Sister Maren');
    await draftBtn.click();

    const textarea = page.getByPlaceholder(/Motivations, clues/i);
    await page.waitForFunction(
      () => {
        const el = document.querySelector('textarea[placeholder*="Motivations, clues"]') as HTMLTextAreaElement | null;
        return Boolean(el && el.value.includes('A hooded courier leaves a wax-sealed key under the hearth.'));
      },
      undefined,
      { timeout: 5_000 }
    );
    expect(await textarea.inputValue()).toContain('A hooded courier leaves a wax-sealed key under the hearth.');
  } finally {
    await page.unroute('http://127.0.0.1:11434/v1/chat/completions');
  }
});

check('DM: TokenCropperModal uploads portrait, switches grid backdrop, pans/zooms via keyboard, and applies crop', async () => {
  await setRole(page, 'dm');
  await openBattlemap(page);
  const firstToken = mapSvg(page).locator('g:has(> title)').first();
  await firstToken.waitFor({ state: 'visible', timeout: 10_000 });
  await firstToken.click();

  const fileInput = page.locator('label', { hasText: 'Upload Portrait' }).locator('input[type="file"]');
  await fileInput.waitFor({ state: 'attached', timeout: 5_000 });
  await fileInput.setInputFiles({ name: 'token.png', mimeType: 'image/png', buffer: TINY_PNG });

  const cropBtn = page.getByRole('button', { name: 'Crop Ring', exact: true });
  await cropBtn.waitFor({ state: 'visible', timeout: 5_000 });
  await cropBtn.click();

  const canvas = page.getByLabel(/Circular token preview/i);
  await canvas.waitFor({ state: 'visible', timeout: 5_000 });
  await canvas.focus();
  await page.keyboard.press('+');
  await page.keyboard.press('ArrowRight');
  await page.getByText('Zoom (1.1×)').waitFor({ state: 'visible', timeout: 5_000 });

  const lightBtn = page.getByRole('button', { name: 'Light Grid', exact: true });
  await lightBtn.click();
  expect(await lightBtn.getAttribute('aria-pressed')).toBe('true');

  await page.getByRole('button', { name: 'Apply Token', exact: true }).click();
  await canvas.waitFor({ state: 'hidden', timeout: 5_000 });
  await closeDialogs(page);
});
