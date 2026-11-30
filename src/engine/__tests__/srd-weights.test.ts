import { describe, expect, it } from 'vitest';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';
import { SRD_WEAPON_ARMOR_WEIGHTS, normalizeGearName, srdWeightFor } from '../srd-weights';
import equipment from '../../custom-content/items/srd-2014-equipment.json';

describe('SRD weapon and armor weights', () => {
  it('every built-in weapon, armor and shield has a weight', () => {
    const missing = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities)
      .filter((e) => ['weapon', 'armor', 'shield'].includes(e.category) && e.weight === undefined)
      .map((e) => e.name);
    expect(missing).toEqual([]);
  });

  it('normalizes variant names to their base item', () => {
    expect(normalizeGearName('+1 Plate Armor')).toBe('plate');
    expect(normalizeGearName('Shield (+2 AC)')).toBe('shield');
    expect(srdWeightFor('Flame Tongue Greatsword')).toBe(6);
    expect(srdWeightFor('Dagger (Nick)')).toBe(1);
    expect(srdWeightFor('Unknown Thing')).toBeUndefined();
  });

  it('agrees with the SRD equipment table in the repo', () => {
    const rows = (equipment as Array<{ name: string; category: string; weight?: number }>).filter(
      (e) => e.category === 'weapon' || e.category === 'armor'
    );
    const aliases: Record<string, string> = { 'crossbow, light': 'light crossbow', 'crossbow, heavy': 'heavy crossbow', 'crossbow, hand': 'hand crossbow' };
    let checked = 0;
    for (const row of rows) {
      const lower = row.name.toLowerCase();
      const key = aliases[lower] ?? normalizeGearName(row.name);
      if (row.weight === undefined || !(key in SRD_WEAPON_ARMOR_WEIGHTS)) continue;
      expect([row.name, SRD_WEAPON_ARMOR_WEIGHTS[key]]).toEqual([row.name, row.weight]);
      checked++;
    }
    expect(checked).toBeGreaterThan(40);
  });
});
