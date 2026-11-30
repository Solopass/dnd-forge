// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { act } from '@testing-library/react';
import { setupStore, useFreshDatabase, type StoreHook } from './storeHarness';
import type { CompendiumEntity } from '../../types/compendium';

useFreshDatabase();

const SWORD: CompendiumEntity = {
  id: 'rf-sword',
  name: 'Synthetic Refreshblade',
  source: 'Test Book',
  ruleset: '2014',
  category: 'weapon',
  entries: ['A blade.'],
  activities: [],
};

const entry = (h: StoreHook) => h.result.current.searchCompendium('synthetic refreshblade').find((e) => e.id === 'rf-sword')!;
const onSheet = (h: StoreHook) => h.result.current.rawChar.items.find((i) => i.id.startsWith('rf-sword-'))!;

describe('refresh sheet items from the compendium (store)', () => {
  it('flags an item after an approved fix, updates it, and keeps the player fields', async () => {
    const h = await setupStore();
    await act(async () => {
      await h.result.current.importJsonFilePayload(JSON.stringify([SWORD]));
    });
    await act(async () => {
      await h.result.current.confirmPendingImport();
    });
    act(() => h.result.current.addCompendiumItemToSheet(entry(h)));
    act(() => h.result.current.updateItemQuantity(onSheet(h).id, 2));
    act(() => h.result.current.updateItemMagic(onSheet(h).id, { magicBonus: 1, customName: 'Glint' }));
    expect(h.result.current.sheetItemUpdates).toEqual([]);

    // a DM approves a weight fix: the compendium entry changes, the sheet copy does not
    const edited = { ...structuredClone(entry(h)), weight: 7 };
    let fixId = '';
    await act(async () => {
      const r = await h.result.current.proposeContentFix('rf-sword', edited, 'Missing weight', 'dm');
      if (r.ok) fixId = r.fix.id;
    });
    await act(async () => {
      await h.result.current.reviewContentFix(fixId, 'approved', 'dm');
    });
    expect(onSheet(h).weight).toBeUndefined();
    expect(h.result.current.sheetItemUpdates).toHaveLength(1);
    expect(h.result.current.sheetItemUpdates[0]!.changes.map((c) => c.path)).toEqual(['weight']);

    let n = 0;
    act(() => {
      n = h.result.current.refreshSheetItems([onSheet(h).id]);
    });
    expect(n).toBe(1);
    expect(onSheet(h)).toMatchObject({ weight: 7, quantity: 3, magicBonus: 1, customName: 'Glint' });
    expect(h.result.current.sheetItemUpdates).toEqual([]);
    act(() => {
      n = h.result.current.refreshSheetItems();
    });
    expect(n).toBe(0);
  });
});
