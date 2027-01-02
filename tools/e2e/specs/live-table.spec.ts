// Live Table. Part 1: a "Same computer" room with three tabs (DM, two players); tabs of one browser context share IndexedDB and localStorage,
// so only what the table protocol itself sends is judged here (whispers, breakdown lines, read-only rows, End turn). Part 2: two separate
// browser contexts (own storage) linked over a scripted WebRTC handshake: a hidden foe must never reach the player's page, console or
// database, the breakdown line goes to the DM only, and a closed tab can rejoin. Codes never appear in logs.
import { afterAll, beforeAll, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Page } from 'playwright-core';
import { check, closeSession, linkSessions, openApp, openSession, setRole, useSession, waitForStartup, type Session } from '../lib/app';
import { clickToken, dragToken, mapSvg, openBattlemap, tokenCell, tokenTitle } from '../lib/battlemap';
import { buildTestCharacter, importCharacter } from '../lib/characters';
import { combatantRow, seeText, setRandom, setupCombat, testPaladin } from '../lib/combat';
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
  await p1.locator('button[title^="Roll WIS saving throw"]').first().click(); // the WIS saving throw: 4 = WIS 1 + proficiency 3
  await seeText(dm, /\+4 = WIS 1, Proficiency/);
  await gone(p2, '+4 = WIS 1');
  expect(await p1.locator('.status-console-log, [aria-label="Last roll"]').first().innerText()).not.toContain('= WIS 1');
  await p1.evaluate(() => localStorage.removeItem('sidereroll-breakdown-audience'));
});

check('same computer: End turn from the player reaches the DM on that player\'s turn', async () => {
  await closeDialogs(dm);
  await dm.locator('.combat-drawer').getByRole('button', { name: 'Start combat' }).click();
  // wait for the Start combat sync to reach p1 before checking End turn (avoids clicking a stale button)
  await seeText(p1, 'ROLL INITIATIVE');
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
  await b.locator('button[title^="Roll WIS saving throw"]').first().click();
  await seeText(a, /\+4 = WIS 1, Proficiency/);
  expect(await b.locator('[aria-label="Last roll"]').first().innerText()).not.toContain('= WIS 1');
});

check('webrtc: another player\'s edits are refused (a player cannot damage a foe through the table)', async () => {
  // the foe's row is read-only for a player: no damage box, no condition picker, initiative box disabled
  await expect(b.getByLabel('Dummy HP delta').count()).resolves.toBe(0);
  await expect(b.getByLabel('Dummy initiative').isDisabled()).resolves.toBe(true);
});

async function openPlayerBattlemap(page: Page): Promise<void> {
  await closeDialogs(page);
  if (await mapSvg(page).isVisible().catch(() => false)) return;
  await page.getByRole('button', { name: /^More/ }).click();
  await page.getByRole('menuitem', { name: /Battlemap/i }).click();
  await mapSvg(page).waitFor({ state: 'visible', timeout: 10_000 });
}

async function dismissToasts(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.querySelectorAll<HTMLElement>('.toast-card').forEach((el) => {
      try {
        el.hidePopover?.();
      } catch {
        // ignore
      }
      el.style.pointerEvents = 'none';
    });
  });
}

async function addConditionAsDm(page: Page, name: string, condition: string): Promise<void> {
  await dismissToasts(page);
  const expand = page.getByRole('button', { name: `Expand ${name}` });
  if (await expand.isVisible().catch(() => false)) await expand.click();
  const sel = page.getByLabel(`${name} condition`, { exact: true });
  await sel.waitFor({ state: 'visible', timeout: 8_000 });
  await sel.selectOption(condition);
  const row = sel.locator('xpath=ancestor::div[contains(@class,"card")][1]');
  const btn = row.getByRole('button', { name: '+Cond', exact: true });
  await btn.scrollIntoViewIfNeeded();
  await dismissToasts(page);
  await btn.click();
}

async function removeConditionAsDm(page: Page, name: string, condition: string): Promise<void> {
  const sel = page.getByLabel(`${name} condition`, { exact: true });
  const row = sel.locator('xpath=ancestor::div[contains(@class,"card")][1]');
  const chip = row.getByRole('button', { name: new RegExp(`^${condition}\\b|Remove ${condition}`, 'i') }).first();
  if (await chip.isVisible().catch(() => false)) {
    await chip.click();
  }
}

async function targetAsDm(page: Page, name: string): Promise<void> {
  const expand = page.getByRole('button', { name: `Expand ${name}` });
  if (await expand.isVisible().catch(() => false)) await expand.click();
  const sel = page.getByLabel(`${name} condition`, { exact: true });
  const row = sel.locator('xpath=ancestor::div[contains(@class,"card")][1]');
  await row.getByRole('button', { name: 'Target', exact: true }).click();
}

