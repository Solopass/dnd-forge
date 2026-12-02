// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase } from './storeHarness';
import { db, exportFullBundle } from '../../storage/db';
import { HOMEBREW_DECKS_PACK_ID, HOMEBREW_TABLES_PACK_ID } from '../../engine/table-tools';

useFreshDatabase();
afterEach(() => vi.unstubAllGlobals());

function stubRoomChannel() {
  const posted: string[] = [];
  class FakeChannel {
    onmessage: ((ev: unknown) => void) | null = null;
    constructor(readonly name: string) {}
    postMessage(m: unknown) {
      if (this.name.startsWith('dnd-forge-room-')) posted.push(JSON.stringify(m));
    }
    close() {}
  }
  vi.stubGlobal('BroadcastChannel', FakeChannel);
  return posted;
}

describe('roll tables in the store', () => {
  it('saves a homebrew table, rolls it into the game log and removes it again', async () => {
    const h = await setupStore();
    let res: { ok: boolean } = { ok: false };
    await act(async () => {
      res = await h.result.current.saveRollTable({ name: 'Rumors', rowsText: 'The mill is haunted\n2: The duke is ill' });
    });
    expect(res.ok).toBe(true);
    expect((await db.packs.get(HOMEBREW_TABLES_PACK_ID))?.rollTables?.[0]?.id).toBe('rumors');
    const entry = h.result.current.rollTables.find((t) => t.table.id === 'rumors');
    expect(entry?.editable).toBe(true);
    expect(h.result.current.rollTables.some((t) => t.key === 'builtin:tavern-names')).toBe(true);
    expect(JSON.stringify(await exportFullBundle())).toContain(HOMEBREW_TABLES_PACK_ID);

    act(() => {
      h.result.current.rollTable(entry!.key, 'public');
    });
    const line = h.result.current.consoleLines.find((l) => l.card?.label === 'Rumors');
    expect(line?.visibility).toBe('public');
    expect(line?.kind).toBe('roll');
    expect(line?.card?.notes?.[0]).toMatch(/haunted|duke/);
    const campaignId = h.result.current.campaign.id;
    await waitFor(async () => {
      const rows = await db.gameLog.where('campaignId').equals(campaignId).toArray();
      expect(rows.some((r) => r.card?.label === 'Rumors' && r.visibility === 'public')).toBe(true);
    });

    await act(async () => {
      await h.result.current.deleteRollTable('rumors');
    });
    expect(h.result.current.rollTables.some((t) => t.table.id === 'rumors')).toBe(false);
    expect(await db.packs.get(HOMEBREW_TABLES_PACK_ID)).toBeUndefined();
  });

  it('follows the DM roll switch by default, and a hidden roll never leaves the DM browser', async () => {
    const posted = stubRoomChannel();
    const h = await setupStore();
    act(() => h.result.current.hostLocalTable('TBL-HIDE'));
    posted.length = 0;
    act(() => h.result.current.setDmRollsHidden(true));
    act(() => {
      h.result.current.rollTable('builtin:tavern-names');
    });
    const hidden = h.result.current.consoleLines.find((l) => l.card?.label === 'Tavern names');
    expect(hidden?.visibility).toBe('dm_hidden');
    expect(posted.join('\n')).not.toContain('"type":"roll"');

    // a per-roll choice overrides the switch
    act(() => {
      h.result.current.rollTable('builtin:tavern-names', 'public');
    });
    expect(posted.join('\n')).toContain('"type":"roll"');
    expect(posted.join('\n')).toContain('Tavern names');
    act(() => h.result.current.disconnectLiveTable());
  });

  it('rejects a table with no rows and an unknown key', async () => {
    const h = await setupStore();
    let res: { ok: boolean; error?: string } = { ok: true };
    await act(async () => {
      res = await h.result.current.saveRollTable({ name: 'Nothing', rowsText: '  \n ' });
    });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/no usable rows/);
    expect(h.result.current.rollTable('nope:nope')).toBe(false);
  });
});

