import { useCallback, useMemo, useRef } from 'react';
import { createSeededRng } from '../../engine/encounter-math';
import { cardsFromText } from '../../engine/table-tools';
import { drawCard, findCard, parseDecks, reconcileDeckState, reshuffleDiscard, sanitizeDeckStates, shuffleDeck as shuffleDeckPure, type DeckState } from '../../engine/card-decks';
import { MACRO_LIMITS, makeMacro, makeScriptMacro } from '../../engine/character-macros';
import type { LogVisibility, RollCard } from '../../engine/game-log';
import { parseRollTables, rollOnTable, slugifyTableText } from '../../engine/roll-tables';
import {
  HOMEBREW_DECKS_PACK_ID,
  HOMEBREW_TABLES_PACK_ID,
  collectDecks,
  collectRollTables,
  rowsFromText,
  withDeck,
  withRollTable,
  withoutDeck,
  withoutRollTable,
} from '../../engine/table-tools';
import { removePackFromDb, savePack } from '../../storage/db';
import type { InstalledPack } from '../../types/pack';
import type { StoreCore } from './core';

export type TableToolResult = { ok: true } | { ok: false; error: string };

export interface RollTableInput {
  /** Set when editing an existing homebrew table. */
  id?: string;
  name: string;
  formula?: string;
  /** One row per line; "3: text" gives a row a weight. */
  rowsText: string;
}

export interface DeckInput {
  id?: string;
  name: string;
  /** One card per line; "3x Name" makes copies, "Name | text" adds card text. */
  cardsText: string;
}

/** A seed for the engine's seeded generators (the engine never calls `Math.random`). */
function newSeed(): number {
  try {
    return crypto.getRandomValues(new Uint32Array(1))[0] ?? Date.now();
  } catch {
    return Date.now();
  }
}

/**
 * Table tools: rollable tables, card decks (draw, shuffle, deal to a player) and per-character macros. Homebrew tables
 * and decks are kept in the `my-roll-tables` / `my-decks` pseudo-pack records; deck piles live on the campaign record.
 * Rolls and draws go to the game log; a dealt card goes to the player as a private `card_dealt` message.
 */
