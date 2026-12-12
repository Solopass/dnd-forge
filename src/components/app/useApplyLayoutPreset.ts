import { useEffect, useMemo, useRef } from 'react';
import { defaultColumnLayout } from '../../engine/column-layout';
import type { LayoutPreset } from '../../engine/layout-preset';
import { readUiSize, writeUiSize } from '../../lib/ui-size';
import type { ColumnLayoutConfig, ColumnLayoutKind } from '../../types/column-layout';
import type { WorkspaceLayoutConfig } from '../../types/layout';

type UiModeName = 'classic' | 'unified';

interface Deps {
  modularMode: boolean;
  uiMode: UiModeName;
  /** The saved Modular layout (never the draft). */
  activeLayout: WorkspaceLayoutConfig;
  /** The saved column layouts (never the draft). */
  savedColumns: Record<ColumnLayoutKind, ColumnLayoutConfig>;
  applyColumns: (kind: ColumnLayoutKind, cfg: ColumnLayoutConfig) => void;
  changeModular: (next: WorkspaceLayoutConfig) => void;
  /** Ends a Modular customize session (the unsaved draft is dropped). */
  cancelModularEdit: () => void;
  setModularEnabled: (enabled: boolean) => void;
  setUiMode: (mode: UiModeName) => void;
  pushToast: (text: string, tone?: 'info' | 'warn', undoAction?: () => void) => void;
}

interface Offer {
  /** Layout signature of the state the preset produced; null until it has rendered. */
  sig: string;
  applied: boolean;
  size: number;
  undo: () => void;
}

/**
 * Puts a layout preset into use and offers Undo. The offer restores what the preset changed (that layout's saved arrangement,
 * the sheet size, and which layout was showing) and is withdrawn as soon as the layout or size changes again, so it can never
 * undo a later change. Layout is not part of the character history, so this does not use `store.undo()`.
 */
export function useApplyLayoutPreset(d: Deps): (p: LayoutPreset) => void {
  const { modularMode, uiMode, activeLayout, savedColumns } = d;
  const sig = useMemo(() => JSON.stringify([modularMode, uiMode, savedColumns, activeLayout]), [modularMode, uiMode, savedColumns, activeLayout]);
  const sigRef = useRef(sig);
  sigRef.current = sig;
  const depsRef = useRef(d);
  depsRef.current = d;
  const offerRef = useRef<Offer | null>(null);

  // the first render after a preset was used arms the offer with the state the preset produced (even when nothing changed) ...
  useEffect(() => {
    const o = offerRef.current;
    if (o && !o.applied) {
      o.sig = sigRef.current;
      o.applied = true;
    }
  });
  // ... and any later change to the layout withdraws it
  useEffect(() => {
    const o = offerRef.current;
    if (o && o.applied && o.sig !== sig) offerRef.current = null;
  }, [sig]);

  return (p: LayoutPreset) => {
    const before = {
      modularMode: d.modularMode,
      uiMode: d.uiMode,
      layout: structuredClone(d.activeLayout),
      columns: d.savedColumns[p.base === 'modular' ? d.uiMode : p.base],
      size: readUiSize(),
    };
    // a customize session ends without saving: Classic / Unified drop their draft in applyColumns, Modular here
    d.cancelModularEdit();
    if (p.base === 'modular') {
      if (p.modular) d.changeModular(structuredClone(p.modular));
      d.setModularEnabled(true);
    } else {
      d.applyColumns(p.base, p.columns ?? defaultColumnLayout(p.base));
      d.setModularEnabled(false);
      d.setUiMode(p.base);
    }
    const size = writeUiSize(p.size);

    const offer: Offer = {
      sig: sigRef.current,
      applied: false,
      size,
      undo: () => {
        const cur = depsRef.current;
        if (offerRef.current !== offer || sigRef.current !== offer.sig || readUiSize() !== offer.size) {
          cur.pushToast('The layout changed since, so Undo is no longer offered.', 'info');
          return;
        }
        offerRef.current = null;
        if (p.base === 'modular') cur.changeModular(before.layout);
        else cur.applyColumns(p.base, before.columns);
        cur.setModularEnabled(before.modularMode);
        cur.setUiMode(before.uiMode);
        writeUiSize(before.size);
      },
    };
    offerRef.current = offer;
    d.pushToast(`Layout "${p.name}" is in use.`, 'info', offer.undo);
  };
}
