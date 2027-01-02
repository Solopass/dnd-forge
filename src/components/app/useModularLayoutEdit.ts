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
  const [draft, setDraft] = useState<WorkspaceLayoutConfig | null>(null);
  const [past, setPast] = useState<WorkspaceLayoutConfig[]>([]);
  const [future, setFuture] = useState<WorkspaceLayoutConfig[]>([]);
  const editing = draft !== null && active;

  useEffect(() => {
    if (!active) {
      setDraft(null);
      setPast([]);
      setFuture([]);
    }
  }, [active]);

  const start = useCallback(() => {
    setDraft(structuredClone(saved));
    setPast([]);
    setFuture([]);
  }, [saved]);

  const cancel = useCallback(() => {
    setDraft(null);
    setPast([]);
    setFuture([]);
  }, []);

  const done = useCallback(() => {
    if (draft) save(draft);
    setDraft(null);
    setPast([]);
    setFuture([]);
  }, [draft, save]);

  const pushDraft = useCallback((next: WorkspaceLayoutConfig) => {
    setDraft((prev) => {
      if (!prev) return prev;
      setPast((p) => [...p.slice(-(MAX_EDIT_HISTORY - 1)), prev]);
      setFuture([]);
      return next;
    });
  }, []);

  const reset = useCallback(() => pushDraft(structuredClone(BUILTIN_LAYOUT_PRESETS[0]!)), [pushDraft]);
  const update = useCallback((next: WorkspaceLayoutConfig) => pushDraft(next), [pushDraft]);

  const undo = useCallback(() => {
    setPast((p) => {
      if (p.length === 0) return p;
      const previous = p[p.length - 1]!;
      setDraft((cur) => {
        if (cur) setFuture((f) => [cur, ...f.slice(0, MAX_EDIT_HISTORY - 1)]);
        return previous;
      });
      return p.slice(0, -1);
    });
  }, []);

  const redo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0]!;
      setDraft((cur) => {
        if (cur) setPast((p) => [...p.slice(-(MAX_EDIT_HISTORY - 1)), cur]);
        return next;
      });
      return f.slice(1);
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
