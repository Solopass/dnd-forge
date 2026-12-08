import { describe, expect, it } from 'vitest';
import { unknownPoolUses } from '../content-vocabulary';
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
  it('warns for a pool nothing defines, and not for one the pack\'s class or subclass declares', async () => {
    const pools = [{ id: 'tide-surge', name: 'Surge', recovery: 'short_rest', maxFlat: 2 }];
    const a = await analyzePackFiles(
      pack({ subclasses: [{ name: 'Deep Current', parentClass: 'Fighter', resourcePools: pools }] }, [feature('Riptide', 'tide-surge'), feature('Lost Power', 'storm_points')]),
      'p'
    );
    expect(a.manifestProblems).toEqual([]);
    const lines = a.warnings.filter((w) => w.startsWith('unknown-pool-id'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('"Lost Power"');
    expect(lines[0]).toContain('"storm_points"');
  });
  it('says a required pack may define it', async () => {
    const a = await analyzePackFiles(pack({ requires: ['other'] }, [feature('Lost Power', 'storm_points')]), 'p');
    expect(a.warnings.join(' ')).toContain('fine if a required pack defines it');
  });
});
