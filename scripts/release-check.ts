// Pre-release gate: `bun run release:check`. Does NOT push or merge; it verifies and prints the next commands.
import { spawnSync } from 'node:child_process';

const run = (cmd: string, args: string[]): { ok: boolean; out: string } => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', shell: process.platform === 'win32' });
  return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() };
};

const fail = (msg: string): never => {
  console.error(`[FAIL] ${msg}`);
  process.exit(1);
};

const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD']).out;
if (branch !== 'dev') fail(`on "${branch}", releases are cut from dev`);

const dirty = run('git', ['status', '--porcelain']).out;
if (dirty) fail(`uncommitted changes:\n${dirty}`);

run('git', ['fetch', 'origin']);
const behind = run('git', ['rev-list', '--count', 'HEAD..origin/dev']).out;
if (behind !== '0') fail(`dev is ${behind} commit(s) behind origin/dev; pull first`);
const unpushed = run('git', ['rev-list', '--count', 'origin/dev..HEAD']).out;
if (unpushed !== '0') fail(`${unpushed} commit(s) on dev are not pushed yet; ship them first`);

for (const [label, cmd, args] of [
  ['typecheck', 'bun', ['run', 'typecheck']],
  ['content:validate', 'bun', ['run', 'content:validate']],
  ['tests', 'bun', ['run', 'test']],
  ['build', 'bun', ['run', 'build']],
] as const) {
  console.log(`> ${label}`);
  const r = run(cmd, [...args]);
  if (!r.ok) fail(`${label} failed:\n${r.out.split('\n').slice(-25).join('\n')}`);
}

const version = /APP_VERSION\s*=\s*'(v[\d.]+)'/.exec(run('git', ['show', 'HEAD:src/version.ts']).out)?.[1] ?? 'unknown';
const ahead = run('git', ['rev-list', '--count', 'origin/main..HEAD']).out;
console.log(`\n[OK] dev (${version}) passes every check and has ${ahead} commit(s) not on main.`);
console.log('Next (only when the owner says so):');
console.log(`  gh pr create --base main --head dev --title "Release ${version}" --body "Full suite, build and content validation pass."`);
console.log('  gh pr merge <number> --merge');
console.log('Then watch the deploy: gh run list --branch main --limit 1');
