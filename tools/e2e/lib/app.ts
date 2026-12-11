// Opening the app, switching role/layout, watching for problems, and the `check` wrapper specs use.
import { test } from 'bun:test';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { connect } from './chrome';
import { blockExternalNetwork, type NetworkLog } from './network';
import { ALLOWED_CONSOLE_ERRORS } from './allowed-errors';

export const BASE_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5297/';
export type Role = 'dm' | 'player';
export type Layout = 'classic' | 'unified' | 'modular';
export const LAYOUT_NAMES: Record<Layout, string> = {
  classic: 'Beyond Classic',
  unified: 'Unified Command',
  modular: 'Modular Grid',
};

export interface Session {
  browser: Browser;
  ctx: BrowserContext;
  net: NetworkLog;
  /** Console errors and uncaught exceptions from any tab (allowed ones removed). */
  problems: string[];
  pages: Page[];
}

/** Makes `s` the session `check` watches (after a spec opened a second one). */
export function useSession(s: Session): void {
  current = s;
}

/** Makes `secondary` report its console errors and blocked requests into `primary`'s lists, so `check` (which watches the primary) fails on either. */
export function linkSessions(primary: Session, secondary: Session): void {
  secondary.problems = primary.problems;
  secondary.net.blocked = primary.net.blocked;
}

let tabCounter = 0;
let current: Session | undefined;

/** One fresh browser context (fresh IndexedDB + localStorage) for a spec file; service workers blocked. */
export async function openSession(): Promise<Session> {
  const cdp = process.env.E2E_CDP_URL;
  if (!cdp) throw new Error('E2E_CDP_URL is not set: run specs through `bun run e2e <name>`.');
  const browser = await connect(cdp);
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 } });
  const net = await blockExternalNetwork(ctx);
  current = { browser, ctx, net, problems: [], pages: [] };
  return current;
}

export async function closeSession(s: Session): Promise<void> {
  await s.ctx.close().catch(() => undefined);
  await s.browser.close().catch(() => undefined); // disconnects only; the runner kills Chrome
}

export interface TabOptions {
  role?: Role;
  layout?: Layout;
  width?: number;
  height?: number;
  /** Leave the first-run flag unset so the welcome dialog shows. */
  firstRun?: boolean;
  /** Added to the URL, e.g. `#autodm=skirmish`. */
  hash?: string;
}

/** Opens the app in a new tab. Storage keys are only set when missing, so a reload keeps whatever the app saved. */
export async function openApp(s: Session, opts: TabOptions = {}): Promise<Page> {
  const page = await s.ctx.newPage();
  s.pages.push(page);
  await page.setViewportSize({ width: opts.width ?? 1280, height: opts.height ?? 900 });
  const tab = ++tabCounter;
  await page.addInitScript(
    (a) => {
      try {
        const set = (k: string, v: string) => {
          if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
        };
        set('sidereroll-free5e-autosynced', '1');
        if (!a.firstRun) set('sidereroll-first-run-done', '1');
        set('dnd-forge-table-role', a.role);
        set('dnd-forge-ui-mode', a.layout === 'unified' ? 'unified' : 'classic');
        set('dnd-forge-modular-mode', a.layout === 'modular' ? '1' : '0');
        // seeded Math.random, a different stream per tab and per load so generated ids cannot collide
        const n = Number(sessionStorage.getItem('e2e-loads') ?? '0') + 1;
        sessionStorage.setItem('e2e-loads', String(n));
        let x = (a.tab * 7919 + n * 104729) >>> 0;
        Math.random = () => {
          x = (x + 0x6d2b79f5) >>> 0;
          let t = x;
          t = Math.imul(t ^ (t >>> 15), t | 1);
          t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
      } catch {
        /* storage blocked: the app copes */
      }
    },
    { role: opts.role ?? 'dm', layout: opts.layout ?? 'classic', firstRun: !!opts.firstRun, tab }
  );
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    if (ALLOWED_CONSOLE_ERRORS.some((e) => e.pattern.test(text))) return;
    s.problems.push(`console error: ${text.slice(0, 300)}`);
  });
  page.on('pageerror', (e) => s.problems.push(`uncaught error: ${String(e.message).slice(0, 300)}`));
  await page.goto(BASE_URL + (opts.hash ?? ''));
  return page;
}

