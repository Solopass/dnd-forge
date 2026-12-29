// `bun run e2e [spec...]`: lock, RAM check, build, static server, Chrome, specs (one after another), report.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { freemem } from 'node:os';
import { join, resolve } from 'node:path';
import { launchChrome, type ChromeHandle } from './lib/chrome';

const E2E = import.meta.dir;
const ROOT = resolve(E2E, '../..');
export const TMP = join(E2E, '.tmp');
const DIST = join(TMP, 'dist');
export const LOCK = join(TMP, 'e2e.lock');
export const PORT = 5297;
export const MIN_FREE_GB = 6;
// ONE SWITCH: 'prod' = the built app (what ships, the default); 'dev' = vite dev server (E2E_APP=dev).
const APP_MODE: 'prod' | 'dev' = process.env.E2E_APP === 'dev' ? 'dev' : 'prod';

interface Result { spec: string; name: string; status: 'pass' | 'fail'; ms: number; error?: string; screenshots?: string[] }
interface KnownBug { id: string; check: string; note: string }

export function log(msg: string) { console.log(`[e2e] ${msg}`); }

function pidAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

export function takeLock(): void {
  mkdirSync(TMP, { recursive: true });
  if (existsSync(LOCK)) {
    const pid = Number(readFileSync(LOCK, 'utf8').trim());
    if (pid && pidAlive(pid)) throw new Error(`another e2e run is going (pid ${pid}). One at a time.`);
  }
  writeFileSync(LOCK, String(process.pid));
}

/** Waits (up to 15 min) while a Vitest run is going: two heavy runs at once maxed out RAM before. */
export async function waitForVitest(): Promise<void> {
  const q = () => {
    const r = Bun.spawnSync(['powershell', '-NoProfile', '-Command',
      "(Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(node|bun)\\.exe$' -and $_.CommandLine -match '(^|[\\\\/\\s])vitest(\\.mjs|\\.js|\\.ts)?(\\s|$)' } | Measure-Object).Count"]);
    if (r.exitCode !== 0) return 'unavailable';
    return r.stdout.toString().trim();
  };
  for (let i = 0; i < 90; i++) {
    const count = q();
    if (count === '0' || count === 'unavailable') return;
    if (i === 0) log('a Vitest run is going; waiting for it to finish');
    await Bun.sleep(10_000);
  }
  throw new Error('Vitest still running after 15 min');
}

function newestMtime(path: string): number {
  if (!existsSync(path)) return 0;
  const st = statSync(path);
  if (!st.isDirectory()) return st.mtimeMs;
  let m = st.mtimeMs;
  for (const f of readdirSync(path)) m = Math.max(m, newestMtime(join(path, f)));
  return m;
}

function buildIfStale(): void {
  const inputs = ['src', 'public', 'index.html', 'package.json', 'vite.config.ts', 'tsconfig.json'];
  const stamp = Math.max(...inputs.map((p) => newestMtime(join(ROOT, p))));
  const stampFile = join(TMP, 'dist.stamp');
  if (existsSync(join(DIST, 'index.html')) && existsSync(stampFile) && Number(readFileSync(stampFile, 'utf8')) === stamp) {
    log('build is up to date, skipping');
    return;
  }
  log('building the app (vite build)...');
  const p = Bun.spawnSync(['bun', 'run', 'vite', 'build', '--outDir', DIST, '--emptyOutDir'], { cwd: ROOT, stdout: 'pipe', stderr: 'pipe' });
  if (p.exitCode !== 0) throw new Error(`vite build failed:\n${p.stdout.toString().slice(-1500)}\n${p.stderr.toString().slice(-1500)}`);
  writeFileSync(stampFile, String(stamp));
}

function serveDist(): { stop(): void } {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: PORT,
    async fetch(req) {
      const path = decodeURIComponent(new URL(req.url).pathname);
      const file = Bun.file(join(DIST, path === '/' ? 'index.html' : path));
      if (path.includes('..')) return new Response('no', { status: 400 });
      return (await file.exists()) ? new Response(file) : new Response(Bun.file(join(DIST, 'index.html')));
    },
  });
  return { stop: () => server.stop(true) };
}