async function waitForTokenAt(page: Page, name: string, expected: { col: number; row: number }, ms = 8_000): Promise<void> {
  const t0 = Date.now();
  let last: { col: number; row: number } | null = null;
  while (Date.now() - t0 < ms) {
    last = await tokenCell(page, name);
    if (last && last.col === expected.col && last.row === expected.row) return;
    await page.waitForTimeout(150);
  }
  throw new Error(`expected ${name} at (${expected.col},${expected.row}), last ${JSON.stringify(last)}`);
}

async function advanceTurnTo(page: Page, name: string): Promise<void> {
  const nextBtn = page.getByRole('button', { name: 'Next Turn', exact: true });
  for (let i = 0; i < 6; i++) {
    const active = await page.locator('.combatant-active').first().innerText().catch(() => '');
    if (active.includes(name)) return;
    await nextBtn.click();
    await page.waitForTimeout(200);
  }
}

async function grappleDummyAsPaladin(dmPage: Page): Promise<void> {
  await clickToken(dmPage, 'Dummy');
  await dmPage.getByRole('button', { name: 'Grapple', exact: true }).first().click();
  await seeText(dmPage, /Test Paladin Grapple → Dummy:.*SUCCESS/i);
}

check('webrtc: grapple tandem drag-along, Release Before Move, Alt-drag, and per-captive Release button', async () => {
  await setRandom(a, 0.99);
  await openBattlemap(a);
  await openPlayerBattlemap(b);
  await advanceTurnTo(a, 'Test Paladin');

  // Move Test Paladin next to Dummy so grapple is in reach
  const dummyPos = await tokenCell(a, 'Dummy');
  expect(dummyPos).not.toBeNull();
  const startPal = { col: Math.max(0, dummyPos!.col - 1), row: dummyPos!.row };
  await dragToken(a, 'Test Paladin', startPal.col, startPal.row);
  await waitForTokenAt(b, 'Test Paladin', startPal);

  // Verify token hover tooltips include effective speed on both DM and Player views
  expect(await tokenTitle(a, 'Test Paladin')).toContain('Speed 30 ft');
  expect(await tokenTitle(b, 'Dummy')).toContain('Speed 30 ft');

  // Grapple Dummy as active combatant Test Paladin
  await grappleDummyAsPaladin(a);

  // Select Test Paladin on DM map -> verify per-captive Release Dummy & Release Before Move appear
  await clickToken(a, 'Test Paladin');
  await a.getByRole('button', { name: 'Release Dummy', exact: true }).waitFor({ state: 'visible', timeout: 5_000 });
  await a.getByRole('button', { name: 'Release Before Move', exact: true }).waitFor({ state: 'visible', timeout: 5_000 });

  // 1) Tandem drag-along: move Test Paladin 1 cell south -> Dummy follows on both DM and Player
  const nextPal1 = { col: startPal.col, row: startPal.row + 1 };
  const nextDummy1 = { col: dummyPos!.col, row: dummyPos!.row + 1 };
  await dragToken(a, 'Test Paladin', nextPal1.col, nextPal1.row);
  await waitForTokenAt(a, 'Dummy', nextDummy1);
  await waitForTokenAt(b, 'Dummy', nextDummy1);
  await seeText(a, /drags Dummy/i);

  // 2) Release Before Move button: click it, move Test Paladin 1 cell west -> Dummy stays put
  await clickToken(a, 'Test Paladin');
  await a.getByRole('button', { name: 'Release Before Move', exact: true }).click();
  await seeText(a, 'Next move releases grapple (full speed)');
  const nextPal2 = { col: Math.max(0, nextPal1.col - 1), row: nextPal1.row };
  await dragToken(a, 'Test Paladin', nextPal2.col, nextPal2.row);
  await waitForTokenAt(a, 'Test Paladin', nextPal2);
  await waitForTokenAt(a, 'Dummy', nextDummy1);
  await waitForTokenAt(b, 'Dummy', nextDummy1);
  await seeText(a, /released Dummy before moving/i);

  // 3) Alt-drag: move back next to Dummy, re-grapple, Alt-drag away -> Dummy stays put
  await dragToken(a, 'Test Paladin', nextPal1.col, nextPal1.row);
  await grappleDummyAsPaladin(a);
  await clickToken(a, 'Test Paladin');
  await a.getByRole('button', { name: 'Release Dummy', exact: true }).waitFor({ state: 'visible', timeout: 5_000 });
  await dragToken(a, 'Test Paladin', nextPal2.col, nextPal2.row, { altKey: true });
  await waitForTokenAt(a, 'Test Paladin', nextPal2);
  await waitForTokenAt(a, 'Dummy', nextDummy1);
  await seeText(a, /released Dummy before moving/i);

  // 4) Per-captive Release button: move back, re-grapple, click Release Dummy without moving
  await dragToken(a, 'Test Paladin', nextPal1.col, nextPal1.row);
  await grappleDummyAsPaladin(a);
  await clickToken(a, 'Test Paladin');
  await a.getByRole('button', { name: 'Release Dummy', exact: true }).click();
  await seeText(a, /released Dummy\./i);
  await expect(a.getByRole('button', { name: 'Release Dummy', exact: true }).count()).resolves.toBe(0);
});

