import { describe, expect, it } from 'vitest';
import { analyzePackFiles } from '../import-pipeline';
import { createSeededRng } from '../encounter-math';
import { discardCard, drawCard, parseDecks, reconcileDeckState, reshuffleDiscard, sanitizeDeckStates, shuffleDeck } from '../card-decks';
import { isValidMacroExpression, makeMacro, sanitizeMacros } from '../character-macros';
import { parsePackManifest } from '../pack-manifest';
import { parseRollTables, parseTableFormula, rollOnTable, rollTableProblems, type RollTable } from '../roll-tables';
import {
  BUILTIN_DECKS,
  BUILTIN_ROLL_TABLES,
  HOMEBREW_DECKS_PACK_ID,
  HOMEBREW_TABLES_PACK_ID,
  collectDecks,
  collectRollTables,
  rowsFromText,
  textFromRows,
  withDeck,
  withRollTable,
  withoutDeck,
  withoutRollTable,
} from '../table-tools';

const fixed = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length]!;
};

describe('rollOnTable', () => {
  const table: RollTable = {
    id: 't',
    name: 'T',
    formula: '1d6',
    rows: [
      { weight: 3, text: 'low' },
      { weight: 2, text: 'mid' },
      { weight: 1, text: 'high' },
    ],
  };

  it('maps die results onto rows by weight, starting at the formula minimum', () => {
    const at = (face: number) => rollOnTable(table, fixed((face - 1) / 6 + 0.001))!;
    expect(at(1).text).toBe('low');
    expect(at(3).text).toBe('low');
    expect(at(4).text).toBe('mid');
    expect(at(5).text).toBe('mid');
    expect(at(6).text).toBe('high');
    expect(at(6).roll).toBe(6);
  });

  it('adds the modifier and clamps results outside the rows to the nearest row', () => {
    const t: RollTable = { ...table, formula: '1d6+2' };
    expect(rollOnTable(t, fixed(0.99))!.text).toBe('high');
    const short: RollTable = { ...table, rows: [{ weight: 1, text: 'only' }] };
    expect(rollOnTable(short, fixed(0.99))!.text).toBe('only');
  });

  it('picks by weight with no formula and is repeatable with a seeded rng', () => {
    const t: RollTable = { id: 'w', name: 'W', rows: [{ weight: 1, text: 'a' }, { weight: 9, text: 'b' }] };
    const a = Array.from({ length: 20 }, (_, i) => rollOnTable(t, createSeededRng(i))!.text);
    const b = Array.from({ length: 20 }, (_, i) => rollOnTable(t, createSeededRng(i))!.text);
    expect(a).toEqual(b);
    expect(a.filter((x) => x === 'b').length).toBeGreaterThan(10);
    expect(rollOnTable(t, fixed(0.05))!.roll).toBeUndefined();
  });

  it('returns null for a table with no rows', () => {
    expect(rollOnTable({ id: 'e', name: 'E', rows: [] }, fixed(0.5))).toBeNull();
  });

  it('parses formulas and flags weights that do not fill the range', () => {
    expect(parseTableFormula('2d6+1')).toMatchObject({ min: 3, max: 13 });
    expect(parseTableFormula('d20')).toBeNull();
    expect(parseTableFormula('1d20; drop')).toBeNull();
    expect(rollTableProblems(table)).toEqual([]);
    expect(rollTableProblems({ ...table, formula: '1d20' })[0]).toMatch(/cover 6 values but 1d20 gives 20/);
  });

  it('the built-in tables fill their formulas exactly', () => {
    for (const t of BUILTIN_ROLL_TABLES) expect(rollTableProblems(t)).toEqual([]);
  });
});

describe('parseRollTables', () => {
  it('cleans rows, defaults ids to a slug and caps text', () => {
    const { tables, errors } = parseRollTables([
      { name: 'Rumors of the Marsh', rows: ['One', { text: 'Two', weight: 2.9 }, { text: '' }, 5, { text: 'x'.repeat(900), weight: -4 }] },
    ]);
    expect(errors).toEqual([]);
    expect(tables[0]!.id).toBe('rumors-of-the-marsh');
    expect(tables[0]!.rows.map((r) => r.weight)).toEqual([1, 2, 1]);
    expect(tables[0]!.rows[2]!.text).toHaveLength(400);
  });

  it('drops bad tables with a message, and warns (not errors) on a short formula', () => {
    const r = parseRollTables([
      'nope',
      { rows: ['a'] },
      { name: 'Empty', rows: [] },
      { name: 'Bad', formula: 'roll it', rows: ['a'] },
      { name: 'Dup', rows: ['a'] },
      { name: 'Dup', rows: ['b'] },
      { name: 'Short', formula: '1d4', rows: ['a', 'b'] },
    ]);
    expect(r.tables.map((t) => t.id)).toEqual(['dup', 'short']);
    expect(r.errors).toHaveLength(5);
    expect(r.warnings[0]).toMatch(/Short/);
  });

  it('rejects a non-array', () => {
    expect(parseRollTables({}).errors).toHaveLength(1);
    expect(parseRollTables(undefined)).toEqual({ tables: [], errors: [], warnings: [] });
  });
});

