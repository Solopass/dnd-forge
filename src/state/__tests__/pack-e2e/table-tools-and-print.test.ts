// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { setupStore, useFreshDatabase } from '../storeHarness';
import { buildItemCards, buildMonsterCards, buildSheetModel, buildSpellCards, pickItemsForCards, pickSpellsForCards } from '../../../engine/print-model';
import { rollOnTable } from '../../../engine/roll-tables';
import { createSeededRng } from '../../../engine/encounter-math';
import { CLASS_NAME, PACK_ID, SUBCLASS_NAME, packEntityId } from '../fixtures/everything-pack';
import { createStormcaller, installEverythingPack, packEntities } from './helpers';

// The everything pack in the table tools (roll table, deck) and on paper (sheet, cards).
useFreshDatabase();
afterEach(() => vi.unstubAllGlobals());

const GEAR = ['gust-bow', 'cloud-mail', 'wind-buckler', 'ring-of-still-air', 'thunder-lash', 'static-field', 'spark-flick', 'mending-breeze'].map(packEntityId);
const OMENS = ['A green flash on the horizon.', 'Every rope on deck hums.', 'The birds fly backwards.'];

describe('everything pack: table tools', () => {
  it('the pack table rolls its rows by the dice and the pack deck draws, discards and reshuffles', async () => {
    const h = await setupStore();
    await installEverythingPack(h);
    const table = h.result.current.rollTables.find((t) => t.table.name === 'Storm omens')!;
    expect(table).toMatchObject({ source: 'Everything Pack', editable: false });
    expect(table.key.startsWith(`${PACK_ID}:`)).toBe(true);
    // 1d6 with weights 3, 2, 1: every row can come up, and only those rows
    const seen = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) seen.add(rollOnTable(table.table, createSeededRng(seed))!.text);
    expect([...seen].sort()).toEqual([...OMENS].sort());

    let ok = false;
    act(() => {
      ok = h.result.current.rollTable(table.key);
    });
    expect(ok).toBe(true);
    const rolled = h.result.current.consoleLines.find((l) => l.card && l.text.includes('Storm omens'))!;
    expect(OMENS.some((o) => rolled.text.includes(o))).toBe(true);

    const deck = h.result.current.decks.find((d) => d.deck.name === 'Weather cards')!;
    expect(deck.source).toBe('Everything Pack');
    act(() => {
      h.result.current.shuffleDeck(deck.key);
    });
    // Calm, Squall and two copies of Fog
    expect(h.result.current.deckStates[deck.key]).toMatchObject({ discard: [] });
    expect(h.result.current.deckStates[deck.key]!.draw).toHaveLength(4);
    for (let i = 0; i < 4; i++) {
      act(() => {
        ok = h.result.current.drawFromDeck(deck.key);
      });
      expect(ok).toBe(true);
    }
    expect(h.result.current.deckStates[deck.key]!.draw).toHaveLength(0);
    expect(h.result.current.deckStates[deck.key]!.discard).toHaveLength(4);
    const drawn = h.result.current.consoleLines.filter((l) => l.text.includes('Weather cards') && /Calm|Squall|Fog/.test(l.text));
    expect(drawn.length).toBeGreaterThanOrEqual(4);
    act(() => {
      ok = h.result.current.drawFromDeck(deck.key);
    });
    expect(ok).toBe(false);
    act(() => {
      h.result.current.reshuffleDiscards(deck.key);
    });
    expect(h.result.current.deckStates[deck.key]!.draw).toHaveLength(4);
    expect(h.result.current.deckStates[deck.key]!.discard).toHaveLength(0);
  });
});

describe('everything pack: printing', () => {
  it('the printed sheet has the pack class, its attacks, spells and slots; every pack spell, item and monster makes a card', async () => {
    const h = await setupStore();
    await installEverythingPack(h);
    await createStormcaller(h, GEAR);
    const raw = h.result.current.rawChar;
    const model = buildSheetModel(raw, h.result.current.resolvedSheet, { includeUnprepared: true });

    expect(model.subtitle).toContain(`${CLASS_NAME} (${SUBCLASS_NAME}) 3`);
    expect(model.attacks.map((a) => a.name)).toEqual(['Squall Blade', 'Gust Bow']);
    expect(model.attacks.find((a) => a.name === 'Squall Blade')).toMatchObject({ bonus: '+4', damage: expect.stringContaining('1d8+2') });
    expect(model.features.map((f) => f.name)).toEqual(expect.arrayContaining(['Wind Sense', 'Charged Strike', 'Gale Fury', 'Calm Center']));
    expect(model.inventory.map((i) => i.name)).toEqual(expect.arrayContaining(['Squall Blade', 'Gust Bow', 'Cloud Mail', 'Wind Buckler', 'Ring of Still Air']));
    expect(model.spellcasting).toMatchObject({ ability: expect.stringMatching(/cha/i), saveDc: 13, attackBonus: '+5' });
    expect(model.spellcasting!.slots.map((s) => s.max)).toEqual([4, 2]);
    const printedSpells = model.spellcasting!.levels.flatMap((l) => l.spells.map((s) => s.name));
    expect(printedSpells).toEqual(expect.arrayContaining(['Spark Flick', 'Thunder Lash', 'Mending Breeze', 'Static Field']));

    const complete = (cards: ReturnType<typeof buildSpellCards>) => {
      for (const c of cards) {
        expect(c.title.trim(), c.id).not.toBe('');
        expect(c.body.trim(), c.title).not.toBe('');
      }
    };
    const spellCards = buildSpellCards(pickSpellsForCards(raw, true));
    expect(spellCards.map((c) => c.title).sort()).toEqual(['Mending Breeze', 'Spark Flick', 'Static Field', 'Thunder Lash']);
    complete(spellCards);
    expect(spellCards.find((c) => c.title === 'Thunder Lash')!.stats.map((s) => s.value).join(' ')).toContain('60 feet');

    const itemCards = buildItemCards(pickItemsForCards(raw));
    expect(itemCards.map((c) => c.title)).toEqual(expect.arrayContaining(['Squall Blade', 'Cloud Mail', 'Ring of Still Air']));
    complete(itemCards);

    // every pack item and spell in the compendium, not only the ones on this sheet
    complete(buildSpellCards(packEntities(h).filter((e) => e.category === 'spell')));
    complete(buildItemCards(packEntities(h).filter((e) => ['weapon', 'armor', 'shield', 'gear'].includes(e.category))));

    act(() => {
      h.result.current.spawnMonsterFromCompendium('Gale Wisp', 1);
      h.result.current.spawnMonsterFromCompendium('Storm Hound', 1);
    });
    const monsters = h.result.current.encounter.combatants.filter((c) => c.kind === 'monster' && ['Gale Wisp', 'Storm Hound'].includes(c.name));
    expect(monsters).toHaveLength(2);
    const monsterCards = buildMonsterCards(monsters);
    expect(monsterCards.map((c) => c.title).sort()).toEqual(['Gale Wisp', 'Storm Hound']);
    complete(monsterCards);
    const wisp = monsterCards.find((c) => c.title === 'Gale Wisp')!;
    expect(wisp.stats.map((s) => `${s.label} ${s.value}`).join(' | ')).toMatch(/AC 13/);
    expect(wisp.body).toContain('Shock');
  });
});