describe('decks in the store', () => {
  it('draws from a built-in deck: auto-shuffles, saves the piles on the campaign and logs the draw', async () => {
    const h = await setupStore();
    expect(h.result.current.deckStates['builtin:playing-cards']).toBeUndefined();
    act(() => {
      h.result.current.drawFromDeck('builtin:playing-cards', 'public');
    });
    const st = h.result.current.deckStates['builtin:playing-cards']!;
    expect(st.draw).toHaveLength(51);
    expect(st.discard).toHaveLength(1);
    expect(h.result.current.campaign.deckStates?.['builtin:playing-cards']?.discard).toHaveLength(1);
    const line = h.result.current.consoleLines.find((l) => l.text.startsWith('drew '));
    expect(line?.text).toContain('from Playing cards (52)');
    expect(line?.visibility).toBe('public');
    expect(line?.kind).toBe('chat');
    expect((await db.campaigns.get(h.result.current.campaign.id))?.deckStates?.['builtin:playing-cards']?.discard).toHaveLength(1);

    act(() => {
      h.result.current.reshuffleDiscards('builtin:playing-cards');
    });
    expect(h.result.current.deckStates['builtin:playing-cards']).toMatchObject({ discard: [] });
    expect(h.result.current.deckStates['builtin:playing-cards']!.draw).toHaveLength(52);
    act(() => {
      h.result.current.shuffleDeck('builtin:playing-cards');
    });
    expect(h.result.current.deckStates['builtin:playing-cards']!.draw).toHaveLength(52);
  });

  it('a homebrew deck runs out, warns, and deleting it clears its piles', async () => {
    const h = await setupStore();
    await act(async () => {
      await h.result.current.saveDeck({ name: 'Omens', cardsText: 'Crow | Bad news.\nOwl' });
    });
    const key = `${HOMEBREW_DECKS_PACK_ID}:omens`;
    expect(h.result.current.decks.find((d) => d.key === key)?.deck.cards).toHaveLength(2);
    act(() => {
      h.result.current.drawFromDeck(key, 'dm_hidden');
    });
    act(() => {
      h.result.current.drawFromDeck(key, 'dm_hidden');
    });
    expect(h.result.current.consoleLines.filter((l) => l.text.startsWith('drew ')).every((l) => l.visibility === 'dm_hidden')).toBe(true);
    let ok = true;
    act(() => {
      ok = h.result.current.drawFromDeck(key, 'dm_hidden');
    });
    expect(ok).toBe(false);
    expect(h.result.current.consoleLines[0]?.text).toMatch(/no cards left/);
    await act(async () => {
      await h.result.current.deleteDeck('omens');
    });
    expect(h.result.current.decks.some((d) => d.key === key)).toBe(false);
    expect(h.result.current.campaign.deckStates?.[key]).toBeUndefined();
    expect(await db.packs.get(HOMEBREW_DECKS_PACK_ID)).toBeUndefined();
  });

  it('dealing needs a hosted Live Table and does not take a card without one', async () => {
    const h = await setupStore();
    let ok = true;
    act(() => {
      ok = h.result.current.dealCard('builtin:playing-cards', 'pl-ann');
    });
    expect(ok).toBe(false);
    expect(h.result.current.deckStates['builtin:playing-cards']).toBeUndefined();
    expect(h.result.current.consoleLines[0]?.text).toMatch(/Live Table/);
  });
});

describe('character macros in the store', () => {
  it('adds, validates and removes macros on the active sheet', async () => {
    const h = await setupStore();
    let res: { ok: boolean; error?: string } = { ok: false };
    act(() => {
      res = h.result.current.addMacro('Sneak attack', '3d6');
    });
    expect(res.ok).toBe(true);
    expect(h.result.current.rawChar.macros).toHaveLength(1);
    expect(h.result.current.rawChar.macros?.[0]).toMatchObject({ label: 'Sneak attack', expr: '3d6' });
    act(() => {
      res = h.result.current.addMacro('Bad', 'lots of dice');
    });
    expect(res.ok).toBe(false);
    expect(h.result.current.rawChar.macros).toHaveLength(1);
    await waitFor(async () => expect((await db.characters.get(h.result.current.rawChar.id))?.macros).toHaveLength(1));

    // the macro rolls through the normal dice path and makes a roll card
    const m = h.result.current.rawChar.macros![0]!;
    act(() => h.result.current.rollInlineExpression(m.label, m.expr));
    expect(h.result.current.consoleLines.find((l) => l.card?.label === 'Sneak attack')?.card?.expression).toBe('3d6');

    act(() => h.result.current.removeMacro(m.id));
    expect(h.result.current.rawChar.macros).toBeUndefined();
  });
});