check('webrtc: player Stand Up is blocked while Grappled (0 ft speed) and works once free', async () => {
  await addConditionAsDm(a, 'Test Paladin', 'Prone');
  await addConditionAsDm(a, 'Test Paladin', 'Grappled');
  await clickToken(b, 'Test Paladin');
  const standUp = b.getByRole('button', { name: 'Stand Up', exact: true });
  await standUp.waitFor({ state: 'visible', timeout: 8_000 });
  await expect(standUp.isDisabled(), 'Stand Up while Grappled (speed 0 ft)').resolves.toBe(true);
  expect(await tokenTitle(b, 'Test Paladin')).toContain('Speed 0/30 ft');

  // Remove Grappled on DM side and reset movement spent during the prior grapple test -> Player can now Stand Up
  await dismissToasts(a);
  await removeConditionAsDm(a, 'Test Paladin', 'Grappled');
  await clickToken(a, 'Test Paladin');
  const resetMove = a.getByRole('button', { name: /^Reset Move \(\d+ ft\)$/ });
  if (await resetMove.isVisible().catch(() => false)) {
    await resetMove.click();
  }
  await b.waitForTimeout(400);
  await expect(standUp.isDisabled(), 'Stand Up after Grappled removed').resolves.toBe(false);
  await standUp.click();
  await seeText(a, /Test Paladin stands up from Prone \(uses 15 ft of movement\)\./i, 6000);
  await closeDialogs(b);
});

check('webrtc: Sentinel 3rd-bullet reaction banner appears when foe attacks adjacent ally', async () => {
  const sentinelGuard = buildTestCharacter(
    {
      id: 'e2e-sentinel-guard',
      name: 'Sentinel Guard',
      className: 'Fighter',
      level: 5,
      speciesName: 'Human',
      backgroundName: 'Soldier',
      ruleset: '2014',
      baseAbilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
    },
    (c) => {
      c.items.push({
        id: 'e2e-feat-sentinel',
        name: 'Sentinel',
        source: 'Test',
        ruleset: '2014',
        category: 'feat',
        equipped: true,
        quantity: 1,
        activities: [],
        entries: ['When a creature within 5 feet of you makes an attack against a target other than you, you can use your reaction to make a melee weapon attack against the attacking creature.'],
      });
    }
  );
  await setRole(a, 'player');
  await importCharacter(a, sentinelGuard);
  await setRole(a, 'dm');
  await a.getByRole('button', { name: '+ Party' }).click();
  if (!(await mapSvg(a).isVisible().catch(() => false))) await openBattlemap(a);

  // Place Sentinel Guard adjacent (5 ft) to Dummy and keep Test Paladin adjacent too
  const dummyPos = await tokenCell(a, 'Dummy');
  expect(dummyPos).not.toBeNull();
  const guardPos = { col: dummyPos!.col, row: Math.max(0, dummyPos!.row - 1) };
  await dragToken(a, 'Sentinel Guard', guardPos.col, guardPos.row);
  await waitForTokenAt(a, 'Sentinel Guard', guardPos);

  // Target Test Paladin (no Sentinel) and have Dummy attack with Strike
  await dismissToasts(a);
  await targetAsDm(a, 'Test Paladin');
  const expandDummy = a.getByRole('button', { name: 'Expand Dummy' });
  if (await expandDummy.isVisible().catch(() => false)) await expandDummy.click();
  await a.getByRole('button', { name: /^Hit \(\d+\)$/ }).first().click();

  // Verify Sentinel Reaction alert banner appears and clears when its Reaction button is clicked
  const alertText = a.getByRole('alert').filter({ hasText: 'Sentinel Reaction:' });
  await alertText.waitFor({ state: 'visible', timeout: 8_000 });
  const banner = a.locator('.subpanel').filter({ has: alertText });
  const useBtn = banner.getByRole('button', { name: 'Use Sentinel Guard Reaction', exact: true });
  await useBtn.waitFor({ state: 'visible', timeout: 5_000 });
  await useBtn.click();
  await alertText.waitFor({ state: 'hidden', timeout: 5_000 });
  await closeDialogs(a);
});

