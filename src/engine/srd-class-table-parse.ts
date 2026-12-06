/**
 * Turns SRD class level data (the 5e-bits SRD API format: `/api/<2014|2024>/classes/<class>/levels`) into
 * plain number columns, one array of 20 values (levels 1-20) per column. Used by
 * `scripts/srd-class-tables.ts` to write the reference fixture the class table tests compare against.
 * Pure: no fetch, no file access. Never guesses: a missing or odd value is reported as a problem.
 */

export type SrdColumns = Record<string, number[]>;

export interface SrdParseResult {
  columns: SrdColumns;
  /** Things that stopped a column from being written (wrong level count, a missing value, a value that is not a number). */
  problems: string[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A cell value as a number: a plain number, or a dice object's count ({dice_count: 3, dice_value: 6} -> 3). */
function cellNumber(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (isRecord(v) && typeof v.dice_count === 'number') return v.dice_count;
  return undefined;
}

/** Extra column for dice objects: the die size ({dice_count: 1, dice_value: 6} -> 6 in `<key>_die`). */
function cellDie(v: unknown): number | undefined {
  return isRecord(v) && typeof v.dice_value === 'number' ? v.dice_value : undefined;
}

/**
 * Columns from one class's level list. Subclass rows (entries with a `subclass`) are skipped; the class rows
 * must be exactly levels 1-20. Columns come from `class_specific` and `spellcasting`, plus `prof_bonus`.
 * A column is written only when all 20 levels have a number for it.
 */
export function srdLevelsToColumns(className: string, levels: unknown): SrdParseResult {
  const problems: string[] = [];
  if (!Array.isArray(levels)) return { columns: {}, problems: [`${className}: level data is not a list`] };
  const rows = levels.filter((r): r is Record<string, unknown> => isRecord(r) && r.subclass === undefined);
  const byLevel = new Map<number, Record<string, unknown>>();
  for (const r of rows) {
    const lv = r.level;
    if (typeof lv !== 'number' || !Number.isInteger(lv) || lv < 1 || lv > 20) {
      problems.push(`${className}: a row has level ${JSON.stringify(lv)}`);
      continue;
    }
    if (byLevel.has(lv)) problems.push(`${className}: level ${lv} appears twice`);
    byLevel.set(lv, r);
  }
  const missingLevels = Array.from({ length: 20 }, (_, i) => i + 1).filter((lv) => !byLevel.has(lv));
  if (missingLevels.length) return { columns: {}, problems: [...problems, `${className}: missing levels ${missingLevels.join(', ')}`] };

  // Every cell, by column key, for levels 1-20.
  const cells = new Map<string, unknown[]>();
  const put = (key: string, lv: number, v: unknown) => {
    const arr = cells.get(key) ?? new Array<unknown>(20).fill(undefined);
    arr[lv - 1] = v;
    cells.set(key, arr);
  };
  for (let lv = 1; lv <= 20; lv++) {
    const r = byLevel.get(lv)!;
    put('prof_bonus', lv, r.prof_bonus);
    for (const group of ['class_specific', 'spellcasting'] as const) {
      const g = r[group];
      if (!isRecord(g)) continue;
      for (const [k, v] of Object.entries(g)) put(k, lv, v);
    }
  }

  const columns: SrdColumns = {};
  for (const key of [...cells.keys()].sort()) {
    const raw = cells.get(key)!;
    const nums = raw.map(cellNumber);
    const bad = nums.findIndex((n) => n === undefined);
    if (bad >= 0) {
      problems.push(`${className}.${key}: level ${bad + 1} has ${JSON.stringify(raw[bad])}, column skipped`);
      continue;
    }
    columns[key] = nums as number[];
    const dice = raw.map(cellDie);
    if (dice.every((d) => d !== undefined)) columns[`${key}_die`] = dice as number[];
  }
  return { columns, problems };
}

/** Pact Magic as two columns (slot count, slot level) from the per-level slot columns of a pact caster. */
export function pactColumns(columns: SrdColumns): { pact_slots: number[]; pact_slot_level: number[] } | undefined {
  const slotKeys = Array.from({ length: 9 }, (_, i) => `spell_slots_level_${i + 1}`).filter((k) => columns[k]);
  if (slotKeys.length === 0) return undefined;
  const pact_slots: number[] = [];
  const pact_slot_level: number[] = [];
  for (let i = 0; i < 20; i++) {
    const filled = slotKeys.map((k, idx) => ({ level: idx + 1, n: columns[k]![i]! })).filter((s) => s.n > 0);
    if (filled.length !== 1) return undefined; // not a pact table: more than one slot level in a row
    pact_slots.push(filled[0]!.n);
    pact_slot_level.push(filled[0]!.level);
  }
  return { pact_slots, pact_slot_level };
}

/** The fixture file text: stable order, one line per column, so a rerun with the same data changes nothing. */
export function renderFixture(
  tables: Record<string, Record<string, SrdColumns>>,
  meta: { source: string; fetched: string; problems: string[] }
): string {
  const lines: string[] = [
    '/**',
    ' * SRD class table columns, levels 1-20 (index 0 = level 1). Written by `bun run srd:class-tables`; do not edit by hand.',
    ` * Source: ${meta.source}`,
    ` * Data fetched: ${meta.fetched}`,
    ' * Contains material from the System Reference Document 5.1 and 5.2 by Wizards of the Coast LLC,',
    ' * licensed under CC-BY-4.0 (https://creativecommons.org/licenses/by/4.0/). Numbers only, no rules text.',
    ' * Values as the source gives them: 2014 "unlimited" rages are 9999; dice columns hold the dice count',
    ' * and `<column>_die` the die size.',
    ' */',
    'export const SRD_CLASS_TABLES: Record<string, Record<string, Record<string, readonly number[]>>> = {',
  ];
  for (const ruleset of Object.keys(tables).sort()) {
    lines.push(`  '${ruleset}': {`);
    const classes = tables[ruleset]!;
    for (const cls of Object.keys(classes).sort()) {
      lines.push(`    ${cls}: {`);
      const cols = classes[cls]!;
      for (const key of Object.keys(cols).sort()) lines.push(`      ${key}: [${cols[key]!.join(', ')}],`);
      lines.push('    },');
    }
    lines.push('  },');
  }
  lines.push('};', '');
  lines.push('/** Columns the script could not write (reported, never guessed). */');
  lines.push(`export const SRD_CLASS_TABLE_PROBLEMS: readonly string[] = ${JSON.stringify(meta.problems, null, 2)};`, '');
  return lines.join('\n');
}
