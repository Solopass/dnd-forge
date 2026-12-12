// "Where does this number come from" cards in all three layouts and at 375 px, multiclass spell DC cards, and the rest previews.
// Every expected number is worked out by hand from the SRD 5.1 rules, not read from the engine.
//
// Test wizard (2014 Human, level 5): scores 8 14 13 15 12 10 + 1 each = STR 9, DEX 15, CON 14, INT 16, WIS 13, CHA 11
//   (mods -1 +2 +2 +3 +1 +0); proficiency +3.
//   AC 12 = 10 + DEX 2 (no armor).  Spell save DC 14 = 8 + 3 + INT 3.  HP 32 = 6 + 4 * 4 (average d6) + 5 * CON 2.
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Locator, Page } from 'playwright-core';
import { check, closeSession, horizontalOverflow, openApp, openSession, setLayout, waitForStartup, type Layout, type Session } from '../lib/app';
import { openCard, readCard, sumSection } from '../lib/cards';
import { buildTestCharacter, expectSheet, importCharacter, readSheet } from '../lib/characters';

const WIZARD_BASE = { speciesName: 'Human', backgroundName: 'Sage', ruleset: '2014' as const, baseAbilities: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 } };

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

const LAYOUTS: Layout[] = ['classic', 'unified', 'modular'];

interface Target {
  name: string;
  total: number;
  /** Row labels the card must show (lower case, substring). */
  rows: string[];
  trigger: (p: Page) => Locator;
}
const visible = (l: Locator) => l.filter({ visible: true }).first();
const TARGETS: Target[] = [
  { name: 'AC', total: 12, rows: ['unarmored', 'dex'], trigger: (p) => visible(p.locator('[data-bd-trigger][aria-label*="Unarmored 10, DEX +2 = 12"]')) },
  { name: 'INT score', total: 16, rows: ['base score', 'human'], trigger: (p) => visible(p.locator('[data-bd-trigger][aria-label^="INT score 16"]')) },
  { name: 'spell save DC', total: 14, rows: ['base', 'proficiency', 'int'], trigger: (p) => visible(p.locator('.bd-anchor').filter({ hasText: /SPELL DC|Save DC/ }).locator('[data-bd-trigger]')) },
  { name: 'max HP', total: 32, rows: ['wizard level 1', 'wizard levels 2-5', 'con'], trigger: (p) => visible(p.locator('[data-bd-trigger][aria-label*="CON modifier +10 = 32"]')) },
];

/** The number printed on the sheet for this trigger: the last whole number in its text. */
async function shownNumber(trigger: Locator): Promise<number> {
  const text = (await trigger.innerText()).trim();
  const m = /(-?\d+)\s*$/.exec(text);
  if (!m) throw new Error(`no number in "${text}"`);
  return Number(m[1]);
}

async function checkTarget(p: Page, t: Target, how: 'hover' | 'click', layout: Layout): Promise<void> {
  // By design a tap on the AC button in Unified and Modular opens the AC inspector instead of pinning a card, so those use hover/focus.
  if (t.name === 'AC' && layout !== 'classic') how = 'hover';
  const trigger = t.trigger(p);
  await trigger.waitFor({ state: 'visible', timeout: 8_000 });
  const shown = await shownNumber(trigger);
  const card = await openCard(p, trigger, how);
  const sections = await readCard(card);
  expect(sections.length, `${t.name}: one section`).toBe(1);
  const sec = sections[0]!;
  expect(sec.total, `${t.name}: the card total`).toBe(t.total);
  expect(sumSection(sec), `${t.name}: the rows add up to the card total`).toBe(sec.total);
  expect(shown, `${t.name}: the number printed on the sheet`).toBe(t.total);
  const labels = sec.rows.map((r) => r.label.toLowerCase());
  for (const want of t.rows) expect(labels.some((l) => l.includes(want)), `${t.name}: a row mentions "${want}" (rows: ${labels.join(' | ')})`).toBe(true);
  if (how === 'click') {
    const box = await card.boundingBox();
    const vw = p.viewportSize()!.width;
    expect(box, `${t.name}: card has a box`).not.toBeNull();
    expect(box!.x, `${t.name}: card starts inside the window`).toBeGreaterThanOrEqual(-1);
    expect(box!.x + box!.width, `${t.name}: card ends inside the window`).toBeLessThanOrEqual(vw + 1);
  }
  if (how === 'click') await p.keyboard.press('Escape');
  else await p.mouse.move(0, 0);
  await card.waitFor({ state: 'detached', timeout: 3_000 });
}

