import { describe, expect, it } from 'vitest';
import type { CompendiumEntity } from '../../types/compendium';
import { entitiesWithCleanNames } from '../import-normalize';

const row = (id: string, name: string): CompendiumEntity => ({ id, name, source: 'Free5e', ruleset: '2014', category: 'gear', entries: [], activities: [] });

describe('entitiesWithCleanNames', () => {
  it('cleans entity-laden names, keeps ids, and skips clean rows', () => {
    const out = entitiesWithCleanNames([
      row('free5e-gear-160-160-dulcimer', '&#160;&#160;Dulcimer'),
      row('a', ' Flute'),
      row('b', 'Lute'),
      row('c', 'Tom &amp; Jerry'),
    ]);
    expect(out.map((e) => [e.id, e.name])).toEqual([
      ['free5e-gear-160-160-dulcimer', 'Dulcimer'],
      ['a', 'Flute'],
      ['c', 'Tom & Jerry'],
    ]);
  });
});
