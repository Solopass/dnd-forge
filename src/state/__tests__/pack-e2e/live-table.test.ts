// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useSheetStore } from '../../useSheetStore';
import { SEED_CHARACTER, SEED_ENCOUNTER } from '../../seed';
import { setupStore, useFreshDatabase, type StoreHook } from '../storeHarness';
import { db } from '../../../storage/db';
import { computeCharacterSheet } from '../../../engine/rules-math';
import { stubVersionedGitHub } from '../../../engine/__tests__/fakeVersionedGithub';
import { CLASS_NAME, CLASS_POOL, PACK_ID, PACK_KEY, PACK_OWNER, PACK_REPO, SHA_V1, everythingPackV1, packEntityId } from '../fixtures/everything-pack';
import { confirm, createStormcaller, sheetActivity, stage } from './helpers';

// The everything pack at a Live Table: the DM links it, a joining player gets it and plays the pack class.
useFreshDatabase();

/** Same-name channels deliver to each other (not to themselves), like the real thing. */
class FakeBroadcastChannel {
  static channels = new Map<string, Set<FakeBroadcastChannel>>();
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  constructor(readonly name: string) {
    const set = FakeBroadcastChannel.channels.get(name) ?? new Set<FakeBroadcastChannel>();
    set.add(this);
    FakeBroadcastChannel.channels.set(name, set);
  }
  postMessage(data: unknown) {
    for (const peer of FakeBroadcastChannel.channels.get(this.name) ?? []) {
      if (peer !== this) setTimeout(() => peer.onmessage?.({ data: structuredClone(data) }), 0);
    }
  }
  close() {
    FakeBroadcastChannel.channels.get(this.name)?.delete(this);
  }
}

beforeEach(() => {
  FakeBroadcastChannel.channels.clear();
  vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel);
  stubVersionedGitHub({ [PACK_KEY]: { head: SHA_V1, versions: { [SHA_V1]: everythingPackV1().files } } });
});
afterEach(() => vi.unstubAllGlobals());

async function secondStore(): Promise<StoreHook> {
  const hook = renderHook(() => useSheetStore(SEED_CHARACTER, SEED_ENCOUNTER));
  const size = await db.compendium.count();
  await waitFor(() => expect(hook.result.current.compendium.length).toBe(size), { timeout: 20_000 });
  return hook;
}

const GEAR = ['gust-bow', 'cloud-mail', 'wind-buckler', 'thunder-lash', 'static-field'].map(packEntityId);
const numbers = (h: StoreHook) => {
  const s = h.result.current.resolvedSheet;
  return {
    ac: s.ac.final,
    dc: s.spellcasting.saveDc.final,
    spellAttack: s.spellcasting.attackBonus.final,
    blade: sheetActivity(h, 'Squall Blade').computedAttackBonus,
    lash: sheetActivity(h, 'Thunder Lash').computedDamage,
    slots: h.result.current.rawChar.resources.filter((r) => r.id.startsWith('spell_slot_')).map((r) => r.max),
    charge: h.result.current.rawChar.resources.find((r) => r.id === CLASS_POOL)?.max,
  };
};

describe('everything pack: Live Table', () => {
  it('a joining player gets the linked pack with its class, plays it with the DM\'s numbers, and rolls and the sheet reach the DM', async () => {
    const host = await setupStore();
    // the player's app is open before the pack exists anywhere, so it can only get it from the table
    const player = await secondStore();
    // the DM has the pack as a personal pack and links it to the campaign
    await stage(() => host.result.current.installPack({ owner: PACK_OWNER, repo: PACK_REPO }));
    await confirm(host);
    await act(async () => {
      host.result.current.hostLocalTable('E2E');
    });
    await act(async () => void (await host.result.current.linkCampaignPack({ owner: PACK_OWNER, repo: PACK_REPO })));
    expect(host.result.current.campaign.packs).toEqual([{ owner: PACK_OWNER, repo: PACK_REPO, ref: 'main', sha: SHA_V1, enabled: true }]);

    expect(player.result.current.packs).toEqual([]);
    expect(player.result.current.compendium.some((e) => e.packId === PACK_ID)).toBe(false);
    await act(async () => void player.result.current.joinLocalTable('E2E'));
    await waitFor(() => expect(player.result.current.packs.map((p) => p.id)).toContain(PACK_ID), { timeout: 10_000 });
    const got = player.result.current.packs.find((p) => p.id === PACK_ID)!;
    // Host and player share one fake IndexedDB here, and the host's personal copy is already in it, so the install
    // re-reads that row and keeps it personal. The managed flag for a separate player is checked in campaign-packs-store.test.ts.
    expect(got).toMatchObject({ sha: SHA_V1, version: '1.0.0' });
    expect(player.result.current.pendingImport).toBeNull();
    // the parts of pack.json that are not entities came along
    expect(got.classes?.map((c) => c.name)).toEqual([CLASS_NAME]);
    expect(got.subclasses).toHaveLength(1);
    expect(got.spellLists).toEqual({ stormcaller: ['Fog Step'] });
    expect(got.rollTables).toHaveLength(1);
    expect(got.decks).toHaveLength(1);
    expect(player.result.current.compendium.filter((e) => e.packId === PACK_ID)).toHaveLength(19);

    await createStormcaller(host, GEAR);
    const dmNumbers = numbers(host);
    await createStormcaller(player, GEAR);
    expect(numbers(player)).toEqual(dmNumbers);
    expect(dmNumbers).toMatchObject({ dc: 13, spellAttack: 5, blade: 4, lash: '3d8', slots: [4, 2], charge: 2 });

    // the player rolls a pack spell: the DM sees the card
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    act(() => player.result.current.triggerActivity(sheetActivity(player, 'Thunder Lash')));
    const mine = player.result.current.consoleLines.find((l) => l.card?.label.includes('Thunder Lash'))!;
    expect(mine.card?.damage?.[0]).toMatchObject({ formula: '3d8', type: 'thunder', total: 15 });
    await waitFor(() => expect(host.result.current.consoleLines.some((l) => l.card?.label.includes('Thunder Lash') && l !== mine)).toBe(true), { timeout: 10_000 });
    const seen = host.result.current.consoleLines.find((l) => l.card?.label.includes('Thunder Lash'))!;
    expect(seen.card).toEqual(mine.card);

    // the player shares the sheet: the DM's copy keeps the pack data and resolves to the same numbers
    const playerRaw = player.result.current.rawChar;
    await act(async () => void player.result.current.shareActiveCharacterToPeers());
    await waitFor(() => expect(host.result.current.characterList.some((c) => c.id === playerRaw.id)).toBe(true), { timeout: 10_000 });
    const copy = host.result.current.characterList.find((c) => c.id === playerRaw.id)!;
    expect(copy.items.find((i) => i.name === 'Gale Fury')?.rider).toMatchObject({ id: packEntityId('gale-fury'), damageBonus: '1d6' });
    expect(copy.items.find((i) => i.name === 'Squall Blade')?.weapon).toMatchObject({ kind: 'martial', properties: ['finesse', 'versatile'] });
    expect(copy.classes).toEqual(playerRaw.classes);
    const copySheet = computeCharacterSheet(copy);
    expect(copySheet.ac.final).toBe(dmNumbers.ac);
    expect(copySheet.spellcasting.saveDc.final).toBe(dmNumbers.dc);
  });
});
