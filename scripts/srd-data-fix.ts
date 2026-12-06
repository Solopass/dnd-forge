/**
 * Fixes the built-in SRD JSON (`src/custom-content/items/srd-*-equipment.json`, `spells/srd-*-spells.json`):
 * weapon and armor data from the SRD tables, shields (also magic shields) as shields, spell activity types from the text, and the spell fields the text states
 * (damage type, cantrip scaling, heal modifier, upcast dice). Idempotent: a second run changes nothing.
 * Keeps each file's indent, line ending and final newline. Run: `bun run srd:fix`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CompendiumEntity } from '../src/types/compendium';
import { detectFormat, serializeJson } from '../src/engine/pack-patch';
import { fixEquipment, fixMagicItems, fixSpells, type SrdFixReport } from '../src/engine/srd-data-fix';

const root = resolve(import.meta.dir, '..');
const FILES: Array<{ path: string; fix: (e: CompendiumEntity[]) => { entities: CompendiumEntity[]; report: SrdFixReport } }> = [
  { path: 'src/custom-content/items/srd-2014-equipment.json', fix: fixEquipment },
  { path: 'src/custom-content/items/srd-2024-equipment.json', fix: fixEquipment },
  { path: 'src/custom-content/items/srd-2014-magic-items.json', fix: fixMagicItems },
  { path: 'src/custom-content/items/srd-2024-magic-items.json', fix: fixMagicItems },
  { path: 'src/custom-content/spells/srd-2014-spells.json', fix: fixSpells },
  { path: 'src/custom-content/spells/srd-2024-spells.json', fix: fixSpells },
];

const totals: Record<string, number> = {};
const unparsed: SrdFixReport['unparsed'] = [];
let filesWritten = 0;

for (const file of FILES) {
  const full = resolve(root, file.path);
  const text = readFileSync(full, 'utf8');
  const parsed: unknown = JSON.parse(text.replace(/^﻿/, ''));
  if (!Array.isArray(parsed)) throw new Error(`${file.path}: expected a JSON array`);
  const { entities, report } = file.fix(parsed as CompendiumEntity[]);
  for (const [k, n] of Object.entries(report.changed)) totals[k] = (totals[k] ?? 0) + n;
  unparsed.push(...report.unparsed);
  const next = serializeJson(entities, detectFormat(text));
  if (next !== text) {
    writeFileSync(full, next);
    filesWritten++;
  }
}

console.log(`srd-data-fix: ${filesWritten} file(s) rewritten`);
for (const [k, n] of Object.entries(totals)) console.log(`  ${k}: ${n}`);
if (Object.keys(totals).length === 0) console.log('  nothing to change');
console.log(`  unparsed (left as they were): ${unparsed.length}`);
for (const u of unparsed) console.log(`    ${u.id} [${u.code}] ${u.reason}`);
