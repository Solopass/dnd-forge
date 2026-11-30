// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { act } from '@testing-library/react';
import { setupStore, useFreshDatabase } from './storeHarness';
import { db, exportFullBundle } from '../../storage/db';
import { buildPackSpellListIndex, extractSrdSpellcasterClasses, spellOnClassList } from '../../engine/classes';
import { HOMEBREW_LISTS_PACK_ID } from '../../engine/spell-list-editor';

useFreshDatabase();

describe('class spell list editor store', () => {
  it('saves a list, offers the spell to that class, backs it up, and deletes when emptied', async () => {
    const h = await setupStore();
    await act(async () => {
      const r = await h.result.current.saveSpellList('Artificer', ['Cure Wounds', ' cure wounds ', 'Catapult']);
      expect(r.ok).toBe(true);
    });
    const pack = h.result.current.packs.find((p) => p.id === HOMEBREW_LISTS_PACK_ID);
    expect(pack?.spellLists).toEqual({ artificer: ['Cure Wounds', 'Catapult'] });
    expect((await db.packs.get(HOMEBREW_LISTS_PACK_ID))?.spellLists?.artificer).toHaveLength(2);

    const index = buildPackSpellListIndex(h.result.current.packs);
    const classSet = extractSrdSpellcasterClasses(['Artificer']);
    expect(spellOnClassList({ id: 'x', name: 'Cure Wounds', classes: [] }, classSet, index)).toBe(true);
    expect(spellOnClassList({ id: 'y', name: 'Fireball', classes: [] }, classSet, index)).toBe(false);

    const bundle = await exportFullBundle();
    expect(JSON.stringify(bundle)).toContain(HOMEBREW_LISTS_PACK_ID);

    await act(async () => {
      await h.result.current.saveSpellList('artificer', []);
    });
    expect(h.result.current.packs.some((p) => p.id === HOMEBREW_LISTS_PACK_ID)).toBe(false);
    expect(await db.packs.get(HOMEBREW_LISTS_PACK_ID)).toBeUndefined();
  });

  it('refuses an empty class name', async () => {
    const h = await setupStore();
    let res: { ok: boolean } = { ok: true };
    await act(async () => {
      res = await h.result.current.saveSpellList('  ', ['Cure Wounds']);
    });
    expect(res.ok).toBe(false);
  });
});
