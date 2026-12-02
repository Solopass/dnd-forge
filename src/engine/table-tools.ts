/**
 * Table tools wiring: where rollable tables and card decks come from (built-in examples, the local homebrew
 * pseudo-packs, installed packs) and how the pseudo-pack records are edited. Pure engine file.
 *
 * Homebrew tables live in one pseudo-pack record `my-roll-tables` and homebrew decks in `my-decks`, both in the Dexie
 * `packs` table (so backups carry them). Like `my-spell-lists` they have no repo and the Packs panel hides them.
 */
import type { InstalledPack } from '../types/pack';
import { type DeckDef } from './card-decks';
import { type RollTable } from './roll-tables';

export const HOMEBREW_TABLES_PACK_ID = 'my-roll-tables';
export const HOMEBREW_DECKS_PACK_ID = 'my-decks';

/** Pack records the Packs panel and campaign pack picker never show. */
export function isHiddenPseudoPack(pack: { id: string }): boolean {
  return pack.id === HOMEBREW_TABLES_PACK_ID || pack.id === HOMEBREW_DECKS_PACK_ID || pack.id === 'my-spell-lists';
}

export interface TableEntry {
  /** Unique across sources: `builtin:<id>`, `my-roll-tables:<id>` or `<packId>:<id>`. */
  key: string;
  table: RollTable;
  /** "Built-in", "Homebrew" or the pack's name. */
  source: string;
  editable: boolean;
}

export interface DeckEntry {
  key: string;
  deck: DeckDef;
  source: string;
  editable: boolean;
}

// ---- built-in examples (written for this app; no book content)

export const BUILTIN_ROLL_TABLES: readonly RollTable[] = [
  {
    id: 'tavern-names',
    name: 'Tavern names',
    formula: '1d12',
    rows: [
      'The Gilded Ladle',
      'The Drowsy Badger',
      'The Three Crooked Candles',
      'The Salted Anchor',
      'The Laughing Cartwheel',
      'The Mended Boot',
      'The Last Lantern',
      'The Foxglove and Flagon',
      "The Miller's Regret",
      'The Hollow Oak',
      'The Brass Kettle',
      'The Wandering Stair',
    ].map((text) => ({ weight: 1, text })),
  },
  {
    id: 'road-weather',
    name: 'Weather on the road',
    formula: '1d10',
    rows: [
      { weight: 3, text: 'Clear and mild.' },
      { weight: 2, text: 'Overcast, a steady wind from the west.' },
      { weight: 2, text: 'Light rain that comes and goes.' },
      { weight: 1, text: 'Thick fog; sight is limited to about 100 feet until midday.' },
      { weight: 1, text: 'Heavy rain; the road turns to mud and travel is slow.' },
      { weight: 1, text: 'A hard, cold wind and a sky that promises worse.' },
    ],
  },
];

const PLAYING_SUITS = ['Hearts', 'Diamonds', 'Clubs', 'Spades'] as const;
const PLAYING_RANKS = ['Ace', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'Jack', 'Queen', 'King'] as const;

/** A standard 52-card playing deck (no jokers). */
export const PLAYING_CARD_DECK: DeckDef = {
  id: 'playing-cards',
  name: 'Playing cards (52)',
  cards: PLAYING_SUITS.flatMap((suit) =>
    PLAYING_RANKS.map((rank) => ({ id: `${rank.toLowerCase()}-of-${suit.toLowerCase()}`, name: `${rank} of ${suit}` }))
  ),
};

export const BUILTIN_DECKS: readonly DeckDef[] = [PLAYING_CARD_DECK];

// ---- collecting

export function collectRollTables(packs: readonly InstalledPack[]): TableEntry[] {
  const out: TableEntry[] = BUILTIN_ROLL_TABLES.map((table) => ({ key: `builtin:${table.id}`, table, source: 'Built-in', editable: false }));
  for (const pack of packs) {
    const mine = pack.id === HOMEBREW_TABLES_PACK_ID;
    for (const table of pack.rollTables ?? []) {
      out.push({ key: `${pack.id}:${table.id}`, table, source: mine ? 'Homebrew' : pack.name, editable: mine });
    }
  }
  return out;
}

export function collectDecks(packs: readonly InstalledPack[]): DeckEntry[] {
  const out: DeckEntry[] = BUILTIN_DECKS.map((deck) => ({ key: `builtin:${deck.id}`, deck, source: 'Built-in', editable: false }));
  for (const pack of packs) {
    const mine = pack.id === HOMEBREW_DECKS_PACK_ID;
    for (const deck of pack.decks ?? []) {
      out.push({ key: `${pack.id}:${deck.id}`, deck, source: mine ? 'Homebrew' : pack.name, editable: mine });
    }
  }
  return out;
}

// ---- pseudo-pack records

function pseudoBase(id: string, name: string, existing: InstalledPack | undefined, now: string): InstalledPack {
  return { id, name, version: '1', repo: '', ref: '', installedAt: existing?.installedAt ?? now };
}

/** The `my-roll-tables` record with `table` added or replaced (by id). */
export function withRollTable(existing: InstalledPack | undefined, table: RollTable, now: string = new Date().toISOString()): InstalledPack {
  const rest = (existing?.rollTables ?? []).filter((t) => t.id !== table.id);
  return { ...pseudoBase(HOMEBREW_TABLES_PACK_ID, 'My roll tables', existing, now), rollTables: [...rest, table] };
}

/** The record without that table; `rollTables` is empty when it was the last one (the caller then deletes the record). */
export function withoutRollTable(existing: InstalledPack | undefined, tableId: string, now: string = new Date().toISOString()): InstalledPack {
  const rest = (existing?.rollTables ?? []).filter((t) => t.id !== tableId);
  return { ...pseudoBase(HOMEBREW_TABLES_PACK_ID, 'My roll tables', existing, now), ...(rest.length > 0 ? { rollTables: rest } : {}) };
}

export function withDeck(existing: InstalledPack | undefined, deck: DeckDef, now: string = new Date().toISOString()): InstalledPack {
  const rest = (existing?.decks ?? []).filter((d) => d.id !== deck.id);
  return { ...pseudoBase(HOMEBREW_DECKS_PACK_ID, 'My decks', existing, now), decks: [...rest, deck] };
}

export function withoutDeck(existing: InstalledPack | undefined, deckId: string, now: string = new Date().toISOString()): InstalledPack {
  const rest = (existing?.decks ?? []).filter((d) => d.id !== deckId);
  return { ...pseudoBase(HOMEBREW_DECKS_PACK_ID, 'My decks', existing, now), ...(rest.length > 0 ? { decks: rest } : {}) };
}

/** "One row per line" text -> rows. A leading "3: " or "3 - " gives the row a weight. */
export function rowsFromText(text: string): { weight: number; text: string }[] {
  const rows: { weight: number; text: string }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    const m = /^(\d{1,3})\s*[:|]\s*(.+)$/.exec(t);
    rows.push(m ? { weight: Math.max(1, Number.parseInt(m[1]!, 10)), text: m[2]!.trim() } : { weight: 1, text: t });
  }
  return rows;
}

export function textFromRows(rows: readonly { weight: number; text: string }[]): string {
  return rows.map((r) => (r.weight > 1 ? `${r.weight}: ${r.text}` : r.text)).join('\n');
}
