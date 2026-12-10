// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useSheetStore } from '../../useSheetStore';
import { SEED_CHARACTER, SEED_ENCOUNTER } from '../../seed';
import { setupStore, useFreshDatabase, type StoreHook } from '../storeHarness';
import { db, exportFullBundle, importBackupBundle } from '../../../storage/db';
import { sourceTierOf } from '../../../engine/compendium-dedupe';
import { buildClassIndex, getClassDefinition, spellOnClassList } from '../../../engine/classes';
import { stubGitHub } from '../../../engine/__tests__/fakeGithub';
import { CLASS_NAME, CLASS_POOL, PACK_ID, everythingPackV1, packEntityId } from '../fixtures/everything-pack';
import { confirm, createStormcaller, installEverythingPack, sheetActivity } from './helpers';

// The same content through the other doors: loose files, a backup and restore, and the Free5e sync.
useFreshDatabase();
afterEach(() => vi.unstubAllGlobals());

const GEAR = ['gust-bow', 'cloud-mail', 'wind-buckler', 'ring-of-still-air', 'thunder-lash', 'static-field'].map(packEntityId);
const numbers = (h: StoreHook) => {
  const s = h.result.current.resolvedSheet;
  return {
    ac: s.ac.final,
    dc: s.spellcasting.saveDc.final,
    blade: sheetActivity(h, 'Squall Blade').computedAttackBonus,
    lash: sheetActivity(h, 'Thunder Lash').computedDamage,
    hp: h.result.current.rawChar.hp.max,
    slots: h.result.current.rawChar.resources.filter((r) => r.id.startsWith('spell_slot_')).map((r) => r.max),
    charge: h.result.current.rawChar.resources.find((r) => r.id === CLASS_POOL)?.max,
  };
};

describe('everything pack: loose files', () => {
  it('the pack files dropped one by one give the same entries, with their data, but no class, table or deck', async () => {
    const h = await setupStore();
    const files = everythingPackV1().files;
    const before = h.result.current.compendium.length;
    for (const path of ['features/features.json', 'items/items.json', 'spells/spells.json', 'monsters/monsters.json']) {
      await act(async () => {
        await h.result.current.importJsonFilePayload(files[path]!, path);
      });
      await confirm(h);
    }
    await act(async () => {
      await h.result.current.importMarkdownHomebrew(files['monsters/storm-hound.md']!);
    });
    await confirm(h);

    const mine = h.result.current.compendium.filter((e) => e.source === 'Everything Pack' || e.name === 'Storm Hound');
    expect(h.result.current.compendium.length).toBe(before + 19);
    expect(mine).toHaveLength(19);
    expect(mine.every((e) => e.packId === undefined)).toBe(true);
    const byName = (name: string) => mine.find((e) => e.name === name)!;
    expect(byName('Gale Fury').rider).toMatchObject({ mode: 'toggle', appliesTo: ['melee_weapon_attack'], damageBonus: '1d6' });
    expect(byName('Squall Blade').weapon).toMatchObject({ kind: 'martial', properties: ['finesse', 'versatile'], versatileDamage: '1d10' });
    expect(byName('Ring of Still Air').modifiers).toEqual([{ target: 'ac.bonus', value: 1 }, { target: 'save.all', value: 1 }]);
    expect(byName('Thunder Lash').activities[0]).toMatchObject({ damageFormula: '3d8', upcastDicePerLevel: '1d8', attackBonusFormula: '@spell_atk' });
    expect(byName('Gale Wisp').monsterMeta).toMatchObject({ ac: 13, hp: 22, saves: 'Dex +5, Wis +2' });
    expect(byName('Storm Hound').monsterMeta).toMatchObject({ ac: 14, hp: 37, cr: '2' });

    // pack.json was not imported, so its parts are not there
    expect(h.result.current.packs).toEqual([]);
    expect(getClassDefinition(CLASS_NAME, buildClassIndex(h.result.current.packs))).toBeUndefined();
    expect(h.result.current.rollTables.some((t) => t.table.name === 'Storm omens')).toBe(false);

    // and a loose entry works on a sheet like any other
    act(() => h.result.current.addCompendiumItemToSheet(byName('Squall Blade')));
    expect(sheetActivity(h, 'Squall Blade')).toMatchObject({ weaponRanged: false, weaponProperties: ['finesse', 'versatile'] });
  });
});

