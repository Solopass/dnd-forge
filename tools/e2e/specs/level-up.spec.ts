// Level-Up: a feat pick, the Skilled picker, Epic Boons at 2024 level 18 -> 19, and Undo.
// Characters are built with the app's own preset builder and loaded through Import JSON (lib/characters.ts).
// Expected numbers are worked out by hand from SRD 5.2.
//
// Test fighter: STR 16, DEX 14, CON 14, INT 10, WIS 12, CHA 8 (2024 Human gives no ability points).
// Mods: +3, +2, +2, 0, +1, -1. Fighter d10, fixed HP gain per level = 6 + CON 2 = 8; level 1 = 10 + 2.
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Locator, Page } from 'playwright-core';
import { check, closeSession, openApp, openSession, setLayout, waitForStartup, type Session } from '../lib/app';
import { buildTestCharacter, expectSheet, importCharacter, openLevelUp, skillBonus, waitForValue } from '../lib/characters';

const FIGHTER = { className: 'Fighter', speciesName: 'Human', backgroundName: 'Soldier', ruleset: '2024' as const, baseAbilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 } };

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

const featSelect = (dlg: Locator) => dlg.locator('select').filter({ has: page.locator('option', { hasText: 'Select feat...' }) });

// Level 3 -> 4 is a feat slot. HP: 12 + 2 * 8 = 28 at level 3, 36 at level 4. Proficiency stays +2.
// Skilled: three skills or tools. Arcana = INT 0 + 2, Medicine = WIS 1 + 2, Nature = INT 0 + 2; before the pick all three are INT/WIS only.
check('Level-Up: the Skilled feat asks for three skills and makes them proficient', async () => {
  await importCharacter(page, buildTestCharacter({ id: 'e2e-skilled', name: 'Skilled Fighter', level: 3, ...FIGHTER }));
  await expectSheet(page, { hpMax: 28 });
  expect(await skillBonus(page, 'Arcana')).toBe('+0');
  expect(await skillBonus(page, 'Medicine')).toBe('+1');
  expect(await skillBonus(page, 'Nature')).toBe('+0');
  const dlg = await openLevelUp(page);
  await dlg.getByRole('button', { name: 'Take Feat' }).click();
  await featSelect(dlg).selectOption({ label: 'Skilled (2024)' });
  const picker = dlg.locator('[data-testid="feat-choices"]');
  await picker.getByText('SKILLS (CHOOSE 3)').waitFor({ state: 'visible', timeout: 5_000 });
  for (const sk of ['Arcana', 'Medicine', 'Nature']) await picker.getByRole('button', { name: sk, exact: true }).click();
  // three is the limit: the other skills switch off
  expect(await picker.getByRole('button', { name: 'History', exact: true }).isDisabled(), 'a fourth pick is not allowed').toBe(true);
  expect(await picker.getByText('3 / 3').count(), 'the picker counts three picks').toBe(1);
  await dlg.getByRole('button', { name: /^Apply Fighter Level 4/ }).click();
  await dlg.waitFor({ state: 'hidden', timeout: 10_000 });
  await expectSheet(page, { hpMax: 36 });
  await waitForValue(page, () => skillBonus(page, 'Arcana'), '+2', 'Arcana after Skilled');
  await waitForValue(page, () => skillBonus(page, 'Medicine'), '+3', 'Medicine after Skilled');
  await waitForValue(page, () => skillBonus(page, 'Nature'), '+2', 'Nature after Skilled');
  await waitForValue(page, () => skillBonus(page, 'History'), '+0', 'History was not picked');
});

// 2024 Alert: add the proficiency bonus (+2) to initiative. DEX 14 = +2, so initiative goes +2 -> +4.
check('Level-Up: taking Alert at level 4 adds the proficiency bonus to initiative', async () => {
  await importCharacter(page, buildTestCharacter({ id: 'e2e-alert', name: 'Alert Fighter', level: 3, ...FIGHTER }));
  await expectSheet(page, { initiative: '+2' });
  const dlg = await openLevelUp(page);
  await dlg.getByRole('button', { name: 'Take Feat' }).click();
  await featSelect(dlg).selectOption({ label: 'Alert (2024)' });
  await dlg.getByRole('button', { name: /^Apply Fighter Level 4/ }).click();
  await dlg.waitFor({ state: 'hidden', timeout: 10_000 });
  await expectSheet(page, { initiative: '+4', hpMax: 36 });
});

// The SRD 5.2 Epic Boons, all seven. Fighters get a feat slot at levels 4, 6, 8, 12, 14, 16 and 19 (a 2024 level 19 slot is an Epic Boon slot).
const SRD_EPIC_BOONS = [
  'Boon of Combat Prowess',
  'Boon of Dimensional Travel',
  'Boon of Fate',
  'Boon of Irresistible Offense',
  'Boon of Spell Recall',
  'Boon of the Night Spirit',
  'Boon of Truesight',
];

// HP: level 17 = 12 + 16 * 8 = 140; 18 = 148; 19 = 156. Boon of Combat Prowess: +1 to an ability (max 30): STR 16 -> 17.
check('Level-Up: no feat slot at 17 -> 18; Epic Boons come first at 18 -> 19; the boon adds +1; Undo reverses it', async () => {
  await importCharacter(page, buildTestCharacter({ id: 'e2e-boon', name: 'Boon Fighter', level: 17, ...FIGHTER }));
  await expectSheet(page, { hpMax: 140 });
  // 17 -> 18: no ability score improvement or feat section at all
  let dlg = await openLevelUp(page);
  expect(await dlg.getByText('ABILITY SCORE IMPROVEMENT OR FEAT').count(), 'level 18 has no feat slot').toBe(0);
  await dlg.getByRole('button', { name: /^Apply Fighter Level 18/ }).click();
  await dlg.waitFor({ state: 'hidden', timeout: 10_000 });
  await expectSheet(page, { hpMax: 148 });
  // 18 -> 19: the Epic Boon slot
  dlg = await openLevelUp(page);
  await dlg.getByRole('button', { name: 'Take Feat' }).click();
  await dlg.getByText(/^EPIC BOON OR FEAT/).waitFor({ state: 'visible', timeout: 5_000 });
  const options = await featSelect(dlg).locator('option').allInnerTexts();
  const names = options.slice(1).map((o) => o.replace(/ \(20\d\d\).*$/, ''));
  expect(names.slice(0, 7), 'the seven SRD Epic Boons are listed first').toEqual(SRD_EPIC_BOONS);
  expect(options.slice(1, 8).every((o) => o.includes('Epic Boon')), 'each is marked Epic Boon').toBe(true);
  await featSelect(dlg).selectOption({ label: 'Boon of Combat Prowess (2024) · Epic Boon' });
  const choices = dlg.locator('[data-testid="feat-choices"]');
  await choices.getByText(/MAX 30/).waitFor({ state: 'visible', timeout: 5_000 });
  await choices.getByLabel('Ability point 1').selectOption('str');
  await dlg.getByRole('button', { name: /^Apply Fighter Level 19/ }).click();
  await dlg.waitFor({ state: 'hidden', timeout: 10_000 });
  await expectSheet(page, { hpMax: 156 });
  await page.getByRole('button', { name: /^STR score 17/ }).first().waitFor({ state: 'visible', timeout: 5_000 });
  // Undo takes the level and the point back
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expectSheet(page, { hpMax: 148 });
  await page.getByRole('button', { name: /^STR score 16/ }).first().waitFor({ state: 'visible', timeout: 5_000 });
});
