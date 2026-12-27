// `bun run e2e playtests [--scenario <id>] [--real]`: hands-free Auto-DM playtests.
// For each scenario: open `#autodm=<id>` in a fresh context, read the invites, start `table playtest` as a child process,
// carry its REPLY codes back into the page, wait for the Auto-DM to finish, save its report, run `table review`, summarize.
// Invite and reply codes only travel between the page and the child (a git-ignored temp file for the invites): never logged.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { freemem } from 'node:os';
import { join, resolve } from 'node:path';
import type { Page } from 'playwright-core';
import { AUTO_DM_SCENARIOS, findScenario } from '../../src/engine/auto-dm-scenarios';
import { closeSession, openApp, openSession, type Session } from './lib/app';
import { launchChrome, type ChromeHandle } from './lib/chrome';
import { LOCK, MIN_FREE_GB, PORT, TMP, log, startApp, takeLock, waitForVitest } from './run';

const E2E = import.meta.dir;
const ROOT = resolve(E2E, '../..');
const CLI_DIR = join(ROOT, 'tools/table-cli');
const SEED = 4242;
const DEFAULT_SEATS = 2;
const LINK_WAIT_MS = 75_000;
const SECRET = /DF[OA][12]:\S+/g;

interface DmReport {
  scenario: string;
  rounds: number;
  endReason: string;
  invariantFailures: unknown[];
  timeouts: number;
  errors: unknown[];
}

interface Row {
  scenario: string;
  ok: boolean;
  endReason: string;
  rounds: number | string;
  broken: number;
  timeouts: number;
  errors: number;
  dodge: number;
  anomalies: number;
  secs: number;
  note: string;
}

const redact = (s: string): string => s.replace(SECRET, '<code>');

/** Line-by-line reader over a child's stdout. */
async function pump(stream: ReadableStream<Uint8Array>, onLine: (l: string) => void): Promise<void> {
  const dec = new TextDecoder();
  let buf = '';
  for await (const chunk of stream) {
    buf += dec.decode(chunk, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      onLine(buf.slice(0, i).replace(/\r$/, ''));
      buf = buf.slice(i + 1);
    }
  }
  if (buf) onLine(buf);
}

const status = (page: Page) => page.locator('[data-autodm-status]').first().getAttribute('data-autodm-status').catch(() => null);

class LinkFailed extends Error {}

