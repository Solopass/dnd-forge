import type { CompendiumEntity } from '../types/compendium';
import { scoreEntity } from './content-quality';
import { normalizeGearName, SRD_WEAPON_ARMOR_WEIGHTS } from './srd-weights';

/**
 * Gaps: the things in a pack that a person (or an AI) can fill in cheaply: missing class lists,
 * weights, activities, images. Built on `scoreEntity`; one compact row per entry and gap, never the
 * whole entry. Used by the Gaps tab and by `bun run content:gaps`. Pure.
 */

export const GAP_CODES = [
  'spell-no-classes',
  'spell-no-activity',
  'item-no-weight',
  'no-image',
  'unknown-modifier-target',
  'unknown-formula-token',
  'damage-no-type',
  'cantrip-no-scaling',
  'heal-no-mod',
  'spell-no-upcast',
  'weapon-no-properties',
  'activity-type-mismatch',
  'feat-no-type',
  'feat-prereq-text-only',
] as const;
export type GapCode = (typeof GAP_CODES)[number];

export interface GapRow {
  id: string;
  category: string;
  name: string;
  code: string;
  /** The few fields that help fill this gap, as one short line. */
  detail: string;
  packId?: string;
}

const flat = (s: string): string => s.replace(/\s+/g, ' ').trim();
const snippet = (e: CompendiumEntity, n: number): string => flat(e.entries.join(' ')).slice(0, n);

/** A base item guess for a weight ("greatsword 6 lb") from the SRD table, or ''. */
export function baseItemGuess(name: string): string {
  const words = normalizeGearName(name).split(' ');
  // "Flame Greatsword" -> try the whole name, then ever shorter endings ("greatsword")
  for (let i = 0; i < words.length; i++) {
    const key = words.slice(i).join(' ');
    const w = SRD_WEAPON_ARMOR_WEIGHTS[key];
    if (w !== undefined) return `base guess: ${key} ${w} lb`;
  }
  return '';
}

/** The fields relevant to one gap code, kept short (about 200 characters of text at most). */
export function gapDetail(e: CompendiumEntity, code: string, message = ''): string {
  switch (code) {
    case 'spell-no-classes':
    case 'spell-no-activity':
      return flat(`L${e.spellLevel ?? '?'}${e.castingTime ? ` ${e.castingTime}` : ''}${e.range ? ` range ${e.range}` : ''} | ${snippet(e, 200)}`);
    case 'item-no-weight': {
      const guess = baseItemGuess(e.name);
      return flat(`${e.category}${guess ? ` | ${guess}` : ''} | ${snippet(e, 80)}`);
    }
    case 'no-image':
      return e.category;
    default:
      return flat(message || snippet(e, 100));
  }
}

/** One row per (entry, gap code). `codes` limits which gaps count (default: GAP_CODES). */
export function findGapRows(entities: readonly CompendiumEntity[], codes: readonly string[] = GAP_CODES): GapRow[] {
  const wanted = new Set(codes);
  const rows: GapRow[] = [];
  for (const e of entities) {
    for (const issue of scoreEntity(e).issues) {
      if (!wanted.has(issue.code)) continue;
      rows.push({
        id: e.id,
        category: e.category,
        name: e.name,
        code: issue.code,
        detail: gapDetail(e, issue.code, issue.message),
        ...(e.packId ? { packId: e.packId } : {}),
      });
    }
  }
  return rows;
}

/** Counts per code. */
export function countGaps(rows: readonly GapRow[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) out[r.code] = (out[r.code] ?? 0) + 1;
  return out;
}

/** The entry with a weight set (for a content fix). */
export function withWeight(e: CompendiumEntity, weight: number): CompendiumEntity {
  return { ...structuredClone(e), weight };
}

/** The entry with a class added to its class list (for a content fix). */
export function withClass(e: CompendiumEntity, cls: string): CompendiumEntity {
  const key = cls.trim().toLowerCase();
  const classes = [...new Set([...(e.classes ?? []).map((c) => c.toLowerCase()), key])].sort();
  return { ...structuredClone(e), classes };
}

/** One line per gap: `id | category | name | code | detail`. */
export function formatGapLine(r: GapRow): string {
  return [r.id, r.category, r.name, r.code, r.detail].map((s) => s.replace(/\|/g, '/')).join(' | ');
}