check('import the test wizard (level 5)', async () => {
  await importCharacter(page, buildTestCharacter({ id: 'e2e-bd-wiz', name: 'Breakdown Wizard', className: 'Wizard', level: 5, ...WIZARD_BASE }));
  await expectSheet(page, { ac: 12, spellDc: '14', hpMax: 32, initiative: '+2' });
});

for (const layout of LAYOUTS) {
  check(`cards on hover, ${layout} layout, 1280 px: AC, INT, spell DC and max HP add up`, async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await setLayout(page, layout);
    for (const t of TARGETS) await checkTarget(page, t, 'hover', layout);
  });
}

for (const layout of LAYOUTS) {
  check(`cards pinned by a tap, ${layout} layout, 375 px: fit the window, add up, Esc closes`, async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await setLayout(page, layout);
    await page.waitForTimeout(300);
    for (const t of TARGETS) await checkTarget(page, t, 'click', layout);
    expect(await horizontalOverflow(page), `${layout} at 375 px scrolls sideways`).toBeLessThanOrEqual(0);
  });
}

// Wizard 3 / Cleric 2, same scores, proficiency +3 (total level 5). INT 16 -> +3, WIS 13 -> +1.
// Wizard DC = 8 + 3 + 3 = 14. Cleric DC = 8 + 3 + 1 = 12. One card, one section per casting ability.
for (const layout of LAYOUTS) {
  check(`multiclass spell DC card, ${layout} layout: Wizard 14 (INT) and Cleric 12 (WIS)`, async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const id = `e2e-bd-mc-${layout}`;
    await importCharacter(
      page,
      buildTestCharacter({ id, name: `Multi ${layout}`, className: 'Wizard', level: 3, ...WIZARD_BASE }, (c) => {
        c.classes.push({ className: 'Cleric', level: 2, hitDie: 8, casterProgression: 'full', spellcastingAbility: 'wis' });
      })
    );
    await setLayout(page, layout);
    const trigger = visible(page.locator('.bd-anchor').filter({ hasText: /SPELL DC|Save DC/ }).locator('[data-bd-trigger]'));
    await trigger.waitFor({ state: 'visible', timeout: 8_000 });
    const text = await trigger.innerText();
    expect(text, 'the sheet prints both DCs').toMatch(/14/);
    expect(text).toMatch(/12/);
    const card = await openCard(page, trigger, 'hover');
    const sections = await readCard(card);
    expect(sections.length, 'one section per casting ability').toBe(2);
    const byAbility = Object.fromEntries(sections.map((sec) => [/\((INT|WIS)\)/.exec(sec.title)?.[1] ?? sec.title, sec]));
    expect(byAbility.INT?.total, 'Wizard DC').toBe(14);
    expect(byAbility.WIS?.total, 'Cleric DC').toBe(12);
    for (const sec of sections) expect(sumSection(sec), `${sec.title}: rows add up`).toBe(sec.total);
    await page.keyboard.press('Escape');
  });
}

// ---- rests -----------------------------------------------------------------------------------------------------

