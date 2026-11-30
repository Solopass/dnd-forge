import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { SheetItemUpdate } from '../engine/sheet-refresh';

/** What the sheet needs to offer "update from compendium" (provided once in App, read by the inventory and inspector). */
export interface SheetRefreshApi {
  updates: readonly SheetItemUpdate[];
  /** Updates these sheet items (all that differ when omitted); returns how many changed. */
  refresh: (ids?: readonly string[]) => number;
}

const Ctx = createContext<SheetRefreshApi | null>(null);

export function SheetRefreshProvider({ updates, refresh, children }: SheetRefreshApi & { children: ReactNode }) {
  const value = useMemo(() => ({ updates, refresh }), [updates, refresh]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Null outside the app (component tests): the refresh UI then simply does not show. */
export function useSheetRefresh(): SheetRefreshApi | null {
  return useContext(Ctx);
}

/** The pending update for one sheet item, if any. */
export function useItemUpdate(itemId: string | undefined): SheetItemUpdate | undefined {
  const api = useSheetRefresh();
  return itemId ? api?.updates.find((u) => u.itemId === itemId) : undefined;
}
