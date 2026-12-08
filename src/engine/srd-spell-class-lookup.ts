import { normalizeEntityName } from './compendium-dedupe';
import { SRD_SPELL_CLASSES } from './srd-spell-classes';

/**
 * The class list of a hand-made SRD spell by name, for the given ruleset (the other ruleset's list when that one
 * has none). The hand-made entries in `srd-packs.ts` carry no `classes` of their own, and neither do the copies
 * of them already on character sheets: both read this table.
 */
export function srdSpellClassesFor(name: string, ruleset: string): string[] | undefined {
  const row = SRD_SPELL_CLASSES[normalizeEntityName(name)];
  if (!row) return undefined;
  const list = ruleset === '2024' ? row['2024'] ?? row['2014'] : row['2014'] ?? row['2024'];
  return list ? [...list] : undefined;
}