describe('card decks', () => {
  const { decks } = parseDecks([{ name: 'Fate', cards: ['Sun', { name: 'Moon', text: 'Night.' }, { name: 'Star', count: 2 }] }]);
  const deck = decks[0]!;

  it('expands copies with unique ids', () => {
    expect(deck.cards.map((c) => c.id)).toEqual(['sun', 'moon', 'star', 'star#2']);
    expect(deck.cards[1]!.text).toBe('Night.');
  });

  it('shuffles with a seeded rng and keeps every card once', () => {
    const a = shuffleDeck(deck, createSeededRng(7));
    const b = shuffleDeck(deck, createSeededRng(7));
    expect(a).toEqual(b);
    expect([...a.draw].sort()).toEqual(deck.cards.map((c) => c.id).sort());
    expect(a.discard).toEqual([]);
  });

  it('draws to the top of the discard pile and reports an empty deck', () => {
    let s = shuffleDeck(deck, createSeededRng(1));
    const first = s.draw[0];
    const d = drawCard(s);
    expect(d.cardId).toBe(first);
    expect(d.state.discard[0]).toBe(first);
    s = d.state;
    for (let i = 0; i < 3; i++) s = drawCard(s).state;
    expect(s.draw).toEqual([]);
    expect(drawCard(s)).toEqual({ state: s, cardId: null });
  });

  it('burns the top card and reshuffles the discards under the rest', () => {
    const s0 = shuffleDeck(deck, createSeededRng(3));
    const burned = discardCard(s0);
    expect(burned.draw).toHaveLength(3);
    expect(burned.discard).toEqual([s0.draw[0]]);
    const back = reshuffleDiscard(burned, createSeededRng(3));
    expect(back.draw.slice(0, 3)).toEqual(burned.draw);
    expect(back.draw).toHaveLength(4);
    expect(back.discard).toEqual([]);
  });

  it('reconciles a saved state with an edited deck', () => {
    const stale = { draw: ['gone', 'sun', 'sun'], discard: ['moon'] };
    expect(reconcileDeckState(deck, stale)).toEqual({ draw: ['sun', 'star', 'star#2'], discard: ['moon'] });
    expect(reconcileDeckState(deck, undefined).draw).toHaveLength(4);
  });

  it('drops bad decks and cleans saved states', () => {
    const r = parseDecks([{ name: 'Empty', cards: [] }, { cards: ['a'] }, 3]);
    expect(r.decks).toEqual([]);
    expect(r.errors).toHaveLength(3);
    expect(sanitizeDeckStates({ a: { draw: ['x', 4], discard: 'no' }, b: 7 })).toEqual({ a: { draw: ['x'], discard: [] } });
    expect(sanitizeDeckStates([])).toBeUndefined();
  });

  it('ships a 52-card playing deck with unique ids', () => {
    const cards = BUILTIN_DECKS[0]!.cards;
    expect(cards).toHaveLength(52);
    expect(new Set(cards.map((c) => c.id)).size).toBe(52);
  });
});

describe('character macros', () => {
  it('accepts plain dice math only', () => {
    for (const ok of ['1d20+5', '2d6 + 1d4 + 3', '4d6kh3', '10', '-1d4', '1D20+3']) expect(isValidMacroExpression(ok)).toBe(true);
    for (const bad of ['', 'hello', '1d', '1d20*2', '1d20+', '2d6;alert(1)', 'd']) expect(isValidMacroExpression(bad)).toBe(false);
  });

  it('sanitizes saved macros', () => {
    expect(
      sanitizeMacros([
        { id: 'a', label: ' Sneak ', expr: '3D6' },
        { id: 'a', label: 'Dup', expr: '1d4' },
        { id: 'b', label: '', expr: '1d4' },
        { id: 'c', label: 'Bad', expr: 'cheat' },
        null,
      ])
    ).toEqual([{ id: 'a', label: 'Sneak', expr: '3d6' }]);
    expect(sanitizeMacros('x')).toBeUndefined();
    expect(sanitizeMacros([{ id: 'c', label: 'Bad', expr: 'cheat' }])).toBeUndefined();
  });

  it('makeMacro explains what is wrong', () => {
    expect(makeMacro('m1', 'Hit', '2d6+3')).toEqual({ ok: true, macro: { id: 'm1', label: 'Hit', expr: '2d6+3' } });
    expect(makeMacro('m1', ' ', '2d6')).toMatchObject({ ok: false });
    expect(makeMacro('m1', 'Hit', 'two dice')).toMatchObject({ ok: false });
  });
});

