// Feats on a real sheet: Alert (initiative) and Magic Initiate (free cast, then a slot, then a long rest).
// Numbers are worked out by hand from SRD 5.2. 2024 Human: no ability points from the species.
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Page } from 'playwright-core';
import { check, closeSession, openApp, openSession, setLayout, waitForStartup, type Session } from '../lib/app';
import { readCard, sumSection, openCard } from '../lib/cards';
import { createCharacterViaUi, expectSheet } from '../lib/characters';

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

// The dialog's standard array is per class; the Fighter's is STR 15, DEX 13, CON 14, INT 8, WIS 12, CHA 10.
// Criminal (2024): +2 / +1 among DEX, CON, INT and the Alert origin feat. +2 DEX +1 CON: DEX 13 -> 15 (+2), CON 14 -> 15 (+2).
// Alert (2024): add your proficiency bonus (+2 at level 1) to initiative -> +2 + 2 = +4. Fighter d10: HP 10 + 2 = 12.
check('Alert (2024 origin feat) adds the proficiency bonus to initiative, and the initiative card shows it', async () => {
  await createCharacterViaUi(page, {
    name: 'Alert Rogue', ruleset: '2024', className: 'Fighter', species: 'Human', background: 'Criminal',
    bgPlusTwo: 'dex', bgPlusOne: 'con',
  });
  await expectSheet(page, { initiative: '+4', hpMax: 12 });
  const trigger = page.locator('.bd-anchor').filter({ hasText: /^INIT/ }).locator('[data-bd-trigger]').first();
  const card = await openCard(page, trigger, 'hover');
  const [sec] = await readCard(card);
  expect(sec, 'the initiative card has a section').toBeDefined();
  expect(sec!.total).toBe(4);
  expect(sumSection(sec!), 'the rows add up to the total').toBe(4);
  const labels = sec!.rows.map((r) => r.label.toLowerCase()).join(' | ');
  expect(labels).toContain('dex');
  expect(labels).toContain('alert');
});

// Magic Initiate (Wizard list, INT): Burning Hands once a day without a slot. Sage +2 INT +1 CON: INT 17, level 1 Wizard has two 1st-level slots.
check('Magic Initiate: the first cast spends the free cast, the second spends a slot, a long rest restores both', async () => {
  await createCharacterViaUi(page, {
    name: 'Initiate', ruleset: '2024', className: 'Wizard', species: 'Human', background: 'Sage',
    bgPlusTwo: 'int', bgPlusOne: 'con',
    magicInitiate: { list: 'wizard', ability: 'int', cantrips: ['Light', 'Mage Hand'], spell: 'Burning Hands' },
  });
  const FREE = 'Free cast: Burning Hands';
  await expectSheet(page, { pools: { '1st-Level Slots': [2, 2], [FREE]: [1, 1] } });
  const cast = page.getByRole('button', { name: /^Use Burning Hands/ }).first();
  await cast.click();
  await expectSheet(page, { pools: { '1st-Level Slots': [2, 2], [FREE]: [0, 1] } });
  await cast.click();
  await expectSheet(page, { pools: { '1st-Level Slots': [1, 2], [FREE]: [0, 1] } });
  await page.getByRole('button', { name: 'Long Rest', exact: true }).first().click();
  await expectSheet(page, { pools: { '1st-Level Slots': [2, 2], [FREE]: [1, 1] } });
});