describe('everything pack: backup and restore', () => {
  it('a backup taken after install restores the pack, its entries and a pack-class character with the same numbers', async () => {
    const h = await setupStore();
    await installEverythingPack(h);
    await createStormcaller(h, GEAR);
    const charId = h.result.current.rawChar.id;
    const before = numbers(h);
    expect(before).toMatchObject({ dc: 13, blade: 4, lash: '3d8', slots: [4, 2], charge: 2 });

    // through JSON, like a backup file on disk
    const bundle = JSON.parse(JSON.stringify(await exportFullBundle())) as unknown;
    cleanup();
    await db.transaction('rw', db.tables, () => undefined);
    await db.delete();
    await db.open();
    await importBackupBundle(bundle, 'replace');

    expect(await db.packs.get(PACK_ID)).toMatchObject({ version: '1.0.0', classes: [expect.objectContaining({ name: CLASS_NAME })] });
    expect(await db.compendium.where('packId').equals(PACK_ID).count()).toBe(19);

    const again = renderHook(() => useSheetStore(SEED_CHARACTER, SEED_ENCOUNTER));
    await waitFor(() => expect(again.result.current.packs.map((p) => p.id)).toContain(PACK_ID), { timeout: 20_000 });
    await waitFor(() => expect(again.result.current.compendium.filter((e) => e.packId === PACK_ID)).toHaveLength(19), { timeout: 20_000 });
    await waitFor(() => expect(again.result.current.characterList.some((c) => c.id === charId)).toBe(true), { timeout: 20_000 });
    if (again.result.current.rawChar.id !== charId) {
      await act(async () => {
        await again.result.current.switchCharacter(charId);
      });
    }
    expect(again.result.current.rawChar.id).toBe(charId);
    expect(numbers(again)).toEqual(before);
    expect(again.result.current.rollTables.some((t) => t.table.name === 'Storm omens')).toBe(true);
    expect(again.result.current.decks.some((d) => d.deck.name === 'Weather cards')).toBe(true);
    expect(getClassDefinition(CLASS_NAME, buildClassIndex(again.result.current.packs))?.spellcastingAbility).toBe('cha');
  });
});

describe('Free5e sync (a small sample in the Free5e layout)', () => {
  const SPELL_MD = [
    '[_metadata_:spell_name]:- "Sample Spark"',
    '[_metadata_:spell_level]:- "1"',
    '[_metadata_:school]:- "Evocation"',
    '[_metadata_:damage_formula]:- "2d6"',
    '[_metadata_:damage_type]:- "lightning"',
    '',
    '#### Sample Spark',
    '',
    '*1st-level evocation*',
    '',
    '**Casting Time:** 1 action',
    '',
    '**Range:** 60 feet',
    '',
    'Make a ranged spell attack. On a hit, the target takes 2d6 lightning damage.',
  ].join('\n');
  const LIST_MD = ['### Samplemage Spells', '', '#### 1st Level', '', '- [Sample Spark](#Sample_Spark_sample_spark)'].join('\n');

  it('the sync stages a preview, then the spell is in the Free5e tier, on its class list and usable on a sheet', async () => {
    const h = await setupStore();
    stubGitHub({
      'Solopass/free5e': {
        sha: 'f'.repeat(40),
        files: {
          'en-US/Characters_Codex/06_Spellcasting/Spell_Descriptions/S/Sample_Spark.md': SPELL_MD,
          'en-US/Characters_Codex/06_Spellcasting/Spell_Lists/Samplemage_Spells.md': LIST_MD,
        },
      },
    });
    await act(async () => {
      await h.result.current.syncFree5ePack();
    });
    expect(h.result.current.pendingImport?.plan.newItems.map((e) => e.name)).toEqual(['Sample Spark']);
    await confirm(h);

    const spark = h.result.current.compendium.find((e) => e.name === 'Sample Spark')!;
    expect(spark).toMatchObject({ category: 'spell', spellLevel: 1, classes: ['samplemage'], packId: 'free5e' });
    expect(sourceTierOf(spark)).toBe('free5e');
    expect(spellOnClassList(spark, new Set(['samplemage']))).toBe(true);
    expect(h.result.current.packs.map((p) => p.id)).toContain('free5e');
    expect(h.result.current.searchCompendium('sample spark').map((e) => e.name)).toEqual(['Sample Spark']);

    expect(spark.activities[0]).toMatchObject({ type: 'attack', damageFormula: '2d6', damageType: 'lightning', resourceCost: { poolId: 'spell_slot_1', amount: 1 } });

    act(() => h.result.current.addCompendiumItemToSheet(spark));
    expect(h.result.current.rawChar.items.some((i) => i.name === 'Sample Spark')).toBe(true);
  });
});
