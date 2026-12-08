import { describe, expect, it } from 'vitest';
import spells14 from '../../custom-content/spells/srd-2014-spells.json';
import spells24 from '../../custom-content/spells/srd-2024-spells.json';
import { normalizeEntityName } from '../compendium-dedupe';
import { SRD_SPELL_CLASSES } from '../srd-spell-classes';
import { srdSpellClassesFor } from '../srd-spell-class-lookup';

type Row = { name: string; classes?: string[] };
const lists = (rows: Row[]) =>
  new Map(rows.filter((r) => r.classes?.length).map((r) => [normalizeEntityName(r.name), [...r.classes!].sort()]));

describe('SRD spell class table (bun run srd:spell-classes)', () => {
  it('equals the class lists in the built-in SRD spell JSON', () => {
    const by14 = lists(spells14 as Row[]);
    const by24 = lists(spells24 as Row[]);
    expect(Object.keys(SRD_SPELL_CLASSES).length).toBeGreaterThan(50);
    for (const [name, row] of Object.entries(SRD_SPELL_CLASSES)) {
      expect(row['2014'] ? [...row['2014']] : undefined, `${name} 2014`).toEqual(by14.get(name));
      expect(row['2024'] ? [...row['2024']] : undefined, `${name} 2024`).toEqual(by24.get(name));
    }
  });

  it('looks a spell up by name and ruleset', () => {
    expect(srdSpellClassesFor('Sacred Flame', '2014')).toEqual(['Cleric']);
    expect(srdSpellClassesFor('No Such Spell', '2014')).toBeUndefined();
  });
});