check('webrtc: closing the player\'s tab marks the seat lost; a rejoin invite brings the same player back', async () => {
  await b.close();
  await closeDialogs(a);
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
  await closeDialogs(b);
});

check('webrtc: human browser player clicks End turn alongside a live AI seat (table-cli)', async () => {
  const cliDir = resolve(import.meta.dir, '../../table-cli');
  const brennaPath = join(cliDir, 'examples/characters/brenna-fighter.json');
  const brenna = JSON.parse(readFileSync(brennaPath, 'utf8')) as Record<string, unknown>;
  await setRole(a, 'player');
  await importCharacter(a, brenna);
  await setRole(a, 'dm');
  await a.getByRole('button', { name: '+ Party' }).click();

  const hostDlg = await openLiveTable(a, 'Remote WebRTC (No Server)');
  await hostDlg.getByRole('button', { name: 'Invite a player' }).click();
  const inviteBox = hostDlg.locator('textarea[aria-label^="Invite code for"]').last();
  await inviteBox.waitFor({ state: 'visible', timeout: 20_000 });
  for (let i = 0; i < 100 && (await inviteBox.inputValue()).length <= 20; i++) await a.waitForTimeout(150);
  const inviteCode = await inviteBox.inputValue();

  const child = Bun.spawn(
    [
      'bun', 'run', 'src/cli.ts', 'join', inviteCode,
      '--character', brennaPath,
      '--name', 'Brenna AI',
      '--fake-llm', '--no-stun',
      '--run', 'e2e-human-plus-ai',
    ],
    { cwd: cliDir, stdout: 'pipe', stderr: 'pipe' }
  );
  try {
    let replyCode = '';
    const dec = new TextDecoder();
    let buf = '';
    const reader = (child.stdout as ReadableStream<Uint8Array>).getReader();
    const deadline = Date.now() + 45_000;
    while (!replyCode && Date.now() < deadline) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const m = /DFA[12]:[A-Za-z0-9_\-+/=.]+/.exec(buf);
      if (m) replyCode = m[0];
    }
    reader.releaseLock();
    expect(replyCode.length).toBeGreaterThan(20);

    await hostDlg.getByLabel("Paste a player's reply").fill(replyCode);
    await hostDlg.getByRole('button', { name: 'Link player' }).click().catch(() => undefined);
    await waitForPeers(a, 2, 60_000);

    const dlg = await openLiveTable(a, 'Remote WebRTC (No Server)');
    const playersText = await dlg.locator('ul[aria-label="Players"]').innerText();
    expect(playersText).toContain('Test Paladin');
    expect(playersText).toContain('Brenna AI');
    await dlg.getByLabel('AI mode for Brenna AI').selectOption('auto');
    await closeDialogs(a);
    await closeDialogs(b);

    // Ensure combat is started and both Test Paladin (human) and Brenna AI take turns
    const startBtn = a.locator('.combat-drawer').getByRole('button', { name: 'Start combat' });
    if (await startBtn.isVisible().catch(() => false)) await startBtn.click();

    await advanceTurnTo(a, 'Test Paladin');
    const endTurn = b.getByRole('button', { name: 'End turn' }).first();
    await endTurn.waitFor({ state: 'visible', timeout: 10_000 });
    await endTurn.click();
    await seeText(a, 'Test Paladin ended their turn.', 10_000);

    await advanceTurnTo(a, 'Brenna Ashford');
    await seeText(a, /Brenna Ashford ended their turn\./, 25_000);
  } finally {
    child.kill();
    await closeDialogs(a);
    await closeDialogs(b);
  }
});

check('two contexts: host can toggle host-authoritative party stash mode', async () => {
  const dlg = await openLiveTable(a, 'Remote WebRTC (No Server)');
  const toggle = dlg.getByLabel('Host-authoritative party stash (players send requests)');
  await toggle.waitFor({ state: 'visible', timeout: 10_000 });
  const before = await toggle.isChecked();
  await toggle.click();
  expect(await toggle.isChecked()).toBe(!before);
  await toggle.click();
  expect(await toggle.isChecked()).toBe(before);
  await closeDialogs(a);
});

afterAll(async () => {
  await closeSession(sB).catch(() => undefined);
  await closeSession(sA).catch(() => undefined);
  await closeSession(s).catch(() => undefined);
});
