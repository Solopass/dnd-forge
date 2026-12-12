import { useCallback, useEffect, useState } from 'react';
import { BUILTIN_LAYOUT_PRESETS } from '../../engine/layout-engine';
import type { WorkspaceLayoutConfig } from '../../types/layout';

export interface ModularEditState {
  /** What the canvas shows: the draft while customizing, else the saved layout. */
  layout: WorkspaceLayoutConfig;
  editing: boolean;
  start: () => void;
  done: () => void;
  cancel: () => void;
  reset: () => void;
  /** Replace the draft (the canvas and the bar call this for every edit). No-op when not editing. */
  update: (next: WorkspaceLayoutConfig) => void;
  /** A layout chosen somewhere else (Theme Studio): goes into the draft while customizing (Cancel undoes it), else is saved at once. */
  change: (next: WorkspaceLayoutConfig) => void;
}

/** Customize session for Modular Grid: edits go to a draft, Done saves it, Cancel drops it (the arrangement from before editing stays), Reset loads the default arrangement into the draft. */
export function useModularLayoutEdit(opts: {
  saved: WorkspaceLayoutConfig;
  save: (next: WorkspaceLayoutConfig) => void;
  /** Modular layout in the player view; leaving it ends the session like Cancel (an enter in the same tick as switching to Modular is fine). */
  active: boolean;
}): ModularEditState {
  const { saved, save, active } = opts;
  const [draft, setDraft] = useState<WorkspaceLayoutConfig | null>(null);
  const editing = draft !== null && active;

  useEffect(() => {
    if (!active) setDraft(null);
  }, [active]);

  const start = useCallback(() => setDraft(structuredClone(saved)), [saved]);
  const cancel = useCallback(() => setDraft(null), []);
  const done = useCallback(() => {
    if (draft) save(draft);
    setDraft(null);
  }, [draft, save]);
  const reset = useCallback(() => setDraft(structuredClone(BUILTIN_LAYOUT_PRESETS[0]!)), []);
  const update = useCallback((next: WorkspaceLayoutConfig) => setDraft((d) => (d ? next : d)), []);

  const change = useCallback((next: WorkspaceLayoutConfig) => (editing ? setDraft(next) : save(next)), [editing, save]);

  return { layout: editing && draft ? draft : saved, editing, start, done, cancel, reset, update, change };
}
