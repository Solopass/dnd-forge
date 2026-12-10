import { describe, expect, it } from 'vitest';
import type { CompendiumEntity } from '../../types/compendium';
import { buildCharacterFromPreset, CLASS_DEFINITIONS } from '../classes';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';
import { loadCustomRepoEntities } from '../custom-content-loader';
import { applySheetRefresh, computeSheetUpdates, refreshSheetItem } from '../sheet-refresh';

const entry = (over: Partial<CompendiumEntity> = {}): CompendiumEntity => ({
  id: 'pk:sword',
  name: 'Test Sword',
  source: 'Pack',
  ruleset: '2014',
  category: 'weapon',
  entries: ['A sword.'],
  activities: [],
  packId: 'pk',
  packVersion: '1',
  ...over,
});
const copy = (e: CompendiumEntity, over: Partial<CompendiumEntity> = {}): CompendiumEntity => ({
  ...structuredClone(e),
  id: `${e.id}-lq3k2a9z`,
  equipped: true,
  prepared: true,
  ...over,
});

describe('sheet item refresh', () => {
  it('does not flag a copy only because the sheet stamped its own ruleset on it', () => {
    const e = entry();
    const item = copy(e, { ruleset: '2024' });
    expect(computeSheetUpdates([item], [e])).toEqual([]);
    expect(refreshSheetItem(item, entry({ entries: ['Changed.'] })).ruleset).toBe('2024');
  });

  it('flags nothing when the copy matches, ignoring player fields and pack bookkeeping', () => {
    const e = entry();
    const item = copy(e, { quantity: 3, attuned: true, customName: 'Glint', magicBonus: 2, container: 'Backpack', packVersion: '0' });
    expect(computeSheetUpdates([item], [e])).toEqual([]);
  });

  it('flags a changed entry and refresh keeps the player fields and the sheet id', () => {
    const old = entry();
    const item = copy(old, { quantity: 3, attuned: true, customName: 'Glint', magicBonus: 2, equipped: false });
    const fixed = entry({ weight: 3, entries: ['A fine sword.'] });
    const updates = computeSheetUpdates([item], [fixed]);
    expect(updates).toHaveLength(1);
    expect(updates[0]!.changes.map((c) => c.path).sort()).toEqual(['entries', 'weight']);
    const next = refreshSheetItem(item, fixed);
    expect(next).toMatchObject({ id: item.id, weight: 3, entries: ['A fine sword.'], quantity: 3, attuned: true, customName: 'Glint', magicBonus: 2, equipped: false });
    expect(computeSheetUpdates([next], [fixed])).toEqual([]);
  });

  it('an older copy without a rider shows the rider as an update, and refresh adds it', () => {
    const rider = { id: 'rage', label: 'Rage', mode: 'toggle' as const, appliesTo: ['melee_weapon_attack' as const], damageBonus: '2' };
    const old = entry({ category: 'feature' });
    const item = copy(old);
    const fixed = entry({ category: 'feature', rider });
    expect(computeSheetUpdates([item], [fixed])[0]!.changes.map((c) => c.path)).toEqual(['rider']);
    expect(refreshSheetItem(item, fixed).rider).toEqual(rider);
  });

  it('applySheetRefresh touches only the listed ids and skips items with no source', () => {
    const e1 = entry({ weight: 5 });
    const e2 = entry({ id: 'pk:axe', name: 'Axe', weight: 5 });
    const a = copy(entry());
    const b = copy(entry({ id: 'pk:axe', name: 'Axe' }));
    const handmade = { ...entry({ id: 'my-own', name: 'Mine' }) };
    const some = applySheetRefresh([a, b, handmade], [e1, e2], new Set([a.id]));
    expect(some.refreshed).toEqual([a.id]);
    expect(some.items[0]!.weight).toBe(5);
    expect(some.items[1]!.weight).toBeUndefined();
    const all = applySheetRefresh([a, b, handmade], [e1, e2]);
    expect(all.refreshed).toEqual([a.id, b.id]);
    expect(all.items[2]).toBe(handmade);
  });

  it('a freshly built preset character has nothing to update, in both rulesets', async () => {
    const compendium = [...BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities), ...(await loadCustomRepoEntities())];
    for (const ruleset of ['2014', '2024'] as const) {
      for (const def of CLASS_DEFINITIONS) {
        for (const level of [1, 5]) {
          const raw = buildCharacterFromPreset({ id: 'fresh', name: 'Fresh', className: def.className, level, speciesName: 'Human', backgroundName: 'Soldier', ruleset });
          expect(computeSheetUpdates(raw.items, compendium), `${ruleset} ${def.className} L${level}`).toEqual([]);
        }
      }
    }
  });
});
