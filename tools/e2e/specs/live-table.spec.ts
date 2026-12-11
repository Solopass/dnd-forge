// Live Table. Part 1: a "Same computer" room with three tabs (DM, two players); tabs of one browser context share IndexedDB and localStorage,
// so only what the table protocol itself sends is judged here (whispers, breakdown lines, read-only rows, End turn). Part 2: two separate
// browser contexts (own storage) linked over a scripted WebRTC handshake: a hidden foe must never reach the player's page, console or
// database, the breakdown line goes to the DM only, and a closed tab can rejoin. Codes never appear in logs.
import { afterAll, beforeAll, expect } from 'bun:test';
import type { Page } from 'playwright-core';
import { check, closeSession, linkSessions, openApp, openSession, setRole, useSession, waitForStartup, type Session } from '../lib/app';
import { importCharacter } from '../lib/characters';
import { combatantRow, seeText, setupCombat, testPaladin } from '../lib/combat';
import { closeDialogs, collectConsole, linkOverWebRtc, openLiveTable, peerCount, sameComputerRoom, waitForPeers, whereFound } from '../lib/live';

const DM_ONLY_BREAKDOWN = JSON.stringify({ me: false, dm: true, players: false });
const gone = async (p: Page, text: string, ms = 1500) => {
  await p.waitForTimeout(ms);
  expect(await p.locator('body').innerText(), `"${text}" must not be on this page`).not.toContain(text);
};

// ======================================================================= Part 1: same computer, three tabs
let s: Session;
let dm: Page;
let p1: Page;
let p2: Page;
let p1Console: string[] = [];
let p2Console: string[] = [];

beforeAll(async () => {
  s = await openSession();
  dm = await openApp(s, { role: 'player' });
  await waitForStartup(dm);
});

check('same computer: the DM hosts, two players join and each claims their own token', async () => {
  await setupCombat(dm);
  await setRole(dm, 'dm');
  await sameComputerRoom(dm, 'E2E-LIVE', 'host');
  p1 = await openApp(s, { role: 'player' });
  p1Console = collectConsole(p1);
  await p1.getByRole('button', { name: 'Player', exact: true }).waitFor({ timeout: 30_000 });
  await setRole(p1, 'player'); // the role key is shared by the tabs of this context, and the DM tab set it to dm
  await p1.getByRole('button', { name: /^Roster/ }).waitFor({ timeout: 15_000 });
  await sameComputerRoom(p1, 'E2E-LIVE', 'player');
  p2 = await openApp(s, { role: 'player' });
  p2Console = collectConsole(p2);
  await p2.getByRole('button', { name: 'Player', exact: true }).waitFor({ timeout: 30_000 });
  await setRole(p2, 'player'); // the role key is shared by the tabs of this context, and the DM tab set it to dm
  await p2.getByRole('button', { name: /^Roster/ }).waitFor({ timeout: 15_000 });
  await p2.getByLabel('Active character').selectOption({ label: 'Armorer Artificer (Lvl 9)' });
  await sameComputerRoom(p2, 'E2E-LIVE', 'player');
  await expect(peerCount(dm)).resolves.toBe(2);
  const dlg = await openLiveTable(dm, 'Same computer (testing)');
  const players = await dlg.locator('ul[aria-label="Players"]').innerText();
  await closeDialogs(dm);
  expect(players).toContain('Test Paladin');
  expect(players).toContain('Armorer Artificer');
});

check('same computer: a player sees foes as "Healthy" with "AC ?", and can edit only their own row', async () => {
  const foe = combatantRow(p1, 'Steam Mephit');
  await foe.waitFor({ timeout: 10_000 });
  const text = await foe.innerText();
  expect(text).toContain('Healthy');
  expect(text).toContain('AC ?');
  expect(text).not.toMatch(/\d+\/\d+/); // no HP numbers
  await expect(p1.getByLabel('Armorer Artificer initiative').isDisabled(), "another player's initiative box").resolves.toBe(true);
  await expect(p1.getByLabel('Test Paladin initiative').isDisabled(), 'own initiative box').resolves.toBe(false);
});

check('same computer: a whisper to the DM and one back reach only the addressee, not the third tab', async () => {
  await closeDialogs(dm);
  await p1.getByLabel('to DM').check();
  await p1.getByLabel('Whisper to the DM').fill('e2e-secret-up');
  await p1.getByRole('button', { name: 'Send', exact: true }).click();
  await seeText(dm, 'e2e-secret-up');
  await gone(p2, 'e2e-secret-up');
  expect(p2Console.join('\n')).not.toContain('e2e-secret-up');

  await dm.getByLabel('Send to').selectOption({ label: 'Test Paladin' });
  await dm.getByLabel('Whisper to Test Paladin').fill('e2e-secret-down');
  await dm.getByRole('button', { name: 'Send', exact: true }).click();
  await seeText(p1, 'e2e-secret-down');
  await gone(p2, 'e2e-secret-down');
  expect(p2Console.join('\n')).not.toContain('e2e-secret-down');
  await dm.getByLabel('Send to').selectOption({ label: 'Everyone' });
});

