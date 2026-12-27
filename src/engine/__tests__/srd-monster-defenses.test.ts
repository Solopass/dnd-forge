import { describe, expect, it } from 'vitest';
import { HAND_MONSTER_ABILITIES } from '../srd-monster-abilities';
import { withSrdStats } from '../srd-monster-defenses';

describe('srd-monster-defenses', () => {
  it('merges SRD defenses and ability stats without duplicating entries', () => {
    const skeleton = withSrdStats('srd-mob-skeleton', {
      ac: 13,
      hp: 13,
      dexModifier: 2,
      immunities: ['poison'],
    });
    expect(skeleton.immunities).toEqual(['poison']);
    expect(skeleton.vulnerabilities).toEqual(['bludgeoning']);
    expect(skeleton.creatureType).toBe('undead');
    expect(skeleton.abilities?.dex).toBe(14);
    expect(skeleton.conditionImmunities).toEqual(['poisoned', 'exhaustion']);
  });

  it('lets explicit meta fields override HAND_MONSTER_ABILITIES', () => {
    const custom = withSrdStats('srd-mob-goblin', {
      ac: 16,
      hp: 12,
      dexModifier: 2,
      creatureType: 'undead',
    });
    expect(custom.creatureType).toBe('undead');
    expect(custom.ac).toBe(16);
  });

  it('returns untouched meta for unknown monster IDs', () => {
    const meta = { ac: 11, hp: 5, dexModifier: 0, resistances: ['fire'] };
    expect(withSrdStats('homebrew-blob', meta)).toEqual(meta);
  });

  it('keeps HAND_MONSTER_ABILITIES entries well-formed with all 6 ability scores', () => {
    const entries = Object.entries(HAND_MONSTER_ABILITIES);
    expect(entries.length).toBeGreaterThan(20);
    for (const [id, data] of entries) {
      expect(id).toMatch(/^srd-(mob|beast)-/);
      expect(data.abilities).toBeDefined();
      for (const key of ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const) {
        expect(data.abilities?.[key]).toBeGreaterThan(0);
      }
    }
  });
});
