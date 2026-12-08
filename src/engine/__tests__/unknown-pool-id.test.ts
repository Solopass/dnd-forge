import { describe, expect, it } from 'vitest';
import { isVocabularyNote, unknownPoolUses } from '../content-vocabulary';
import { analyzePackFiles } from '../import-pipeline';

const feature = (name: string, poolId: string) => ({
  name,
  category: 'feature',
  entries: ['Synthetic test feature.'],
  activities: [{ id: `${name}-a`, name: `Use ${name}`, type: 'utility', actionEconomy: 'action', resourceCost: { poolId, amount: 1 } }],
});
const pack = (extra: Record<string, unknown>, entities: unknown[]) => ({
  'pack.json': JSON.stringify({ format: 'dnd-forge-pack@1', id: 'p', name: 'P', version: '1', content: ['content/*.json'], ...extra }),
  'content/a.json': JSON.stringify(entities),
});

describe('unknownPoolUses', () => {
  it('accepts built-in, sheet and declared pools; lists the rest once per entry', () => {
    const acts = (ids: string[]) => ids.map((poolId, i) => ({ name: `a${i}`, resourceCost: { poolId } }));
    const rows = unknownPoolUses(
      [
        { id: 'ok', name: 'Ok', activities: acts(['spell_slot_3', 'pact_slot', 'auto_class_ki', 'hit_dice', 'tide-surge']) },
        { id: 'bad', name: 'Bad', activities: [...acts(['storm_points', 'storm_points']), { name: 'free' }] },
      ],
      ['tide-surge']
    );
    expect(rows).toEqual([{ entityId: 'bad', entityName: 'Bad', activityName: 'a0', poolId: 'storm_points' }]);
  });
});

describe('pack doctor: unknown-pool-id', () => {
  it('is an error for a pool nothing defines, and not for one the pack\'s class or subclass declares', async () => {
    const pools = [{ id: 'tide-surge', name: 'Surge', recovery: 'short_rest', maxFlat: 2 }];
    const a = await analyzePackFiles(
      pack({ subclasses: [{ name: 'Deep Current', parentClass: 'Fighter', resourcePools: pools }] }, [feature('Riptide', 'tide-surge'), feature('Lost Power', 'storm_points')]),
      'p'
    );
    expect(a.manifestProblems).toEqual([]);
    expect(a.warnings.filter((w) => w.startsWith('unknown-pool-id'))).toEqual([]);
    const lines = a.errors.filter((w) => w.startsWith('unknown-pool-id'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('"Lost Power"');
    expect(lines[0]).toContain('"storm_points"');
  });
  it('stays a warning when the pack requires another pack, which may define the pool', async () => {
    const a = await analyzePackFiles(pack({ requires: ['other'] }, [feature('Lost Power', 'storm_points')]), 'p');
    expect(a.warnings.join(' ')).toContain('fine if a required pack defines it');
    expect(a.errors).toEqual([]);
  });
});

describe('pack doctor: values outside the vocabulary are errors', () => {
  const bad = [
    { name: 'Odd Ring', category: 'gear', entries: ['Synthetic.'], modifiers: [{ target: 'ac.bonnus', value: 1 }] },
    { name: 'Odd Bolt', category: 'spell', spellLevel: 1, entries: ['Synthetic.'], activities: [{ id: 'a', name: 'Bolt', type: 'attack', actionEconomy: 'action', attackBonusFormula: '@spell_atk', damageFormula: '1d8 + @zap', damageType: 'sparkly' }] },
    { name: 'Odd Fury', category: 'feature', entries: ['Synthetic.'], rider: { label: 'Fury', mode: 'toggle', appliesTo: ['melee_weapon_attack', 'sword_hit'], damageBonus: '1d6' } },
  ];
  it('lists each one with the entry name, and a clean pack has none', async () => {
    const a = await analyzePackFiles(pack({}, bad), 'p');
    const text = a.errors.join('\n');
    expect(text).toMatch(/"Odd Ring".*modifier target "ac\.bonnus" is unknown/);
    expect(text).toMatch(/"Odd Bolt".*unknown token @zap/);
    expect(text).toMatch(/"Odd Bolt".*damage type "sparkly" is not a known damage type/);
    expect(text).toMatch(/"Odd Fury".*appliesTo "sword_hit" unknown/);
    // the entries still install: an in-app import shows the notes and keeps them
    expect(a.report.accepted).toBe(3);
    const clean = await analyzePackFiles(pack({}, [feature('Riptide', 'auto_class_ki')]), 'p');
    expect(clean.errors).toEqual([]);
  });
  it('ordinary repairs are not errors', () => {
    for (const note of ['activity "x": action type "swift" unknown, set to action', 'weight "heavy" is not a number: removed', 'size "Big" unknown: removed']) expect(isVocabularyNote(note)).toBe(false);
  });
});
