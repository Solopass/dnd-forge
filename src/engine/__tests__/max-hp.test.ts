import { describe, expect, it } from 'vitest';
import type { CompendiumEntity } from '../../types/compendium';
import { explainFixedMaxHp } from '../max-hp';

describe('explainFixedMaxHp', () => {
  it('computes single-class Fighter level 5 with CON 14', () => {
    const parts = explainFixedMaxHp(
      [{ className: 'Fighter', level: 5, hitDie: 10, casterProgression: 'none' }],
      14
    );
    const total = parts.reduce((sum, p) => sum + p.value, 0);
    expect(total).toBe(10 + 4 * 6 + 5 * 2); // 44
    expect(parts.map((p) => p.label)).toEqual([
      'Fighter level 1',
      'Fighter levels 2-5',
      'CON modifier',
    ]);
  });

  it('includes Draconic Resilience and equipped/attuned hp.perLevel items', () => {
    const items: CompendiumEntity[] = [
      {
        id: 'tough',
        name: 'Tough',
        category: 'feat',
        equipped: true,
        modifiers: [{ target: 'hp.perLevel', mode: 'add', value: 2 }],
      } as unknown as CompendiumEntity,
      {
        id: 'unattuned-amulet',
        name: 'Amulet',
        category: 'item',
        equipped: true,
        requiresAttunement: true,
        attuned: false,
        modifiers: [{ target: 'hp.perLevel', mode: 'add', value: 5 }],
      } as unknown as CompendiumEntity,
    ];
    const parts = explainFixedMaxHp(
      [{ className: 'Sorcerer', subclassName: 'Draconic Bloodline', level: 3, hitDie: 6, casterProgression: 'full' }],
      12,
      items
    );
    const total = parts.reduce((sum, p) => sum + p.value, 0);
    expect(total).toBe(6 + 2 * 4 + 3 + 3 + 6); // 26
    expect(parts.some((p) => p.label === 'Draconic Resilience' && p.value === 3)).toBe(true);
    expect(parts.some((p) => p.label === 'Tough' && p.value === 6)).toBe(true);
    expect(parts.some((p) => p.label === 'Amulet')).toBe(false);
  });

  it('adds floor adjustment when very low CON hits the 1 HP per level minimum', () => {
    const parts = explainFixedMaxHp(
      [{ className: 'Wizard', level: 2, hitDie: 6, casterProgression: 'full' }],
      1 // CON mod -5
    );
    const floor = parts.find((p) => p.label === 'At least 1 HP per level');
    expect(floor).toBeDefined();
    expect(parts.reduce((sum, p) => sum + p.value, 0)).toBe(2);
  });
});
