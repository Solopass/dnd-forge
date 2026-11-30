import { useCallback, useMemo } from 'react';
import { applySheetRefresh, computeSheetUpdates } from '../../engine/sheet-refresh';
import type { StoreCore } from './core';

/** "Refresh from compendium" for items on the sheet: which ones differ, and an action to update them. */
export function useSheetRefreshActions(core: StoreCore) {
  const { rawChar, effectiveCompendium, persistCharacter, appendLog, pushToast } = core;

  const sheetItemUpdates = useMemo(
    () => computeSheetUpdates(rawChar.items, effectiveCompendium),
    [rawChar.items, effectiveCompendium]
  );

  /** Updates the given sheet items (all that differ when `ids` is omitted). Returns how many changed. */
  const refreshSheetItems = useCallback(
    (ids?: readonly string[]): number => {
      const { refreshed } = applySheetRefresh(rawChar.items, effectiveCompendium, ids ? new Set(ids) : undefined);
      if (refreshed.length === 0) return 0;
      const done = new Set(refreshed);
      persistCharacter((prev) => ({
        ...prev,
        items: applySheetRefresh(prev.items, effectiveCompendium, done).items,
      }));
      const names = rawChar.items.filter((i) => done.has(i.id)).map((i) => i.name);
      appendLog(`Updated ${refreshed.length} sheet item${refreshed.length === 1 ? '' : 's'} from the compendium: ${names.slice(0, 8).join(', ')}${names.length > 8 ? ', ...' : ''}.`, 'info');
      pushToast(`Updated ${refreshed.length} item${refreshed.length === 1 ? '' : 's'}`, 'info');
      return refreshed.length;
    },
    [rawChar.items, effectiveCompendium, persistCharacter, appendLog, pushToast]
  );

  return { sheetItemUpdates, refreshSheetItems };
}
