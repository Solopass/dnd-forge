import { useCallback, useEffect, useState } from 'react';
import { cleanPresetName, MAX_PRESETS, type LayoutPreset } from '../../engine/layout-preset';
import { PRESETS_EVENT, readPresets, writePresets } from '../../storage/layout-presets';

export interface LayoutPresetsState {
  presets: LayoutPreset[];
  /** Adds a preset at the top. Returns an error text, or null when saved. */
  add: (preset: LayoutPreset) => string | null;
  rename: (id: string, name: string) => string | null;
  remove: (id: string) => { preset: LayoutPreset; index: number } | null;
  /** Puts a removed preset back where it was (Undo). */
  restore: (preset: LayoutPreset, index: number) => string | null;
}

/** Saved layout presets of this browser, kept in step with localStorage (also when a backup is restored). */
export function useLayoutPresets(appendLog: (text: string, tone?: 'info' | 'warn') => void): LayoutPresetsState {
  const [presets, setPresets] = useState<LayoutPreset[]>(() => readPresets());
  useEffect(() => {
    const on = () => setPresets(readPresets());
    window.addEventListener(PRESETS_EVENT, on);
    return () => window.removeEventListener(PRESETS_EVENT, on);
  }, []);

  const commit = useCallback(
    (next: LayoutPreset[]): string | null => {
      const error = writePresets(next);
      if (error) {
        appendLog(`Could not save layout presets in this browser (${error}). They stay until you close the page.`, 'warn');
        setPresets(next.slice(0, MAX_PRESETS));
      }
      return error;
    },
    [appendLog]
  );

  const add = useCallback(
    (preset: LayoutPreset) => {
      if (presets.length >= MAX_PRESETS) return `You can keep ${MAX_PRESETS} presets. Delete one first.`;
      commit([preset, ...presets]);
      return null;
    },
    [presets, commit]
  );
  const rename = useCallback((id: string, name: string) => commit(presets.map((p) => (p.id === id ? { ...p, name: cleanPresetName(name, p.name), ...(p.modular ? { modular: { ...p.modular, name: cleanPresetName(name, p.name) } } : {}) } : p))), [presets, commit]);
  const remove = useCallback(
    (id: string) => {
      const index = presets.findIndex((p) => p.id === id);
      const preset = presets[index];
      if (!preset) return null;
      commit(presets.filter((p) => p.id !== id));
      return { preset, index };
    },
    [presets, commit]
  );
  const restore = useCallback(
    (preset: LayoutPreset, index: number) => {
      if (presets.some((p) => p.id === preset.id)) return null;
      const next = presets.slice();
      next.splice(Math.min(index, next.length), 0, preset);
      return commit(next);
    },
    [presets, commit]
  );

  return { presets, add, rename, remove, restore };
}