/** Waits until the ~4,000-entry compendium load into IndexedDB has finished (count stops growing). */
export async function waitForStartup(page: Page, timeoutMs = 90_000): Promise<number> {
  const count = () =>
    page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const req = indexedDB.open('dnd-forge-local-db');
          req.onerror = () => resolve(-1);
          req.onsuccess = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains('compendium')) {
              db.close();
              return resolve(0);
            }
            const c = db.transaction('compendium').objectStore('compendium').count();
            c.onsuccess = () => {
              db.close();
              resolve(c.result);
            };
            c.onerror = () => {
              db.close();
              resolve(-1);
            };
          };
        })
    );
  const t0 = Date.now();
  let last = -2;
  let stable = 0;
  while (Date.now() - t0 < timeoutMs) {
    const n = await count();
    stable = n === last && n > 1000 ? stable + 1 : 0;
    if (stable >= 3) return n;
    last = n;
    await page.waitForTimeout(500);
  }
  throw new Error(`startup load did not settle within ${timeoutMs / 1000} s (last count ${last})`);
}

/** Switches the player layout through the visible control (buttons on wide screens, a select on narrow ones). */
export async function setLayout(page: Page, layout: Layout): Promise<void> {
  const select = page.getByLabel('Interface layout', { exact: true });
  if (await select.isVisible().catch(() => false)) {
    await select.selectOption(layout);
  } else {
    await page.getByRole('button', { name: LAYOUT_NAMES[layout], exact: true }).click();
  }
}

export async function setRole(page: Page, role: Role): Promise<void> {
  await page
    .getByRole('group', { name: 'Table role' })
    .getByRole('button', { name: role === 'dm' ? 'DM' : 'Player', exact: true })
    .click();
}

/** Page is not wider than the window (no sideways scroll). */
export async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

// ---- check wrapper: results file + screenshot on failure ------------------------------------------------

const runDir = process.env.E2E_RUN_DIR;
const specName = process.env.E2E_SPEC ?? 'spec';

function record(entry: Record<string, unknown>): void {
  if (!runDir) return;
  mkdirSync(join(runDir, 'results'), { recursive: true });
  appendFileSync(join(runDir, 'results', `${specName}.jsonl`), JSON.stringify({ spec: specName, ...entry }) + '\n');
}

/**
 * A named check. Fails when the body throws, or when a console error / uncaught error / blocked request
 * appeared while it ran. On failure it saves a screenshot of every open tab and records the reason.
 */
export function check(name: string, fn: () => Promise<void>, timeoutMs = 180_000): void {
  test(
    name,
    async () => {
      const s = current;
      const p0 = s?.problems.length ?? 0;
      const b0 = s?.net.blocked.length ?? 0;
      const t0 = Date.now();
      try {
        await fn();
        const extra = [
          ...(s?.problems.slice(p0) ?? []),
          ...(s?.net.blocked.slice(b0) ?? []).map((u) => `request left the page (blocked): ${u}`),
        ];
        if (extra.length) throw new Error(`unexpected problems:\n  ${extra.join('\n  ')}`);
        record({ name, status: 'pass', ms: Date.now() - t0 });
      } catch (e) {
        const shots: string[] = [];
        if (runDir && s) {
          const slug = name.replace(/[^a-z0-9]+/gi, '-').slice(0, 60);
          for (const [i, pg] of s.pages.entries()) {
            if (pg.isClosed()) continue;
            const file = join(runDir, `${specName}--${slug}--tab${i}.png`);
            try {
              await pg.screenshot({ path: file, timeout: 5000 });
              shots.push(file);
            } catch {
              /* page gone */
            }
          }
        }
        record({ name, status: 'fail', ms: Date.now() - t0, error: String((e as Error).message ?? e), screenshots: shots });
        throw e;
      }
    },
    timeoutMs
  );
}
