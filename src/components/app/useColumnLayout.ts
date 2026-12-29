import { useCallback, useEffect, useRef, useState } from 'react';
import { defaultColumnLayout } from '../../engine/column-layout';
import { readColumnLayout, writeColumnLayout } from '../../storage/column-layout-store';
import type { ColumnLayoutConfig, ColumnLayoutKind } from '../../types/column-layout';

/** At this width and below the sheet is one column at a time: widths and column sides are ignored, hidden blocks stay hidden. */
export const NARROW_QUERY = '(max-width: 1080px)';

export function useNarrowScreen(): boolean {
  const read = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(NARROW_QUERY).matches : false);
  const [narrow, setNarrow] = useState(read);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(NARROW_QUERY);
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return narrow;
}

export interface ColumnLayoutState {
  kind: ColumnLayoutKind;
  /** What to render: the draft while customizing, else the saved layout. */
  config: ColumnLayoutConfig;
  /** The saved layouts (never the draft). */
  saved: Record<ColumnLayoutKind, ColumnLayoutConfig>;
  editing: boolean;
  narrow: boolean;
  /** Customize is offered for Classic and Unified in the player view, above 1080 px. */
  canCustomize: boolean;
  start: () => void;
  done: () => void;
  cancel: () => void;
  reset: () => void;
  /** Saves a whole layout for one kind at once (a preset was used) and ends any customize session. */
  applySaved: (kind: ColumnLayoutKind, cfg: ColumnLayoutConfig) => void;
  update: (fn: (cfg: ColumnLayoutConfig) => ColumnLayoutConfig) => void;
  /** Updates and immediately persists the active saved layout (and draft if customizing). */
  updateSaved: (fn: (cfg: ColumnLayoutConfig) => ColumnLayoutConfig) => void;
}

/** Saved column layouts (per layout, localStorage) plus the customize session (a draft that Done saves and Cancel drops). */
export function useColumnLayout(opts: {
  kind: ColumnLayoutKind;
  /** Classic or Unified in the player view (not Modular, not DM Studio). */
  active: boolean;
  appendLog: (text: string, tone?: 'info' | 'warn') => void;
}): ColumnLayoutState {
  const { kind, active, appendLog } = opts;
  const narrow = useNarrowScreen();
  const [saved, setSaved] = useState<Record<ColumnLayoutKind, ColumnLayoutConfig>>(() => ({
    classic: readColumnLayout('classic'),
    unified: readColumnLayout('unified'),
  }));
  const [draft, setDraft] = useState<ColumnLayoutConfig | null>(null);
  const canCustomize = active && !narrow;
  const editing = draft !== null && canCustomize;

  // switching layout, role or window size ends the session the way Cancel does
  useEffect(() => {
    setDraft(null);
  }, [kind, active, narrow]);

  const start = useCallback(() => {
    if (canCustomize) setDraft(saved[kind]);
  }, [canCustomize, saved, kind]);
  const cancel = useCallback(() => setDraft(null), []);
  const done = useCallback(() => {
    if (!draft) return;
    const error = writeColumnLayout(kind, draft);
    if (error) appendLog(`Could not save the ${kind === 'classic' ? 'Beyond Classic' : 'Unified Command'} layout in this browser (${error}). It stays until you close the page.`, 'warn');
    setSaved((s) => ({ ...s, [kind]: draft }));
    setDraft(null);
  }, [draft, kind, appendLog]);
  const reset = useCallback(() => setDraft(defaultColumnLayout(kind)), [kind]);
  const applySaved = useCallback(
    (k: ColumnLayoutKind, cfg: ColumnLayoutConfig) => {
      const error = writeColumnLayout(k, cfg);
      if (error) appendLog(`Could not save the ${k === 'classic' ? 'Beyond Classic' : 'Unified Command'} layout in this browser (${error}). It stays until you close the page.`, 'warn');
      setSaved((s) => ({ ...s, [k]: cfg }));
      setDraft(null);
    },
    [appendLog]
  );
  const update = useCallback((fn: (cfg: ColumnLayoutConfig) => ColumnLayoutConfig) => {
    setDraft((d) => (d ? fn(d) : d));
  }, []);
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const updateSaved = useCallback(
    (fn: (cfg: ColumnLayoutConfig) => ColumnLayoutConfig) => {
      const next = fn(savedRef.current[kind]);
      const error = writeColumnLayout(kind, next);
      if (error) appendLog(`Could not save the ${kind === 'classic' ? 'Beyond Classic' : 'Unified Command'} layout in this browser (${error}). It stays until you close the page.`, 'warn');
      const updated = { ...savedRef.current, [kind]: next };
      savedRef.current = updated;
      setSaved(updated);
      setDraft((d) => (d ? fn(d) : d));
    },
    [kind, appendLog]
  );

  return { kind, config: editing && draft ? draft : saved[kind], saved, editing, narrow, canCustomize, start, done, cancel, reset, applySaved, update, updateSaved };
}
