// Starts the installed Chrome ourselves (Playwright's own launch hangs under Bun on Windows) and connects over CDP.
import { chromium, type Browser } from 'playwright-core';
import { existsSync, rmSync, mkdirSync } from 'node:fs';

const CHROME_PATHS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
];

export interface ChromeHandle {
  cdpUrl: string;
  pid: number;
  /** Kills this Chrome and its child processes (only the one we started). */
  stop(): void;
}

export function findChrome(): string {
  const found = process.env.E2E_CHROME ?? CHROME_PATHS.find((p) => existsSync(p));
  if (!found) throw new Error('Chrome not found. Set E2E_CHROME to chrome.exe.');
  return found;
}

async function freePort(): Promise<number> {
  const l = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data() {} } });
  const port = l.port;
  l.stop(true);
  return port;
}

/** Launches Chrome (headless by default, visible window with E2E_WATCH=1), debug port on 127.0.0.1 only, blank profile, no network except 127.0.0.1. */
export async function launchChrome(profileDir: string, extraArgs: string[] = []): Promise<ChromeHandle> {
  rmSync(profileDir, { recursive: true, force: true });
  mkdirSync(profileDir, { recursive: true });
  const port = await freePort();
  const watch = process.env.E2E_WATCH === '1';
  const proc = Bun.spawn(
    [
      findChrome(),
      ...(watch ? ['--window-size=1440,900'] : ['--headless=new']),
      `--remote-debugging-port=${port}`,
      '--remote-debugging-address=127.0.0.1',
      `--user-data-dir=${profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--disable-extensions',
      '--mute-audio',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      ...extraArgs,
      'about:blank',
    ],
    { stdout: 'ignore', stderr: 'ignore' }
  );
  const cdpUrl = `http://127.0.0.1:${port}`;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    try {
      Bun.spawnSync(['taskkill', '/PID', String(proc.pid), '/T', '/F'], { stdout: 'ignore', stderr: 'ignore' });
    } catch {
      proc.kill();
    }
  };
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${cdpUrl}/json/version`)).ok) return { cdpUrl, pid: proc.pid, stop };
    } catch {
      /* not up yet */
    }
    await Bun.sleep(150);
  }
  stop();
  throw new Error('Chrome did not open its debug port within 15 s');
}

export function connect(cdpUrl: string): Promise<Browser> {
  return chromium.connectOverCDP(cdpUrl);
}