check('same computer: the roll breakdown line goes to the DM only (not to the third tab, not to the roller)', async () => {
  await p1.evaluate((v) => localStorage.setItem('sidereroll-breakdown-audience', v), DM_ONLY_BREAKDOWN);
  await p1.getByText('★ +4', { exact: true }).first().click(); // the WIS saving throw: 4 = WIS 1 + proficiency 3
  await seeText(dm, /\+4 = WIS 1, Proficiency/);
  await gone(p2, '+4 = WIS 1');
  expect(await p1.locator('.status-console-log, [aria-label="Last roll"]').first().innerText()).not.toContain('= WIS 1');
  await p1.evaluate(() => localStorage.removeItem('sidereroll-breakdown-audience'));
});

check('same computer: End turn from the player reaches the DM on that player\'s turn', async () => {
  await closeDialogs(dm);
  await dm.locator('.combat-drawer').getByRole('button', { name: 'Start combat' }).click();
  // pass turns as the DM until it is the paladin's, then the player's End turn button shows
  const endTurn = p1.getByRole('button', { name: 'End turn' }).first();
  for (let i = 0; i < 5 && !(await endTurn.isVisible().catch(() => false)); i++) {
    await dm.getByLabel('Turn', { exact: true }).getByRole('button').last().click();
    await p1.waitForTimeout(700);
  }
  await endTurn.click();
  await seeText(dm, 'Test Paladin ended their turn.');
});

// ======================================================================= Part 2: two contexts over WebRTC
let sA: Session;
let sB: Session;
let a: Page;
let b: Page;
let bConsole: string[] = [];

check('webrtc: two separate contexts link through a scripted invite and reply', async () => {
  await p1.close();
  await p2.close();
  await closeSession(s);
  sA = await openSession();
  a = await openApp(sA, { role: 'player' });
  await waitForStartup(a);
  sB = await openSession();
  linkSessions(sA, sB);
  useSession(sA);
  b = await openApp(sB, { role: 'player' });
  bConsole = collectConsole(b);
  await waitForStartup(b);
  await importCharacter(b, testPaladin());
  await setupCombat(a);
  await setRole(a, 'dm');
  await a.getByRole('button', { name: 'Expand Dummy' }).click();
  await a.getByRole('button', { name: 'Hide', exact: true }).click(); // hidden before the player ever connects
  await linkOverWebRtc(a, b);
  await waitForPeers(a, 1);
  const dlg = await openLiveTable(a, 'Remote WebRTC (No Server)');
  expect(await dlg.locator('ul[aria-label="Players"]').innerText()).toContain('token: Test Paladin');
  await closeDialogs(a);
  await closeDialogs(b);
  await expect(b.locator('body').innerText()).resolves.toContain('Test Paladin');
});

check('webrtc: a hidden foe is on no part of the player\'s page, console or database; revealing it shows it with AC ?', async () => {
  expect(await b.locator('body').innerText()).toContain('Steam Mephit');
  expect(await whereFound(b, 'Dummy'), 'the hidden foe\'s name is on the player side').toEqual([]);
  expect(bConsole.filter((l) => l.includes('Dummy'))).toEqual([]);
  await a.getByRole('button', { name: 'Reveal', exact: true }).click();
  await seeText(b, 'Dummy');
  const row = combatantRow(b, 'Dummy');
  expect(await row.innerText()).toContain('AC ?');
  expect(await row.innerText()).toContain('Healthy');
});

check('webrtc: the breakdown line goes to the DM only', async () => {
  await b.evaluate((v) => localStorage.setItem('sidereroll-breakdown-audience', v), DM_ONLY_BREAKDOWN);
  await b.getByText('★ +4', { exact: true }).first().click();
  await seeText(a, /\+4 = WIS 1, Proficiency/);
  expect(await b.locator('[aria-label="Last roll"]').first().innerText()).not.toContain('= WIS 1');
});

check('webrtc: another player\'s edits are refused (a player cannot damage a foe through the table)', async () => {
  // the foe's row is read-only for a player: no damage box, no condition picker, initiative box disabled
  await expect(b.getByLabel('Dummy HP delta').count()).resolves.toBe(0);
  await expect(b.getByLabel('Dummy initiative').isDisabled()).resolves.toBe(true);
});

check('webrtc: closing the player\'s tab marks the seat lost; a rejoin invite brings the same player back', async () => {
  await b.close();
  const dlg = await openLiveTable(a, 'Same computer (testing)');
  await dlg.locator('ul[aria-label="Players"] li').filter({ hasText: 'Test Paladin' }).getByRole('button', { name: 'Rejoin invite' }).waitFor({ timeout: 30_000 });
  await closeDialogs(a);
  b = await openApp(sB, { role: 'player' });
  bConsole = collectConsole(b);
  await waitForStartup(b);
  await linkOverWebRtc(a, b, 'Test Paladin');
  await waitForPeers(a, 1);
  await closeDialogs(a);
  const dlg2 = await openLiveTable(a, 'Same computer (testing)');
  expect(await dlg2.locator('ul[aria-label="Players"]').innerText()).toContain('token: Test Paladin');
  await closeDialogs(a);
});

afterAll(async () => {
  await closeSession(sB).catch(() => undefined);
  await closeSession(sA).catch(() => undefined);
  await closeSession(s).catch(() => undefined);
});
