import type { InstalledPack } from '../types/pack';

/**
 * Homebrew class spell lists live in one local pseudo-pack record (Dexie `packs` table, so they are
 * backed up with everything else and `buildPackSpellListIndex` already reads them). It has no
 * repo and no entities; the Packs panel hides it.
 */
export const HOMEBREW_LISTS_PACK_ID = 'my-spell-lists';

export function isHomebrewListsPack(pack: { id: string }): boolean {
  return pack.id === HOMEBREW_LISTS_PACK_ID;
}

/** Lower-case class key; spaces collapse to single spaces. */
export function normalizeClassKey(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Trims, drops empties and duplicates (case-insensitive), keeps the first spelling. */
export function cleanSpellNames(names: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const n of names) {
    const t = n.trim();
    const k = t.toLowerCase();
    if (t && !seen.has(k)) {
      seen.add(k);
      out.push(t);
    }
  }
  return out;
}

/** Returns the pseudo-pack with `cls` set to `spells` (an empty list removes the class). */
export function withSpellList(
  existing: InstalledPack | undefined,
  cls: string,
  spells: readonly string[],
  now: string = new Date().toISOString()
): InstalledPack {
  const key = normalizeClassKey(cls);
  const lists: Record<string, string[]> = { ...(existing?.spellLists ?? {}) };
  const cleaned = cleanSpellNames(spells);
  if (!key) throw new Error('Pick or type a class name first.');
  if (cleaned.length === 0) delete lists[key];
  else lists[key] = cleaned;
  return {
    id: HOMEBREW_LISTS_PACK_ID,
    name: 'My class spell lists',
    version: '1',
    repo: '',
    ref: '',
    installedAt: existing?.installedAt ?? now,
    spellLists: lists,
  };
}

/**
 * JSON for the `spellLists` field of a `pack.json`. Paste it into the manifest, or send it with
 * `bun run content:patch` ({"spellLists": ...}). 2-space indent and a trailing newline.
 */
export function exportSpellListsJson(lists: Record<string, readonly string[]>): string {
  const sorted: Record<string, string[]> = {};
  for (const k of Object.keys(lists).sort()) sorted[k] = cleanSpellNames(lists[k] ?? []);
  return `${JSON.stringify({ spellLists: sorted }, null, 2)}\n`;
}

/** Spell lists from every installed pack, merged per class (for showing what a class already has). */
export function mergedSpellLists(packs: readonly InstalledPack[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const p of packs) {
    for (const [k, v] of Object.entries(p.spellLists ?? {})) out[k] = cleanSpellNames([...(out[k] ?? []), ...v]);
  }
  return out;
}
