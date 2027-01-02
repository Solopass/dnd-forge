// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { useApplyLayoutPreset } from '../useApplyLayoutPreset';
import { BUILTIN_PRESETS } from '../../../engine/layout-preset';
import { BUILTIN_LAYOUT_PRESETS } from '../../../engine/layout-engine';
import { defaultColumnLayout, setBlockHidden } from '../../../engine/column-layout';
import { readUiSize, writeUiSize } from '../../../lib/ui-size';
import type { ColumnLayoutConfig, ColumnLayoutKind } from '../../../types/column-layout';
import type { WorkspaceLayoutConfig } from '../../../types/layout';

const preset = (id: string) => BUILTIN_PRESETS.find((p) => p.id === id)!;

/** A small stand-in for the app state the hook works with. */
function setup() {
  let undoAction: (() => void) | undefined;
  const pushToast = vi.fn((_t: string, _tone?: 'info' | 'warn', u?: () => void) => {
    undoAction = u;
  });
  const hook = renderHook(() => {
    const [modularMode, setModular] = useState(false);
    const [uiMode, setUiMode] = useState<'classic' | 'unified'>('classic');
    const [activeLayout, setActive] = useState<WorkspaceLayoutConfig>(structuredClone(BUILTIN_LAYOUT_PRESETS[0]!));
    const [savedColumns, setCols] = useState<Record<ColumnLayoutKind, ColumnLayoutConfig>>({
      classic: setBlockHidden('classic', defaultColumnLayout('classic'), 'skills', true), // an arrangement that was never saved as a preset
      unified: defaultColumnLayout('unified'),
    });
    const apply = useApplyLayoutPreset({
      modularMode,
      uiMode,
      activeLayout,
      savedColumns,
      applyColumns: (k, c) => setCols((s) => ({ ...s, [k]: c })),
      changeModular: setActive,
      cancelModularEdit: vi.fn(),
      setModularEnabled: setModular,
      setUiMode,
      pushToast,
    });
    return { apply, modularMode, uiMode, activeLayout, savedColumns, setCols, setModular, setActive };
  });
  return { hook, pushToast, undo: () => act(() => undoAction?.()), hasOffer: () => undoAction !== undefined };
}

beforeEach(() => {
  localStorage.clear();
  writeUiSize(100);
});

describe('Undo for using a layout preset', () => {
  it('Classic: restores the arrangement, the size and the layout', () => {
    const t = setup();
    const before = t.hook.result.current.savedColumns.classic;
    act(() => t.hook.result.current.apply(preset('builtin-classic-big-text')));
    expect(readUiSize()).toBe(115);
    expect(t.hook.result.current.savedColumns.classic).toEqual(defaultColumnLayout('classic'));
    expect(t.pushToast).toHaveBeenCalledTimes(1);
    t.undo();
    expect(t.hook.result.current.savedColumns.classic).toEqual(before);
    expect(readUiSize()).toBe(100);
    expect(t.hook.result.current.uiMode).toBe('classic');
  });

  it('Unified from Classic: brings back Classic as the showing layout and leaves Classic alone', () => {
    const t = setup();
    act(() => t.hook.result.current.apply(preset('builtin-unified-map-first')));
    expect(t.hook.result.current.uiMode).toBe('unified');
    expect(t.hook.result.current.savedColumns.unified.rightWidth).toBe(560);
    t.undo();
    expect(t.hook.result.current.uiMode).toBe('classic');
    expect(t.hook.result.current.modularMode).toBe(false);
    expect(t.hook.result.current.savedColumns.unified).toEqual(defaultColumnLayout('unified'));
  });

  it('Modular: restores the saved arrangement and turns Modular back off', () => {
    const t = setup();
    const before = t.hook.result.current.activeLayout;
    act(() => t.hook.result.current.apply(preset('builtin-layout-combat-vtt')));
    expect(t.hook.result.current.modularMode).toBe(true);
    expect(t.hook.result.current.activeLayout.id).toBe('layout-combat-vtt');
    t.undo();
    expect(t.hook.result.current.modularMode).toBe(false);
    expect(t.hook.result.current.activeLayout).toEqual(before);
  });

  it('a later layout change withdraws the offer: Undo does nothing to it', () => {
    const t = setup();
    act(() => t.hook.result.current.apply(preset('builtin-classic-big-text')));
    const changed = setBlockHidden('classic', defaultColumnLayout('classic'), 'resources', true);
    act(() => t.hook.result.current.setCols((s) => ({ ...s, classic: changed })));
    t.undo();
    expect(t.hook.result.current.savedColumns.classic).toEqual(changed);
    expect(readUiSize()).toBe(115);
    expect(t.pushToast).toHaveBeenCalledTimes(2); // the "no longer offered" note
  });

  it('a later size change withdraws the offer', () => {
    const t = setup();
    const before = t.hook.result.current.savedColumns.classic;
    act(() => t.hook.result.current.apply(preset('builtin-classic-big-text')));
    writeUiSize(90);
    t.undo();
    expect(readUiSize()).toBe(90);
    expect(t.hook.result.current.savedColumns.classic).not.toEqual(before);
  });

  it('a preset that changes nothing still offers Undo, and a change after it withdraws it', () => {
    const t = setup();
    act(() => t.hook.result.current.setCols((s) => ({ ...s, classic: defaultColumnLayout('classic') })));
    act(() => t.hook.result.current.apply(preset('builtin-classic-standard')));
    const changed = setBlockHidden('classic', defaultColumnLayout('classic'), 'resources', true);
    act(() => t.hook.result.current.setCols((s) => ({ ...s, classic: changed })));
    t.undo();
    expect(t.hook.result.current.savedColumns.classic).toEqual(changed);
  });

  it('calls onUndo when the Undo action succeeds', () => {
    const t = setup();
    const onUndo = vi.fn();
    act(() => t.hook.result.current.apply(preset('builtin-classic-big-text'), { onUndo }));
    expect(onUndo).not.toHaveBeenCalled();
    t.undo();
    expect(onUndo).toHaveBeenCalledTimes(1);
  });
});

describe('using a preset while customizing Classic', () => {
  it('ends the session and leaves no stale draft', async () => {
    const { useColumnLayout } = await import('../useColumnLayout');
    const { result } = renderHook(() => useColumnLayout({ kind: 'classic', active: true, appendLog: () => {} }));
    act(() => result.current.start());
    act(() => result.current.update((c) => setBlockHidden('classic', c, 'skills', true)));
    expect(result.current.editing).toBe(true);
    const target = defaultColumnLayout('classic');
    act(() => result.current.applySaved('classic', target));
    expect(result.current.editing).toBe(false);
    expect(result.current.config).toEqual(target); // the unsaved draft is gone, not shown again
  });
});