/** "Will restore: 1st-Level Slots 2 → 4 · 3rd-Level Slots 0 → 2" -> { '1st-Level Slots': [2, 4], ... } */
function parsePreview(line: string): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  const found = line.split('\n').find((l) => l.includes('Will restore:')) ?? '';
  for (const part of found.replace(/^.*Will restore:\s*/, '').split('·')) {
    const m = /^\s*(.+?)\s+(\d+)\s*→\s*(\d+)\s*$/.exec(part);
    if (m) out[m[1]!] = [Number(m[2]), Number(m[3])];
  }
  return out;
}
async function previewLine(p: Page, which: 'Short' | 'Long'): Promise<string> {
  const t = await p.locator('body').innerText();
  const m = new RegExp(`${which}: ([^\\n]+)`).exec(t);
  if (!m) throw new Error(`no ${which} rest preview on the page`);
  return m[1]!;
}
async function spend(p: Page, pool: string, times: number): Promise<void> {
  for (let i = 0; i < times; i++) await p.getByRole('button', { name: `Spend ${pool}`, exact: true }).click();
}

// Slots at level 5 (SRD 5.1): 4 / 3 / 2. Spend 2 first-level, 1 second-level, 2 third-level: 2/4, 2/3, 0/2.
check('Long Rest preview lists every spent spell slot and matches what the rest restores', async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await importCharacter(page, buildTestCharacter({ id: 'e2e-rest-wiz', name: 'Rest Wizard', className: 'Wizard', level: 5, ...WIZARD_BASE }));
  await setLayout(page, 'classic');
  await expectSheet(page, { pools: { '1st-Level Slots': [4, 4], '2nd-Level Slots': [3, 3], '3rd-Level Slots': [2, 2] } });
  expect(await page.locator('body').innerText(), 'nothing spent yet: no rest preview at all').not.toMatch(/Long: /);
  await spend(page, '1st-Level Slots', 2);
  await spend(page, '2nd-Level Slots', 1);
  await spend(page, '3rd-Level Slots', 2);
  await expectSheet(page, { pools: { '1st-Level Slots': [2, 4], '2nd-Level Slots': [2, 3], '3rd-Level Slots': [0, 2] } });
  const long = parsePreview(await previewLine(page, 'Long'));
  expect(long).toEqual({ '1st-Level Slots': [2, 4], '2nd-Level Slots': [2, 3], '3rd-Level Slots': [0, 2] });
  expect(await page.locator('body').innerText(), 'a short rest gives a wizard no slots back: no Short line').not.toMatch(/Short: /);
  await page.getByRole('button', { name: 'Long Rest', exact: true }).first().click();
  // what the preview promised is what the sheet shows afterwards
  const want: Record<string, [number, number]> = {};
  for (const [pool, [, to]] of Object.entries(long)) want[pool] = [to, to];
  await expectSheet(page, { pools: want });
});

// 2014 Fighter 3: Second Wind 1 use and Action Surge 1 use, both back on a short rest (SRD 5.1).
check('Short Rest preview lists spent short-rest pools; the Short Rest dialog repeats it; finishing restores them', async () => {
  await importCharacter(page, buildTestCharacter({
    id: 'e2e-rest-ftr', name: 'Rest Fighter', className: 'Fighter', level: 3, speciesName: 'Human', backgroundName: 'Soldier', ruleset: '2014',
    baseAbilities: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 },
  }));
  const before = (await readSheet(page)).pools;
  expect(before['Second Wind'], 'Second Wind pool').toEqual([1, 1]);
  expect(before['Action Surge'], 'Action Surge pool').toEqual([1, 1]);
  await spend(page, 'Second Wind', 1);
  await spend(page, 'Action Surge', 1);
  await expectSheet(page, { pools: { 'Second Wind': [0, 1], 'Action Surge': [0, 1] } });
  const short = parsePreview(await previewLine(page, 'Short'));
  expect(short).toEqual({ 'Second Wind': [0, 1], 'Action Surge': [0, 1] });
  await page.getByRole('button', { name: 'Short Rest', exact: true }).first().click();
  const dlg = page.locator('dialog[open]');
  await dlg.waitFor({ state: 'visible', timeout: 5_000 });
  expect(parsePreview(await dlg.innerText()), 'the dialog says the same').toEqual(short);
  await dlg.getByRole('button', { name: /Finish Short Rest/ }).click();
  await dlg.waitFor({ state: 'hidden', timeout: 10_000 });
  await expectSheet(page, { pools: { 'Second Wind': [1, 1], 'Action Surge': [1, 1] } });
});

