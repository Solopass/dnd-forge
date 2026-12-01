// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { act } from '@testing-library/react';
import { setupStore, useFreshDatabase } from './storeHarness';
import { db, exportFullBundle } from '../../storage/db';
import { blankItemDraft, blankMonsterAction, blankMonsterDraft, blankSpellDraft, draftToEntity, type MonsterDraft } from '../../engine/entity-builder';

useFreshDatabase();

function entityFrom(draft: Parameters<typeof draftToEntity>[0]) {
  const res = draftToEntity(draft, { now: 1_700_000_000_000 });
  if (!res.ok) throw new Error(JSON.stringify(res.errors));
  return res.entity;
}

describe('builder store actions', () => {
  it('saves a built monster to the compendium and the database, and back-up tracks it', async () => {
    const h = await setupStore();
    const monster: MonsterDraft = { ...blankMonsterDraft(), name: 'Ash Wraith', cr: '3', actions: [{ ...blankMonsterAction('attack'), name: 'Touch', damage: '2d6', damageType: 'necrotic' }] };
    const entity = entityFrom(monster);
    let ok = false;
    await act(async () => {
      ok = (await h.result.current.saveBuiltEntity(entity)).ok;
    });
    expect(ok).toBe(true);
    expect(h.result.current.compendium.find((e) => e.id === entity.id)?.name).toBe('Ash Wraith');
    expect((await db.compendium.get(entity.id))?.monsterMeta?.cr).toBe('3');
    expect(JSON.stringify(await exportFullBundle())).toContain('Ash Wraith');
    expect(h.result.current.encounter.combatants.some((c) => c.name === 'Ash Wraith')).toBe(false);
  });

  it('adds a monster to the encounter and a spell or item to the sheet when asked', async () => {
    const h = await setupStore();
    await act(async () => {
      await h.result.current.saveBuiltEntity(entityFrom({ ...blankMonsterDraft(), name: 'Ash Wraith' }), { addToEncounter: true });
    });
    expect(h.result.current.encounter.combatants.some((c) => c.name === 'Ash Wraith')).toBe(true);
    await act(async () => {
      await h.result.current.saveBuiltEntity(entityFrom({ ...blankSpellDraft(), name: 'Ash Lance' }), { addToSheet: true });
      await h.result.current.saveBuiltEntity(entityFrom({ ...blankItemDraft(), name: 'Ash Blade' }), { addToSheet: false });
    });
    expect(h.result.current.rawChar.items.some((i) => i.name === 'Ash Lance')).toBe(true);
    expect(h.result.current.rawChar.items.some((i) => i.name === 'Ash Blade')).toBe(false);
    expect(h.result.current.compendium.some((e) => e.name === 'Ash Blade')).toBe(true);
  });

  it('editing in place keeps one entry; a duplicate is a draft with a new identity', async () => {
    const h = await setupStore();
    const first = entityFrom({ ...blankItemDraft(), name: 'Ash Blade' });
    await act(async () => {
      await h.result.current.saveBuiltEntity(first);
      await h.result.current.saveBuiltEntity({ ...first, weight: 4 });
    });
    expect(h.result.current.compendium.filter((e) => e.id === first.id)).toHaveLength(1);
    expect(h.result.current.compendium.find((e) => e.id === first.id)?.weight).toBe(4);

    const wolf = h.result.current.effectiveCompendium.find((e) => e.category === 'monster' && /^Wolf$/i.test(e.name));
    expect(wolf).toBeDefined();
    const draft = h.result.current.duplicateAsHomebrew(wolf!.id);
    expect(draft?.kind).toBe('monster');
    expect(draft?.id).toBeUndefined();
    expect(draft?.name).toBe('Wolf (copy)');
    expect(h.result.current.duplicateAsHomebrew('does-not-exist')).toBeNull();
  });

  it('refuses an entity the importer would reject', async () => {
    const h = await setupStore();
    let res: { ok: boolean } = { ok: true };
    await act(async () => {
      res = await h.result.current.saveBuiltEntity({ id: 'x', name: '  ', source: 'Homebrew', ruleset: 'homebrew', category: 'gear', activities: [], entries: [] });
    });
    expect(res.ok).toBe(false);
  });
});
