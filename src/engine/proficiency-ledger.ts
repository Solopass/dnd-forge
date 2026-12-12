import type { ProficiencySource } from '../types/character';
import type { BreakdownSource } from '../types/breakdown';

/** The proficiency ledger: explains where a proficiency or expertise came from, never changes one. Pure. */

const TYPES: ReadonlySet<string> = new Set(['skill', 'save', 'tool', 'armor', 'weapon']);
const KINDS: ReadonlySet<string> = new Set(['class', 'species', 'background', 'feat', 'manual']);
const GRANTS: ReadonlySet<string> = new Set(['proficiency', 'expertise']);
const MAX_ENTRIES = 200;

/** Cleans a ledger from an import, a backup or a received sheet: bad entries are dropped, the list is capped. */
export function sanitizeProficiencySources(raw: unknown): ProficiencySource[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: ProficiencySource[] = [];
  for (const e of raw) {
    if (out.length >= MAX_ENTRIES) break;
    if (!e || typeof e !== 'object') continue;
    const r = e as Record<string, unknown>;
    if (typeof r.type !== 'string' || !TYPES.has(r.type)) continue;
    if (typeof r.kind !== 'string' || !KINDS.has(r.kind)) continue;
    if (typeof r.grants !== 'string' || !GRANTS.has(r.grants)) continue;
    if (typeof r.target !== 'string' || !r.target.trim()) continue;
    if (typeof r.label !== 'string' || !r.label.trim()) continue;
    const entry: ProficiencySource = {
      id: typeof r.id === 'string' && r.id ? r.id.slice(0, 160) : `${r.kind}:${r.type}:${r.target}:${r.grants}:${out.length}`.slice(0, 160),
      type: r.type as ProficiencySource['type'],
      target: r.target.trim().slice(0, 60),
      grants: r.grants as ProficiencySource['grants'],
      kind: r.kind as ProficiencySource['kind'],
      label: r.label.trim().slice(0, 80),
    };
    if (typeof r.itemId === 'string' && r.itemId) entry.itemId = r.itemId.slice(0, 120);
    if (typeof r.level === 'number' && Number.isInteger(r.level) && r.level >= 1 && r.level <= 40) entry.level = r.level;
    out.push(entry);
  }
  return out.length > 0 ? out : undefined;
}

export interface ProficiencyGrant {
  type: ProficiencySource['type'];
  target: string;
  grants?: ProficiencySource['grants'];
}

/** Ledger entries for one source (a class, a background, a feat...) and what it gave. */
export function proficiencyEntries(
  kind: ProficiencySource['kind'],
  label: string,
  gave: ProficiencyGrant[],
  extra: { itemId?: string; level?: number; idPrefix?: string } = {}
): ProficiencySource[] {
  return gave.map((g) => {
    const grants = g.grants ?? 'proficiency';
    return {
      id: `${extra.idPrefix ?? `${kind}:${label}`}:${g.type}:${g.target.toLowerCase()}:${grants}`,
      type: g.type,
      target: g.target,
      grants,
      kind,
      label,
      ...(extra.itemId ? { itemId: extra.itemId } : {}),
      ...(extra.level ? { level: extra.level } : {}),
    };
  });
}

/** The sheet's ledger with new entries added (entries with the same id are replaced). */
export function withProficiencyLedger(current: ProficiencySource[] | undefined, added: ProficiencySource[]): ProficiencySource[] | undefined {
  if (added.length === 0) return current;
  const ids = new Set(added.map((e) => e.id));
  return [...(current ?? []).filter((e) => !ids.has(e.id)), ...added];
}

/** The ledger without the entries a feat (by sheet id) wrote; undefined when nothing is left. */
export function withoutFeatProficiencies(current: ProficiencySource[] | undefined, itemId: string): ProficiencySource[] | undefined {
  if (!current) return current;
  const left = current.filter((e) => !(e.kind === 'feat' && e.itemId === itemId));
  return left.length > 0 ? left : undefined;
}

/** The ledger without the entries for one skill / save (a hand edit changed it, so the old sources no longer explain it). */
export function withoutProficiencyTarget(current: ProficiencySource[] | undefined, type: ProficiencySource['type'], target: string): ProficiencySource[] | undefined {
  if (!current) return current;
  const left = current.filter((e) => !(e.type === type && e.target.toLowerCase() === target.toLowerCase()));
  return left.length > 0 ? left : undefined;
}

const sameTarget = (e: ProficiencySource, type: ProficiencySource['type'], target: string): boolean => e.type === type && e.target.toLowerCase() === target.toLowerCase();

const NOT_RECORDED = 'not recorded';

const labelOf = (e: ProficiencySource): string => (e.level ? `${e.label} (level ${e.level})` : e.label);

function names(list: ProficiencySource[]): string {
  return [...new Set(list.map(labelOf))].join(', ');
}

/**
 * Where a proficiency (rank 1) or expertise (rank 2) the sheet really has came from, for a breakdown card.
 * `rank` is what the sheet says; the ledger only supplies names, so an entry claiming more than the sheet has is ignored.
 * Two sources for one thing are both listed; what the ledger does not cover is "not recorded".
 */
export function proficiencySourceFor(
  ledger: readonly ProficiencySource[] | undefined,
  type: ProficiencySource['type'],
  target: string,
  rank: 1 | 2
): BreakdownSource {
  const mine = (ledger ?? []).filter((e) => sameTarget(e, type, target));
  const prof = mine.filter((e) => e.grants === 'proficiency');
  const exp = rank === 2 ? mine.filter((e) => e.grants === 'expertise') : [];
  const shown = [...prof, ...exp];
  const kinds = new Set(shown.map((e) => e.kind));
  const kind: BreakdownSource['kind'] = kinds.size === 1 ? ([...kinds][0] as BreakdownSource['kind']) : 'manual';
  const first = shown.find((e) => e.itemId);
  const itemId = first && kinds.size === 1 ? first.itemId : undefined;
  const name =
    rank === 2
      ? `expertise: ${exp.length ? names(exp) : NOT_RECORDED}; proficiency: ${prof.length ? names(prof) : NOT_RECORDED}`
      : prof.length
        ? names(prof)
        : NOT_RECORDED;
  return { kind: prof.length || exp.length ? kind : 'manual', name, ...(itemId ? { itemId } : {}) };
}

/** Names of the sources of a tool / armor / weapon proficiency, or undefined when none is recorded. */
export function listProficiencySources(ledger: readonly ProficiencySource[] | undefined, type: ProficiencySource['type'], target: string): string | undefined {
  const mine = (ledger ?? []).filter((e) => sameTarget(e, type, target) && e.grants === 'proficiency');
  return mine.length ? names(mine) : undefined;
}
