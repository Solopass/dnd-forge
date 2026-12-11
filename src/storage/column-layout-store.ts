import { defaultColumnLayout, isDefaultColumnLayout, normalizeColumnLayout } from '../engine/column-layout';
import type { ColumnLayoutConfig, ColumnLayoutKind } from '../types/column-layout';

/** Per browser (localStorage: the first paint needs it at once). One entry per layout. */
export const columnLayoutKey = (kind: ColumnLayoutKind) => `sidereroll-column-layout-${kind}`;

export function readColumnLayout(kind: ColumnLayoutKind): ColumnLayoutConfig {
  try {
    const raw = localStorage.getItem(columnLayoutKey(kind));
    if (!raw) return defaultColumnLayout(kind);
    return normalizeColumnLayout(kind, JSON.parse(raw) as unknown);
  } catch {
    return defaultColumnLayout(kind);
  }
}

/** Returns an error text when the browser refused the write, null when it is saved. */
export function writeColumnLayout(kind: ColumnLayoutKind, cfg: ColumnLayoutConfig): string | null {
  try {
    if (isDefaultColumnLayout(kind, cfg)) localStorage.removeItem(columnLayoutKey(kind));
    else localStorage.setItem(columnLayoutKey(kind), JSON.stringify(normalizeColumnLayout(kind, cfg)));
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : 'storage unavailable';
  }
}