async function runOnce(opts: {
  id: string;
  real: boolean;
  runName: string;
  outDir: string;
  chrome: ChromeHandle;
  limitMs: number;
}): Promise<Row> {
  const { id, real, runName, outDir, limitMs } = opts;
  const seats = findScenario(id)?.seats ?? DEFAULT_SEATS;
  const t0 = Date.now();
  const s: Session = await openSession();
  const invitesFile = join(TMP, `playtest-${id}.invites`);
  let child: ReturnType<typeof Bun.spawn> | undefined;
  try {
    const page = await openApp(s, { hash: `#autodm=${id}` });
    for (let i = 0; i < seats; i++) await page.locator(`[data-autodm-invite="${i}"]`).waitFor({ state: 'visible', timeout: 150_000 });
    const codes: string[] = [];
    for (let i = 0; i < seats; i++) codes.push(await page.locator(`[data-autodm-invite="${i}"]`).inputValue());
    writeFileSync(invitesFile, codes.join('\n') + '\n');
    const args = [
      'run', 'src/cli.ts', 'playtest', '--scenario', id, '--seats', String(seats), '--invites-file', invitesFile,
      '--no-stun', '--base', `http://127.0.0.1:${PORT}/`, '--run', runName, '--seed', String(SEED),
      ...(real ? [] : ['--fake-llm']),
    ];
    child = Bun.spawn(['bun', ...args], { cwd: CLI_DIR, stdout: 'pipe', stderr: 'pipe' });
    const cliLog: string[] = [];
    const replies = new Map<number, string>();
    const onLine = (l: string) => {
      const m = /^REPLY (\d+): (DF\S+)$/.exec(l);
      if (m) replies.set(Number(m[1]), m[2] as string);
      else cliLog.push(redact(l));
    };
    void pump(child.stdout as ReadableStream<Uint8Array>, onLine);
    void pump(child.stderr as ReadableStream<Uint8Array>, onLine);
    const exited = child.exited;

    // hand each reply code to the page as soon as the child prints it
    const submitted = new Set<number>();
    const t1 = Date.now();
    while (submitted.size < seats) {
      for (const [i, code] of replies) {
        if (submitted.has(i)) continue;
        await page.locator(`[data-autodm-reply="${i}"]`).fill(code);
        await page.locator(`[data-autodm-reply-submit="${i}"]`).click();
        submitted.add(i);
      }
      if (submitted.size === seats) break;
      if (Date.now() - t1 > 60_000) throw new LinkFailed('the table CLI printed no reply codes within 60 s');
      await Bun.sleep(300);
    }

    // seats must link (the banner drops the invite row of a linked seat; the status leaves waiting_seats)
    const t2 = Date.now();
    for (;;) {
      const st = await status(page);
      if (st && st !== 'waiting_seats' && st !== 'starting') break;
      const err = await page.locator('[data-autodm-seat-error]').first().textContent({ timeout: 1000 }).catch(() => null);
      if (Date.now() - t2 > LINK_WAIT_MS || err) throw new LinkFailed(`seats did not link${err ? `: ${redact(err)}` : ' in time'}`);
      await Bun.sleep(500);
    }

    // wait for the Auto-DM to finish
    let st = await status(page);
    while (st !== 'finished' && st !== 'stopped') {
      if (Date.now() - t0 > limitMs) throw new Error(`still ${st} after ${Math.round(limitMs / 60000)} min: stopping`);
      await Bun.sleep(1000);
      st = await status(page);
    }
    const reportText = await page.locator('[data-autodm-report]').first().textContent({ timeout: 15_000 });
    const dmFile = join(outDir, `${id}.auto-dm.json`);
    writeFileSync(dmFile, reportText ?? '{}');
    // the CLI ends itself ~1.5 s after the end marker; give it a moment, then review with the DM report merged in
    await Promise.race([exited, Bun.sleep(30_000)]);
    const runDir = join(CLI_DIR, 'runs', runName);
    const rev = Bun.spawnSync(['bun', 'run', 'src/cli.ts', 'review', runDir, '--dm', dmFile], { cwd: CLI_DIR, stdout: 'pipe', stderr: 'pipe' });
    const reviewText = rev.stdout.toString();
    writeFileSync(join(outDir, `${id}.review.md`), reviewText);
    writeFileSync(join(outDir, `${id}.cli.log`), cliLog.join('\n'));
    const dm = JSON.parse(reportText ?? '{}') as DmReport;
    const sum = (re: RegExp) => [...reviewText.matchAll(re)].reduce((a, m) => a + Number(m[1]), 0);
    const dodge = [...reviewText.matchAll(/fallbacks to Dodge by code: (.*)$/gm)].reduce((a, m) => a + [...(m[1] ?? '').matchAll(/x(\d+)/g)].reduce((b, x) => b + Number(x[1]), 0), 0);
    const seatErrors = sum(/- anomalies: \d+, errors: (\d+)/g);
    const anomalies = sum(/- anomalies: (\d+), errors: \d+/g);
    const row: Row = {
      scenario: id,
      ok: true,
      endReason: dm.endReason ?? '?',
      rounds: dm.rounds ?? '?',
      broken: dm.invariantFailures?.length ?? 0,
      timeouts: dm.timeouts ?? 0,
      errors: (dm.errors?.length ?? 0) + seatErrors,
      dodge,
      anomalies,
      secs: Math.round((Date.now() - t0) / 1000),
      note: st === 'stopped' ? 'Auto-DM stopped' : '',
    };
    if (row.broken || row.timeouts || row.errors || st === 'stopped' || s.problems.length) {
      row.ok = false;
      if (s.problems.length) row.note = `page problems: ${s.problems[0]}`;
    }
    // a missing report or seat trace must never look like a clean run
    const missing: string[] = [];
    if (dm.scenario !== id || !dm.endReason || !Array.isArray(dm.invariantFailures) || !Array.isArray(dm.errors)) missing.push('the Auto-DM report is missing or incomplete');
    if (dm.endReason === 'no_combatants') missing.push('nobody was in the fight');
    const seatSections = [...reviewText.matchAll(/- anomalies: \d+, errors: \d+/g)].length;
    if (rev.exitCode !== 0 || seatSections < seats) missing.push(`the review covers ${seatSections} of ${seats} seats`);
    if (missing.length) {
      row.ok = false;
      row.note = [row.note, ...missing].filter(Boolean).join('; ');
    }
    return row;
  } finally {
    child?.kill();
    rmSync(invitesFile, { force: true });
    await closeSession(s);
  }
}

