import { describe, expect, it } from 'vitest';
import { normalizeCustomCharacter } from '../custom-content-loader';
import starterParty14 from '../../custom-content/characters/starter-party.json';
import starterParty24 from '../../custom-content/characters/starter-party-2024.json';
import srd14Spells from '../../custom-content/spells/srd-2014-spells.json';
import srd14Equipment from '../../custom-content/items/srd-2014-equipment.json';
import srd24Spells from '../../custom-content/spells/srd-2024-spells.json';
import srd24Equipment from '../../custom-content/items/srd-2024-equipment.json';

describe('starter-party JSON packs', () => {
  const srd14Ids = new Set<string>([
    ...srd14Spells.map((e) => e.id),
    ...srd14Equipment.map((e) => e.id),
  ]);
  const srd24Ids = new Set<string>([
    ...srd24Spells.map((e) => e.id),
    ...srd24Equipment.map((e) => e.id),
  ]);

  it('contains 4 level-1 SRD 2014 starter characters that normalize cleanly with valid refs', () => {
    expect(starterParty14).toHaveLength(4);
    for (const raw of starterParty14) {
      const norm = normalizeCustomCharacter(raw as unknown as Record<string, unknown>);
      expect(norm).not.toBeNull();
      expect(norm!.name).toBe(raw.name);
      expect(norm!.hp.max).toBeGreaterThan(0);
      expect(norm!.classes.reduce((sum, c) => sum + c.level, 0)).toBe(1);
      for (const ref of [...raw.equipment, ...raw.spells]) {
        expect(srd14Ids.has(ref), `${raw.id} -> ${ref}`).toBe(true);
      }
    }
  });

  it('contains 4 level-1 SRD 2024 starter characters that normalize cleanly with valid refs', () => {
    expect(starterParty24).toHaveLength(4);
    for (const raw of starterParty24) {
      const norm = normalizeCustomCharacter(raw as unknown as Record<string, unknown>);
      expect(norm).not.toBeNull();
      expect(norm!.name).toBe(raw.name);
      expect(norm!.ruleset).toBe('2024');
      expect(norm!.hp.max).toBeGreaterThan(0);
      expect(norm!.classes.reduce((sum, c) => sum + c.level, 0)).toBe(1);
      for (const ref of [...raw.equipment, ...raw.spells]) {
        expect(srd24Ids.has(ref), `${raw.id} -> ${ref}`).toBe(true);
      }
    }
  });
});
