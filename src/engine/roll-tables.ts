/**
 * Rollable tables (random loot, rumors, tavern names...). Pure engine file: randomness comes in as a `rng` function
 * (0 <= n < 1), never `Math.random`, so a test or a replay can fix the result.
 *
 * A table has weighted rows. With a `formula` ("1d20", "2d6", "1d100") the dice are rolled and the result picks the
 * row that covers it: rows cover consecutive values starting at the formula's lowest result, `weight` values each.
 * Without a formula the pick is random in proportion to the weights.
 */

import { pickIconRef, pickImageRef } from './image-ref';

export interface RollTableRow {
  /** How many die values this row covers (or its share of a formula-less roll). Whole number, at least 1. */
  weight: number;
  text: string;
}

export interface RollTable {
  id: string;
  name: string;
  /** Dice formula such as "1d20" or "2d6+1"; leave out to pick by weight alone. */
  formula?: string;
  imageUrl?: string;
  icon?: string;
  rows: RollTableRow[];
}

export interface RollTableResult {
  tableId: string;
  tableName: string;
  rowIndex: number;
  text: string;
  /** The dice total, when the table has a formula. */
  roll?: number;
  formula?: string;
}

export const ROLL_TABLE_LIMITS = { tables: 100, rows: 200, name: 80, text: 400, formula: 20 } as const;

const FORMULA_RE = /^(\d{1,3})d(\d{1,4})([+-]\d{1,4})?$/i;

export interface ParsedFormula {
  count: number;
  sides: number;
  modifier: number;
  min: number;
  max: number;
}

/** "2d6+1" -> counts and range; null when it is not a plain NdS(+/-K) formula. */
export function parseTableFormula(raw: string): ParsedFormula | null {
  const m = FORMULA_RE.exec(raw.replace(/\s+/g, ''));
  if (!m) return null;
  const count = Number.parseInt(m[1]!, 10);
  const sides = Number.parseInt(m[2]!, 10);
  const modifier = m[3] ? Number.parseInt(m[3], 10) : 0;
  if (count < 1 || count > 20 || sides < 2) return null;
  return { count, sides, modifier, min: count + modifier, max: count * sides + modifier };
}

export function totalWeight(rows: readonly RollTableRow[]): number {
  return rows.reduce((sum, r) => sum + r.weight, 0);
}

/** Things wrong with a table (no rows, bad formula, weights that do not fill the formula's range); empty when fine. */
export function rollTableProblems(table: RollTable): string[] {
  const out: string[] = [];
  if (table.rows.length === 0) out.push('has no rows');
  if (table.formula) {
    const f = parseTableFormula(table.formula);
    if (!f) out.push(`formula "${table.formula}" is not NdS or NdS+K`);
    else {
      const span = f.max - f.min + 1;
      const w = totalWeight(table.rows);
      if (w !== span) out.push(`rows cover ${w} values but ${table.formula} gives ${span}`);
    }
  }
  return out;
}

/** Rolls one table. A result outside the rows' coverage lands on the nearest row (first or last). */
export function rollOnTable(table: RollTable, rng: () => number): RollTableResult | null {
  if (table.rows.length === 0) return null;
  const formula = table.formula ? parseTableFormula(table.formula) : null;
  let position: number;
  let roll: number | undefined;
  if (formula) {
    let total = formula.modifier;
    for (let i = 0; i < formula.count; i++) total += Math.floor(rng() * formula.sides) + 1;
    roll = total;
    position = total - formula.min;
  } else {
    position = Math.floor(rng() * totalWeight(table.rows));
  }
  position = Math.max(0, position);
  let rowIndex = table.rows.length - 1;
  let acc = 0;
  for (let i = 0; i < table.rows.length; i++) {
    acc += table.rows[i]!.weight;
    if (position < acc) {
      rowIndex = i;
      break;
    }
  }
  return {
    tableId: table.id,
    tableName: table.name,
    rowIndex,
    text: table.rows[rowIndex]!.text,
    ...(roll !== undefined ? { roll } : {}),
    ...(table.formula ? { formula: table.formula } : {}),
  };
}

