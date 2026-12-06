import { describe, expect, it } from 'vitest';
import { pactColumns, renderFixture, srdLevelsToColumns } from '../srd-class-table-parse';
import { SRD_CLASS_TABLES, SRD_CLASS_TABLE_PROBLEMS } from './fixtures/srd-class-tables';

/** Synthetic level rows in the 5e-bits shape (not real SRD data). */
const rows = (fn: (lv: number) => Record<string, unknown>) => Array.from({ length: 20 }, (_, i) => ({ level: i + 1, prof_bonus: 2, ...fn(i + 1) }));

describe('srdLevelsToColumns', () => {
  it('reads class_specific and spellcasting numbers into 20-value columns, and dice objects into count + die', () => {
    const r = srdLevelsToColumns('test', rows((lv) => ({ class_specific: { uses: lv, burst: { dice_count: lv, dice_value: 8 } }, spellcasting: { cantrips_known: 3 } })));
    expect(r.problems).toEqual([]);
    expect(r.columns.uses).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(r.columns.burst?.[4]).toBe(5);
    expect(r.columns.burst_die).toEqual(new Array(20).fill(8));
    expect(r.columns.cantrips_known).toEqual(new Array(20).fill(3));
    expect(r.columns.prof_bonus).toHaveLength(20);
  });
  it('skips subclass rows and reports a missing level or a non-number instead of guessing', () => {
    const data = [...rows((lv) => ({ class_specific: { uses: lv === 7 ? 'lots' : 1 } })), { level: 3, subclass: { index: 'x' }, class_specific: { uses: 99 } }];
    const r = srdLevelsToColumns('test', data);
    expect(r.columns.uses).toBeUndefined();
    expect(r.problems).toEqual(['test.uses: level 7 has "lots", column skipped']);
    const short = srdLevelsToColumns('test', rows(() => ({})).slice(0, 19));
    expect(short.problems).toEqual(['test: missing levels 20']);
    expect(srdLevelsToColumns('test', { nope: 1 }).problems).toEqual(['test: level data is not a list']);
  });
});

describe('pactColumns', () => {
  it('turns one filled slot level per row into slot count and slot level', () => {
    const cols: Record<string, number[]> = {};
    for (let s = 1; s <= 9; s++) cols[`spell_slots_level_${s}`] = Array.from({ length: 20 }, (_, i) => (Math.min(5, Math.ceil((i + 1) / 2)) === s ? (i >= 10 ? 3 : 2) : 0));
    expect(pactColumns(cols)?.pact_slot_level.slice(0, 6)).toEqual([1, 1, 2, 2, 3, 3]);
    expect(pactColumns(cols)?.pact_slots[10]).toBe(3);
    cols.spell_slots_level_1![0] = 4;
    cols.spell_slots_level_2![0] = 1; // two slot levels in one row: not pact magic
    expect(pactColumns(cols)).toBeUndefined();
  });
});

describe('renderFixture', () => {
  it('is stable and carries the CC-BY attribution', () => {
    const text = renderFixture({ '2014': { test: { b: [1], a: [2] } } }, { source: 'synthetic', fetched: '2026-01-01', problems: [] });
    expect(text).toContain('CC-BY-4.0');
    expect(text.indexOf('a: [2]')).toBeLessThan(text.indexOf('b: [1]'));
    expect(renderFixture({ '2014': { test: { a: [2], b: [1] } } }, { source: 'synthetic', fetched: '2026-01-01', problems: [] })).toBe(text);
  });
});

describe('the committed fixture', () => {
  it('has all twelve SRD classes for both rulesets, 20 levels per column, and only the known skipped columns', () => {
    for (const ruleset of ['2014', '2024']) {
      expect(Object.keys(SRD_CLASS_TABLES[ruleset] ?? {})).toHaveLength(12);
      for (const cols of Object.values(SRD_CLASS_TABLES[ruleset]!)) for (const col of Object.values(cols)) expect(col).toHaveLength(20);
    }
    expect(SRD_CLASS_TABLE_PROBLEMS.every((p) => /wild_shape_(fly|swim)|creating_spell_slots/.test(p))).toBe(true);
  });
  it('agrees with numbers already checked by hand (Rage damage, Sneak Attack dice)', () => {
    expect(SRD_CLASS_TABLES['2014']!.barbarian!.rage_damage_bonus).toEqual([2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4]);
    expect(SRD_CLASS_TABLES['2024']!.rogue!.sneak_attack).toEqual(Array.from({ length: 20 }, (_, i) => Math.ceil((i + 1) / 2)));
  });
});
