// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ModularCanvas } from '../ModularCanvas';
import { ContextMenuProvider } from '../ContextMenuProvider';
import { BUILTIN_LAYOUT_PRESETS } from '../../engine/layout-engine';
import type { WorkspaceLayoutConfig } from '../../types/layout';
import type { RawCharacterState, ResolvedCharacterSheet } from '../../types/character';
import type { CombatEncounterState } from '../../types/combat';
import type { SheetBlocks } from '../sheet/types';

afterEach(cleanup);

function makeLayout(): WorkspaceLayoutConfig {
  const base = structuredClone(BUILTIN_LAYOUT_PRESETS[0]!);
  base.widgets = [
    { id: 'vitals', label: 'Vitals', colSpan: 4, heightPreset: 'auto', visible: true },
    { id: 'abilities', label: 'Abilities', colSpan: 4, heightPreset: 'auto', visible: true },
    { id: 'skills', label: 'Skills', colSpan: 4, heightPreset: 'auto', visible: true },
  ];
  return base;
}

const dummySheetBlocks: SheetBlocks = {
  hpNode: <div>HP Body</div>,
  restNode: <div>Rest Body</div>,
  conditionsNode: <div>Conditions Body</div>,
  abilitiesNode: <div>Abilities Body</div>,
  skillsNode: <div>Skills Body</div>,
  resourcesNode: <div>Resources Body</div>,
  actionsNode: <div>Actions Body</div>,
  spellsNode: <div>Spells Body</div>,
  featuresNode: <div>Features Body</div>,
};

const dummyRawChar = {
  id: 'pc-1',
  name: 'Aria',
  ruleset: '2024',
  items: [],
  classes: [],
  resources: [],
  conditions: [],
} as unknown as RawCharacterState;

const dummySheet = {
  raw: dummyRawChar,
  armorClass: { final: 15 },
  proficiencyBonus: { final: 2 },
  activities: [],
  actionsByEconomy: {
    action: [],
    bonus_action: [],
    reaction: [],
    free: [],
    special: [],
    passive: [],
  },
} as unknown as ResolvedCharacterSheet;

const dummyEncounter = {
  id: 'enc-1',
  name: 'Test',
  round: 1,
  activeTurnIndex: 0,
  initiativeRolled: false,
  combatants: [],
} as unknown as CombatEncounterState;

function renderCanvas(layout: WorkspaceLayoutConfig, onChangeLayout: (next: WorkspaceLayoutConfig) => void) {
  return render(
    <ContextMenuProvider>
      <ModularCanvas
        layout={layout}
        onChangeLayout={onChangeLayout}
        isEditing
        sheet={dummySheet}
        rawChar={dummyRawChar}
        sheetBlocks={dummySheetBlocks}
        onTriggerActivity={vi.fn()}
        onRollInlineExpression={vi.fn()}
        onToggleEquipped={vi.fn()}
        onToggleAttuned={vi.fn()}
        onOpenGearDrawer={vi.fn()}
        encounter={dummyEncounter}
        combatDrawerNode={<div>Combat</div>}
        miniVttNode={<div>VTT</div>}
        consoleLines={[]}
      />
    </ContextMenuProvider>
  );
}

describe('ModularCanvas resize & reorder', () => {
  it('reorders widgets via Move later and Move earlier toolbar buttons', () => {
    const onChangeLayout = vi.fn();
    renderCanvas(makeLayout(), onChangeLayout);

    fireEvent.click(screen.getByRole('button', { name: 'Move Vitals later' }));
    expect(onChangeLayout).toHaveBeenCalledTimes(1);
    const nextOrder = onChangeLayout.mock.calls[0]![0].widgets.map((w: { id: string }) => w.id);
    expect(nextOrder).toEqual(['abilities', 'vitals', 'skills']);

    fireEvent.click(screen.getByRole('button', { name: 'Move Skills earlier' }));
    const prevOrder = onChangeLayout.mock.calls[1]![0].widgets.map((w: { id: string }) => w.id);
    expect(prevOrder).toEqual(['vitals', 'skills', 'abilities']);
  });

  it('reorders widgets via drag and drop in edit mode', () => {
    const onChangeLayout = vi.fn();
    const { container } = renderCanvas(makeLayout(), onChangeLayout);
    const cards = container.querySelectorAll('[draggable="true"]');
    expect(cards.length).toBe(3);

    fireEvent.dragStart(cards[0]!, { dataTransfer: { effectAllowed: 'move', setData: vi.fn() } });
    fireEvent.dragOver(cards[2]!);
    fireEvent.drop(cards[2]!);

    expect(onChangeLayout).toHaveBeenCalledTimes(1);
    const droppedOrder = onChangeLayout.mock.calls[0]![0].widgets.map((w: { id: string }) => w.id);
    expect(droppedOrder).toEqual(['abilities', 'skills', 'vitals']);
  });

  it('resizes widget width and height with keyboard arrows on accessible separator handles', () => {
    const onChangeLayout = vi.fn();
    renderCanvas(makeLayout(), onChangeLayout);

    const widthHandle = screen.getByRole('separator', { name: 'Resize Vitals width' });
    expect(widthHandle.getAttribute('aria-valuenow')).toBe('4');
    expect(widthHandle.getAttribute('aria-valuemin')).toBe('3');
    expect(widthHandle.getAttribute('aria-valuemax')).toBe('12');

    fireEvent.keyDown(widthHandle, { key: 'ArrowRight' });
    expect(onChangeLayout).toHaveBeenCalledTimes(1);
    expect(onChangeLayout.mock.calls[0]![0].widgets[0].colSpan).toBe(5);

    fireEvent.keyDown(widthHandle, { key: 'ArrowLeft' });
    expect(onChangeLayout).toHaveBeenCalledTimes(2);
    expect(onChangeLayout.mock.calls[1]![0].widgets[0].colSpan).toBe(3);

    const heightHandle = screen.getByRole('separator', { name: 'Resize Vitals height' });
    expect(heightHandle.getAttribute('aria-valuemin')).toBe('160');
    expect(heightHandle.getAttribute('aria-valuemax')).toBe('1600');
    fireEvent.keyDown(heightHandle, { key: 'ArrowDown' });
    expect(onChangeLayout).toHaveBeenCalledTimes(3);
    expect(onChangeLayout.mock.calls[2]![0].widgets[0].heightPx).toBeGreaterThanOrEqual(160);
  });
});
