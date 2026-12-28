import { describe, expect, it } from 'vitest';
import { normalizeCustomCharacter } from '../custom-content-loader';
import starterParty from '../../custom-content/characters/starter-party.json';
import srd14Spells from '../../custom-content/spells/srd-2014-spells.json';
import srd14Equipment from '../../custom-content/items/srd-2014-equipment.json';

describe('starter-party.json', () => {
  const srdIds = new Set<string>([
    ...srd14Spells.map((e) => e.id),
    ...srd14Equipment.map((e) => e.id),
  ]);

  it('contains 4 level-1 SRD starter characters that normalize cleanly', () => {
    expect(starterParty).toHaveLength(4);
    for (const raw of starterParty) {
      const norm = normalizeCustomCharacter(raw as unknown as Record<string, unknown>);
      expect(norm).not.toBeNull();
      expect(norm!.name).toBe(raw.name);
      expect(norm!.hp.max).toBeGreaterThan(0);
      expect(norm!.classes.reduce((sum, c) => sum + c.level, 0)).toBe(1);
    }
  });

  it('references only valid built-in SRD equipment and spell IDs', () => {
    for (const raw of starterParty) {
      const refs = [...raw.equipment, ...raw.spells];
      for (const ref of refs) {
        expect(srdIds.has(ref), `${raw.id} -> ${ref}`).toBe(true);
      }
    }
  });
});
