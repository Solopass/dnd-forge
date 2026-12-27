/** Per-character macros: a named dice expression ("Sneak attack" = 3d6) or an optional multi-step command script. Pure engine file. */
import { parseCommandScript } from './command-api';

export interface CharacterMacro {
  id: string;
  label: string;
  expr: string;
  /** Optional multi-step command script (JSON array or line-by-line DSL). When set, clicking runs the script instead of rolling `expr`. */
  script?: string;
}

export const MACRO_LIMITS = { count: 30, label: 40, expr: 60 } as const;

const TERM = '(?:\\d{0,3}d\\d{1,4}(?:k[hl]\\d{1,3})?|\\d{1,5})';
const EXPR_RE = new RegExp(`^[+-]?${TERM}(?:[+-]${TERM})*$`, 'i');

/** True for plain dice math the roller understands: "1d20+5", "2d6+1d4+3", "4d6kh3", "10". */
export function isValidMacroExpression(raw: string): boolean {
  const e = raw.replace(/\s+/g, '');
  return e.length > 0 && e.length <= MACRO_LIMITS.expr && EXPR_RE.test(e);
}

export function cleanMacroExpression(raw: string): string {
  return raw.replace(/\s+/g, '').toLowerCase();
}

/** Cleans the `macros` field of a loaded or imported sheet; undefined when nothing valid is left. */
export function sanitizeMacros(raw: unknown): CharacterMacro[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: CharacterMacro[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, MACRO_LIMITS.count)) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const label = typeof o.label === 'string' ? o.label.trim().slice(0, MACRO_LIMITS.label) : '';
    const id = typeof o.id === 'string' && o.id.trim() ? o.id.trim().slice(0, 60) : '';
    if (!label || !id || seen.has(id)) continue;
    if (typeof o.script === 'string' && o.script.trim()) {
      if (!parseCommandScript(o.script).ok) continue;
      seen.add(id);
      out.push({ id, label, expr: '', script: o.script });
      continue;
    }
    const expr = typeof o.expr === 'string' ? cleanMacroExpression(o.expr) : '';
    if (!isValidMacroExpression(expr)) continue;
    seen.add(id);
    out.push({ id, label, expr });
  }
  return out.length > 0 ? out : undefined;
}

export type MacroDraft = { ok: true; macro: CharacterMacro } | { ok: false; error: string };

/** Builds a new dice macro from what the user typed; `id` comes from the caller (no randomness in the engine). */
export function makeMacro(id: string, label: string, expr: string): MacroDraft {
  const l = label.trim().slice(0, MACRO_LIMITS.label);
  if (!l) return { ok: false, error: 'Give the macro a name.' };
  const e = cleanMacroExpression(expr);
  if (!isValidMacroExpression(e)) return { ok: false, error: 'Use dice math like 2d6+3 or 1d20+5.' };
  return { ok: true, macro: { id, label: l, expr: e } };
}

/** Builds a new multi-step command-script macro; validates the script with `parseCommandScript`. */
export function makeScriptMacro(id: string, label: string, script: string): MacroDraft {
  const l = label.trim().slice(0, MACRO_LIMITS.label);
  if (!l) return { ok: false, error: 'Give the macro a name.' };
  const parsed = parseCommandScript(script);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  return { ok: true, macro: { id, label: l, expr: '', script: script.trim() } };
}
