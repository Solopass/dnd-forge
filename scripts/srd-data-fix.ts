/**
 * Fixes the built-in SRD JSON (`src/custom-content/items/srd-*-equipment.json`, `spells/srd-*-spells.json`, `features/srd-*-features.json`, `monsters/srd-*-monsters.json`):
 * monster attack damage in every type the attack's text says a hit always deals, and the extra damage a hit forces a save against,
 * feat data (type, prerequisite, repeatable) from `SRD_FEAT_DATA`, riders (class buttons) on Rage, Sneak Attack, Divine Smite (2014), Bless, Hex and Hunter's Mark,
 * weapon and armor data from the SRD tables, shields (also magic shields) as shields, spell activity types from the text, and the spell fields the text states
 * (damage type, cantrip scaling, heal modifier, upcast dice). Idempotent: a second run changes nothing.
 * Keeps each file's indent, line ending and final newline. Run: `bun run srd:fix`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CompendiumEntity } from '../src/types/compendium';
import { detectFormat, serializeJson } from '../src/engine/pack-patch';
import { fixAutoHit, fixEquipment, fixFeats, fixHitSaves, fixMagicItems, fixMonsterDamage, fixPassiveModifiers, fixRiders, fixSpells, fixTurnDamage, type SrdFixReport } from '../src/engine/srd-data-fix';

type Fixer = (e: CompendiumEntity[]) => { entities: CompendiumEntity[]; report: SrdFixReport };
/** Runs the fixers one after the other and adds up their reports. */
const chain =
  (...fixers: Fixer[]): Fixer =>
  (entities) => {
    let current = entities;
    const total: SrdFixReport = { changed: {}, unparsed: [] };
    for (const fix of fixers) {
      const { entities: next, report } = fix(current);
      current = next;
      for (const [k, n] of Object.entries(report.changed)) total.changed[k] = (total.changed[k] ?? 0) + n;
      total.unparsed.push(...report.unparsed);
    }
    return { entities: current, report: total };
  };

const root = resolve(import.meta.dir, '..');
const FILES: Array<{ path: string; fix: Fixer }> = [
  { path: 'src/custom-content/items/srd-2014-equipment.json', fix: fixEquipment },
  { path: 'src/custom-content/items/srd-2024-equipment.json', fix: fixEquipment },
  { path: 'src/custom-content/items/srd-2014-magic-items.json', fix: fixMagicItems },
  { path: 'src/custom-content/items/srd-2024-magic-items.json', fix: fixMagicItems },
  { path: 'src/custom-content/spells/srd-2014-spells.json', fix: chain(fixSpells, fixRiders, fixAutoHit) },
  { path: 'src/custom-content/spells/srd-2024-spells.json', fix: chain(fixSpells, fixRiders, fixAutoHit) },
  { path: 'src/custom-content/features/srd-2014-feats.json', fix: fixFeats },
  { path: 'src/custom-content/features/srd-2024-feats.json', fix: chain(fixFeats, fixPassiveModifiers) },
  { path: 'src/custom-content/features/srd-2014-traits.json', fix: fixPassiveModifiers },
  { path: 'src/custom-content/features/srd-2024-traits.json', fix: fixPassiveModifiers },
  { path: 'src/custom-content/features/srd-2014-features.json', fix: fixRiders },
  { path: 'src/custom-content/features/srd-2024-features.json', fix: fixRiders },
  { path: 'src/custom-content/monsters/srd-2014-monsters.json', fix: chain(fixMonsterDamage, fixHitSaves, fixTurnDamage) },
  { path: 'src/custom-content/monsters/srd-2024-monsters.json', fix: chain(fixMonsterDamage, fixHitSaves, fixTurnDamage) },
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
