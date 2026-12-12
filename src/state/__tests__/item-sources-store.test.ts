// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { setupStore, useFreshDatabase } from './storeHarness';
import type { CompendiumEntity } from '../../types/compendium';

useFreshDatabase();

const rows = (h: Awaited<ReturnType<typeof setupStore>>) => Object.values(h.result.current.resolvedSheet.actionsByEconomy).flat();

describe('where an action came from', () => {
  it('a level-up records the class level, and removing the item takes the record with it', async () => {
    const h = await setupStore();
    await act(async () => {
      await h.result.current.createCharacterFromPreset({ name: 'Src Fighter', className: 'Fighter', level: 1, speciesName: 'Human', backgroundName: 'Soldier', ruleset: '2014' });
    });
    expect(rows(h).find((r) => r.parentItemName === 'Second Wind')?.sourceNote).toBe('from Fighter 1');
    act(() => h.result.current.applyLevelUpPlan({ className: 'Fighter', hitDie: 10, casterProgression: 'none', hpGain: 6 }));
    expect(rows(h).find((r) => r.parentItemName === 'Action Surge')?.sourceNote).toBe('from Fighter 2');
    const surge = h.result.current.rawChar.items.find((i) => i.name === 'Action Surge')!;
    act(() => h.result.current.removeSheetItem(surge.id));
    expect(h.result.current.rawChar.itemSources?.some((s) => s.itemId === surge.id)).toBeFalsy();
    expect(h.result.current.rawChar.itemSources?.some((s) => h.result.current.rawChar.items.find((i) => i.id === s.itemId)?.name === 'Second Wind')).toBe(true);
  });

  it('a feat spell says which feat granted it', async () => {
    const h = await setupStore();
    const initiate: CompendiumEntity = {
      id: 'test-feat-initiate2', name: 'Test Initiate', source: 'Test', ruleset: '2014', category: 'feat',
      feat: { type: 'origin', repeatable: true, repeatKey: 'spellList', grants: { spells: { lists: ['wizard'], cantrips: 1, level1: 0, abilityFrom: ['int'] } } },
      entries: ['x'], activities: [],
    };
    let featId: string | undefined;
    act(() => {
      featId = h.result.current.addCompendiumItemToSheet(initiate);
    });
    act(() => h.result.current.chooseFeat(featId!, { spellList: 'wizard', spellAbility: 'int', cantrips: ['srd14-spl-fire-bolt'], spells: [] }));
    expect(rows(h).find((r) => r.parentItemName === 'Fire Bolt')?.sourceNote).toBe('granted by Test Initiate');
  });
});