export function slugifyTableText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function cleanRows(raw: unknown): RollTableRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: RollTableRow[] = [];
  for (const item of raw.slice(0, ROLL_TABLE_LIMITS.rows)) {
    if (typeof item === 'string') {
      const text = item.trim().slice(0, ROLL_TABLE_LIMITS.text);
      if (text) rows.push({ weight: 1, text });
    } else if (item && typeof item === 'object') {
      const o = item as Record<string, unknown>;
      const text = typeof o.text === 'string' ? o.text.trim().slice(0, ROLL_TABLE_LIMITS.text) : '';
      const w = typeof o.weight === 'number' && Number.isFinite(o.weight) ? Math.floor(o.weight) : 1;
      if (text) rows.push({ weight: Math.min(1000, Math.max(1, w)), text });
    }
  }
  return rows;
}

/**
 * Cleans a `rollTables` array from a pack.json, a backup or a pasted file. Bad tables are dropped and named in `errors`
 * (no usable rows, a duplicate id, a bad formula). Ids default to a slug of the name. A formula whose range the weights
 * do not fill is kept and named in `warnings` (rolls outside the rows land on the first or last row).
 */
export function parseRollTables(raw: unknown): { tables: RollTable[]; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (raw === undefined) return { tables: [], errors, warnings };
  if (!Array.isArray(raw)) return { tables: [], errors: ['"rollTables" must be an array of tables.'], warnings };
  const tables: RollTable[] = [];
  const seen = new Set<string>();
  raw.slice(0, ROLL_TABLE_LIMITS.tables).forEach((item, i) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      errors.push(`"rollTables[${i}]" must be an object with "name" and "rows".`);
      return;
    }
    const o = item as Record<string, unknown>;
    const name = typeof o.name === 'string' ? o.name.trim().slice(0, ROLL_TABLE_LIMITS.name) : '';
    if (!name) {
      errors.push(`"rollTables[${i}]" needs a "name".`);
      return;
    }
    const id = typeof o.id === 'string' && o.id.trim() ? slugifyTableText(o.id) : slugifyTableText(name);
    if (!id || seen.has(id)) {
      errors.push(`"rollTables[${i}]" ("${name}") has a duplicate or empty id.`);
      return;
    }
    const rows = cleanRows(o.rows);
    if (rows.length === 0) {
      errors.push(`"rollTables[${i}]" ("${name}") has no usable rows.`);
      return;
    }
    const formulaRaw = typeof o.formula === 'string' ? o.formula.replace(/\s+/g, '').slice(0, ROLL_TABLE_LIMITS.formula) : '';
    if (formulaRaw && !parseTableFormula(formulaRaw)) {
      errors.push(`"rollTables[${i}]" ("${name}"): formula "${formulaRaw}" is not NdS or NdS+K.`);
      return;
    }
    const imageUrl = pickImageRef(o, { keepRelative: true });
    const icon = pickIconRef(o, { keepRelative: true });
    const table: RollTable = {
      id,
      name,
      ...(formulaRaw ? { formula: formulaRaw } : {}),
      ...(imageUrl ? { imageUrl } : {}),
      ...(icon ? { icon } : {}),
      rows,
    };
    const mismatch = rollTableProblems(table).find((p) => p.startsWith('rows cover'));
    if (mismatch) warnings.push(`"rollTables[${i}]" ("${name}"): ${mismatch}; rolls outside the rows land on the first or last row.`);
    seen.add(id);
    tables.push(table);
  });
  return { tables, errors, warnings };
}

/** Same cleaning without the error list, for data already stored. */
export function sanitizeRollTables(raw: unknown): RollTable[] {
  return parseRollTables(raw).tables;
}
