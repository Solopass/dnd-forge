import type { AbilityKey } from '../types/core';
import type { AbilityBonusSource } from '../types/character';

/** The ability-bonus ledger: explains `bonusAbilities`, never changes a score. Pure. */

const ABILITIES: readonly AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const KINDS: ReadonlySet<string> = new Set(['species', 'background', 'asi', 'feat', 'manual']);
const MAX_ENTRIES = 60;

/** Cleans a ledger from an import, a backup or a received sheet: bad entries are dropped, the list is capped. */
export function sanitizeAbilityBonusSources(raw: unknown): AbilityBonusSource[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: AbilityBonusSource[] = [];
  for (const e of raw) {
    if (out.length >= MAX_ENTRIES) break;
    if (!e || typeof e !== 'object') continue;
    const r = e as Record<string, unknown>;
    if (typeof r.ability !== 'string' || !ABILITIES.includes(r.ability as AbilityKey)) continue;
    if (typeof r.kind !== 'string' || !KINDS.has(r.kind)) continue;
    if (typeof r.value !== 'number' || !Number.isInteger(r.value) || r.value === 0 || Math.abs(r.value) > 30) continue;
    if (typeof r.label !== 'string' || !r.label.trim()) continue;
    const entry: AbilityBonusSource = {
      id: typeof r.id === 'string' && r.id ? r.id.slice(0, 120) : `${r.kind}:${r.ability}:${out.length}`,
      ability: r.ability as AbilityKey,
      value: r.value,
      kind: r.kind as AbilityBonusSource['kind'],
      label: r.label.trim().slice(0, 80),
    };
    if (typeof r.itemId === 'string' && r.itemId) entry.itemId = r.itemId.slice(0, 120);
    if (typeof r.level === 'number' && Number.isInteger(r.level) && r.level >= 1 && r.level <= 40) entry.level = r.level;
    out.push(entry);
  }
  return out.length > 0 ? out : undefined;
}

/** A ledger entry for each ability that got points; zero and negative-zero amounts are skipped. */
export function ledgerEntries(
  kind: AbilityBonusSource['kind'],
  label: string,
  gains: Partial<Record<AbilityKey, number>>,
  extra: { itemId?: string; level?: number; idPrefix?: string } = {}
): AbilityBonusSource[] {
  const out: AbilityBonusSource[] = [];
  for (const a of ABILITIES) {
    const value = gains[a] ?? 0;
    if (!value) continue;
    out.push({
      id: `${extra.idPrefix ?? kind}:${a}`,
      ability: a,
      value,
      kind,
      label,
      ...(extra.itemId ? { itemId: extra.itemId } : {}),
      ...(extra.level ? { level: extra.level } : {}),
    });
  }
  return out;
}

/** The sheet's ledger with new entries added (entries with the same id are replaced). */
export function withLedger(current: AbilityBonusSource[] | undefined, added: AbilityBonusSource[]): AbilityBonusSource[] | undefined {
  if (added.length === 0) return current;
  const ids = new Set(added.map((e) => e.id));
  return [...(current ?? []).filter((e) => !ids.has(e.id)), ...added];
}

/** The ledger without the entries a feat (by sheet id) wrote; undefined when nothing is left. */
export function withoutFeatLedger(current: AbilityBonusSource[] | undefined, itemId: string): AbilityBonusSource[] | undefined {
  if (!current) return current;
  const left = current.filter((e) => !(e.kind === 'feat' && e.itemId === itemId));
  return left.length > 0 ? left : undefined;
}
