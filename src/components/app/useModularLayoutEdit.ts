import { useCallback, useEffect, useState } from 'react';
import { BUILTIN_LAYOUT_PRESETS } from '../../engine/layout-engine';
import type { WorkspaceLayoutConfig } from '../../types/layout';

const MAX_EDIT_HISTORY = 30;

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
  /** Local undo/redo within the current Edit Blocks session. */
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  /** A layout chosen somewhere else (Theme Studio): goes into the draft while customizing (Cancel undoes it), else is saved at once. */
  change: (next: WorkspaceLayoutConfig) => void;
}

/** Customize session for Modular Grid: edits go to a draft with local undo/redo, Done saves it, Cancel drops it, Reset loads the default arrangement into the draft. */
export function useModularLayoutEdit(opts: {
  saved: WorkspaceLayoutConfig;
  save: (next: WorkspaceLayoutConfig) => void;
  /** Modular layout in the player view; leaving it ends the session like Cancel (an enter in the same tick as switching to Modular is fine). */
  active: boolean;
}): ModularEditState {
  const { saved, save, active } = opts;
  const [history, setHistory] = useState<{
    draft: WorkspaceLayoutConfig | null;
    past: WorkspaceLayoutConfig[];
    future: WorkspaceLayoutConfig[];
  }>({ draft: null, past: [], future: [] });
  const { draft, past, future } = history;
  const editing = draft !== null && active;

  useEffect(() => {
    if (!active) {
      setHistory({ draft: null, past: [], future: [] });
    }
  }, [active]);

  const start = useCallback(() => {
    setHistory({ draft: structuredClone(saved), past: [], future: [] });
  }, [saved]);

  const cancel = useCallback(() => {
    setHistory({ draft: null, past: [], future: [] });
  }, []);

  const done = useCallback(() => {
    if (draft) save(draft);
    setHistory({ draft: null, past: [], future: [] });
  }, [draft, save]);

  const pushDraft = useCallback((next: WorkspaceLayoutConfig) => {
    setHistory((prev) => {
      if (!prev.draft) return prev;
      return {
        draft: next,
        past: [...prev.past.slice(-(MAX_EDIT_HISTORY - 1)), prev.draft],
        future: [],
      };
    });
  }, []);

  const reset = useCallback(() => pushDraft(structuredClone(BUILTIN_LAYOUT_PRESETS[0]!)), [pushDraft]);
  const update = useCallback((next: WorkspaceLayoutConfig) => pushDraft(next), [pushDraft]);

  const undo = useCallback(() => {
    setHistory((prev) => {
      if (!prev.draft || prev.past.length === 0) return prev;
      const previous = prev.past[prev.past.length - 1]!;
      return {
        draft: previous,
        past: prev.past.slice(0, -1),
        future: [prev.draft, ...prev.future.slice(0, MAX_EDIT_HISTORY - 1)],
      };
    });
  }, []);

  const redo = useCallback(() => {
    setHistory((prev) => {
      if (!prev.draft || prev.future.length === 0) return prev;
      const next = prev.future[0]!;
      return {
        draft: next,
        past: [...prev.past.slice(-(MAX_EDIT_HISTORY - 1)), prev.draft],
        future: prev.future.slice(1),
      };
    });
  }, []);

  const change = useCallback(
    (next: WorkspaceLayoutConfig) => (editing ? pushDraft(next) : save(next)),
    [editing, pushDraft, save]
  );

  return {
    layout: editing && draft ? draft : saved,
    editing,
    start,
    done,
    cancel,
    reset,
    update,
    canUndo: editing && past.length > 0,
    canRedo: editing && future.length > 0,
    undo,
    redo,
    change,
  };
}
