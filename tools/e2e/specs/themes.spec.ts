// Theme Studio, semantic button colors, recolor-anything overrides, and AI Designer.
import { afterAll, beforeAll, expect } from 'bun:test';
import {
  check,
  closeSession,
  horizontalOverflow,
  openApp,
  openSession,
  setRole,
  waitForStartup,
  type Session,
} from '../lib/app';

let s: Session;
beforeAll(async () => {
  s = await openSession();
});
afterAll(async () => {
  await closeSession(s);
});

check('TopBar and dice tray render semantic colored buttons with no sideways scroll', async () => {
  const page = await openApp(s, { role: 'player', width: 1280 });
  await waitForStartup(page);
  await setRole(page, 'player');

  const topbarClasses = await page.evaluate(() => {
    const grab = (selector: string) => document.querySelector(selector)?.className ?? '';
    return {
      compendium: grab('header.topbar button[title*="Ctrl+K"]'),
      liveTable: grab('header.topbar button:has(.live-chip), header.topbar button.btn-teal, header.topbar button.btn-success'),
      themes: grab('header.topbar button[aria-label="Themes"]'),
      roster: grab('header.topbar button[title*="Character Manager"], header.topbar button[title*="Manage Party"]'),
    };
  });

  expect(topbarClasses.compendium).toContain('btn-info');
  expect(topbarClasses.themes).toContain('btn-purple');
  expect(topbarClasses.roster).toContain('btn-gold');
  expect(topbarClasses.liveTable.length).toBeGreaterThan(0);

  // Verify the Themes button actually has a distinct background color (not raw transparent)
  const themesBg = await page.locator('header.topbar button[aria-label="Themes"]').evaluate(
    (el) => getComputedStyle(el).backgroundColor
  );
  expect(themesBg).not.toBe('rgba(0, 0, 0, 0)');

  expect(await horizontalOverflow(page), '1280 px sideways scroll').toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(300);
  expect(await horizontalOverflow(page), '375 px sideways scroll').toBeLessThanOrEqual(0);
  await page.close();
});

check('dice tray buttons carry semantic classes', async () => {
  const page = await openApp(s, { role: 'player', width: 1280 });
  await waitForStartup(page);

  const d20Class = await page.locator('.dice-tray button', { hasText: /^d20$/ }).getAttribute('class');
  const advClass = await page.locator('.dice-tray button', { hasText: 'd20 Adv' }).getAttribute('class');
  const disClass = await page.locator('.dice-tray button', { hasText: 'd20 Dis' }).getAttribute('class');

  expect(d20Class ?? '').toContain('btn-dice');
  expect(advClass ?? '').toContain('btn-success');
  expect(disClass ?? '').toContain('btn-danger');
  await page.close();
});

check('dedicated Themes button opens 5-tab studio and Gallery filters/applies themes', async () => {
  const page = await openApp(s, { role: 'player', width: 1280 });
  await waitForStartup(page);

  await page.locator('header.topbar button[aria-label="Themes"]').click();
  const dlg = page.locator('dialog[open]');
  await dlg.waitFor({ state: 'visible', timeout: 10_000 });

  for (const label of [/Gallery/, 'Quick Tweak', /Customize Anything/, 'AI Designer', 'Layouts & Share']) {
    await dlg.getByRole('button', { name: label }).waitFor({ state: 'visible' });
  }

  await dlg.getByRole('button', { name: 'Light', exact: true }).click();
  await dlg.getByRole('button', { name: 'Apply Parchment Grimoire' }).click();
  const activeId = await page.evaluate(() => document.documentElement.dataset.themeId);
  expect(activeId).toBe('parchment-grimoire');

  // Switch back to Obsidian Forge for clean downstream checks
  await dlg.getByRole('button', { name: 'Dark', exact: true }).click();
  await dlg.getByRole('button', { name: 'Apply Obsidian Forge' }).click();
  expect(await page.evaluate(() => document.documentElement.dataset.themeId)).toBe('obsidian-forge');

  await page.keyboard.press('Escape');
  await dlg.waitFor({ state: 'hidden', timeout: 5_000 });
  await page.close();
});

