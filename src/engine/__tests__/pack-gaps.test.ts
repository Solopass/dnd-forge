import { describe, expect, it } from 'vitest';
import type { CompendiumEntity } from '../../types/compendium';
import { countGaps, findGapRows, formatGapLine, gapDetail, withClass, withWeight } from '../pack-gaps';

const e = (over: Partial<CompendiumEntity> & { name: string; category: CompendiumEntity['category'] }): CompendiumEntity => ({
  id: `t:${over.name}`,
  source: 'T',
  ruleset: '2014',
  entries: ['Some text.'],
  activities: [],
  packId: 't',
  imageUrl: 'x.png',
  ...over,
});

describe('pack gaps', () => {
  const spell = e({ name: 'Spark', category: 'spell', spellLevel: 2, components: 'V', range: '30 ft', duration: '1 round', castingTime: '1 action', entries: ['x'.repeat(500)] });
  const sword = e({ name: 'Flame Greatsword', category: 'weapon', activities: [{ id: 'a', name: 'a', type: 'attack', actionEconomy: 'action', damageFormula: '1d6' }] });

  it('finds one row per gap and keeps details short', () => {
    const rows = findGapRows([spell, sword]);
    expect(countGaps(rows)).toEqual({ 'spell-no-classes': 1, 'spell-no-activity': 1, 'item-no-weight': 1, 'damage-no-type': 1, 'weapon-no-properties': 1 });
    const line = formatGapLine(rows.find((r) => r.code === 'spell-no-classes')!);
    expect(line.length).toBeLessThan(330);
    expect(line.startsWith('t:Spark | spell | Spark | spell-no-classes | L2 1 action range 30 ft / ')).toBe(true);
    expect(gapDetail(sword, 'item-no-weight')).toContain('base guess: greatsword 6 lb');
  });

  it('filters by code and builds edits for fixes', () => {
    expect(findGapRows([spell, sword], ['item-no-weight']).map((r) => r.code)).toEqual(['item-no-weight']);
    expect(withWeight(sword, 6).weight).toBe(6);
    expect(withClass({ ...spell, classes: ['Bard'] }, ' Wizard ').classes).toEqual(['bard', 'wizard']);
    expect(spell.classes).toBeUndefined();
  });
});
