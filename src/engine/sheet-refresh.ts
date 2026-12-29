import type { CompendiumEntity } from '../types/compendium';
import { diffEntities, entityIdForSheetItem, type FieldChange } from './content-fixes';

/**
 * "Refresh from compendium": a sheet item is a copy made when it was added. When the compendium
 * entry changes later (an approved content fix, a pack update, a better built-in value) the copy
 * keeps the old values until the player asks. Pure helpers: no React, DOM or IndexedDB.
 */

/** Sheet-only state the player owns (and `grantedBy`, the record of which feat gave a spell, which the row label reads): never overwritten, never shown as a difference. */
export const PLAYER_FIELDS = ['equipped', 'prepared', 'effectActive', 'excludeFromSpellLimits', 'attuned', 'quantity', 'container', 'magicBonus', 'customName', 'grantedBy'] as const;

/** What a feat's grant sets on a spell copy (see `applyFeat`): kept, and never a difference, while the copy has `grantedBy`. The compendium entry has none of these. */
const GRANT_FIELDS = ['grantedBy', 'castingAbility', 'freeCast', 'alwaysPrepared'] as const;
const isGrantPath = (path: string) => GRANT_FIELDS.some((k) => path === k || path.startsWith(`${k}.`));

/** Bookkeeping that changes with every pack update without changing what the item does. */
const IGNORED_PATHS = new Set(['ruleset', 'source', 'packId', 'packVersion', 'packRef', 'packFile', 'searchTokens']);

export interface SheetItemUpdate {
  itemId: string;
  entityId: string;
  /** What would change, field by field (sheet copy -> compendium entry). */
  changes: FieldChange[];
}

/** The entry a sheet item was copied from, or undefined (hand-made items, entries since removed). */
export function findSourceEntity(item: CompendiumEntity, byId: ReadonlyMap<string, CompendiumEntity>): CompendiumEntity | undefined {
  const entityId = entityIdForSheetItem(item.id, byId);
  return entityId ? byId.get(entityId) : undefined;
}

/**
 * Entries the character builder rewrites for the character's level when it makes the copy (Sneak Attack dice).
 * The compendium entry is the generic one, so the difference is by design and never an "update".
 */
const LEVEL_SCALED_ENTRY_IDS = new Set(['srd-feat-sneak-attack']);

/** Field-level differences between a sheet copy and its source (empty when they match). */
export function diffSheetItem(item: CompendiumEntity, source: CompendiumEntity): FieldChange[] {
  if (LEVEL_SCALED_ENTRY_IDS.has(source.id)) return [];
  const granted = Boolean(item.grantedBy);
  return diffEntities(item, source).filter((c) => !IGNORED_PATHS.has(c.path) && !(granted && isGrantPath(c.path)));
}

/** The sheet copy brought up to the entry's values; the player's own fields and the sheet id stay. */
export function refreshSheetItem(item: CompendiumEntity, source: CompendiumEntity): CompendiumEntity {
  const { alsoIn: _alsoIn, fixedBy: _fixedBy, ...plain } = structuredClone(source);
  const next: CompendiumEntity = { ...plain, id: item.id, ruleset: item.ruleset };
  const out = next as unknown as Record<string, unknown>;
  const from = item as unknown as Record<string, unknown>;
  for (const k of PLAYER_FIELDS) {
    if (from[k] !== undefined) out[k] = from[k];
    else delete out[k];
  }
  // a feat-granted spell keeps what the grant set; a normal item takes whatever the entry says
  if (item.grantedBy) {
    for (const k of GRANT_FIELDS) {
      if (from[k] !== undefined) out[k] = from[k];
    }
  }
  return next;
}

/** Every sheet item whose compendium entry now differs, in sheet order. */
export function computeSheetUpdates(items: readonly CompendiumEntity[], compendium: readonly CompendiumEntity[]): SheetItemUpdate[] {
  if (items.length === 0) return [];
  const byId = new Map(compendium.map((e) => [e.id, e]));
  const out: SheetItemUpdate[] = [];
  for (const item of items) {
    const source = findSourceEntity(item, byId);
    if (!source) continue;
    const changes = diffSheetItem(item, source);
    if (changes.length > 0) out.push({ itemId: item.id, entityId: source.id, changes });
  }
  return out;
}

/** Applies the refresh to the listed item ids (all of them when `ids` is omitted); returns the new list and the ids touched. */
export function applySheetRefresh(
  items: readonly CompendiumEntity[],
  compendium: readonly CompendiumEntity[],
  ids?: ReadonlySet<string>
): { items: CompendiumEntity[]; refreshed: string[] } {
  const byId = new Map(compendium.map((e) => [e.id, e]));
  const refreshed: string[] = [];
  const next = items.map((item) => {
    if (ids && !ids.has(item.id)) return item;
    const source = findSourceEntity(item, byId);
    if (!source || diffSheetItem(item, source).length === 0) return item;
    refreshed.push(item.id);
    return refreshSheetItem(item, source);
  });
  return { items: next, refreshed };
}