export async function playtestsMain(args: string[]): Promise<number> {
  const real = args.includes('--real');
  const si = args.indexOf('--scenario');
  const only = si >= 0 ? args[si + 1] : undefined;
  const all = AUTO_DM_SCENARIOS.map((x) => x.id);
  if (only && !all.includes(only)) throw new Error(`unknown scenario "${only}" (have: ${all.join(', ')})`);
  const ids = only ? [only] : all;
  if (freemem() < MIN_FREE_GB * 1024 ** 3) throw new Error(`only ${(freemem() / 1024 ** 3).toFixed(1)} GB RAM free; need ${MIN_FREE_GB} GB`);
  if (real) {
    const ok = await fetch('http://127.0.0.1:11440/v1/models').then((r) => r.ok, () => false);
    if (!ok) throw new Error('--real needs the local model router on 127.0.0.1:11440 (not answering)');
  }
  takeLock();
  let chrome: ChromeHandle | undefined;
  let server: { stop(): void } | undefined;
  const cleanup = () => {
    chrome?.stop();
    server?.stop();
    rmSync(LOCK, { force: true });
  };
  process.on('SIGINT', () => { cleanup(); process.exit(130); });
  process.on('SIGTERM', () => { cleanup(); process.exit(143); });
  try {
    await waitForVitest();
    server = await startApp();
    // WebRTC with no DNS: Chrome must offer real host addresses (not mDNS names the CLI cannot resolve); keep headless timers running
    chrome = await launchChrome(join(TMP, 'profile'), [
      '--disable-features=WebRtcHideLocalIpsWithMdns',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ]);
    process.env.E2E_CDP_URL = chrome.cdpUrl;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const outDir = join(E2E, 'runs', `${stamp}-playtests`);
    mkdirSync(outDir, { recursive: true });
    const limitMs = (real ? 20 : 10) * 60_000;
    const rows: Row[] = [];
    for (const id of ids) {
      log(`playtest ${id} (${real ? 'real model' : 'fake model'})...`);
      let row: Row | undefined;
      for (let attempt = 1; attempt <= 2 && !row; attempt++) {
        const runName = `e2e-${stamp}-${id}${attempt > 1 ? '-retry' : ''}`;
        try {
          row = await runOnce({ id, real, runName, outDir, chrome, limitMs });
          if (attempt > 1) row.note = `${row.note} (second try: a link was stale)`.trim();
        } catch (e) {
          const msg = redact(e instanceof Error ? e.message : String(e));
          if (e instanceof LinkFailed && attempt === 1) {
            log(`  link failed (${msg}); fresh invites and one more try`);
            continue;
          }
          row = { scenario: id, ok: false, endReason: 'did not finish', rounds: '-', broken: 0, timeouts: 0, errors: 1, dodge: 0, anomalies: 0, secs: 0, note: msg.slice(0, 200) };
        }
      }
      if (!row) continue;
      log(`  ${row.ok ? 'ok' : 'FAIL'}: ${row.endReason}, ${row.rounds} rounds, ${row.secs} s`);
      rows.push(row);
    }
    const lines = [
      `# playtests ${stamp} (${real ? 'real model' : 'fake model'}, seed ${SEED})`, '',
      '| scenario | result | end reason | rounds | broken rules | timeouts | errors | dodge fallbacks | anomalies | secs | note |',
      '|---|---|---|---|---|---|---|---|---|---|---|',
      ...rows.map((r) => `| ${r.scenario} | ${r.ok ? 'PASS' : 'FAIL'} | ${r.endReason} | ${r.rounds} | ${r.broken} | ${r.timeouts} | ${r.errors} | ${r.dodge} | ${r.anomalies} | ${r.secs} | ${r.note} |`),
    ];
    const pass = rows.length === ids.length && rows.every((r) => r.ok);
    lines.push('', pass ? 'RESULT: PASS' : 'RESULT: FAIL', '', `Per-scenario Auto-DM reports and reviews: ${outDir}`);
    const report = lines.join('\n');
    writeFileSync(join(outDir, 'report.md'), report);
    console.log('\n' + report);
    return pass ? 0 : 1;
  } finally {
    cleanup();
    if (existsSync(TMP)) for (const id of ids) rmSync(join(TMP, `playtest-${id}.invites`), { force: true });
  }
}