async function startDevServer(): Promise<{ stop(): void }> {
  log('starting vite dev server...');
  const proc = Bun.spawn(['bun', 'run', 'vite', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdout: 'ignore', stderr: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) break; } catch { /* not up */ }
    await Bun.sleep(300);
  }
  return { stop: () => { Bun.spawnSync(['taskkill', '/PID', String(proc.pid), '/T', '/F'], { stdout: 'ignore', stderr: 'ignore' }); } };
}

export async function startApp(): Promise<{ stop(): void }> {
  log(`app mode: ${APP_MODE}`);
  if (APP_MODE === 'dev') return startDevServer();
  buildIfStale();
  return serveDist();
}

export const WEBRTC_CHROME_ARGS = [
  '--disable-features=WebRtcHideLocalIpsWithMdns',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
];

// Named groups: `bun run e2e characters` runs these specs one after another.
const GROUPS: Record<string, string[]> = {
  characters: ['new-character', 'level-up', 'feats', 'breakdowns'],
  live: ['live-table'],
};

function listSpecs(rawArgs: string[]): string[] {
  const all = readdirSync(join(E2E, 'specs')).filter((f) => f.endsWith('.spec.ts')).sort();
  if (!rawArgs.length) return all;
  const args = rawArgs.flatMap((a) => GROUPS[a] ?? [a]);
  const picked = args.map((a) => all.find((f) => f === a || f === `${a}.spec.ts`));
  const bad = args.filter((_, i) => !picked[i]);
  if (bad.length) throw new Error(`no such spec: ${bad.join(', ')} (have: ${all.map((f) => f.replace('.spec.ts', '')).join(', ')})`);
  return picked as string[];
}

function loadKnownBugs(): KnownBug[] {
  try { return JSON.parse(readFileSync(join(E2E, 'known-bugs.json'), 'utf8')) as KnownBug[]; } catch { return []; }
}

/** Samples the memory of this run only (the runner, its spec processes, our Chrome and their children) every 3 s; `peakMb()` is the highest total. */
export function startMemorySampler(rootPids: number[]): { peakMb(): number; stop(): void } {
  let peak = 0;
  const ps = `$all = Get-CimInstance Win32_Process; $ids = @(${rootPids.join(',')}); do { $n = $ids.Count; $ids = @($ids + ($all | Where-Object { $ids -contains $_.ParentProcessId } | ForEach-Object { $_.ProcessId }) | Sort-Object -Unique) } while ($ids.Count -gt $n); ($all | Where-Object { $ids -contains $_.ProcessId } | Measure-Object WorkingSetSize -Sum).Sum`;
  const sample = () => {
    const out = Bun.spawnSync(['powershell', '-NoProfile', '-Command', ps], { stdout: 'pipe', stderr: 'ignore' }).stdout.toString().trim();
    const mb = Number(out) / 1024 ** 2;
    if (Number.isFinite(mb) && mb > peak) peak = mb;
  };
  sample();
  const timer = setInterval(sample, 3000);
  return { peakMb: () => Math.round(peak), stop: () => clearInterval(timer) };
}

