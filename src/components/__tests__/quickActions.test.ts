import { describe, expect, it, vi } from 'vitest';
import { buildQuickActions, filterQuickActions } from '../app/quickActions';
import type { AppSectionProps } from '../app/types';

function makeStore(overrides: Partial<AppSectionProps['store']> = {}) {
  return {
    rawChar: { id: 'pc-1', name: 'Brenna' },
    characterList: [
      { id: 'pc-1', name: 'Brenna' },
      { id: 'pc-2', name: 'Pip' },
    ],
    canUndo: false,
    canRedo: false,
    undoLabel: null,
    redoLabel: null,
    undo: vi.fn(),
    redo: vi.fn(),
    rollCharacterInitiative: vi.fn(),
    takeRest: vi.fn(),
    switchCharacter: vi.fn(),
    ...overrides,
  } as unknown as AppSectionProps['store'];
}

function makeUi(overrides: Partial<AppSectionProps['ui']> = {}) {
  return {
    isPlayerRole: true,
    uiMode: 'classic',
    setTableRolePersisted: vi.fn(),
    setDmSection: vi.fn(),
    setUnifiedView: vi.fn(),
    setBattlemapOpen: vi.fn(),
    openSettings: vi.fn(),
    setThemeStudioOpen: vi.fn(),
    setLayoutPresetsOpen: vi.fn(),
    setShortcutsOpen: vi.fn(),
    setModularEnabled: vi.fn(),
    setUiMode: vi.fn(),
    setShortRestOpen: vi.fn(),
    setCharManagerOpen: vi.fn(),
    setLevelUpOpen: vi.fn(),
    columns: { updateSaved: vi.fn() },
    ...overrides,
  } as unknown as AppSectionProps['ui'];
}

describe('quickActions', () => {
  it('filters actions cleanly with or without a leading > prefix', () => {
    const actions = buildQuickActions(makeStore(), makeUi());
    const all = filterQuickActions(actions, '>');
    expect(all.length).toBe(actions.length);

    const restMatches = filterQuickActions(actions, '> long rest');
    expect(restMatches.map((a) => a.id)).toEqual(['long-rest']);

    const pipMatches = filterQuickActions(actions, 'switch pip');
    expect(pipMatches.map((a) => a.id)).toEqual(['switch-pc-pc-2']);
  });

  it('includes player-only layout, passives bar, and level-up actions in Player role', () => {
    const store = makeStore();
    const ui = makeUi({ isPlayerRole: true });
    const actions = buildQuickActions(store, ui);

    expect(actions.some((a) => a.id === 'layout-modular')).toBe(true);
    expect(actions.some((a) => a.id === 'passives-ticker')).toBe(true);
    expect(actions.some((a) => a.id === 'level-up')).toBe(true);
    expect(actions.some((a) => a.id === 'dm-tab-loot')).toBe(false);

    actions.find((a) => a.id === 'layout-modular')?.onRun();
    expect(ui.setModularEnabled).toHaveBeenCalledWith(true);
  });

  it('includes DM Studio tab jumps in DM role and wires undo/redo only when available', () => {
    const store = makeStore({ canUndo: true, undoLabel: 'Move token', canRedo: false });
    const ui = makeUi({ isPlayerRole: false });
    const actions = buildQuickActions(store, ui);

    expect(actions.some((a) => a.id === 'dm-tab-loot')).toBe(true);
    expect(actions.some((a) => a.id === 'level-up')).toBe(false);
    expect(actions.find((a) => a.id === 'undo')?.label).toBe('Undo: Move token');
    expect(actions.some((a) => a.id === 'redo')).toBe(false);

    actions.find((a) => a.id === 'dm-tab-loot')?.onRun();
    expect(ui.setDmSection).toHaveBeenCalledWith('loot');

    actions.find((a) => a.id === 'undo')?.onRun();
    expect(store.undo).toHaveBeenCalledTimes(1);
  });
});
