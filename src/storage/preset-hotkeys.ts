import { BUILTIN_PRESETS, type LayoutPreset } from '../engine/layout-preset';
import { isSafePresetId } from './layout-rules';

export type HotkeySlot = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export const HOTKEY_SLOTS: readonly HotkeySlot[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];
export type PresetHotkeyMap = Partial<Record<HotkeySlot, string>>;

export const PRESET_HOTKEYS_KEY = 'sidereroll-preset-hotkeys';
export const PRESET_HOTKEYS_EVENT = 'sidereroll-preset-hotkeys-changed';

export const DEFAULT_PRESET_HOTKEYS: PresetHotkeyMap = {
  1: 'builtin-classic-standard',
  2: 'builtin-classic-combat',
  3: 'builtin-layout-beyond-grid',
  4: 'builtin-unified-map-first',
};

function isValidSlot(n: number): n is HotkeySlot {
  return Number.isInteger(n) && n >= 1 && n <= 9;
}

export function cleanPresetHotkeys(raw: unknown): PresetHotkeyMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  const out: PresetHotkeyMap = {};
  const usedIds = new Set<string>();
  for (const slot of HOTKEY_SLOTS) {
    const val = obj[String(slot)];
    if (typeof val === 'string') {
      const id = val.trim();
      if (isSafePresetId(id) && !usedIds.has(id)) {
        out[slot] = id;
        usedIds.add(id);
      }
    }
  }
  return out;
}

export function readPresetHotkeys(): PresetHotkeyMap {
  try {
    const raw = localStorage.getItem(PRESET_HOTKEYS_KEY);
    if (raw === null) return { ...DEFAULT_PRESET_HOTKEYS };
    return cleanPresetHotkeys(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_PRESET_HOTKEYS };
  }
}

export function writePresetHotkeys(map: PresetHotkeyMap): void {
  try {
    localStorage.setItem(PRESET_HOTKEYS_KEY, JSON.stringify(cleanPresetHotkeys(map)));
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(PRESET_HOTKEYS_EVENT));
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}

/**
 * Assigns `presetId` to `slot` (1..9), or clears its binding when `slot` is null.
 * Automatically clears any previous slot held by `presetId` and replaces any previous owner of `slot`.
 */
export function assignPresetHotkey(
  map: PresetHotkeyMap,
  presetId: string,
  slot: HotkeySlot | null
): PresetHotkeyMap {
  const next: PresetHotkeyMap = {};
  for (const s of HOTKEY_SLOTS) {
    const existing = map[s];
    if (existing && existing !== presetId && s !== slot) {
      next[s] = existing;
    }
  }
  if (slot !== null && isValidSlot(slot) && isSafePresetId(presetId)) {
    next[slot] = presetId.trim();
  }
  return next;
}

export function slotForPreset(map: PresetHotkeyMap, presetId: string): HotkeySlot | null {
  for (const slot of HOTKEY_SLOTS) {
    if (map[slot] === presetId) return slot;
  }
  return null;
}

export function resolvePinnedPresets(
  map: PresetHotkeyMap,
  savedPresets: readonly LayoutPreset[]
): Array<{ slot: HotkeySlot; preset: LayoutPreset }> {
  const byId = new Map<string, LayoutPreset>();
  for (const p of BUILTIN_PRESETS) byId.set(p.id, p);
  for (const p of savedPresets) byId.set(p.id, p);
  const out: Array<{ slot: HotkeySlot; preset: LayoutPreset }> = [];
  for (const slot of HOTKEY_SLOTS) {
    const id = map[slot];
    if (!id) continue;
    const preset = byId.get(id);
    if (preset) out.push({ slot, preset });
  }
  return out;
}
