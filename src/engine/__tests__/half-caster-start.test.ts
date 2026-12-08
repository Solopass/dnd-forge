import { describe, expect, it } from 'vitest';
import { buildCharacterFromPreset } from '../classes';
import { computeCharacterSheet } from '../rules-math';

const make = (className: string, level: number, ruleset: '2014' | '2024') =>
  buildCharacterFromPreset({
    id: `t-${className}-${level}-${ruleset}`,
    name: 'T',
    className,
    level,
    speciesName: 'Human',
    backgroundName: 'Soldier',
    ruleset,
  });
const leveled = (c: ReturnType<typeof make>) => c.items.filter((i) => i.category === 'spell' && (i.spellLevel ?? 0) > 0);

describe('half casters at creation', () => {
  it('a 2024 Paladin or Ranger has prepared spells from level 1, within the limit', () => {
    for (const cls of ['Paladin', 'Ranger']) {
      for (const lvl of [1, 2, 5]) {
        const c = make(cls, lvl, '2024');
        const sheet = computeCharacterSheet(c);
        const prepared = leveled(c).filter((i) => i.prepared);
        expect(prepared.length).toBeGreaterThan(0);
        expect(prepared.length).toBeLessThanOrEqual(sheet.spellcasting.maxPrepared ?? 99);
      }
    }
  });

  it('a 2014 Paladin or Ranger has no leveled spells at level 1 and gets them at level 2', () => {
    for (const cls of ['Paladin', 'Ranger']) {
      expect(leveled(make(cls, 1, '2014'))).toHaveLength(0);
      expect(leveled(make(cls, 2, '2014')).filter((i) => i.prepared).length).toBeGreaterThan(0);
    }
  });

  it('prepared starting spells never pass the known limit of a 2014 Ranger', () => {
    const c = make('Ranger', 2, '2014');
    const sheet = computeCharacterSheet(c);
    expect(leveled(c).filter((i) => i.prepared).length).toBeLessThanOrEqual(sheet.spellcasting.maxKnown ?? 99);
  });
});
