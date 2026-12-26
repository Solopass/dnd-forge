// Live Table helpers: same-computer rooms, the scripted WebRTC link, and "does this text appear anywhere on a player's page".
// Invite and reply codes only travel from one page to the other inside this process: they are never logged or put in an error message.
import type { Locator, Page } from 'playwright-core';

export async function openLiveTable(page: Page, tab: 'Same computer (testing)' | 'Remote WebRTC (No Server)'): Promise<Locator> {
  const dlg = page.locator('dialog[open]');
  const hasTab = (await dlg.count()) > 0 && (await dlg.first().getByRole('button', { name: tab, exact: true }).count()) > 0;
  if (!hasTab) {
    if (await dlg.count()) await closeDialogs(page);
    await page.getByRole('button', { name: /^Live Table/ }).click();
  }
  await dlg.first().waitFor({ state: 'visible', timeout: 10_000 });
  await dlg.first().getByRole('button', { name: tab, exact: true }).click();
  return dlg.first();
}

export async function closeDialogs(page: Page): Promise<void> {
  for (let i = 0; i < 4 && (await page.locator('dialog[open]').count()); i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
  }
}

/** Same-computer room: the host or a player enters the code and clicks the matching button. */
export async function sameComputerRoom(page: Page, code: string, as: 'host' | 'player'): Promise<void> {
  const dlg = await openLiveTable(page, 'Same computer (testing)');
  await dlg.getByLabel('Live room code').fill(code);
  await dlg.getByRole('button', { name: as === 'host' ? 'Host Room (DM)' : 'Join Room (Player)' }).click();
  await dlg.getByText(as === 'host' ? /Status:\s*HOST/ : /Status:\s*PLAYER/).waitFor({ timeout: 10_000 });
  await closeDialogs(page);
}

/** "Connected peers: N" in the Live Table dialog (the host's view). */
export async function peerCount(page: Page): Promise<number> {
  const dlg = await openLiveTable(page, 'Same computer (testing)');
  const text = await dlg.innerText();
  await closeDialogs(page);
  return Number(/Connected peers:\s*(\d+)/.exec(text)?.[1] ?? NaN);
}

/**
 * The scripted WebRTC handshake: the DM creates an invite (or a rejoin invite for a lost seat), the player pastes it and joins, the DM pastes
 * the reply. Invites only link within about a minute, so it all happens back to back. `rejoinSeat` = the lost player's name on the DM's list.
 */
export async function linkOverWebRtc(host: Page, player: Page, rejoinSeat?: string): Promise<void> {
  const hostDlg = await openLiveTable(host, rejoinSeat ? 'Same computer (testing)' : 'Remote WebRTC (No Server)');
  if (rejoinSeat) await hostDlg.locator('ul[aria-label="Players"] li').filter({ hasText: rejoinSeat }).getByRole('button', { name: 'Rejoin invite' }).click();
  else await hostDlg.getByRole('button', { name: 'Invite a player' }).click();
  const invite = hostDlg.locator('textarea[aria-label^="Invite code for"]').last();
  await invite.waitFor({ state: 'visible', timeout: 20_000 });
  await page_waitForValue(invite);
  const inviteCode = await invite.inputValue();

  const playerDlg = await openLiveTable(player, 'Remote WebRTC (No Server)');
  await playerDlg.getByLabel("Paste the DM's invite").fill(inviteCode);
  await playerDlg.getByRole('button', { name: 'Join', exact: true }).click();
  const reply = playerDlg.getByLabel('Your reply code');
  await reply.waitFor({ state: 'visible', timeout: 30_000 });
  await page_waitForValue(reply);
  const replyCode = await reply.inputValue();

  await hostDlg.getByLabel("Paste a player's reply").fill(replyCode);
  await hostDlg.getByRole('button', { name: 'Link player' }).click().catch(() => undefined); // it also links by itself on paste
}

async function page_waitForValue(box: Locator): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if ((await box.inputValue()).length > 20) return;
    await box.page().waitForTimeout(150);
  }
  throw new Error('the code box stayed empty');
}

/** Waits until the host's dialog says `n` players are connected. */
export async function waitForPeers(host: Page, n: number, ms = 60_000): Promise<void> {
  const t0 = Date.now();
  let last = NaN;
  while (Date.now() - t0 < ms) {
    const dlg = await openLiveTable(host, 'Remote WebRTC (No Server)');
    last = Number(/Connected peers:\s*(\d+)/.exec(await dlg.innerText())?.[1] ?? NaN);
    if (last === n) return;
    await host.waitForTimeout(700);
  }
  throw new Error(`expected ${n} connected players on the host, last count ${last}`);
}

/** Console messages of a page (all types), for "this never reached the player" checks. */
export function collectConsole(page: Page): string[] {
  const out: string[] = [];
  page.on('console', (m) => out.push(m.text()));
  return out;
}

/**
 * Does `needle` appear anywhere this page keeps: visible text, the page's own IndexedDB (encounters, campaigns, game log, replay frames) or localStorage?
 * Returns the places it was found. Separate browser contexts have separate storage, so a hit here means the DM sent it.
 */
export async function whereFound(page: Page, needle: string): Promise<string[]> {
  const found: string[] = [];
  if ((await page.locator('body').innerText()).includes(needle)) found.push('page text');
  const stores = await page.evaluate(
    (n) =>
      new Promise<string[]>((resolve) => {
        const hits: string[] = [];
        const req = indexedDB.open('dnd-forge-local-db');
        req.onerror = () => resolve(['idb open failed']);
        req.onsuccess = () => {
          const db = req.result;
          const names = ['encounters', 'campaigns', 'gameLog', 'replayFrames', 'scenes'].filter((s) => db.objectStoreNames.contains(s));
          let left = names.length;
          if (!left) return resolve(hits);
          for (const name of names) {
            const all = db.transaction(name).objectStore(name).getAll();
            all.onsuccess = () => {
              if (JSON.stringify(all.result).includes(n)) hits.push(`indexedDB ${name}`);
              if (--left === 0) {
                db.close();
                resolve(hits);
              }
            };
            all.onerror = () => {
              if (--left === 0) resolve(hits);
            };
          }
        };
      }),
    needle
  );
  found.push(...stores);
  if (await page.evaluate((n) => JSON.stringify({ ...localStorage }).includes(n), needle)) found.push('localStorage');
  return found;
}
