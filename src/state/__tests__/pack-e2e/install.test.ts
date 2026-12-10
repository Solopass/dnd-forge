// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { logTexts, setupStore, useFreshDatabase } from '../storeHarness';
import { db } from '../../../storage/db';
import { analyzePackFiles } from '../../../engine/import-pipeline';
import { buildClassIndex, getClassDefinition } from '../../../engine/classes';
import { collectDecks, collectRollTables } from '../../../engine/table-tools';
import { computeSheetUpdates } from '../../../engine/sheet-refresh';
import { CLASS_NAME, PACK_ID, PACK_KEY, SHA_V1, SHA_V2, everythingPackV1, everythingPackV2, packEntityId } from '../fixtures/everything-pack';
import { confirm, installEverythingPack, packEntities, packEntity, stage } from './helpers';

// The everything pack: install, update, uninstall.
useFreshDatabase();
afterEach(() => vi.unstubAllGlobals());

const EXPECTED_NAMES = [
  'Calm Center', 'Charged Strike', 'Cloud Mail', 'Fog Step', 'Gale Adept', 'Gale Fury', 'Gale Wisp', 'Gust Bow', 'Kite Charm', 'Mending Breeze',
  'Ring of Still Air', 'Spark Flick', 'Squall Blade', 'Static Field', 'Storm Hound', 'Sure Footing', 'Thunder Lash', 'Wind Buckler', 'Wind Sense',
];

describe('everything pack: the fixture is a clean pack', () => {
  it('the pack doctor finds no errors and no warnings', async () => {
    const a = await analyzePackFiles(everythingPackV1().files, PACK_ID);
    expect(a.errors).toEqual([]);
    expect(a.warnings).toEqual([]);
    expect(a.report.characters).toBe(1);
  });
});

