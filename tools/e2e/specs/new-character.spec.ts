// New Character (2014 and 2024, with creation feats), a caster from level 1 to 5, Apply with empty choices, Undo.
// Every expected number below is worked out by hand from the SRD 5.1 / 5.2 rules, not read from the engine.
//
// The dialog's standard array depends on the class. Wizard: STR 8, DEX 14, CON 13, INT 15, WIS 12, CHA 10.
// Fighter: STR 15, DEX 13, CON 14, INT 8, WIS 12, CHA 10.
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Page } from 'playwright-core';
import { check, closeSession, openApp, openSession, setLayout, waitForStartup, type Session } from '../lib/app';
import { createCharacterViaUi, expectSheet, openLevelUp, readSheet } from '../lib/characters';

let s: Session;
let page: Page;
beforeAll(async () => {
  s = await openSession();
  page = await openApp(s, { role: 'player' });
  await waitForStartup(page);
  await setLayout(page, 'classic');
});
afterAll(async () => {
  await closeSession(s);
});

// 2014 Human: +1 to every score -> STR 9, DEX 15, CON 14, INT 16, WIS 13, CHA 11 (mods -1 +2 +2 +3 +1 +0).
// Wizard d6: level 1 HP = 6 + CON 2 = 8; each later level +4 (average) +2 = +6.
// AC with no armor = 10 + DEX 2 = 12. Save DC = 8 + proficiency + INT mod.
check('2014 Human Wizard is created at level 1 with the SRD numbers', async () => {
  await createCharacterViaUi(page, { name: 'Ada 2014', ruleset: '2014', className: 'Wizard', species: 'Human', background: 'Sage' });
  await expectSheet(page, {
    ac: 12,
    initiative: '+2',
    spellDc: '13', // 8 + 2 + 3
    hpMax: 8,
    hpCurrent: 8,
    pools: { '1st-Level Slots': [2, 2], 'Hit Dice': [1, 1] },
  });
});

// Wizard spell slots (SRD 5.1 table): L2 3 | L3 4,2 | L4 4,3 | L5 4,3,2. ASI at 4 (+2 INT -> 18, mod +4). Proficiency 2 until level 5, then 3.
const WIZARD_STEPS: Array<{ level: number; hp: number; dc: string; pools: Record<string, [number, number]> }> = [
  { level: 2, hp: 14, dc: '13', pools: { '1st-Level Slots': [3, 3] } },
  { level: 3, hp: 20, dc: '13', pools: { '1st-Level Slots': [4, 4], '2nd-Level Slots': [2, 2] } },
  { level: 4, hp: 26, dc: '14', pools: { '1st-Level Slots': [4, 4], '2nd-Level Slots': [3, 3] } }, // 8 + 2 + 4
  { level: 5, hp: 32, dc: '15', pools: { '1st-Level Slots': [4, 4], '2nd-Level Slots': [3, 3], '3rd-Level Slots': [2, 2] } }, // 8 + 3 + 4
];

for (const step of WIZARD_STEPS) {
  check(`2014 Wizard levels up to ${step.level}: HP, slots and spell DC match the SRD`, async () => {
    const dlg = await openLevelUp(page);
    if (step.level === 2) await dlg.getByRole('button', { name: 'School of Evocation' }).click();
    if (step.level === 4) {
      await dlg.getByRole('button', { name: '+2 Ability' }).click();
      await dlg.locator('label:has(> span.forge-label:text-is("INCREASE +2")) select').selectOption('int');
    }
    await dlg.getByRole('button', { name: new RegExp(`^Apply Wizard Level ${step.level}`) }).click();
    await dlg.waitFor({ state: 'hidden', timeout: 10_000 });
    await expectSheet(page, { ac: 12, initiative: '+2', spellDc: step.dc, hpMax: step.hp, hpCurrent: step.hp, pools: step.pools });
  });
}

