import { describe, expect, it } from 'vitest';
import type { CompendiumEntity } from '../../types/compendium';
import { sanitizeEntity } from '../import-normalize';
import srd14Spells from '../../custom-content/spells/srd-2014-spells.json';
import srd24Spells from '../../custom-content/spells/srd-2024-spells.json';

describe('damageTypeOptions', () => {
  it('preserves valid unique lowercase damageTypeOptions and strips unknown types on sanitizeEntity', () => {
    const res = sanitizeEntity(
      {
        id: 'test-choice-spell',
        name: 'Choice Orb',
        source: 'Test',
        ruleset: '2024',
        category: 'spell',
        spellLevel: 1,
        entries: ['Choose Acid, Fire, or Cold.'],
        activities: [
          {
            id: 'act-choice',
            name: 'Choice Orb',
            type: 'attack',
            actionEconomy: 'action',
            damageFormula: '3d8',
            damageTypeOptions: ['Acid', 'acid', 'Fire', 'bogus'],
          },
        ],
      },
      { fallbackCategory: 'spell' }
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.entity.activities[0]?.damageTypeOptions).toEqual(['acid', 'fire']);
  });

  it('promotes a lone surviving valid damageTypeOptions entry into damageType when unset', () => {
    const res = sanitizeEntity(
      {
        id: 'test-single-choice',
        name: 'Single Choice Bolt',
        source: 'Test',
        ruleset: '2024',
        category: 'spell',
        spellLevel: 1,
        entries: ['Deals Acid damage.'],
        activities: [
          {
            id: 'act-single-choice',
            name: 'Single Choice Bolt',
            type: 'attack',
            actionEconomy: 'action',
            damageFormula: '2d6',
            damageTypeOptions: ['Acid', 'bogus'],
          },
        ],
      },
      { fallbackCategory: 'spell' }
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.entity.activities[0]?.damageType).toBe('acid');
    expect(res.entity.activities[0]?.damageTypeOptions).toBeUndefined();
  });

  it('wires exact SRD 2014 and 2024 damageTypeOptions for choice-damage spells', () => {
    const byId14 = new Map((srd14Spells as unknown as CompendiumEntity[]).map((s) => [s.id, s]));
    const byId24 = new Map((srd24Spells as unknown as CompendiumEntity[]).map((s) => [s.id, s]));

    expect(byId14.get('srd14-spl-fire-shield')?.activities[0]?.damageTypeOptions).toEqual(['cold', 'fire']);
    expect(byId14.get('srd14-spl-glyph-of-warding')?.activities[0]?.damageTypeOptions).toEqual([
      'acid', 'cold', 'fire', 'lightning', 'thunder',
    ]);

    expect(byId24.get('srd24-spl-chromatic-orb')?.activities[0]?.damageTypeOptions).toEqual([
      'acid', 'cold', 'fire', 'lightning', 'poison', 'thunder',
    ]);
    expect(byId24.get('srd24-spl-dragon-s-breath')?.activities[0]?.damageTypeOptions).toEqual([
      'acid', 'cold', 'fire', 'lightning', 'poison',
    ]);
    expect(byId24.get('srd24-spl-sorcerous-burst')?.activities[0]?.damageTypeOptions).toEqual([
      'acid', 'cold', 'fire', 'lightning', 'poison', 'psychic', 'thunder',
    ]);
    expect(byId24.get('srd24-spl-glyph-of-warding')?.activities[0]?.damageTypeOptions).toEqual([
      'acid', 'cold', 'fire', 'lightning', 'thunder',
    ]);
    expect(byId24.get('srd24-spl-conjure-elemental')?.activities[0]?.damageTypeOptions).toEqual([
      'cold', 'fire', 'lightning', 'thunder',
    ]);
    expect(byId24.get('srd24-spl-conjure-minor-elementals')?.activities[0]?.damageTypeOptions).toEqual([
      'acid', 'cold', 'fire', 'lightning',
    ]);
  });
});
