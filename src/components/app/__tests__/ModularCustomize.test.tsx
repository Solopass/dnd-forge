// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { ModularCustomizeBar } from '../CustomizeBar';
import { useModularLayoutEdit } from '../useModularLayoutEdit';
import { BUILTIN_LAYOUT_PRESETS, resizeWidget, setWidgetSize, toggleWidgetVisibility } from '../../../engine/layout-engine';
import type { WorkspaceLayoutConfig } from '../../../types/layout';

afterEach(cleanup);

const saved = (): WorkspaceLayoutConfig => structuredClone(BUILTIN_LAYOUT_PRESETS[1]!);

describe('useModularLayoutEdit', () => {
  it('edits stay in the draft; Cancel restores the arrangement from before editing', () => {
    const saves: WorkspaceLayoutConfig[] = [];
    const base = saved();
    const { result } = renderHook(() => useModularLayoutEdit({ saved: base, save: (l) => saves.push(l), active: true }));
    act(() => result.current.start());
    act(() => result.current.update(setWidgetSize(toggleWidgetVisibility(resizeWidget(result.current.layout, 'vitals', 8), 'skills'), 'vitals', 'large')));
    expect(result.current.layout.widgets.find((w) => w.id === 'vitals')).toMatchObject({ colSpan: 8, size: 'large' });
    expect(saves).toHaveLength(0);
    act(() => result.current.cancel());
    expect(result.current.editing).toBe(false);
    expect(result.current.layout).toEqual(base);
    expect(saves).toHaveLength(0);
  });

  it('Done saves the draft; Reset loads the default arrangement into the draft only', () => {
    const saves: WorkspaceLayoutConfig[] = [];
    const base = saved();
    const { result } = renderHook(() => useModularLayoutEdit({ saved: base, save: (l) => saves.push(l), active: true }));
    act(() => result.current.start());
    act(() => result.current.reset());
    expect(result.current.layout.id).toBe(BUILTIN_LAYOUT_PRESETS[0]!.id);
    expect(saves).toHaveLength(0);
    act(() => result.current.done());
    expect(saves).toHaveLength(1);
    expect(saves[0]!.id).toBe(BUILTIN_LAYOUT_PRESETS[0]!.id);
    expect(result.current.editing).toBe(false);
  });

  it('leaving Modular ends the session like Cancel', () => {
    const base = saved();
    const { result, rerender } = renderHook(({ active }) => useModularLayoutEdit({ saved: base, save: () => {}, active }), { initialProps: { active: true } });
    act(() => result.current.start());
    expect(result.current.editing).toBe(true);
    rerender({ active: false });
    expect(result.current.editing).toBe(false);
  });
});

describe('ModularCustomizeBar', () => {
  it('Reset, Cancel and Done call back; hidden blocks can be restored', () => {
    const calls: string[] = [];
    const layout = toggleWidgetVisibility(saved(), 'vitals');
    let changed: WorkspaceLayoutConfig | null = null;
    render(
      <ModularCustomizeBar
        layout={layout}
        onChange={(l) => { changed = l; }}
        onDone={() => calls.push('done')}
        onCancel={() => calls.push('cancel')}
        onReset={() => calls.push('reset')}
        onOpenThemeStudio={() => calls.push('theme')}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(calls).toEqual(['reset', 'cancel', 'done']);
    fireEvent.click(screen.getByRole('button', { name: /^\+ HP, AC/ }));
    expect((changed as WorkspaceLayoutConfig | null)?.widgets.find((w) => w.id === 'vitals')?.visible).toBe(true);
  });
});

describe('a layout chosen in Theme Studio while customizing', () => {
  it('goes into the draft, so Cancel undoes it', () => {
    const saves: WorkspaceLayoutConfig[] = [];
    const base = saved();
    const chosen = structuredClone(BUILTIN_LAYOUT_PRESETS[2]!);
    const { result } = renderHook(() => useModularLayoutEdit({ saved: base, save: (l) => saves.push(l), active: true }));
    act(() => result.current.start());
    act(() => result.current.change(chosen));
    expect(result.current.layout.id).toBe(chosen.id);
    expect(saves).toHaveLength(0);
    act(() => result.current.cancel());
    expect(result.current.layout).toEqual(base);
    expect(saves).toHaveLength(0);
  });

  it('saves at once when not customizing', () => {
    const saves: WorkspaceLayoutConfig[] = [];
    const { result } = renderHook(() => useModularLayoutEdit({ saved: saved(), save: (l) => saves.push(l), active: true }));
    act(() => result.current.change(structuredClone(BUILTIN_LAYOUT_PRESETS[2]!)));
    expect(saves).toHaveLength(1);
  });
});
