/**
 * Writes `src/engine/__tests__/fixtures/srd-class-tables.ts`: the SRD 5.1 (2014) and SRD 5.2 (2024) class table
 * columns, levels 1-20, from the 5e-bits SRD API (`/api/<ruleset>/classes/<class>/levels`).
 * The API answers are cached in `local-content/srd-class-tables-cache/` (git-ignored), so a rerun works offline.
 * Run: `bun run srd:class-tables` (uses the cache when present), `--refresh` (fetch again).
 * Never runs in tests or CI; only the fixture it writes is committed.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pactColumns, renderFixture, srdLevelsToColumns, type SrdColumns } from '../src/engine/srd-class-table-parse';

const API = 'https://www.dnd5eapi.co/api';
const RULESETS = ['2014', '2024'] as const;
const CLASSES = ['barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard'];

const root = resolve(import.meta.dir, '..');
const cacheDir = resolve(root, 'local-content/srd-class-tables-cache');
const outFile = resolve(root, 'src/engine/__tests__/fixtures/srd-class-tables.ts');
const refresh = process.argv.includes('--refresh');

async function levels(ruleset: string, cls: string): Promise<unknown> {
  const cacheFile = resolve(cacheDir, `${ruleset}-${cls}.json`);
  if (!refresh && existsSync(cacheFile)) return JSON.parse(readFileSync(cacheFile, 'utf8'));
  const res = await fetch(`${API}/${ruleset}/classes/${cls}/levels`, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${ruleset} ${cls}: HTTP ${res.status}`);
  const data: unknown = await res.json();
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(cacheFile, JSON.stringify(data, null, 1));
  return data;
}

const tables: Record<string, Record<string, SrdColumns>> = {};
const problems: string[] = [];
for (const ruleset of RULESETS) {
  tables[ruleset] = {};
  for (const cls of CLASSES) {
    const { columns, problems: p } = srdLevelsToColumns(`${ruleset} ${cls}`, await levels(ruleset, cls));
    problems.push(...p);
    if (cls === 'warlock') {
      const pact = pactColumns(columns);
      if (pact) Object.assign(columns, pact);
      else problems.push(`${ruleset} warlock: slot columns do not read as Pact Magic`);
    }
    tables[ruleset][cls] = columns;
  }
}

const text = renderFixture(tables, {
  source: `5e-bits SRD API (${API}/<2014|2024>/classes/<class>/levels)`,
  fetched: new Date().toISOString().slice(0, 10),
  problems,
});
const before = existsSync(outFile) ? readFileSync(outFile, 'utf8') : '';
const same = before.replace(/Data fetched: .*/, '') === text.replace(/Data fetched: .*/, '');
if (!same) writeFileSync(outFile, text);
const count = Object.values(tables).reduce((n, byClass) => n + Object.values(byClass).reduce((m, cols) => m + Object.keys(cols).length, 0), 0);
console.log(`${same ? 'Unchanged' : 'Wrote'} ${outFile.replace(root, '.')}: ${count} columns, ${problems.length} problems`);
for (const p of problems) console.log(`  problem: ${p}`);