async function main(): Promise<number> {
  const rawArgs = process.argv.slice(2);
  const watch = rawArgs.includes('--watch') || process.env.E2E_WATCH === '1';
  if (watch) process.env.E2E_WATCH = '1';
  const args = rawArgs.filter((a) => !a.startsWith('--'));
  const specs = listSpecs(args);
  if (freemem() < MIN_FREE_GB * 1024 ** 3) throw new Error(`only ${(freemem() / 1024 ** 3).toFixed(1)} GB RAM free; need ${MIN_FREE_GB} GB`);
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
    // Live Table over WebRTC needs host candidates without mDNS names (DNS is blocked) and timers that run in background tabs
    const webrtc = specs.includes('live-table.spec.ts');
    if (watch) log('watch mode enabled: opening visible Chrome window');
    chrome = await launchChrome(join(TMP, 'profile'), webrtc ? WEBRTC_CHROME_ARGS : []);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const runDir = join(E2E, 'runs', stamp);
    mkdirSync(runDir, { recursive: true });
    const t0 = Date.now();
    const mem = startMemorySampler([process.pid, chrome.pid]);
    const crashed: string[] = [];
    for (const spec of specs) {
      const name = spec.replace('.spec.ts', '');
      log(`running ${name}...`);
      const p = Bun.spawn(['bun', 'test', '--timeout', '240000', `./specs/${spec}`], {
        cwd: E2E,
        stdout: 'inherit',
        stderr: 'inherit',
        env: {
          ...process.env,
          ...(watch ? { E2E_WATCH: '1' } : {}),
          E2E_CDP_URL: chrome.cdpUrl,
          E2E_BASE_URL: `http://127.0.0.1:${PORT}/`,
          E2E_RUN_DIR: runDir,
          E2E_SPEC: name,
        },
      });
      const code = await p.exited;
      if (code !== 0) crashed.push(name);
    }
    mem.stop();
    // report
    const results: Result[] = [];
    const rdir = join(runDir, 'results');
    if (existsSync(rdir)) for (const f of readdirSync(rdir)) {
      for (const line of readFileSync(join(rdir, f), 'utf8').split('\n').filter(Boolean)) results.push(JSON.parse(line) as Result);
    }
    const known = loadKnownBugs();
    const isKnown = (r: Result) => known.find((k) => r.name.includes(k.check));
    const fails = results.filter((r) => r.status === 'fail' && !isKnown(r));
    const knownFails = results.filter((r) => r.status === 'fail' && isKnown(r));
    const nowPassing = known.filter((k) => results.some((r) => r.status === 'pass' && r.name.includes(k.check)));
    const noResults = specs.filter((s) => !results.some((r) => r.spec === s.replace('.spec.ts', '')));
    const lines = [
      `# e2e report ${stamp}`, '',
      `App: ${APP_MODE}${APP_MODE === 'dev' ? ' (PROVISIONAL: not the production build)' : ''}  |  Specs: ${specs.join(', ')}  |  ${results.length} checks, ${results.filter((r) => r.status === 'pass').length} passed, ${fails.length} failed, ${knownFails.length} known  |  ${((Date.now() - t0) / 1000).toFixed(0)} s  |  peak RAM (this run: runner, specs, Chrome) ${mem.peakMb()} MB`, '',
    ];
    for (const r of results) {
      const k = isKnown(r);
      lines.push(`- ${r.status === 'pass' ? 'PASS' : k ? 'KNOWN' : 'FAIL'}  [${r.spec}] ${r.name} (${(r.ms / 1000).toFixed(1)} s)${k ? `  -> known bug ${k.id}: ${k.note}` : ''}`);
      if (r.status === 'fail') {
        lines.push(`    ${(r.error ?? '').split('\n').join('\n    ')}`);
        for (const s of r.screenshots ?? []) lines.push(`    screenshot: ${s}`);
      }
    }
    for (const k of nowPassing) lines.push(`- NOW PASSING: known bug ${k.id} ("${k.check}") no longer fails: remove it from known-bugs.json`);
    for (const s of noResults) lines.push(`- FAIL  [${s}] produced no results (crashed before any check finished)`);
    const ok = fails.length === 0 && noResults.length === 0 && crashed.every((c) => results.some((r) => r.spec === c && r.status === 'fail'));
    lines.push('', ok ? 'RESULT: PASS' : 'RESULT: FAIL');
    const report = lines.join('\n');
    writeFileSync(join(runDir, 'report.md'), report);
    console.log('\n' + report + `\n\nReport: ${join(runDir, 'report.md')}`);
    return ok ? 0 : 1;
  } finally {
    cleanup();
  }
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  // `bun run e2e playtests ...` is its own runner (hands-free Auto-DM playtests); it shares the lock, build and server above.
  const entry = argv[0] === 'playtests' ? import('./playtests').then((m) => m.playtestsMain(argv.slice(1))) : main();
  entry.then((c) => process.exit(c), (e) => { console.error(`[e2e] ${e instanceof Error ? e.message : e}`); process.exit(2); });
}
