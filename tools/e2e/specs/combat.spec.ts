// Combat: attacks and damage, range, crits and misses, riders, spell effects, concentration saves, death saves, Undo toasts and a foe's
// save-based breath, then the key steps again in Unified Command and Modular Grid. Dice are forced with Math.random (setRandom), so every
// number is worked out by hand.
//
// Test paladin: see lib/combat.ts (AC 18, HP 44, javelin +6 / 1d6+3, slots 4 and 2, CON save +2, DEX save +0).
// Foe "Dummy": AC 14, HP 40, 55 ft from the paladin on the default map (the longsword's 5 ft reach is refused; the javelin's long range gives disadvantage).
// Forced dice: random 0.5 -> d20 11, d6 4, d8 5, d4 3; 0.999 -> d20 20, d6 6; 0 -> every die 1.
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Page } from 'playwright-core';
import { check, closeSession, openApp, openSession, setLayout, setRole, waitForStartup, type Session } from '../lib/app';
import { expectSheet, readSheet } from '../lib/characters';
import { combatantRow, hpAsDm, lastRoll, seeText, setRandom, setupCombat, useButton } from '../lib/combat';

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

const body = (p: Page) => p.locator('body').innerText();
const targetDummy = async (p: Page) => {
  const btn = combatantRow(p, 'Dummy').getByRole('button', { name: /^Target(ed)?$/ });
  if ((await btn.innerText()) === 'Target') await btn.click();
};
const JAVELIN = 'Use Javelin (+6 / 1d6 + 3)';

check('set up: paladin on the sheet, Dummy and a Steam Mephit in the encounter', async () => {
  await setupCombat(page);
  await expectSheet(page, { ac: 18, hpMax: 44, hpCurrent: 44, pools: { '1st-Level Slots': [4, 4], '2nd-Level Slots': [2, 2] } });
  expect(await hpAsDm(page, 'Dummy')).toEqual([40, 40]);
  // a player sees a foe only as "Healthy" and "AC ?"
  const row = combatantRow(page, 'Dummy');
  expect(await row.innerText()).toContain('Healthy');
  expect(await row.innerText()).toContain('AC ?');
});

check('a melee attack at 55 ft is refused and the foe is untouched', async () => {
  await targetDummy(page);
  await setRandom(page, 0.5);
  await useButton(page, 'Use Longsword (+6 / 1d8 + 3)').click();
  await seeText(page, 'Out of range (55 ft > 5 ft)');
  expect(await hpAsDm(page, 'Dummy')).toEqual([40, 40]);
});

check('javelin hit: d20 11 +6 = 17 vs AC 14, 1d6 4 + 3 = 7 damage (disadvantage at long range)', async () => {
  await targetDummy(page);
  await setRandom(page, 0.5);
  await useButton(page, JAVELIN).click();
  await seeText(page, 'Test Paladin → Dummy (Javelin): HIT (17) for 7 dmg [Long Range DIS] (HP -> 33)');
  // the roll card names the cause, not just the mode
  await seeText(page, /disadvantage: long range/i);
  expect(await hpAsDm(page, 'Dummy')).toEqual([33, 40]);
});

check('natural 1 misses and rolls no damage', async () => {
  await setRandom(page, 0);
  await useButton(page, JAVELIN).click();
  await page.waitForTimeout(400);
  expect(await hpAsDm(page, 'Dummy')).toEqual([33, 40]);
  expect(await lastRoll(page)).toMatch(/fumble|miss/i);
});

check('natural 20 is a critical hit: 2d6 (6+6) + 3 = 15 damage', async () => {
  await setRandom(page, 0.999);
  await useButton(page, JAVELIN).click();
  await seeText(page, 'for 15 dmg');
  expect(await hpAsDm(page, 'Dummy')).toEqual([18, 40]);
});

check('Bless adds 1d4 to the attack roll; Divine Smite spends a 1st-level slot', async () => {
  await useButton(page, 'Bless +1d4').click();
  await setRandom(page, 0.5);
  await useButton(page, JAVELIN).click();
  // d20 11 + 6 + Bless d4 3 = 20, damage 4 + 3 = 7
  await seeText(page, 'HIT (20) for 7 dmg');
  expect(await hpAsDm(page, 'Dummy')).toEqual([11, 40]);
  await useButton(page, 'Bless +1d4').click(); // switch it off again
  const before = (await readSheet(page)).pools['1st-Level Slots']!;
  await useButton(page, 'Use Divine Smite (Roll 2d8)').click();
  await expectSheet(page, { pools: { '1st-Level Slots': [before[0] - 1, 4] } });
  expect(await lastRoll(page)).toMatch(/Divine Smite/);
});

check('Shield of Faith effect pill: AC 18 -> 20 -> 18', async () => {
  const pill = page.getByRole('button', { name: /^Shield of Faith \+2 AC$/ }).first();
  await pill.click();
  await expectSheet(page, { ac: 20 });
  expect(await body(page)).toContain('Shield of Faith +2 AC');
  await pill.click();
  await expectSheet(page, { ac: 18 });
});

