/**
 * Card decks for the table (playing cards, a tarot-style deck, a "deck of fate" the DM writes). Pure engine file:
 * shuffling takes an `rng` (0 <= n < 1), never `Math.random`.
 *
 * `DeckDef` is the deck's content (kept in packs or in the local `my-decks` pseudo-pack); `DeckState` is where the
 * cards are in a campaign: the draw pile (top card first) and the discard pile. A drawn card goes to the top of the
 * discard pile, so "Reshuffle discards" returns the used cards to play.
 */

import { pickIconRef, pickImageRef } from './image-ref';

export interface DeckCard {
  /** Unique within the deck (copies of a card get `#2`, `#3`...). */
  id: string;
  name: string;
  text?: string;
  imageUrl?: string;
  icon?: string;
}

export interface DeckDef {
  id: string;
  name: string;
  imageUrl?: string;
  icon?: string;
  cards: DeckCard[];
}

export interface DeckState {
  /** Card ids, next card to draw first. */
  draw: string[];
  /** Card ids, most recently drawn first. */
  discard: string[];
}

export const DECK_LIMITS = { decks: 40, cards: 120, name: 80, text: 400 } as const;

function shuffled<T>(list: readonly T[], rng: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

/** A full, shuffled deck: every card in the draw pile, nothing discarded. Also the "reset" of a deck. */
export function shuffleDeck(def: DeckDef, rng: () => number): DeckState {
  return { draw: shuffled(def.cards.map((c) => c.id), rng), discard: [] };
}

/** Takes the top card; it moves to the discard pile. `cardId` is null when the draw pile is empty. */
export function drawCard(state: DeckState): { state: DeckState; cardId: string | null } {
  const [top, ...rest] = state.draw;
  if (top === undefined) return { state, cardId: null };
  return { state: { draw: rest, discard: [top, ...state.discard] }, cardId: top };
}

/** Burns the top card without showing it (it goes to the discard pile). */
export function discardCard(state: DeckState): DeckState {
  return drawCard(state).state;
}

/** Shuffles the discard pile under the draw pile's remaining cards (the draw pile keeps its order, on top). */
export function reshuffleDiscard(state: DeckState, rng: () => number): DeckState {
  return { draw: [...state.draw, ...shuffled(state.discard, rng)], discard: [] };
}

/** Keeps a saved state in step with the deck: unknown or duplicated ids are dropped, new cards join the draw pile's bottom. */
export function reconcileDeckState(def: DeckDef, state: DeckState | undefined): DeckState {
  const valid = new Set(def.cards.map((c) => c.id));
  const seen = new Set<string>();
  const keep = (ids: readonly string[]): string[] =>
    ids.filter((id) => {
      if (!valid.has(id) || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  const draw = keep(state?.draw ?? []);
  const discard = keep(state?.discard ?? []);
  const missing = def.cards.map((c) => c.id).filter((id) => !seen.has(id));
  return { draw: [...draw, ...missing], discard };
}

export function findCard(def: DeckDef, cardId: string): DeckCard | undefined {
  return def.cards.find((c) => c.id === cardId);
}

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

/**
 * Cleans a `decks` array (pack.json, backup, pasted). A card is a name string or `{ name, text?, count? }`; `count`
 * makes copies. Decks with no cards are dropped and named in `errors`.
 */
export function parseDecks(raw: unknown): { decks: DeckDef[]; errors: string[] } {
  const errors: string[] = [];
  if (raw === undefined) return { decks: [], errors };
  if (!Array.isArray(raw)) return { decks: [], errors: ['"decks" must be an array of decks.'] };
  const decks: DeckDef[] = [];
  const seenDeck = new Set<string>();
  raw.slice(0, DECK_LIMITS.decks).forEach((item, i) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      errors.push(`"decks[${i}]" must be an object with "name" and "cards".`);
      return;
    }
    const o = item as Record<string, unknown>;
    const name = typeof o.name === 'string' ? o.name.trim().slice(0, DECK_LIMITS.name) : '';
    if (!name) {
      errors.push(`"decks[${i}]" needs a "name".`);
      return;
    }
    const id = typeof o.id === 'string' && o.id.trim() ? slug(o.id) : slug(name);
    if (!id || seenDeck.has(id)) {
      errors.push(`"decks[${i}]" ("${name}") has a duplicate or empty id.`);
      return;
    }
    const cards: DeckCard[] = [];
    const used = new Set<string>();
    const add = (cardName: string, text: string | undefined, count: number, media?: { imageUrl?: string; icon?: string }) => {
      const base = slug(cardName) || 'card';
      for (let n = 0; n < count && cards.length < DECK_LIMITS.cards; n++) {
        let cid = n === 0 ? base : `${base}#${n + 1}`;
        for (let k = 2; used.has(cid); k++) cid = `${base}~${k}`;
        used.add(cid);
        cards.push({
          id: cid,
          name: cardName,
          ...(text ? { text } : {}),
          ...(media?.imageUrl ? { imageUrl: media.imageUrl } : {}),
          ...(media?.icon ? { icon: media.icon } : {}),
        });
      }
    };
    for (const c of Array.isArray(o.cards) ? o.cards : []) {
      if (typeof c === 'string') {
        const n = c.trim().slice(0, DECK_LIMITS.name);
        if (n) add(n, undefined, 1);
      } else if (c && typeof c === 'object') {
        const co = c as Record<string, unknown>;
        const n = typeof co.name === 'string' ? co.name.trim().slice(0, DECK_LIMITS.name) : '';
        const text = typeof co.text === 'string' && co.text.trim() ? co.text.trim().slice(0, DECK_LIMITS.text) : undefined;
        const count = typeof co.count === 'number' && Number.isFinite(co.count) ? Math.min(60, Math.max(1, Math.floor(co.count))) : 1;
        const cardImage = pickImageRef(co, { keepRelative: true });
        const cardIcon = pickIconRef(co, { keepRelative: true });
        if (n) add(n, text, count, { imageUrl: cardImage, icon: cardIcon });
      }
    }
    if (cards.length === 0) {
      errors.push(`"decks[${i}]" ("${name}") has no usable cards.`);
      return;
    }
    seenDeck.add(id);
    const deckImage = pickImageRef(o, { keepRelative: true });
    const deckIcon = pickIconRef(o, { keepRelative: true });
    decks.push({
      id,
      name,
      ...(deckImage ? { imageUrl: deckImage } : {}),
      ...(deckIcon ? { icon: deckIcon } : {}),
      cards,
    });
  });
  return { decks, errors };
}

export function sanitizeDecks(raw: unknown): DeckDef[] {
  return parseDecks(raw).decks;
}

function idList(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((v): v is string => typeof v === 'string' && v.length > 0 && v.length <= 80).slice(0, DECK_LIMITS.cards)
    : [];
}

/** Cleans `CampaignRecord.deckStates` loaded from storage or a backup. */
export function sanitizeDeckStates(raw: unknown): Record<string, DeckState> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, DeckState> = {};
  for (const [deckId, v] of Object.entries(raw as Record<string, unknown>).slice(0, DECK_LIMITS.decks * 2)) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
    const s = v as Record<string, unknown>;
    out[deckId.slice(0, 120)] = { draw: idList(s.draw), discard: idList(s.discard) };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
