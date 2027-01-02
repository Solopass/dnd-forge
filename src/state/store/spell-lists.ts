import { useCallback } from 'react';
import { HOMEBREW_LISTS_PACK_ID, normalizeClassKey, withSpellList } from '../../engine/spell-list-editor';
import { removePackFromDb, savePack } from '../../storage/db';
import type { StoreCore } from './core';

export type SpellListResult = { ok: true } | { ok: false; error: string };

/** Homebrew class spell lists (Artificer, a pack's class, extra spells for an SRD class), kept in one local pseudo-pack. */
export function useSpellListActions(core: StoreCore) {
  const { db, packs, setPacks, appendLog, pushToast } = core;

  /** Replaces the homebrew list for `cls`; an empty list deletes it. */
  const saveSpellList = useCallback(
    async (cls: string, spells: readonly string[]): Promise<SpellListResult> => {
      try {
        const next = withSpellList(packs.find((p) => p.id === HOMEBREW_LISTS_PACK_ID), cls, spells);
        const key = normalizeClassKey(cls);
        if (Object.keys(next.spellLists ?? {}).length === 0) await removePackFromDb(HOMEBREW_LISTS_PACK_ID, db);
        else await savePack(next, db);
        setPacks((prev) => {
          const rest = prev.filter((p) => p.id !== HOMEBREW_LISTS_PACK_ID);
          return Object.keys(next.spellLists ?? {}).length === 0 ? rest : [...rest, next];
        });
        const count = next.spellLists?.[key]?.length ?? 0;
        appendLog(count ? `Saved the ${key} spell list (${count} spells).` : `Removed the ${key} spell list.`, 'info');
        pushToast(count ? `Saved ${key} spell list` : `Removed ${key} spell list`, 'info');
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },
    [packs, setPacks, appendLog, pushToast]
  );

  return { saveSpellList };
}
