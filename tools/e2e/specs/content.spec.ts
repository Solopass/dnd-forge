// Content: import preview, a pack's whole life (install, use, update, uninstall), homebrew, duplicates and fixes,
// character export and re-import. GitHub is answered from memory (lib/fake-github.ts) with the synthetic everything pack.
import { afterAll, beforeAll, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { Page } from 'playwright-core';
import { check, closeSession, openApp, openSession, setRole, waitForStartup, type Session } from '../lib/app';
import { installFakeGithub, type FakeGithub } from '../lib/fake-github';
import {
  addPack, closeAllDialogs, confirmPreview, contentDialog, dbCount, openContent, previewDialog, resultTexts, searchCompendium,
} from '../lib/content';
import { everythingPackV1, everythingPackV2, PACK_KEY } from '../../../src/state/__tests__/fixtures/everything-pack';

let s: Session;
let page: Page;
let gh: FakeGithub;

beforeAll(async () => {
  s = await openSession();
  gh = await installFakeGithub(s.ctx, { [PACK_KEY]: everythingPackV1() });
  page = await openApp(s);
  await waitForStartup(page);
});
afterAll(async () => {
  await closeSession(s);
});

const MONSTER_MD = `### Testowl
Armor Class: 13
Hit Points: 59
16 (+3) 12 (+1) 17 (+3) 3 (-4) 12 (+1) 7 (-2)
Claws. +7 to hit, 2d8 + 5 slashing damage`;

check('import preview: pasted Markdown shows a preview, Cancel writes nothing, Import adds it', async () => {
  const stageMarkdown = async () => {
    const dlg = await openContent(page, 'Import');
    await dlg.getByRole('button', { name: 'Paste Markdown', exact: true }).click();
    await dlg.locator('textarea').fill(MONSTER_MD);
    await dlg.getByRole('button', { name: /Parse & Add/ }).click();
    const prev = previewDialog(page);
    await prev.waitFor({ state: 'visible', timeout: 20_000 });
    return prev;
  };
  const before = await dbCount(page, 'compendium');
  let prev = await stageMarkdown();
  const text = await prev.innerText();
  expect(text).toMatch(/1 new, 0 exact duplicates/);
  expect(text).toContain('Testowl');
  await prev.getByRole('button', { name: 'Cancel', exact: true }).click();
  await prev.waitFor({ state: 'hidden' });
  expect(await dbCount(page, 'compendium')).toBe(before);
  let found = await searchCompendium(page, 'Testowl');
  expect(await found.rows.count()).toBe(0);

  prev = await stageMarkdown();
  await confirmPreview(page);
  expect(await dbCount(page, 'compendium')).toBe(before + 1);
  found = await searchCompendium(page, 'Testowl');
  await found.rows.first().waitFor({ state: 'visible', timeout: 5_000 });
  const rows = await resultTexts(found.rows);
  expect(rows.length).toBe(1);
  expect(rows[0]).toMatch(/^Testowl MONSTER • Custom Homebrew/);
  await closeAllDialogs(page);
});

const GALE_ITEMS = ['Gale Fury', 'Squall Blade', 'Gust Bow', 'Cloud Mail', 'Wind Buckler', 'Ring of Still Air', 'Thunder Lash', 'Gale Wisp', 'Storm Hound'];

check('pack install: preview numbers, pack card, entries in the compendium, nothing else asked of GitHub', async () => {
  const prev = await addPack(page, PACK_KEY);
  const text = await prev.innerText();
  expect(text).toMatch(/Everything Pack 1\.0\.0 \(Someone\/everything-pack @ e1e1e1e\)/);
  expect(text).toMatch(/19 new, 0 exact duplicates, 0 possible duplicates \(review\), 1 character/);
  expect(text).toMatch(/19 accepted, 0 rejected/);
  await confirmPreview(page);

  const dlg = contentDialog(page);
  await dlg.getByRole('button', { name: 'SRD & DLC Packs', exact: true }).click();
  const card = dlg.locator('li.packs-panel__item', { hasText: 'Everything Pack' });
  const cardText = (await card.innerText()).replace(/\s+/g, ' ');
  expect(cardText).toContain('v1.0.0');
  expect(cardText).toContain('e1e1e1e');
  expect(cardText).toContain('19 items');
  expect(cardText).toContain('Someone/everything-pack');
  expect(await dbCount(page, 'compendium', { field: 'packId', equals: 'everything' })).toBe(19);
  expect(await dbCount(page, 'packs')).toBe(1);

  for (const name of GALE_ITEMS) {
    const { rows } = await searchCompendium(page, name);
    const texts = await resultTexts(rows);
    expect(texts.some((t) => t.startsWith(name) && t.includes('Everything Pack')), `${name} in ${JSON.stringify(texts)}`).toBe(true);
  }
  await closeAllDialogs(page);
  // only the two GitHub hosts, only this repo
  for (const u of gh.urls) expect(u).toContain('Someone/everything-pack');
});

check('pack use: the pack character opens with its class, class feature button and pack gear', async () => {
  await closeAllDialogs(page);
  await page.getByRole('button', { name: /^Party \(\d+\)$/ }).click();
  const roster = page.locator('dialog[open]').last();
  await roster.waitFor({ state: 'visible' });
  const row = roster.locator('li, div.card', { hasText: 'Vael' }).first();
  await row.waitFor({ state: 'visible', timeout: 10_000 });
  await row.getByRole('button', { name: /^(Select|Open|Switch|Load)/ }).first().click().catch(async () => {
    await row.click();
  });
  await closeAllDialogs(page);
  await setRole(page, 'player');
  const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  expect(body).toContain('Vael');
  expect(body).toContain('Stormcaller');
  // the pack's own class feature with a rider button (Gale Fury = +1d6 lightning while on)
  try {
    const fury = page.locator('button.pill', { hasText: 'Gale Fury' }).first();
    await fury.waitFor({ state: 'visible', timeout: 10_000 });
    expect(await fury.getAttribute('title')).toContain('1d6');
    expect(await fury.getAttribute('class')).not.toContain('active');
    await fury.click();
    expect(await fury.getAttribute('class')).toContain('active');
    await fury.click();
    expect(await fury.getAttribute('class')).not.toContain('active');
  } finally {
    await setRole(page, 'dm');
  }
});

check('pack update: "Update available", preview, new version in the card and the new numbers in the compendium', async () => {
  gh.repos[PACK_KEY] = everythingPackV2();
  const dlg = await openContent(page, 'SRD & DLC Packs');
  const card = dlg.locator('li.packs-panel__item', { hasText: 'Everything Pack' });
  await card.getByRole('button', { name: 'Check for update' }).click();
  await card.getByText('Update available').waitFor({ timeout: 15_000 });
  await card.getByRole('button', { name: 'Update', exact: true }).click();
  const prev = previewDialog(page);
  await prev.waitFor({ state: 'visible', timeout: 30_000 });
  await confirmPreview(page);
  await dlg.getByRole('button', { name: 'SRD & DLC Packs', exact: true }).click();
  const after = (await dlg.locator('li.packs-panel__item', { hasText: 'Everything Pack' }).innerText()).replace(/\s+/g, ' ');
  expect(after).toContain('v1.1.0');
  expect(after).toContain('e2e2e2e');
  // v2: the Kite Charm is gone, Thunder Lash deals 4d8
  let found = await searchCompendium(page, 'Kite Charm');
  expect(await found.rows.count()).toBe(0);
  found = await searchCompendium(page, 'Thunder Lash');
  await found.rows.filter({ hasText: 'Thunder Lash' }).first().click();
  await page.waitForTimeout(400);
  expect(await found.dlg.innerText()).toContain('4d8');
  await closeAllDialogs(page);
});

check('pack uninstall: asks first, then removes the pack and all of its entries', async () => {
  const dlg = await openContent(page, 'SRD & DLC Packs');
  const card = dlg.locator('li.packs-panel__item', { hasText: 'Everything Pack' });
  await card.getByRole('button', { name: 'Uninstall', exact: true }).click();
  await card.getByRole('button', { name: 'Keep', exact: true }).click(); // backing out changes nothing
  expect(await dbCount(page, 'packs')).toBe(1);
  await card.getByRole('button', { name: 'Uninstall', exact: true }).click();
  await card.getByRole('button', { name: /^Remove its/ }).click();
  await dlg.getByText('No packs installed yet').waitFor({ timeout: 15_000 });
  expect(await dbCount(page, 'packs')).toBe(0);
  expect(await dbCount(page, 'compendium', { field: 'packId', equals: 'everything' })).toBe(0);
  const { rows } = await searchCompendium(page, 'Squall Blade');
  expect(await rows.count()).toBe(0);
  await closeAllDialogs(page);
});

// ---- homebrew ---------------------------------------------------------------------------------------------

async function openBuilder(kind: 'Monster' | 'Spell' | 'Item' | 'Feature') {
  await closeAllDialogs(page);
  await page.getByRole('button', { name: /^More/ }).click();
  await page.getByRole('menuitem', { name: 'Homebrew Builder' }).click();
  const hb = page.locator('dialog[open]', { hasText: /^\s*Homebrew Builder/ });
  await hb.waitFor({ state: 'visible' });
  await hb.getByRole('tab', { name: kind, exact: true }).click();
  return hb;
}

check('homebrew monster: saved, found in the compendium as Homebrew, added to the encounter', async () => {
  const hb = await openBuilder('Monster');
  await hb.getByLabel('Name', { exact: true }).fill('Testfang Drake');
  await hb.getByLabel('Armor class', { exact: true }).fill('15');
  await hb.getByLabel(/^Hit points/).fill('45');
  await hb.getByLabel('Challenge rating', { exact: true }).fill('2');
  await hb.getByRole('button', { name: 'Save and add to encounter' }).click();
  await hb.getByRole('status').waitFor({ timeout: 10_000 });
  const status = await hb.getByRole('status').innerText();
  expect(status.toLowerCase()).toContain('saved');
  await closeAllDialogs(page);
  expect(await page.locator('body').innerText()).toContain('Testfang Drake');
  const { rows } = await searchCompendium(page, 'Testfang Drake');
  const t = await resultTexts(rows);
  expect(t.length).toBe(1);
  expect(t[0]).toMatch(/MONSTER • Homebrew/);
  await closeAllDialogs(page);
});

check('homebrew spell: saved with a level and class, found in the compendium, added to the sheet', async () => {
  const hb = await openBuilder('Spell');
  await hb.getByLabel('Name', { exact: true }).fill('Testbeam');
  await hb.getByLabel('Level (0 = cantrip)').fill('2');
  await hb.getByLabel('Wizard', { exact: true }).check();
  await hb.getByLabel('Description', { exact: true }).fill('A beam of test light deals 2d6 radiant damage to one creature you can see.');
  await hb.getByRole('button', { name: 'Save and add to sheet' }).click();
  await hb.getByRole('status').waitFor({ timeout: 10_000 });
  await closeAllDialogs(page);
  const { rows } = await searchCompendium(page, 'Testbeam');
  const t = await resultTexts(rows);
  expect(t.length).toBe(1);
  expect(t[0]).toMatch(/^Testbeam Lvl 2 • Homebrew/);
  await closeAllDialogs(page);
  expect(await page.locator('body').innerText()).toContain('Testbeam');
});

check('homebrew item: saved with weapon data, found, added to the sheet', async () => {
  const hb = await openBuilder('Item');
  await hb.getByLabel('Name', { exact: true }).fill('Testblade');
  await hb.getByLabel('Damage dice').fill('1d8');
  await hb.getByLabel('Damage type').fill('slashing');
  await hb.getByLabel('Weight (lb)').fill('3');
  await hb.getByRole('button', { name: 'Save and add to sheet' }).click();
  await hb.getByRole('status').waitFor({ timeout: 10_000 });
  await closeAllDialogs(page);
  const { rows } = await searchCompendium(page, 'Testblade');
  const t = await resultTexts(rows);
  expect(t.length).toBe(1);
  expect(t[0]).toMatch(/Homebrew/);
  await closeAllDialogs(page);
  expect(await page.locator('body').innerText()).toContain('Testblade');
});

check('homebrew feature: saved as a class feature, found, added to the sheet', async () => {
  const hb = await openBuilder('Feature');
  await hb.getByLabel('Name', { exact: true }).fill('Testgrit');
  await hb.getByLabel('Description', { exact: true }).fill('You shrug off the first hit each day.');
  await hb.getByRole('button', { name: 'Save and add to sheet' }).click();
  await hb.getByRole('status').waitFor({ timeout: 10_000 });
  await closeAllDialogs(page);
  const { rows } = await searchCompendium(page, 'Testgrit');
  const t = await resultTexts(rows);
  expect(t.length).toBe(1);
  expect(t[0]).toMatch(/FEATURE • Homebrew/);
  await closeAllDialogs(page);
  expect(await page.locator('body').innerText()).toContain('Testgrit');
});

// ---- duplicates and fixes -------------------------------------------------------------------------------------

check('duplicates: a group can be kept as two entries and then leaves the list', async () => {
  const dlg = await openContent(page, 'Duplicates');
  const heading = dlg.getByText(/possible duplicate groups? to review/);
  await heading.waitFor();
  const countOf = async () => Number((await heading.innerText()).match(/(\d+) possible/)![1]);
  const n = await countOf();
  expect(n).toBeGreaterThan(0);
  await dlg.getByRole('button', { name: 'Keep both' }).first().click();
  // read the dialog's own heading: the page text also holds older "N possible duplicates" lines from the console
  const after = await (async () => {
    for (let i = 0; i < 75; i++) {
      const left = (await heading.count()) === 0 ? 0 : await countOf();
      if (left < n) return left;
      await page.waitForTimeout(200);
    }
    return n;
  })();
  expect(after).toBe(n - 1);
  // "Show resolved" lists the decision
  await dlg.getByRole('button', { name: 'Show resolved' }).click();
  await page.waitForTimeout(400);
  expect((await dlg.innerText()).toLowerCase()).toContain('keep');
  await closeAllDialogs(page);
});

check('fixes: Report / fix proposes a change, approving it changes the entry, deleting the fix restores it', async () => {
  const { dlg, rows } = await searchCompendium(page, 'Testgrit');
  await rows.first().click();
  await dlg.getByRole('button', { name: 'Report / fix' }).click();
  const editor = dlg.getByTestId('fix-editor');
  await editor.waitFor();
  await editor.getByLabel('Text').fill('You shrug off the first hit each day. (fixed by the e2e test)');
  await editor.getByLabel(/^Note/).fill('Added the test marker');
  expect(await dlg.getByTestId('fix-change-count').innerText()).toMatch(/1 field changed/);
  await editor.getByRole('button', { name: 'Propose fix' }).click();
  // lands on the Fixes tab with one proposed fix
  await dlg.getByRole('button', { name: /^Proposed \(1\)/ }).waitFor({ timeout: 10_000 });
  await dlg.getByRole('button', { name: 'Approve', exact: true }).click();
  await dlg.getByRole('button', { name: /^Approved \(1\)/ }).waitFor({ timeout: 10_000 });
  let found = await searchCompendium(page, 'Testgrit');
  await found.rows.first().click();
  expect(await found.dlg.innerText()).toContain('fixed by the e2e test');
  // removing the fix puts the original text back
  await found.dlg.getByRole('button', { name: 'Content & packs…' }).click();
  await found.dlg.getByRole('button', { name: 'Fixes', exact: true }).click();
  await found.dlg.getByRole('button', { name: 'Revert to original' }).first().click();
  await found.dlg.getByRole('button', { name: /^All \(0\)/ }).waitFor({ timeout: 10_000 });
  found = await searchCompendium(page, 'Testgrit');
  await found.rows.first().click();
  const text = await found.dlg.innerText();
  expect(text).toContain('You shrug off the first hit each day.');
  expect(text).not.toContain('fixed by the e2e test');
  await closeAllDialogs(page);
});

check('fixes export and import: exported JSON re-imports as proposed, approves, and reverts cleanly', async () => {
  const { dlg, rows } = await searchCompendium(page, 'Testgrit');
  await rows.first().click();
  await dlg.getByRole('button', { name: 'Report / fix' }).click();
  const editor = dlg.getByTestId('fix-editor');
  await editor.waitFor();
  await editor.getByLabel('Text').fill('You shrug off the first hit each day. (exported-fix e2e)');
  await editor.getByLabel(/^Note/).fill('Round-trip export test');
  await editor.getByRole('button', { name: 'Propose fix' }).click();
  await dlg.getByRole('button', { name: /^Proposed \(1\)/ }).waitFor({ timeout: 10_000 });

  const exportBtn = dlg.getByRole('button', { name: 'Export fixes', exact: true });
  expect(await exportBtn.isDisabled()).toBe(false);
  const [download] = await Promise.all([page.waitForEvent('download'), exportBtn.click()]);
  expect(download.suggestedFilename()).toBe('sidereroll-fixes.json');
  const exportedJson = readFileSync(await download.path(), 'utf8');
  expect(exportedJson).toContain('exported-fix e2e');

  await dlg.getByRole('button', { name: 'Delete', exact: true }).first().click();
  await dlg.getByRole('button', { name: /^All \(0\)/ }).waitFor({ timeout: 10_000 });
  expect(await exportBtn.isDisabled()).toBe(true);

  await dlg.getByLabel('Import fixes file').setInputFiles({
    name: 'sidereroll-fixes.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exportedJson),
  });
  await dlg.getByRole('status').filter({ hasText: /Imported 1 fix\(es\) as proposed/ }).waitFor({ timeout: 10_000 });
  await dlg.getByRole('button', { name: /^Proposed \(1\)/ }).waitFor({ timeout: 10_000 });

  await dlg.getByRole('button', { name: 'Approve', exact: true }).click();
  await dlg.getByRole('button', { name: /^Approved \(1\)/ }).waitFor({ timeout: 10_000 });
  const found = await searchCompendium(page, 'Testgrit');
  await found.rows.first().click();
  expect(await found.dlg.innerText()).toContain('exported-fix e2e');

  await found.dlg.getByRole('button', { name: 'Content & packs…' }).click();
  await found.dlg.getByRole('button', { name: 'Fixes', exact: true }).click();
  await found.dlg.getByRole('button', { name: 'Revert to original' }).first().click();
  await found.dlg.getByRole('button', { name: /^All \(0\)/ }).waitFor({ timeout: 10_000 });
  await closeAllDialogs(page);
});

// ---- character export and re-import ---------------------------------------------------------------------------

check('character export and re-import: the JSON file loads back as the same character', async () => {
  await closeAllDialogs(page);
  await page.getByRole('button', { name: /^Party \(\d+\)$/ }).click();
  const roster = page.locator('dialog[open]').last();
  const row = roster.locator('li, div.card', { hasText: 'Armorer Artificer' }).first();
  await row.waitFor({ state: 'visible', timeout: 10_000 });
  const [download] = await Promise.all([page.waitForEvent('download'), row.getByRole('button', { name: 'JSON', exact: true }).click()]);
  const path = await download.path();
  const original = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown> & { name: string; hp: { max: number }; abilities: Record<string, number>; classes: unknown[]; items?: unknown[] };
  expect(original.name).toBe('Armorer Artificer');
  const copy = { ...original, id: `reimport-${Date.now()}`, name: 'Reimported Armorer' };
  await roster.locator('input[type="file"][accept*="json"]').setInputFiles({
    name: 'armorer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(copy)),
  });
  await page.getByText('Imported character: Reimported Armorer').first().waitFor({ timeout: 15_000 });
  // it is the active character now, with the same numbers
  await closeAllDialogs(page);
  const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  expect(body).toContain('Reimported Armorer');
  expect(body).toContain('Artificer');
  // exporting it again gives the same sheet data apart from id and name
  await page.getByRole('button', { name: /^Party \(\d+\)$/ }).click();
  const roster2 = page.locator('dialog[open]').last();
  const row2 = roster2.locator('li, div.card', { hasText: 'Reimported Armorer' }).first();
  const [dl2] = await Promise.all([page.waitForEvent('download'), row2.getByRole('button', { name: 'JSON', exact: true }).click()]);
  const again = JSON.parse(readFileSync(await dl2.path(), 'utf8')) as typeof original;
  expect(again.hp.max).toBe(original.hp.max);
  expect(again.abilities).toEqual(original.abilities);
  const brief = (cs: unknown[]) => (cs as { name: string; level: number; subclassName?: string }[]).map((c) => [c.name, c.level, c.subclassName]);
  expect(brief(again.classes)).toEqual(brief(original.classes));
  expect(again.items?.length).toBe(original.items?.length);
  await closeAllDialogs(page);
});

// ---- rules choice on import --------------------------------------------------------------------------------------

check('character import: a file with no ruleset asks 2014 or 2024 in the preview; Import waits for a pick', async () => {
  await closeAllDialogs(page);
  await page.getByRole('button', { name: /^Party \(\d+\)$/ }).click();
  const roster = page.locator('dialog[open]').last();
  await roster.waitFor({ state: 'visible', timeout: 10_000 });
  const sheet = {
    name: 'Choice Paladin',
    classes: [{ className: 'Paladin', level: 1, hitDie: 10, casterProgression: 'half' }],
    abilities: { str: 16, dex: 10, con: 14, int: 8, wis: 10, cha: 14 },
    hp: { current: 12, max: 12 },
  };
  await roster.locator('input[type="file"][accept*="json"]').setInputFiles({
    name: 'choice.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(sheet)),
  });
  const prev = previewDialog(page);
  await prev.waitFor({ state: 'visible', timeout: 15_000 });
  const group = prev.getByRole('radiogroup', { name: 'Rules edition' });
  expect(await group.count()).toBe(1);
  const r2014 = prev.getByLabel(/2014 rules/);
  const r2024 = prev.getByLabel(/2024 rules/);
  expect(await r2014.isChecked()).toBe(false);
  expect(await r2024.isChecked()).toBe(false);
  const importBtn = prev.getByRole('button', { name: 'Import', exact: true });
  expect(await importBtn.isDisabled()).toBe(true);
  // keyboard: focus a radio and press Space
  await r2024.focus();
  await page.keyboard.press('Space');
  expect(await r2024.isChecked()).toBe(true);
  expect(await importBtn.isDisabled()).toBe(false);
  await confirmPreview(page);
  await page.getByText('Imported character: Choice Paladin').first().waitFor({ timeout: 15_000 });
  await closeAllDialogs(page);
  expect(await dbCount(page, 'characters', { field: 'name', equals: 'Choice Paladin' })).toBe(1);
  expect(await dbCount(page, 'characters', { field: 'ruleset', equals: '2024' })).toBeGreaterThanOrEqual(1);
});
