import { cleanPreset, MAX_PRESETS, presetFromSavedLayout, type LayoutPreset } from '../engine/layout-preset';
import { readStoredSavedLayouts } from '../engine/layout-engine';
import { noteDataChanged } from './change-tracker';

/** Saved layout presets: per browser (localStorage, the first paint needs them at once; no Dexie version). */
export const PRESETS_KEY = 'sidereroll-layout-presets';
const MIGRATED_KEY = 'sidereroll-layout-presets-migrated';
export const PRESETS_EVENT = 'sidereroll-layout-presets-changed';

function readRaw(): LayoutPreset[] {
  try {
    const raw = localStorage.getItem(PRESETS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: LayoutPreset[] = [];
    for (const item of parsed.slice(0, MAX_PRESETS)) {
      const p = cleanPreset(item, { keepId: true });
      if (p && !seen.has(p.id)) {
        seen.add(p.id);
        out.push(p);
      }
    }
    return out;
  } catch {
    return [];
  }
}

/** Returns an error text when the browser refused the write, null when saved. */
export function writePresets(list: LayoutPreset[]): string | null {
  try {
    const clean = list.slice(0, MAX_PRESETS);
    if (clean.length === 0) localStorage.removeItem(PRESETS_KEY);
    else localStorage.setItem(PRESETS_KEY, JSON.stringify(clean));
    noteDataChanged();
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(PRESETS_EVENT));
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : 'storage unavailable';
  }
}

/** Saved presets. The first read moves the old `dnd-forge-saved-layouts` entries in as Modular presets (the old key stays untouched). */
export function readPresets(): LayoutPreset[] {
  const list = readRaw();
  try {
    if (localStorage.getItem(MIGRATED_KEY)) return list;
    const old = readStoredSavedLayouts();
    const merged = [...list, ...old.map(presetFromSavedLayout)].slice(0, MAX_PRESETS);
    if (old.length === 0) {
      localStorage.setItem(MIGRATED_KEY, '1');
      return list;
    }
    if (writePresets(merged) === null) localStorage.setItem(MIGRATED_KEY, '1');
    return merged;
  } catch {
    return list;
  }
}

/** What goes into a backup. */
export function presetsForBackup(): LayoutPreset[] {
  return readPresets();
}

/** Restores presets from a backup bundle's `layoutPresets`. Anything that is not an array is ignored (local presets stay). */
export function restorePresetsFromBackup(raw: unknown, mode: 'merge' | 'replace'): number {
  if (!Array.isArray(raw)) return 0;
  const incoming = raw.slice(0, MAX_PRESETS).map((x) => cleanPreset(x, { keepId: true })).filter((p): p is LayoutPreset => p !== null);
  if (mode === 'replace') {
    writePresets(incoming);
    return incoming.length;
  }
  const have = readPresets();
  const ids = new Set(have.map((p) => p.id));
  const added = incoming.filter((p) => !ids.has(p.id));
  writePresets([...have, ...added]);
  return added.length;
}
