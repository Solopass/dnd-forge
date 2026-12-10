import { FORMULA_TOKENS, type FormulaToken } from './content-vocabulary';
import type { PartInput } from './stat-breakdown';

/**
 * Splits an attack / damage / DC formula ("@mod + @prof + 1", "1d8 + @mod") into labelled parts, term by term.
 * `resolve` turns one term into text with the tokens filled in (the resolver's own `resolveFormulaVariables`),
 * `evaluate` sums plain numbers, so the parts add up to exactly what the resolver computes. Dice are listed with
 * `applied: 0` and a `display` text; they are not part of the flat total. Pure.
 */
export interface FormulaTokenInfo {
  label: string;
  detail?: string;
}

const TERM = /([+-]?)\s*([^+-]+)/g;

export function formulaParts(
  formula: string,
  resolve: (term: string) => string,
  evaluate: (expr: string) => number,
  describe: (token: FormulaToken) => FormulaTokenInfo | undefined,
  constLabel = 'Flat bonus'
): PartInput[] {
  const parts: PartInput[] = [];
  for (const m of formula.matchAll(TERM)) {
    const negative = m[1] === '-';
    const term = (m[2] ?? '').trim();
    if (!term) continue;
    const resolved = resolve(term);
    if (/\d*d\d/i.test(resolved)) {
      parts.push({ kind: 'base', label: 'Dice', value: 0, applied: 0, display: `${negative ? '-' : ''}${resolved.replace(/\s+/g, '')}` });
      continue;
    }
    const value = (negative ? -1 : 1) * evaluate(resolved);
    const token = FORMULA_TOKENS.find((t) => term.toLowerCase().startsWith(t));
    const info = token ? describe(token) : undefined;
    parts.push({ kind: 'base', label: info?.label ?? constLabel, value, ...(info?.detail ? { detail: info.detail } : {}) });
  }
  return parts;
}
