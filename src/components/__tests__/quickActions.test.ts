import { describe, expect, it, vi } from 'vitest';
import { tabletopSoundboard } from '../../engine/soundboard';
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
    rollTable: vi.fn(),
    rollTables: [],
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
    expect(actions.some((a) => a.id === 'sound-ambient-tavern')).toBe(false);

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

  it('exposes Shop, Roll Table, and Soundboard power actions in DM mode', () => {
    const toggleAmbient = vi.spyOn(tabletopSoundboard, 'toggleAmbient').mockReturnValue('tavern');
    const stopAmbient = vi.spyOn(tabletopSoundboard, 'stopAmbient').mockImplementation(() => undefined);
    const playSfx = vi.spyOn(tabletopSoundboard, 'playSfx').mockImplementation(() => undefined);
    const jumpToShop = vi.fn();
    const rollTable = vi.fn();
    const store = makeStore({
      rollTable,
      rollTables: [
        {
          key: 'builtin:tavern-names',
          source: 'builtin',
          table: { id: 'tavern-names', name: 'Tavern Names', rows: [] },
        },
      ] as unknown as AppSectionProps['store']['rollTables'],
      campaign: {
        entries: [],
        shops: [
          { id: 'shop-1', name: 'Harbor Smithy', priceModPct: 0, items: [] },
        ],
      } as unknown as AppSectionProps['store']['campaign'],
    });
    const ui = makeUi({ isPlayerRole: false, jumpToShop });
    const actions = buildQuickActions(store, ui);

    actions.find((a) => a.id === 'shop-shop-1')?.onRun();
    expect(jumpToShop).toHaveBeenCalledWith('shop-1');

    actions.find((a) => a.id === 'table-roll-builtin:tavern-names')?.onRun();
    expect(rollTable).toHaveBeenCalledWith('builtin:tavern-names');

    actions.find((a) => a.id === 'sound-ambient-tavern')?.onRun();
    expect(toggleAmbient).toHaveBeenCalledWith('tavern');

    actions.find((a) => a.id === 'sound-stop-ambient')?.onRun();
    expect(stopAmbient).toHaveBeenCalledTimes(1);

    actions.find((a) => a.id === 'sound-sfx-fireball')?.onRun();
    expect(playSfx).toHaveBeenCalledWith('fireball');

    toggleAmbient.mockRestore();
    stopAmbient.mockRestore();
    playSfx.mockRestore();
  });

  it('exposes Spawn monster actions from compendium in DM mode only', () => {
    const spawnMonsterFromCompendium = vi.fn().mockReturnValue(['m-1']);
    const store = makeStore({
      spawnMonsterFromCompendium,
      effectiveCompendium: [
        {
          id: 'mon-goblin',
          name: 'Goblin',
          source: 'SRD',
          ruleset: '2024',
          category: 'monster',
          activities: [],
          entries: [],
          monsterMeta: { ac: 15, hp: 7, dexModifier: 2, cr: '1/4' },
        },
      ] as unknown as AppSectionProps['store']['effectiveCompendium'],
    });

    const dmActions = buildQuickActions(store, makeUi({ isPlayerRole: false }));
    const spawnAction = dmActions.find((a) => a.id === 'spawn-mon-goblin');
    expect(spawnAction?.label).toBe('Spawn: Goblin (CR 1/4)');
    spawnAction?.onRun();
    expect(spawnMonsterFromCompendium).toHaveBeenCalledWith('Goblin', 1);

    const playerActions = buildQuickActions(store, makeUi({ isPlayerRole: true }));
    expect(playerActions.some((a) => a.id === 'spawn-mon-goblin')).toBe(false);
  });

  it('does not truncate compendium monsters beyond 60 entries in Spawn actions', () => {
    const manyMonsters = Array.from({ length: 75 }, (_, i) => ({
      id: `mon-${i}`,
      name: `Monster ${String(i).padStart(3, '0')}`,
      source: 'SRD',
      ruleset: '2024',
      category: 'monster',
      activities: [],
      entries: [],
      monsterMeta: { ac: 12, hp: 10, dexModifier: 0, cr: '1/4' },
    }));
    const store = makeStore({
      effectiveCompendium: manyMonsters as unknown as AppSectionProps['store']['effectiveCompendium'],
    });
    const dmActions = buildQuickActions(store, makeUi({ isPlayerRole: false }));
    expect(dmActions.some((a) => a.id === 'spawn-mon-74')).toBe(true);
  });
});