describe('everything pack: install, update, uninstall', () => {
  it('install: a clean preview, every entry stamped and namespaced, and the pack record carries its extras', async () => {
    const h = await setupStore();
    const repos = { [PACK_KEY]: everythingPackV1() };
    const { stubGitHub } = await import('../../../engine/__tests__/fakeGithub');
    stubGitHub(repos);
    await stage(() => h.result.current.installPack({ owner: 'Someone', repo: 'everything-pack' }));
    const pending = h.result.current.pendingImport!;
    expect(pending.plan.newItems.map((e) => e.name).sort()).toEqual(EXPECTED_NAMES);
    expect(pending.plan.exact).toEqual([]);
    expect(pending.report?.rejected ?? []).toEqual([]);
    expect(pending.report?.repaired ?? []).toEqual([]);
    await confirm(h);

    const mine = packEntities(h);
    expect(mine.map((e) => e.name).sort()).toEqual(EXPECTED_NAMES);
    for (const e of mine) {
      expect(e.id.startsWith(`${PACK_ID}:`), e.id).toBe(true);
      expect(e).toMatchObject({ packId: PACK_ID, packVersion: '1.0.0', packRef: SHA_V1 });
    }
    // the fields that make content "plug in" survive the install
    expect(packEntity(h, 'Gale Fury').rider).toMatchObject({ id: packEntityId('gale-fury'), mode: 'toggle', damageBonus: '1d6' });
    expect(packEntity(h, 'Squall Blade')).toMatchObject({ weaponMastery: 'Vex', weight: 3, weapon: { kind: 'martial', ranged: false, properties: ['finesse', 'versatile'], versatileDamage: '1d10' } });
    expect(packEntity(h, 'Gust Bow').weapon).toMatchObject({ ranged: true, range: { normal: 80, long: 320 } });
    expect(packEntity(h, 'Cloud Mail').acFormula).toEqual({ base: 14, dexCap: 2 });
    expect(packEntity(h, 'Wind Buckler').acFlatBonus).toBe(2);
    expect(packEntity(h, 'Ring of Still Air')).toMatchObject({ requiresAttunement: true, modifiers: [{ target: 'ac.bonus', value: 1 }, { target: 'save.all', value: 1 }] });
    expect(packEntity(h, 'Sure Footing').modifiers).toEqual([{ target: 'initiative', value: 1 }]);
    expect(packEntity(h, 'Sure Footing').feat).toEqual({ type: 'general' });
    expect(packEntity(h, 'Gale Adept').feat).toEqual({
      type: 'general',
      repeatable: true,
      prerequisite: { level: 4, abilities: { anyOf: [{ ability: 'dex', min: 13 }] }, text: 'Level 4+, Dexterity 13+' },
      abilityIncrease: { points: 1, from: ['dex', 'wis'], maxPerAbility: 1, cap: 20 },
      grants: { skills: { choose: 1, from: ['acrobatics', 'stealth'] } },
    });
    expect(packEntity(h, 'Thunder Lash')).toMatchObject({ spellLevel: 1, classes: [CLASS_NAME] });
    expect(packEntity(h, 'Thunder Lash').activities[0]).toMatchObject({ attackBonusFormula: '@spell_atk', damageFormula: '3d8', damageType: 'thunder', upcastDicePerLevel: '1d8' });
    expect(packEntity(h, 'Spark Flick').activities[0]!.damageFormula).toBe('@cantripd8');
    expect(packEntity(h, 'Gale Wisp').monsterMeta).toMatchObject({ ac: 13, hp: 22, cr: '1', size: 'small', saves: 'Dex +5, Wis +2' });
    expect(packEntity(h, 'Storm Hound').monsterMeta).toMatchObject({ ac: 14, hp: 37, cr: '2', size: 'large' });

    const record = (await db.packs.get(PACK_ID))!;
    expect(record).toMatchObject({ version: '1.0.0', sha: SHA_V1, entityCount: EXPECTED_NAMES.length });
    expect(record.classes?.map((c) => c.name)).toEqual([CLASS_NAME]);
    expect(record.subclasses?.map((s) => s.name)).toEqual(['Eye of the Gale']);
    expect(record.spellLists).toEqual({ stormcaller: ['Fog Step'] });
    expect(record.rollTables?.map((t) => t.name)).toEqual(['Storm omens']);
    expect(record.decks?.map((d) => d.name)).toEqual(['Weather cards']);

    // the class, the table and the deck are offered where the app picks them
    const packs = h.result.current.packs;
    expect(getClassDefinition(CLASS_NAME, buildClassIndex(packs))).toMatchObject({ hitDie: 8, casterProgression: 'full', spellcastingAbility: 'cha' });
    expect(collectRollTables(packs).some((t) => t.table.name === 'Storm omens')).toBe(true);
    expect(collectDecks(packs).some((d) => d.deck.name === 'Weather cards')).toBe(true);
    // the pack character came along
    expect(h.result.current.characterList.some((c) => c.name === 'Vael')).toBe(true);
  });

  it('update: changed, removed and added entries; a sheet copy is offered the update; uninstall removes it all', async () => {
    const h = await setupStore();
    const repos = await installEverythingPack(h);
    act(() => h.result.current.addCompendiumItemToSheet(packEntity(h, 'Thunder Lash')));
    expect(computeSheetUpdates(h.result.current.rawChar.items, h.result.current.compendium)).toEqual([]);

    // the player plays the pack's character for a while, then goes back to their own
    const seedId = h.result.current.rawChar.id;
    const vaelId = h.result.current.characterList.find((c) => c.name === 'Vael')!.id;
    await act(async () => {
      await h.result.current.switchCharacter(vaelId);
    });
    const vaelHp = h.result.current.rawChar.hp.current;
    act(() => h.result.current.adjustHp(-5));
    await act(async () => {
      await h.result.current.switchCharacter(seedId);
    });
    expect(h.result.current.rawChar.items.some((i) => i.name === 'Thunder Lash')).toBe(true);

    repos[PACK_KEY] = everythingPackV2();
    let status = '';
    await act(async () => {
      status = await h.result.current.checkPackUpdate(PACK_ID);
    });
    expect(status).toBe('available');
    await stage(() => h.result.current.updatePack(PACK_ID));
    expect(h.result.current.pendingImport!.label).toContain('1 new, 1 changed, 1 removed');
    await confirm(h);

    expect(packEntity(h, 'Thunder Lash').activities[0]!.damageFormula).toBe('4d8');
    expect(packEntities(h).some((e) => e.name === 'Kite Charm')).toBe(false);
    expect(await db.compendium.get(packEntityId('kite-charm'))).toBeUndefined();
    expect(packEntity(h, 'Second Wind of the Gale').packVersion).toBe('1.1.0');
    expect(packEntities(h).every((e) => e.packRef === SHA_V2)).toBe(true);
    // the copy on the sheet still has the old dice and is offered the update
    const updates = computeSheetUpdates(h.result.current.rawChar.items, h.result.current.compendium);
    expect(updates.map((u) => u.entityId)).toEqual([packEntityId('thunder-lash')]);

    // the pack character the player changed before the update is still the player's
    expect(h.result.current.characterList.find((c) => c.id === vaelId)!.hp.current).toBe(vaelHp - 5);
    expect((await db.characters.get(vaelId))!.hp.current).toBe(vaelHp - 5);
    expect(logTexts(h).some((t) => t.includes('Kept 1 character(s) you already have'))).toBe(true);
    await act(async () => {
      await h.result.current.switchCharacter(seedId);
    });

    await act(async () => {
      await h.result.current.uninstallPack(PACK_ID);
    });
    expect(packEntities(h)).toEqual([]);
    expect(await db.compendium.where('packId').equals(PACK_ID).count()).toBe(0);
    expect(await db.packs.get(PACK_ID)).toBeUndefined();
    const packs = h.result.current.packs;
    expect(getClassDefinition(CLASS_NAME, buildClassIndex(packs))).toBeUndefined();
    expect(collectRollTables(packs).some((t) => t.table.name === 'Storm omens')).toBe(false);
    expect(collectDecks(packs).some((d) => d.deck.name === 'Weather cards')).toBe(false);
  });
});
