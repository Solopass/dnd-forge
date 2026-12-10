// Shared setup for the App render tests (App.render.test.tsx = snapshots, App.behavior.test.tsx = behaviour).
// Kept in two files because one process that renders the app 16 times in a row ran away on memory
// (13+ GB) in the last test; with eight renders per file it stays small.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { App } from '../../../App';
import { db } from '../../../storage/db';
import { useSlimCompendium } from '../../../state/__tests__/test-compendium';
import { expectedCompendiumSize, waitForFullCompendiumInDb } from '../../../state/__tests__/compendiumReady';
import { APP_VERSION } from '../../../version';

// Render snapshots of every layout/role combination App can reach.
// These guard the App.tsx split: moving code must not change the rendered DOM.

// Startup hydration + lazy chunks + settle() can take well over Vitest's default 5 s on a
// cold or busy machine; give each test room so a slow run fails as a mismatch, not a timeout.
// each test renders the whole app with the ~4,000-entry startup load; under a full parallel run that can pass 30 s
vi.setConfig({ testTimeout: 60_000 });
useSlimCompendium();

const FIXED_NOW = new Date('2026-01-15T12:00:00Z');

export function normalize(html: string): string {
  // console-log timestamps like "[5:44:25 PM]" depend on the machine's locale/zone
  const noTimes = html
    .replace(/\[\d{1,2}:\d{2}:\d{2}(?:\s?[AP]M)?\]/g, '[TIME]')
    // the topbar shows APP_VERSION, which `bun run version:bump` changes before every push;
    // without this every bump would fail all snapshots (and tempt a blind `vitest -u`)
    .replace(new RegExp(`>${APP_VERSION.replace('.', '\\.')}<`, 'g'), '>[VERSION]<')
    // the console's startup line also names the version
    .replace(new RegExp(`Sidereroll ${APP_VERSION.replace('.', '\\.')} ready`, 'g'), 'Sidereroll [VERSION] ready')
    // SVG coordinates from Math.sin/cos (SkillWheel) differ in the last digits between
    // Windows and the Linux CI runner (52.15051733833046 vs 52.150517338330474), so round them
    .replace(/(\d+\.\d{4})\d+/g, '$1');
  // React useId() values ("_r_1o_") come from a counter shared by every render in the
  // process, so renumber them by order of first appearance (keeps which elements share an id)
  const seen = new Map<string, string>();
  return noTimes.replace(/_r_[0-9a-z]+_/g, (id) => {
    if (!seen.has(id)) seen.set(id, `_id${seen.size}_`);
    return seen.get(id)!;
  });
}

// Lazy chunks load at their own pace (slower on a cold or busy machine), so wait until the
// DOM has stopped changing before snapshotting.
export async function settle(container: HTMLElement) {
  let last = '';
  let stable = 0;
  for (let i = 0; i < 150 && stable < 6; i++) {
    await new Promise((r) => setTimeout(r, 100));
    const now = container.innerHTML;
    stable = now === last ? stable + 1 : 0;
    last = now;
  }
  if (stable < 6) throw new Error('settle(): the DOM never stopped changing within 15 s');
}

type Setup = { role: 'dm' | 'player'; uiMode?: 'classic' | 'unified'; modular?: boolean; /** Leave the first-run flag unset so the welcome shows. */ firstRun?: boolean };

export async function renderApp(opts: Setup, ready: () => Promise<unknown>) {
  localStorage.setItem('dnd-forge-table-role', opts.role);
  if (opts.firstRun) localStorage.removeItem('sidereroll-first-run-done');
  else localStorage.setItem('sidereroll-first-run-done', '1');
  localStorage.setItem('dnd-forge-ui-mode', opts.uiMode ?? 'classic');
  localStorage.setItem('dnd-forge-modular-mode', opts.modular ? '1' : '0');
  await expectedCompendiumSize(); // cached; computed before App starts its own load
  const view = render(<App />);
  // wait for the FULL load (about 4,000 entries): a slower machine would otherwise snapshot mid-load
  await waitForFullCompendiumInDb(waitFor);
  await ready();
  await settle(view.container);
  await ready();
  return view;
}

beforeEach(async () => {
  // jsdom has no matchMedia: stub it as "nothing matches" (light scheme, motion allowed)
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  }));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(FIXED_NOW);
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  localStorage.setItem('sidereroll-free5e-autosynced', '1');
  localStorage.setItem('sidereroll-first-run-done', '1');
  await db.delete();
  await db.open();
});

afterEach(async () => {
  // unmount so nothing keeps saving, then wait for queued Dexie writes
  cleanup();
  await db.transaction('rw', db.tables, () => undefined);
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
