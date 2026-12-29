// Beyond Classic scrolling news ticker (v2.52), Unified top nav / collapsible VTT vitals (v2.51),
// and picture & icon support for homebrew content (v2.50).
import { afterAll, beforeAll, expect } from 'bun:test';
import {
  check,
  closeSession,
  horizontalOverflow,
  openApp,
  openSession,
  setLayout,
  waitForStartup,
  type Session,
} from '../lib/app';
import { closeAllDialogs, searchCompendium } from '../lib/content';

let s: Session;
beforeAll(async () => {
  s = await openSession();
});
afterAll(async () => {
  await closeSession(s);
});

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

check('Beyond Classic ticker: pause/resume, speed control, feed toggle, and reload persistence', async () => {
  const page = await openApp(s, { role: 'player', width: 1280 });
  await waitForStartup(page);

  const ticker = page.getByRole('region', { name: 'Character ticker' });
  await ticker.waitFor({ state: 'visible', timeout: 10_000 });
  expect(await ticker.getAttribute('class')).toContain('beyond-ticker--normal');

  // Manual pause & resume button toggles aria-pressed and class
  const pauseBtn = ticker.getByRole('button', { name: 'Pause ticker scroll' });
  await pauseBtn.click();
  expect(await ticker.getAttribute('class')).toContain('beyond-ticker--paused');
  const resumeBtn = ticker.getByRole('button', { name: 'Resume ticker scroll' });
  expect(await resumeBtn.getAttribute('aria-pressed')).toBe('true');
  await resumeBtn.click();
  expect(await ticker.getAttribute('class')).not.toContain('beyond-ticker--paused');

  // Customize mode: set Fast speed and enable AC/Init/Spd (VITALS) feed
  await page.locator('.topbar-customize').click();
  const bar = page.getByRole('region', { name: 'Customize layout' });
  await bar.waitFor({ state: 'visible', timeout: 10_000 });
  const tickerGroup = bar.getByRole('group', { name: 'Ticker feeds and speed' });
  await tickerGroup.waitFor({ state: 'visible', timeout: 5_000 });

  await tickerGroup.getByRole('button', { name: 'Fast', exact: true }).click();
  await tickerGroup.getByRole('button', { name: 'AC/Init/Spd', exact: true }).click();
  expect(await ticker.getAttribute('class')).toContain('beyond-ticker--fast');
  expect(await ticker.innerText()).toContain('VITALS');

  await bar.getByRole('button', { name: 'Done', exact: true }).click();
  await bar.waitFor({ state: 'hidden', timeout: 5_000 });

  // Reload preserves speed and feed choice
  await page.reload();
  await waitForStartup(page);
  await ticker.waitFor({ state: 'visible', timeout: 10_000 });
  expect(await ticker.getAttribute('class')).toContain('beyond-ticker--fast');
  expect(await ticker.innerText()).toContain('VITALS');

  // No sideways scroll at desktop or phone widths
  expect(await horizontalOverflow(page), '1280 px ticker overflow').toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(250);
  expect(await horizontalOverflow(page), '375 px ticker overflow').toBeLessThanOrEqual(0);

  // Switch Passives bar to Bar mode and confirm static region renders
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator('.topbar-customize').click();
  await bar.getByRole('button', { name: 'Bar', exact: true }).click();
  await page.getByRole('region', { name: 'Passives and proficient skills' }).waitFor({ state: 'visible', timeout: 5_000 });
  await bar.getByRole('button', { name: 'Reset', exact: true }).click();
  await bar.getByRole('button', { name: 'Done', exact: true }).click();

  await page.close();
});

check('Unified Command top nav bar renders cleanly at 1280px and 375px with no overflow', async () => {
  const page = await openApp(s, { role: 'player', width: 1280 });
  await waitForStartup(page);
  await setLayout(page, 'unified');

  expect(await horizontalOverflow(page), '1280 px unified overflow').toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(250);
  expect(await horizontalOverflow(page), '375 px unified overflow').toBeLessThanOrEqual(0);
  await page.close();
});

check('picture and icon on homebrew item persist across reload and show in compendium', async () => {
  const page = await openApp(s, { role: 'player', width: 1280 });
  await waitForStartup(page);

  await page.getByRole('button', { name: /^More/ }).click();
  await page.getByRole('menuitem', { name: 'Homebrew Builder' }).click();
  const hb = page.locator('dialog[open]', { hasText: /^\s*Homebrew Builder/ });
  await hb.waitFor({ state: 'visible', timeout: 10_000 });
  await hb.getByRole('tab', { name: 'Item', exact: true }).click();

  await hb.getByLabel('Name', { exact: true }).fill('Testcrest Blade');
  await hb.getByLabel('Damage dice').fill('1d8');
  await hb.getByLabel('Damage type').fill('radiant');

  // Set picture URL, art credit, and pick a built-in icon
  await hb.getByLabel('Picture URL or path').fill(TINY_PNG_DATA_URL);
  await hb.getByLabel('Art credit').fill('Test Artist, CC BY 4.0');
  const iconGroup = hb.getByRole('group', { name: 'Built-in icons' });
  const firstNamedIcon = iconGroup.locator('button[aria-label]').nth(1);
  const chosenLabel = await firstNamedIcon.getAttribute('aria-label');
  await firstNamedIcon.click();
  expect(await firstNamedIcon.getAttribute('aria-pressed')).toBe('true');

  await hb.getByRole('button', { name: 'Save and add to sheet' }).click();
  await hb.waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});
  await closeAllDialogs(page);

  // Reload and confirm the saved entry in the compendium still carries its picture, credit, and icon
  await page.reload();
  await waitForStartup(page);
  const { rows } = await searchCompendium(page, 'Testcrest Blade');
  expect(await rows.count()).toBeGreaterThanOrEqual(1);
  await rows.first().click();

  const inspector = page.locator('dialog[open]').last();
  const bodyText = await inspector.innerText();
  expect(bodyText).toContain('Testcrest Blade');
  expect(bodyText).toContain('Test Artist, CC BY 4.0');
  expect(chosenLabel).toBeTruthy();

  const persisted = await page.evaluate(async () => {
    const req = indexedDB.open('dnd-forge-local-db');
    return await new Promise<{ imageUrl?: string; artCredit?: string; icon?: string } | null>((resolve, reject) => {
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction('compendium', 'readonly');
          const all = tx.objectStore('compendium').getAll();
          all.onsuccess = () => {
            const hit = (all.result as Array<{ name?: string; imageUrl?: string; artCredit?: string; icon?: string }>)
              .find((e) => e.name === 'Testcrest Blade');
            db.close();
            resolve(hit ? { imageUrl: hit.imageUrl, artCredit: hit.artCredit, icon: hit.icon } : null);
          };
          all.onerror = () => { db.close(); reject(all.error); };
        } catch (err) {
          db.close();
          reject(err);
        }
      };
      req.onerror = () => reject(req.error);
    });
  });

  expect(persisted?.imageUrl).toBe(TINY_PNG_DATA_URL);
  expect(persisted?.artCredit).toBe('Test Artist, CC BY 4.0');
  expect(persisted?.icon).toBeTruthy();
  await closeAllDialogs(page);
  await page.close();
});