describe('table-tools sources and pseudo-packs', () => {
  const table: RollTable = { id: 'loot', name: 'Loot', rows: [{ weight: 1, text: 'coin' }] };

  it('lists built-ins, homebrew and pack tables with sources', () => {
    const hb = withRollTable(undefined, table, '2026-12-01');
    const pack = { id: 'naruto', name: 'Naruto', version: '1', repo: 'a/b', ref: '', installedAt: 'x', rollTables: [{ id: 'rumor', name: 'Rumor', rows: [{ weight: 1, text: 'r' }] }] };
    const entries = collectRollTables([hb, pack]);
    expect(entries.map((e) => e.key)).toEqual(['builtin:tavern-names', 'builtin:road-weather', `${HOMEBREW_TABLES_PACK_ID}:loot`, 'naruto:rumor']);
    expect(entries.filter((e) => e.editable).map((e) => e.table.id)).toEqual(['loot']);
    expect(entries[3]!.source).toBe('Naruto');
  });

  it('adds, replaces and removes homebrew tables and decks', () => {
    const one = withRollTable(undefined, table, 't0');
    const two = withRollTable(one, { ...table, name: 'Loot 2' }, 't1');
    expect(two.rollTables).toHaveLength(1);
    expect(two.rollTables![0]!.name).toBe('Loot 2');
    expect(two.installedAt).toBe('t0');
    expect(withoutRollTable(two, 'loot').rollTables).toBeUndefined();

    const deck = parseDecks([{ name: 'D', cards: ['a'] }]).decks[0]!;
    const d = withDeck(undefined, deck);
    expect(d.id).toBe(HOMEBREW_DECKS_PACK_ID);
    expect(collectDecks([d]).map((e) => e.key)).toEqual(['builtin:playing-cards', `${HOMEBREW_DECKS_PACK_ID}:d`]);
    expect(withoutDeck(d, 'd').decks).toBeUndefined();
  });

  it('round-trips the one-row-per-line text', () => {
    const rows = rowsFromText('Plain\n3: Heavier\n\n  2 | Pipe style  ');
    expect(rows).toEqual([{ weight: 1, text: 'Plain' }, { weight: 3, text: 'Heavier' }, { weight: 2, text: 'Pipe style' }]);
    expect(rowsFromText(textFromRows(rows))).toEqual(rows);
  });
});

describe('pack.json rollTables and decks', () => {
  const base = { format: 'dnd-forge-pack@1', id: 'p', name: 'P', version: '1', content: ['content/*.json'] };

  it('parses them into the manifest', () => {
    const r = parsePackManifest({ ...base, rollTables: [{ name: 'T', rows: ['a'] }], decks: [{ name: 'D', cards: ['x', 'y'] }] });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.manifest.rollTables?.[0]?.id).toBe('t');
      expect(r.manifest.decks?.[0]?.cards).toHaveLength(2);
    }
  });

  it('reports bad tables and decks as manifest errors', () => {
    const r = parsePackManifest({ ...base, rollTables: [{ name: 'T', rows: [] }], decks: 'no' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toHaveLength(2);
  });
});

describe('pack doctor checks rollTables and decks', () => {
  const manifest = (extra: Record<string, unknown>) => ({
    'pack.json': JSON.stringify({ format: 'dnd-forge-pack@1', id: 'p', name: 'P', version: '1', content: ['content/*.json'], ...extra }),
    'content/a.json': JSON.stringify([]),
  });

  it('reports a broken table as a manifest problem', async () => {
    const a = await analyzePackFiles(manifest({ rollTables: [{ name: 'Empty', rows: [] }] }), 'p');
    expect(a.manifestProblems.join(' ')).toMatch(/Empty.*no usable rows/);
  });

  it('warns when the weights do not fill the dice formula', async () => {
    const a = await analyzePackFiles(manifest({ rollTables: [{ name: 'Short', formula: '1d20', rows: ['a', 'b'] }] }), 'p');
    expect(a.manifestProblems).toEqual([]);
    expect(a.warnings.join(' ')).toMatch(/Short.*cover 2 values but 1d20 gives 20/);
  });
});