// Warlock: Pact Magic and invocations start at level 2. A level-up with the invocations left empty warns first.
// 2014 Human Warlock d8: level 1 HP = 8 + CON 2 = 10; level 2 adds 5 + 2 = 7 -> 17.
check('Apply with empty choices warns first, a second click applies, Undo takes the level back', async () => {
  await createCharacterViaUi(page, { name: 'Warl 2014', ruleset: '2014', className: 'Warlock', species: 'Human', background: 'Sage' });
  await expectSheet(page, { hpMax: 10, hpCurrent: 10 });
  const dlg = await openLevelUp(page);
  const apply = dlg.getByRole('button', { name: /^Apply/ });
  await apply.click();
  // first click: nothing applied, the dialog stays open and says what is missing
  await dlg.locator('[data-levelup-unpicked]').waitFor({ state: 'visible', timeout: 5_000 });
  const warning = await dlg.locator('[data-levelup-unpicked]').innerText();
  expect(warning).toContain('Not picked yet');
  expect(warning).toMatch(/invocation/i);
  expect(await dlg.getByRole('button', { name: /^Apply anyway/ }).count()).toBe(1);
  expect((await readSheet(page)).hp.max, 'HP must not change on the first click').toBe(10);
  // second click: applies
  await dlg.getByRole('button', { name: /^Apply anyway/ }).click();
  await dlg.waitFor({ state: 'hidden', timeout: 10_000 });
  await expectSheet(page, { hpMax: 17, hpCurrent: 17 });
  // the toast offers Undo
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).first();
  await undo.waitFor({ state: 'visible', timeout: 5_000 });
  await undo.click();
  await expectSheet(page, { hpMax: 10, hpCurrent: 10 });
  expect(await page.getByText(/Warlock 1/).count(), 'level back to 1 in the sheet header').toBeGreaterThan(0);
});

// 2014 Human Fighter at level 4 has a feat slot (levels 4, 6, 8, 12, 14, 16, 19). 2014 Alert: +5 to initiative.
// Human +1: DEX 14 (+2), CON 15 (+2). Initiative = +2 + 5 = +7. Fighter d10: 10 + 2 + 3 * (6 + 2) = 36 HP.
check('2014 creation feat: Human Fighter 4 takes Alert in the level 4 slot (initiative +7)', async () => {
  await createCharacterViaUi(page, {
    name: 'Fig 2014', ruleset: '2014', className: 'Fighter', species: 'Human', background: 'Soldier', level: 4,
    slotFeats: { 4: 'Alert' },
  });
  await expectSheet(page, { initiative: '+7', hpMax: 36, hpCurrent: 36 });
  // the action rows say where a class feature came from (Second Wind comes at Fighter 1, Action Surge at Fighter 2)
  await page.getByRole('tab', { name: /actions/i }).first().click().catch(() => undefined);
  await page.getByText('from Fighter 2').first().waitFor({ state: 'attached', timeout: 8_000 });
  await page.getByText('from Fighter 1').first().waitFor({ state: 'attached', timeout: 8_000 });
});

// 2024 Human gets no ability points from the species; the Sage background gives +2 / +1 among CON, INT, WIS and the
// Magic Initiate origin feat. +2 INT +1 CON -> INT 17 (+3), CON 14 (+2). Wizard d6: HP 6 + 2 = 8. Proficiency +2.
// Save DC = 8 + 2 + 3 = 13. Magic Initiate gives one free cast of its level 1 spell each day: a pool of 1.
check('2024 creation feat: Sage Wizard with Magic Initiate (Burning Hands free cast)', async () => {
  await createCharacterViaUi(page, {
    name: 'Ada 2024', ruleset: '2024', className: 'Wizard', species: 'Human', background: 'Sage',
    bgPlusTwo: 'int', bgPlusOne: 'con',
    magicInitiate: { list: 'wizard', ability: 'int', cantrips: ['Light', 'Mage Hand'], spell: 'Burning Hands' },
  });
  await expectSheet(page, {
    ac: 12,
    initiative: '+2',
    spellDc: '13',
    hpMax: 8,
    pools: { '1st-Level Slots': [2, 2], 'Free cast: Burning Hands': [1, 1] },
  });
  // the sheet names the feat's two cantrips and the spell
  const text = await page.locator('body').innerText();
  for (const spell of ['Burning Hands', 'Mage Hand']) expect(text, `${spell} should be on the sheet`).toContain(spell);
  // 2024 Sage ability line: INT 17, CON 14
  await page.getByRole('button', { name: /^INT score 17/ }).first().waitFor({ state: 'visible', timeout: 5_000 });
  await page.getByRole('button', { name: /^CON score 14/ }).first().waitFor({ state: 'visible', timeout: 5_000 });
});
