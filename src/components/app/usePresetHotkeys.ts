import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LayoutPreset } from '../../engine/layout-preset';
import {
  assignPresetHotkey,
  DEFAULT_PRESET_HOTKEYS,
  PRESET_HOTKEYS_EVENT,
  readPresetHotkeys,
  resolvePinnedPresets,
  slotForPreset,
  writePresetHotkeys,
  type HotkeySlot,
  type PresetHotkeyMap,
} from '../../storage/preset-hotkeys';

export interface PresetHotkeysState {
  hotkeys: PresetHotkeyMap;
  pinned: Array<{ slot: HotkeySlot; preset: LayoutPreset }>;
  setSlot: (presetId: string, slot: HotkeySlot | null) => void;
  resetDefaults: () => void;
  getSlotFor: (presetId: string) => HotkeySlot | null;
  resolveSlot: (slot: HotkeySlot) => LayoutPreset | null;
}

export function usePresetHotkeys(savedPresets: readonly LayoutPreset[]): PresetHotkeysState {
  const [hotkeys, setHotkeys] = useState<PresetHotkeyMap>(() => readPresetHotkeys());
  const hotkeysRef = useRef<PresetHotkeyMap>(hotkeys);
  hotkeysRef.current = hotkeys;

  useEffect(() => {
    const on = () => {
      const latest = readPresetHotkeys();
      hotkeysRef.current = latest;
      setHotkeys(latest);
    };
    window.addEventListener(PRESET_HOTKEYS_EVENT, on);
    return () => window.removeEventListener(PRESET_HOTKEYS_EVENT, on);
  }, []);

  const pinned = useMemo(
    () => resolvePinnedPresets(hotkeys, savedPresets),
    [hotkeys, savedPresets]
  );

  const setSlot = useCallback((presetId: string, slot: HotkeySlot | null) => {
    const next = assignPresetHotkey(hotkeysRef.current, presetId, slot);
    hotkeysRef.current = next;
    setHotkeys(next);
    writePresetHotkeys(next);
  }, []);

  const resetDefaults = useCallback(() => {
    const next = { ...DEFAULT_PRESET_HOTKEYS };
    hotkeysRef.current = next;
    setHotkeys(next);
    writePresetHotkeys(next);
  }, []);

  const getSlotFor = useCallback(
    (presetId: string) => slotForPreset(hotkeys, presetId),
    [hotkeys]
  );

  const resolveSlot = useCallback(
    (slot: HotkeySlot) => pinned.find((item) => item.slot === slot)?.preset ?? null,
    [pinned]
  );

  return { hotkeys, pinned, setSlot, resetDefaults, getSlotFor, resolveSlot };
}
