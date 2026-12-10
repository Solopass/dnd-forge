/**
 * Pulls the Free5e feat pages (CC-BY-4.0, https://github.com/Solopass/free5e) into the git-ignored
 * `local-content/free5e-feats-cache/` and prints them compactly, so the table in `src/engine/free5e-feat-data.ts`
 * can be written (and re-checked) by hand. Network: never runs in tests or CI.
 * Run: `bun run free5e:feat-data` (cache when present), `--refresh` (fetch again).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const BASE = 'https://raw.githubusercontent.com/Solopass/free5e/main/en-US/Characters_Codex/03_Creating_a_Character/Feats';
const root = resolve(import.meta.dir, '..');
const cacheDir = resolve(root, 'local-content/free5e-feats-cache');
const refresh = process.argv.includes('--refresh');

async function page(file: string): Promise<string> {
  const cacheFile = resolve(cacheDir, file.replace(/\//g, '_'));
  if (!refresh && existsSync(cacheFile)) return readFileSync(cacheFile, 'utf8');
  const res = await fetch(`${BASE}/${file.startsWith("Feats/") || file === "Feats.md" ? file : `Feats/${file}`}`, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  const text = await res.text();
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(cacheFile, text);
  return text;
}

const index = await page('Feats.md');
const files = [...index.matchAll(/\]\(\.\/Feats\/([^)]+\.md)\)/g)].map((m) => m[1]!);
console.log(`${files.length} feat pages`);
for (const f of files) {
  const text = (await page(f)).replace(/\r/g, '').replace(/\n{2,}/g, '\n').trim();
  console.log(`\n=== ${f.replace(/\.md$/, '')} (id free5e-feat-${f.replace(/\.md$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')})\n${text}`);
}
