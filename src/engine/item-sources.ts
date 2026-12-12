import type { CompendiumEntity } from '../types/compendium';

/**
 * Where a sheet item (feature, spell, gear) came from: a class level, a subclass, the species. Explain-only,
 * like `proficiencySources`: it never adds or removes anything, it only names the cause for the action rows.
 * Old sheets have none and show nothing (no guessing from names).
 */
export interface ItemSource {
  /** Sheet item id (the copy on the sheet, not the compendium id when they differ, e.g. `<id>#2`). */
  itemId: string;
  kind: 'class' | 'subclass' | 'species';
  /** "Fighter", "Champion", "Dwarf". */
  label: string;
  /** Class level that gave it, when known. */
  level?: number;
}

const KINDS = new Set(['class', 'subclass', 'species']);
const MAX_ENTRIES = 400;

/** Cleans the list from an import, a backup or a received sheet: bad entries dropped, one per item, capped. */
export function sanitizeItemSources(raw: unknown): ItemSource[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: ItemSource[] = [];
  const seen = new Set<string>();
  for (const e of raw) {
    if (out.length >= MAX_ENTRIES) break;
    if (!e || typeof e !== 'object') continue;
    const r = e as Record<string, unknown>;
    if (typeof r.itemId !== 'string' || !r.itemId.trim() || seen.has(r.itemId)) continue;
    if (typeof r.kind !== 'string' || !KINDS.has(r.kind)) continue;
    if (typeof r.label !== 'string' || !r.label.trim()) continue;
    const entry: ItemSource = { itemId: r.itemId.slice(0, 120), kind: r.kind as ItemSource['kind'], label: r.label.trim().slice(0, 60) };
    if (typeof r.level === 'number' && Number.isInteger(r.level) && r.level >= 1 && r.level <= 20) entry.level = r.level;
    seen.add(r.itemId);
    out.push(entry);
  }
  return out.length > 0 ? out : undefined;
}

/** Adds sources for items (one per item: the first one recorded stays). */
export function withItemSources(current: readonly ItemSource[] | undefined, add: readonly ItemSource[]): ItemSource[] | undefined {
  const out = [...(current ?? [])];
  for (const s of add) {
    if (!out.some((o) => o.itemId === s.itemId)) out.push(s);
  }
  return out.length > 0 ? out : undefined;
}

/** The list without these items (an item left the sheet). */
export function withoutItemSources(current: readonly ItemSource[] | undefined, itemIds: ReadonlySet<string>): ItemSource[] | undefined {
  if (!current) return undefined;
  const out = current.filter((s) => !itemIds.has(s.itemId));
  return out.length > 0 ? out : undefined;
}

/**
 * The short source text for a sheet item ("from Fighter 2", "granted by Magic Initiate", "from pack naruto"),
 * or undefined when nothing recorded says. `grantedBy` (a feat's spell) names the feat that is on the sheet.
 */
export function itemSourceText(
  item: Pick<CompendiumEntity, 'id' | 'grantedBy' | 'packId'>,
  sheetItems: readonly Pick<CompendiumEntity, 'id' | 'name' | 'customName'>[],
  sources: readonly ItemSource[] | undefined
): string | undefined {
  if (item.grantedBy) {
    const granter = sheetItems.find((i) => i.id === item.grantedBy);
    if (granter) return `granted by ${granter.name}`;
  }
  const s = sources?.find((x) => x.itemId === item.id);
  if (s) return `from ${s.label}${s.level ? ` ${s.level}` : ''}`;
  if (item.packId) return `from pack ${item.packId}`;
  return undefined;
}

/** For a sheet update: the `itemSources` key with `add` recorded and `removedIds` dropped, or nothing when there is nothing to change. */
export function itemSourcesPatch(
  current: readonly ItemSource[] | undefined,
  add: readonly ItemSource[],
  removedIds: ReadonlySet<string> = new Set()
): { itemSources?: ItemSource[] } {
  if (add.length === 0 && !(current ?? []).some((s) => removedIds.has(s.itemId))) return {};
  const next = withItemSources(withoutItemSources(current, removedIds), add);
  return { itemSources: next };
}