check('casting Shield of Faith starts concentration; a passed CON save keeps it', async () => {
  await setRandom(page, 0.5);
  await useButton(page, 'Use Shield of Faith').click();
  await seeText(page, 'Concentrating:');
  await page.getByLabel('Exact damage or healing amount').fill('8');
  await page.getByRole('button', { name: 'Dmg', exact: true }).first().click();
  await expectSheet(page, { hpCurrent: 36 });
  await seeText(page, 'Roll Constitution saving throw vs DC 10');
  await setRandom(page, 0.999); // 20 + 2 = 22 >= 10
  await page.getByRole('button', { name: 'Roll CON Save (DC 10)' }).click();
  await page.waitForTimeout(400);
  const t = await body(page);
  expect(t).not.toContain('CONCENTRATION CHECK');
  expect(t).toContain('Concentrating:');
});

check('a failed CON save drops concentration', async () => {
  await page.getByLabel('Exact damage or healing amount').fill('30'); // DC 15
  await page.getByRole('button', { name: 'Dmg', exact: true }).first().click();
  await seeText(page, 'Roll Constitution saving throw vs DC 15');
  await setRandom(page, 0); // 1 + 2 = 3 < 15
  await page.getByRole('button', { name: 'Roll CON Save (DC 15)' }).click();
  await page.waitForTimeout(500);
  const t = await body(page);
  expect(t).not.toContain('Concentrating:');
  expect(t).not.toContain('CONCENTRATION CHECK');
  await expectSheet(page, { hpCurrent: 6 });
});

check('at 0 HP: three failed death saves; a natural 1 counts as two', async () => {
  await page.getByLabel('Exact damage or healing amount').fill('6');
  await page.getByRole('button', { name: 'Dmg', exact: true }).first().click();
  await expectSheet(page, { hpCurrent: 0 });
  await seeText(page, 'DEATH SAVING THROWS');
  await setRandom(page, 0); // natural 1: two failures
  await page.getByRole('button', { name: 'Roll Death Save' }).click();
  await seeText(page, /Fail: 2\/3/);
  await setRandom(page, 0.2); // 5: one more failure -> dead
  await page.getByRole('button', { name: 'Roll Death Save' }).click();
  await seeText(page, /Fail: 3\/3|dead/i);
});

check('Long Rest restores everything, and its Undo toast puts the spent slots back', async () => {
  await page.getByRole('button', { name: 'Long Rest' }).first().click();
  await expectSheet(page, { hpCurrent: 44, pools: { '1st-Level Slots': [4, 4] } });
  await page.locator('.toast-undo').first().click();
  await expectSheet(page, { hpCurrent: 0, pools: { '1st-Level Slots': [2, 4] } }); // Smite and Shield of Faith each spent one of the 4
});

check("DM: the Steam Mephit's breath (DEX save DC 10, 1d8 steam) rolls a save for each target", async () => {
  await setRole(page, 'dm');
  await page.getByRole('button', { name: 'Expand Steam Mephit' }).click();
  await combatantRow(page, 'Test Paladin')
    .getByRole('button', { name: /^Target(ed)?$/ })
    .click(); // the Dummy is still targeted from before
  const save = page.getByRole('button', { name: /^Save \(2\)$/ }).first();
  // random 0.5: paladin d20 11 + DEX 0 = 11 >= 10 passes and takes half of 1d8 (5) = 2; the Dummy (DEX +1) rolls 12 and also passes
  await setRandom(page, 0.5);
  await save.click();
  await seeText(page, 'Steam Mephit → Test Paladin (Steam Breath DC 10): Save 11 (PASS ½) for 2 dmg');
  await seeText(page, 'Steam Mephit → Dummy (Steam Breath DC 10): Save 12 (PASS ½) for 2 dmg');
  // random 0: d20 1 fails, full 1d8 = 1 damage
  await setRandom(page, 0);
  await save.click();
  await seeText(page, 'Steam Mephit → Test Paladin (Steam Breath DC 10): Save 1 (FAIL) for 1 dmg');
  await setRole(page, 'player');
});

// ---- the key steps in the other two layouts ------------------------------------------------------------------

for (const layout of ['unified', 'modular'] as const) {
  check(`${layout}: attack and the Shield of Faith effect pill`, async () => {
    await setLayout(page, layout);
    await page.waitForTimeout(600);
    await expectSheet(page, { ac: 18 });
    await targetDummy(page);
    await setRandom(page, 0.5);
    const hp0 = await hpAsDm(page, 'Dummy');
    await useButton(page, JAVELIN).click();
    await seeText(page, 'Test Paladin → Dummy (Javelin): HIT (17) for 7 dmg');
    expect((await hpAsDm(page, 'Dummy'))[0]).toBe(Math.max(0, hp0[0] - 7));
    const pill = page.getByRole('button', { name: /^Shield of Faith \+2 AC$/ }).first();
    await pill.click();
    await expectSheet(page, { ac: 20 });
    await pill.click();
    await expectSheet(page, { ac: 18 });
  });
}