// Esc is the documented way to close a card (KB-002, fixed in v1.99: the hover card came back because Esc moved focus to the trigger).
check('Esc closes a hover card and it stays closed', async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await setLayout(page, 'classic');
  const trigger = visible(page.locator('[data-bd-trigger][aria-label^="STR score"]'));
  const card = await openCard(page, trigger, 'hover');
  await page.keyboard.press('Escape');
  await card.waitFor({ state: 'detached', timeout: 1_500 });
  await page.mouse.move(0, 0);
  await page.waitForTimeout(600);
  expect(await page.locator('.bd-card').count(), 'the card stays closed').toBe(0);
});

// Rest buttons are in the left card of Classic and Unified (the Rest block, v2.03) and in the Modular rest widget.
check('Classic, Unified Command and Modular all have rest buttons', async () => {
  const count = () => page.getByRole('button', { name: /^(Short|Long) Rest$/ }).count();
  await setLayout(page, 'classic');
  expect(await count(), 'classic').toBeGreaterThan(0);
  await setLayout(page, 'unified');
  await page.waitForTimeout(300);
  expect(await count(), 'unified').toBeGreaterThan(0);
  await setLayout(page, 'modular');
  await page.waitForTimeout(300);
  expect(await count(), 'modular').toBeGreaterThan(0);
});

// ---- where a proficiency came from -------------------------------------------------------------------------------

// Wizard 5 (2014): INT save = INT +3, proficiency +3 = +6, proficiency from the class at level 1 (SRD 5.1).
// The same sheet without the ledger shows the same total and says "not recorded".
for (const withLedger of [true, false]) {
  check(`INT save card ${withLedger ? 'names the class' : 'says "not recorded" on an old sheet'} and adds up to 6`, async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await importCharacter(
      page,
      buildTestCharacter({ id: `e2e-bd-src-${withLedger}`, name: `Source ${withLedger}`, className: 'Wizard', level: 5, ...WIZARD_BASE }, (c) => {
        if (!withLedger) delete c.proficiencySources;
      })
    );
    await setLayout(page, 'classic');
    const trigger = page.locator('.ability-tile-save-btn').nth(3) // STR, DEX, CON, INT;
    await trigger.waitFor({ state: 'visible', timeout: 8_000 });
    const card = await openCard(page, trigger, 'hover');
    const sec = (await readCard(card))[0]!;
    expect(sec.total, 'the card total').toBe(6);
    expect(sumSection(sec), 'the rows add up').toBe(6);
    const prof = sec.rows.find((r) => r.label.toLowerCase().startsWith('proficiency'))!;
    expect(prof.label).toContain(withLedger ? 'Wizard (level 1)' : 'not recorded');
    await page.mouse.move(0, 0);
    await card.waitFor({ state: 'detached', timeout: 3_000 });
  });
}

for (const layout of ['unified', 'modular'] as const) {
  check(`INT save card names the class, ${layout} layout`, async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await importCharacter(page, buildTestCharacter({ id: `e2e-bd-src-${layout}`, name: `Source ${layout}`, className: 'Wizard', level: 5, ...WIZARD_BASE }));
    await setLayout(page, layout);
    const trigger = visible(page.locator('button[aria-label^="Roll INT saving throw"]'));
    await trigger.waitFor({ state: 'visible', timeout: 8_000 });
    const card = await openCard(page, trigger, 'hover');
    const sec = (await readCard(card))[0]!;
    expect(sec.total).toBe(6);
    expect(sumSection(sec)).toBe(6);
    expect(sec.rows.find((r) => r.label.toLowerCase().startsWith('proficiency'))!.label).toContain('Wizard (level 1)');
    await page.mouse.move(0, 0);
    await card.waitFor({ state: 'detached', timeout: 3_000 });
  });
}
