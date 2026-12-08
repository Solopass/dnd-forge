/**
 * Writes `src/engine/srd-spell-classes.ts`: the class lists of the hand-made SRD spells (`srd-packs.ts`,
 * `srd-expansion.ts`), read from the built-in SRD spell JSON. Rerun after changing either; a test checks they agree.
 * Run: bun run srd:spell-classes
 */
import { writeFileSync } from 'node:fs';
import spells14 from '../src/custom-content/spells/srd-2014-spells.json';
import spells24 from '../src/custom-content/spells/srd-2024-spells.json';
import { BUILTIN_CONTENT_PACKS } from '../src/engine/srd-packs';
import { normalizeEntityName } from '../src/engine/compendium-dedupe';

type Row = { name: string; classes?: string[] };
const lists = (rows: Row[]) => new Map(rows.filter((r) => r.classes?.length).map((r) => [normalizeEntityName(r.name), [...r.classes!].sort()]));
const by14 = lists(spells14 as Row[]);
const by24 = lists(spells24 as Row[]);
const names = [...new Set(BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).filter((e) => e.category === 'spell' && e.id.startsWith('srd-')).map((e) => normalizeEntityName(e.name)))].sort();

const lines = [
  '/**',
  ' * Class lists of the hand-made SRD spells, by normalized spell name and ruleset. Written by',
  ' * `bun run srd:spell-classes` from the built-in SRD spell JSON; do not edit by hand.',
  ' * Contains material from the System Reference Document 5.1 and 5.2 by Wizards of the Coast LLC, licensed under CC-BY-4.0.',
  ' */',
  "export const SRD_SPELL_CLASSES: Readonly<Record<string, { readonly '2014'?: readonly string[]; readonly '2024'?: readonly string[] }>> = {",
];
const missing: string[] = [];
for (const n of names) {
  const a = by14.get(n);
  const b = by24.get(n);
  if (!a && !b) {
    missing.push(n);
    continue;
  }
  const part = (k: string, v?: string[]) => (v ? `'${k}': [${v.map((c) => `'${c}'`).join(', ')}]` : '');
  lines.push(`  ${JSON.stringify(n)}: { ${[part('2014', a), part('2024', b)].filter(Boolean).join(', ')} },`);
}
lines.push('};', '');
writeFileSync(new URL('../src/engine/srd-spell-classes.ts', import.meta.url), lines.join('\n'));
console.log(`${names.length - missing.length} spells written; no class list in the JSON for: ${missing.join(', ') || 'none'}`);