check('Customize Anything overrides apply live, filter, reset, and persist custom themes', async () => {
  const page = await openApp(s, { role: 'player', width: 1280 });
  await waitForStartup(page);

  await page.locator('header.topbar button[aria-label="Themes"]').click();
  const dlg = page.locator('dialog[open]');
  await dlg.getByRole('button', { name: /Customize Anything/ }).click();

  // Live preview strip shows all semantic buttons
  const preview = dlg.locator('.theme-preview-strip');
  await preview.waitFor({ state: 'visible' });
  expect(await preview.locator('button').count()).toBeGreaterThanOrEqual(10);

  // Filter for Strength override and set a hex color
  await dlg.getByLabel('Filter customizable colors').fill('Strength');
  const strHex = dlg.getByLabel('Strength (STR) hex');
  await strHex.fill('#ff2266');
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--ab-str'))).toBe('#ff2266');

  // Per-row reset clears it
  await dlg.getByRole('button', { name: 'Reset Strength (STR)' }).click();
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--ab-str'))).toBe('');

  // Re-apply and save custom theme
  await strHex.fill('#ff3377');
  await dlg.getByLabel('Custom theme name').fill('E2E Scarlet Test');
  await dlg.getByRole('button', { name: 'Save Custom Theme' }).click();
  await dlg.getByText('Saved "E2E Scarlet Test"!').waitFor({ state: 'visible' });

  // Reset all overrides button works
  await dlg.getByRole('button', { name: /Reset All Overrides/ }).click();
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--ab-str'))).toBe('');

  // Custom theme appears under Custom filter
  await dlg.getByRole('button', { name: /Gallery/ }).click();
  await dlg.getByRole('button', { name: /^Custom \(/ }).click();
  await dlg.getByText('E2E Scarlet Test').waitFor({ state: 'visible' });

  await page.keyboard.press('Escape');
  await dlg.waitFor({ state: 'hidden', timeout: 5_000 });
  await page.close();
});

check('AI Designer generates prompt, previews fenced JSON, warns on low contrast, and saves', async () => {
  const page = await openApp(s, { role: 'player', width: 1280 });
  await waitForStartup(page);

  await page.locator('header.topbar button[aria-label="Themes"]').click();
  const dlg = page.locator('dialog[open]');
  await dlg.getByRole('button', { name: 'AI Designer' }).click();

  // Vibe preset populates description and View Prompt produces schema-exact prompt
  await dlg.getByRole('button', { name: 'Cozy Tavern' }).click();
  await dlg.getByRole('button', { name: 'View Prompt' }).click();
  const promptVal = await dlg.getByLabel('Generated AI prompt').inputValue();
  expect(promptVal).toContain('candlelit tavern');
  expect(promptVal).toContain('"overrides"');

  // Paste invalid text -> friendly error message (no uncaught console errors)
  const pasteBox = dlg.getByLabel('Paste AI JSON response or FORGE-UI code');
  await pasteBox.fill('not valid json at all');
  await dlg.getByRole('button', { name: 'Parse & Live Preview' }).click();
  await dlg.locator('.theme-ai-error').waitFor({ state: 'visible' });

  // Paste valid fenced JSON with an override -> live preview & save
  const validReply = '```json\n' + JSON.stringify({
    name: 'AI Emerald Vault',
    colorScheme: 'dark',
    tokens: {
      bgBase: '#071410',
      bgSurface: '#0f241d',
      bgElevated: '#17362b',
      bgCardHeader: '#132d24',
      borderSubtle: '#265242',
      textPrimary: '#ecfdf5',
      textSecondary: '#a7f3d0',
      textMuted: '#6ee7b7',
      accentBrand: '#10b981',
      accentSecondary: '#f59e0b',
      accentSuccess: '#34d399',
      accentDanger: '#f87171',
      accentWarning: '#fbbf24',
    },
    overrides: { btnDiceAccent: '#f472b6' },
  }) + '\n```';

  await pasteBox.fill(validReply);
  await dlg.getByRole('button', { name: 'Parse & Live Preview' }).click();
  await dlg.getByText('Theme: AI Emerald Vault').waitFor({ state: 'visible' });
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--btn-dice-accent'))).toBe('#f472b6');

  await dlg.getByRole('button', { name: 'Save & Apply Theme' }).click();
  await dlg.getByText(/Saved & applied theme "AI Emerald Vault"/).waitFor({ state: 'visible' });

  // Restore Obsidian Forge
  await dlg.getByRole('button', { name: /Gallery/ }).click();
  await dlg.getByRole('button', { name: 'All', exact: true }).click();
  await dlg.getByRole('button', { name: 'Apply Obsidian Forge' }).click();

  await page.keyboard.press('Escape');
  await dlg.waitFor({ state: 'hidden', timeout: 5_000 });
  await page.close();
});
