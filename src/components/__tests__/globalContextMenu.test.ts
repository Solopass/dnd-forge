import { describe, expect, it, vi } from 'vitest';
import type { ContextMenuActionItem, ContextMenuItem, ContextMenuPillsItem } from '../ContextMenu';
import { buildGlobalContextMenu } from '../app/globalContextMenu';
import type { AppSectionProps } from '../app/types';

function findAction(items: ContextMenuItem[], key: string): ContextMenuActionItem {
  const item = items.find((i): i is ContextMenuActionItem => i.key === key && !('group' in i) && !('pills' in i));
  if (!item) throw new Error(`Expected action item with key "${key}"`);
  return item;
}

function findPills(items: ContextMenuItem[], key: string): ContextMenuPillsItem {
  const item = items.find((i): i is ContextMenuPillsItem => i.key === key && 'pills' in i && Array.isArray(i.pills));
  if (!item) throw new Error(`Expected pills item with key "${key}"`);
  return item;
}

function makeStore(overrides: Partial<AppSectionProps['store']> = {}) {
  return {
    canUndo: false,
    canRedo: false,
    undoLabel: null,
    redoLabel: null,
    undo: vi.fn(),
    redo: vi.fn(),
    ...overrides,
  } as unknown as AppSectionProps['store'];
}

function makeUi(overrides: Partial<AppSectionProps['ui']> = {}) {
  return {
    isPlayerRole: true,
    modularMode: false,
    uiMode: 'classic',
    unifiedView: 'sheet',
    setUnifiedView: vi.fn(),
    dmSection: 'party',
    setDmSection: vi.fn(),
    setThemeStudioOpen: vi.fn(),
    setLayoutPresetsOpen: vi.fn(),
    openSettings: vi.fn(),
    modularEdit: {
      editing: false,
      start: vi.fn(),
      done: vi.fn(),
    },
    columns: {
      config: { strip: 'visible', passivesBar: 'off' },
      canCustomize: true,
      start: vi.fn(),
      updateSaved: vi.fn(),
    },
    ...overrides,
  } as unknown as AppSectionProps['ui'];
}

describe('buildGlobalContextMenu', () => {
  it('exposes DM Studio quick jumps and workspace actions when in DM role', () => {
    const ui = makeUi({ isPlayerRole: false, dmSection: 'party' });
    const store = makeStore({ canUndo: true, undoLabel: 'Move token', canRedo: true, redoLabel: 'Add pin' });

    const { label, items } = buildGlobalContextMenu(store, ui);
    expect(label).toBe('DM Studio menu');

    const jump = findPills(items, 'dm-jump');
    expect(jump.pills.map((p) => p.label)).toEqual(['Party', 'Battlemap', 'DM Screen', 'Loot']);
    jump.pills.find((p) => p.key === 'dm-map')?.onSelect();
    expect(ui.setDmSection).toHaveBeenCalledWith('battlemap');

    findAction(items, 'dm-theme').onSelect();
    expect(ui.setThemeStudioOpen).toHaveBeenCalledWith(true);

    findAction(items, 'dm-settings').onSelect();
    expect(ui.openSettings).toHaveBeenCalledWith('layout');

    expect(findAction(items, 'global-undo').label).toBe('Undo: Move token');
    expect(findAction(items, 'global-redo').label).toBe('Redo: Add pin');
  });

  it('exposes Modular Grid block editing, presets, theme, and settings actions', () => {
    const start = vi.fn();
    const done = vi.fn();
    const ui = makeUi({
      isPlayerRole: true,
      modularMode: true,
      modularEdit: { editing: false, start, done } as unknown as AppSectionProps['ui']['modularEdit'],
    });

    const first = buildGlobalContextMenu(makeStore(), ui);
    expect(first.label).toBe('Modular Grid menu');
    const editItem = findAction(first.items, 'mod-edit');
    expect(editItem.label).toBe('Edit blocks');
    editItem.onSelect();
    expect(start).toHaveBeenCalledTimes(1);

    findAction(first.items, 'mod-presets').onSelect();
    expect(ui.setLayoutPresetsOpen).toHaveBeenCalledWith(true);

    const editingUi = makeUi({
      isPlayerRole: true,
      modularMode: true,
      modularEdit: { editing: true, start, done } as unknown as AppSectionProps['ui']['modularEdit'],
    });
    const second = buildGlobalContextMenu(makeStore(), editingUi);
    const finishItem = findAction(second.items, 'mod-edit');
    expect(finishItem.label).toBe('Finish editing blocks');
    finishItem.onSelect();
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('exposes Unified Command view switcher and customize/settings actions', () => {
    const ui = makeUi({
      isPlayerRole: true,
      modularMode: false,
      uiMode: 'unified',
      unifiedView: 'sheet',
    });

    const { label, items } = buildGlobalContextMenu(makeStore(), ui);
    expect(label).toBe('Unified Command menu');

    const view = findPills(items, 'unified-view');
    expect(view.pills.map((p) => p.label)).toEqual(['Play Sheet', 'Tactical VTT']);
    view.pills.find((p) => p.key === 'uv-vtt')?.onSelect();
    expect(ui.setUnifiedView).toHaveBeenCalledWith('vtt');

    findAction(items, 'u-customize').onSelect();
    expect(ui.columns.start).toHaveBeenCalledTimes(1);

    findAction(items, 'u-settings').onSelect();
    expect(ui.openSettings).toHaveBeenCalledWith('layout');
  });

  it('keeps Passives bar settings accessible in Beyond Classic even when strip is hidden or passives bar is off', () => {
    const ui = makeUi({
      isPlayerRole: true,
      modularMode: false,
      uiMode: 'classic',
      columns: {
        config: { strip: 'hidden', passivesBar: 'off' },
        canCustomize: true,
        start: vi.fn(),
        updateSaved: vi.fn(),
      } as unknown as AppSectionProps['ui']['columns'],
    });

    const { label, items } = buildGlobalContextMenu(makeStore(), ui);
    expect(label).toBe('Passives bar settings');
    const modeItem = findPills(items, 'mode');
    expect(modeItem.pills.some((p) => p.key === 'mode-ticker')).toBe(true);
    expect(modeItem.pills.find((p) => p.key === 'mode-off')?.active).toBe(true);
    expect(items.some((i) => i.key === 'g-history')).toBe(false);
  });
});