export function useTableToolsActions(core: StoreCore) {
  const { db, packs, setPacks, campaign, persistCampaign, persistCharacter, rawChar, appendLog, pushToast, liveSessionRef, liveStatus, dmRollsHiddenRef } = core;

  const rollTables = useMemo(() => collectRollTables(packs), [packs]);
  const decks = useMemo(() => collectDecks(packs), [packs]);

  /** Piles of the decks that have been shuffled in this campaign (a deck never shuffled is not listed). */
  const deckStates = useMemo(() => {
    const saved = sanitizeDeckStates(campaign.deckStates);
    const out: Record<string, DeckState> = {};
    for (const d of decks) {
      const s = saved?.[d.key];
      if (s) out[d.key] = reconcileDeckState(d.deck, s);
    }
    return out;
  }, [campaign.deckStates, decks]);
  const deckStatesRef = useRef(deckStates);
  deckStatesRef.current = deckStates;

  const writePack = useCallback(
    async (id: string, next: InstalledPack, empty: boolean) => {
      if (empty) await removePackFromDb(id, db);
      else await savePack(next, db);
      setPacks((prev) => {
        const rest = prev.filter((p) => p.id !== id);
        return empty ? rest : [...rest, next];
      });
    },
    [setPacks]
  );

  /** The default visibility of the DM's rolls: the DM roll switch for the host (and solo), public for a player. */
  const defaultVisibility = useCallback((): LogVisibility => {
    const role = liveSessionRef.current?.getState().role ?? 'idle';
    return role !== 'player' && dmRollsHiddenRef.current ? 'dm_hidden' : 'public';
  }, [liveSessionRef, dmRollsHiddenRef]);

  // ---------------------------------------------------------------- tables

  const saveRollTable = useCallback(
    async (input: RollTableInput): Promise<TableToolResult> => {
      try {
        const mine = packs.find((p) => p.id === HOMEBREW_TABLES_PACK_ID);
        const taken = new Set((mine?.rollTables ?? []).map((t) => t.id));
        let id = input.id;
        if (!id) {
          const base = slugifyTableText(input.name) || 'table';
          id = base;
          for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
        }
        const parsed = parseRollTables([{ id, name: input.name, formula: input.formula ?? '', rows: rowsFromText(input.rowsText) }]);
        const table = parsed.tables[0];
        if (!table) return { ok: false, error: parsed.errors[0]?.replace(/^"rollTables\[0\]"\s*/, '') ?? 'That table could not be saved.' };
        await writePack(HOMEBREW_TABLES_PACK_ID, withRollTable(mine, table), false);
        appendLog(`Saved the roll table "${table.name}" (${table.rows.length} rows).`, 'info');
        pushToast(`Saved table: ${table.name}`, 'info');
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },
    [packs, writePack, appendLog, pushToast]
  );

  const deleteRollTable = useCallback(
    async (id: string): Promise<TableToolResult> => {
      try {
        const mine = packs.find((p) => p.id === HOMEBREW_TABLES_PACK_ID);
        const gone = mine?.rollTables?.find((t) => t.id === id);
        if (!mine || !gone) return { ok: false, error: 'That table is not one of yours.' };
        const next = withoutRollTable(mine, id);
        await writePack(HOMEBREW_TABLES_PACK_ID, next, !next.rollTables);
        appendLog(`Deleted the roll table "${gone.name}".`, 'info');
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },
    [packs, writePack, appendLog]
  );

  /** Rolls a table into the game log. `visibility` defaults to the DM's roll switch (public for a player). */
  const rollTable = useCallback(
    (key: string, visibility?: LogVisibility): boolean => {
      const entry = rollTables.find((t) => t.key === key);
      if (!entry) return false;
      const result = rollOnTable(entry.table, createSeededRng(newSeed()));
      if (!result) {
        appendLog(`"${entry.table.name}" has no rows to roll on.`, 'warn');
        return false;
      }
      const vis: LogVisibility = visibility === 'dm_hidden' ? 'dm_hidden' : visibility === 'public' ? 'public' : defaultVisibility();
      const card: RollCard = {
        label: entry.table.name,
        mode: 'normal',
        total: result.roll ?? result.rowIndex + 1,
        ...(result.formula ? { expression: result.formula } : {}),
        notes: [result.text],
      };
      const head = result.roll !== undefined ? `${entry.table.name} (${result.formula}): ${result.roll}` : entry.table.name;
      appendLog(`${head} — ${result.text}`, 'roll', { card, visibility: vis, ...(liveStatus.role === 'host' ? { senderName: 'DM' } : {}) });
      return true;
    },
    [rollTables, appendLog, defaultVisibility, liveStatus.role]
  );

  // ---------------------------------------------------------------- decks

  const saveDeck = useCallback(
    async (input: DeckInput): Promise<TableToolResult> => {
      try {
        const mine = packs.find((p) => p.id === HOMEBREW_DECKS_PACK_ID);
        const taken = new Set((mine?.decks ?? []).map((d) => d.id));
        let id = input.id;
        if (!id) {
          const base = slugifyTableText(input.name) || 'deck';
          id = base;
          for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
        }
        const parsed = parseDecks([{ id, name: input.name, cards: cardsFromText(input.cardsText) }]);
        const deck = parsed.decks[0];
        if (!deck) return { ok: false, error: parsed.errors[0]?.replace(/^"decks\[0\]"\s*/, '') ?? 'That deck could not be saved.' };
        await writePack(HOMEBREW_DECKS_PACK_ID, withDeck(mine, deck), false);
        // an edited deck keeps its piles where the cards still exist (reconcile on read); nothing to reset here
        appendLog(`Saved the deck "${deck.name}" (${deck.cards.length} cards).`, 'info');
        pushToast(`Saved deck: ${deck.name}`, 'info');
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },
    [packs, writePack, appendLog, pushToast]
  );

  const deleteDeck = useCallback(
    async (id: string): Promise<TableToolResult> => {
      try {
        const mine = packs.find((p) => p.id === HOMEBREW_DECKS_PACK_ID);
        const gone = mine?.decks?.find((d) => d.id === id);
        if (!mine || !gone) return { ok: false, error: 'That deck is not one of yours.' };
        const next = withoutDeck(mine, id);
        await writePack(HOMEBREW_DECKS_PACK_ID, next, !next.decks);
        persistCampaign((prev) => {
          if (!prev.deckStates?.[`${HOMEBREW_DECKS_PACK_ID}:${id}`]) return prev;
          const rest = { ...prev.deckStates };
          delete rest[`${HOMEBREW_DECKS_PACK_ID}:${id}`];
          return { ...prev, deckStates: Object.keys(rest).length > 0 ? rest : undefined };
        });
        appendLog(`Deleted the deck "${gone.name}".`, 'info');
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },
    [packs, writePack, persistCampaign, appendLog]
  );

  const saveDeckState = useCallback(
    (key: string, state: DeckState) => {
      deckStatesRef.current = { ...deckStatesRef.current, [key]: state };
      persistCampaign((prev) => ({ ...prev, deckStates: { ...(sanitizeDeckStates(prev.deckStates) ?? {}), [key]: state } }));
    },
    [persistCampaign]
  );

  /** Shuffles the whole deck (every card back in the draw pile). */
  const shuffleDeck = useCallback(
    (key: string): boolean => {
      const entry = decks.find((d) => d.key === key);
      if (!entry) return false;
      saveDeckState(key, shuffleDeckPure(entry.deck, createSeededRng(newSeed())));
      appendLog(`Shuffled ${entry.deck.name}.`, 'info');
      return true;
    },
    [decks, saveDeckState, appendLog]
  );

  /** Moves the discard pile back into the draw pile (shuffled under the cards still waiting). */
  const reshuffleDiscards = useCallback(
    (key: string): boolean => {
      const entry = decks.find((d) => d.key === key);
      const state = deckStatesRef.current[key];
      if (!entry || !state || state.discard.length === 0) return false;
      saveDeckState(key, reshuffleDiscard(state, createSeededRng(newSeed())));
      appendLog(`Reshuffled the discards of ${entry.deck.name} (${state.discard.length} cards).`, 'info');
      return true;
    },
    [decks, saveDeckState, appendLog]
  );

  /** The next card of a deck, shuffling first if it was never shuffled. Null when the draw pile is empty. */
  const nextCard = useCallback(
    (key: string) => {
      const entry = decks.find((d) => d.key === key);
      if (!entry) return null;
      const state = deckStatesRef.current[key] ?? shuffleDeckPure(entry.deck, createSeededRng(newSeed()));
      const drawn = drawCard(state);
      const card = drawn.cardId ? findCard(entry.deck, drawn.cardId) : undefined;
      return { entry, state: drawn.state, card };
    },
    [decks]
  );

  /** Draws the top card for the table (public) or for the DM alone (hidden), and logs it. */
  const drawFromDeck = useCallback(
    (key: string, visibility?: LogVisibility): boolean => {
      const next = nextCard(key);
      if (!next) return false;
      if (!next.card) {
        appendLog(`${next.entry.deck.name} has no cards left to draw. Reshuffle the discards or shuffle the deck.`, 'warn');
        return false;
      }
      saveDeckState(key, next.state);
      const vis: LogVisibility = visibility === 'dm_hidden' ? 'dm_hidden' : visibility === 'public' ? 'public' : defaultVisibility();
      const detail = next.card.text ? ` ${next.card.text}` : '';
      appendLog(`drew ${next.card.name} from ${next.entry.deck.name}.${detail}`, 'info', {
        kind: 'chat',
        visibility: vis,
        senderName: liveStatus.role === 'host' ? 'DM' : undefined,
      });
      return true;
    },
    [nextCard, saveDeckState, appendLog, defaultVisibility, liveStatus.role]
  );

  /** Deals the top card to one player: it goes to that player alone, and to the DM's log as a private line. Host only. */
  const dealCard = useCallback(
    (key: string, seatId: string): boolean => {
      const session = liveSessionRef.current;
      if (!session || session.getState().role !== 'host') {
        appendLog('Dealing needs a Live Table with players connected (you are the host).', 'warn');
        return false;
      }
      const next = nextCard(key);
      if (!next) return false;
      if (!next.card) {
        appendLog(`${next.entry.deck.name} has no cards left to deal.`, 'warn');
        return false;
      }
      const playerName = session.getState().peers.find((p) => (p.seatId ?? p.id) === seatId)?.name ?? 'a player';
      const sent = session.sendTo(seatId, {
        type: 'card_dealt',
        senderId: session.senderId,
        senderName: 'DM',
        to: seatId,
        deckName: next.entry.deck.name,
        card: { name: next.card.name, ...(next.card.text ? { text: next.card.text } : {}) },
        timestamp: Date.now(),
      });
      if (!sent) {
        appendLog(`Could not reach ${playerName}; the card stays in the deck.`, 'warn');
        return false;
      }
      saveDeckState(key, next.state);
      const detail = next.card.text ? ` ${next.card.text}` : '';
      // `localOnly`: the player already got the card above, so the whisper is not sent a second time
      appendLog(`Dealt ${next.card.name} from ${next.entry.deck.name} to ${playerName}.${detail}`, 'info', {
        kind: 'whisper',
        visibility: 'whisper_dm',
        to: seatId,
        senderName: 'DM',
        localOnly: true,
      });
      return true;
    },
    [liveSessionRef, nextCard, saveDeckState, appendLog]
  );

  // ---------------------------------------------------------------- macros

  const addMacro = useCallback(
    (label: string, expr: string): TableToolResult => {
      const made = makeMacro(`macro-${Date.now().toString(36)}-${newSeed().toString(36).slice(0, 4)}`, label, expr);
      if (!made.ok) return made;
      if ((rawChar.macros ?? []).length >= MACRO_LIMITS.count) return { ok: false, error: `A character can have up to ${MACRO_LIMITS.count} macros.` };
      persistCharacter((prev) => {
        const cur = prev.macros ?? [];
        return cur.length >= MACRO_LIMITS.count ? prev : { ...prev, macros: [...cur, made.macro] };
      });
      return { ok: true };
    },
    [persistCharacter, rawChar.macros]
  );

  const addScriptMacro = useCallback(
    (label: string, script: string): TableToolResult => {
      const made = makeScriptMacro(`macro-${Date.now().toString(36)}-${newSeed().toString(36).slice(0, 4)}`, label, script);
      if (!made.ok) return made;
      if ((rawChar.macros ?? []).length >= MACRO_LIMITS.count) return { ok: false, error: `A character can have up to ${MACRO_LIMITS.count} macros.` };
      persistCharacter((prev) => {
        const cur = prev.macros ?? [];
        return cur.length >= MACRO_LIMITS.count ? prev : { ...prev, macros: [...cur, made.macro] };
      });
      return { ok: true };
    },
    [persistCharacter, rawChar.macros]
  );

  const removeMacro = useCallback(
    (id: string) => {
      persistCharacter((prev) => {
        const next = (prev.macros ?? []).filter((m) => m.id !== id);
        return { ...prev, macros: next.length > 0 ? next : undefined };
      });
    },
    [persistCharacter]
  );

  return {
    rollTables,
    decks,
    deckStates,
    saveRollTable,
    deleteRollTable,
    rollTable,
    saveDeck,
    deleteDeck,
    shuffleDeck,
    reshuffleDiscards,
    drawFromDeck,
    dealCard,
    addMacro,
    addScriptMacro,
    removeMacro,
  };
}
