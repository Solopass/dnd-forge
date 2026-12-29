// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { buildCombatantMenuItems } from '../context-menus/combatantMenu';
import { ContextMenuProvider } from '../ContextMenuProvider';
import { CombatantRowCard } from '../combat-drawer/CombatantRowCard';
import { TurnStrip } from '../TurnStrip';
import { ConcentrationChip } from '../ConcentrationChip';
import type { CombatantNode } from '../../types/combat';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const GOBLIN: CombatantNode = {
  id: 'gob-1',
  name: 'Goblin Scout',
  kind: 'monster',
  hp: { current: 7, max: 7, temp: 0 },
  ac: 15,
  initiative: 12,
  dexModifier: 2,
  conditions: ['prone'],
  size: 'small',
  hidden: false,
  actions: [],
  turnEconomyUsed: {
    action: false,
    bonus_action: false,
    reaction: false,
    free: false,
    special: false,
  },
};

describe('buildCombatantMenuItems role guards', () => {
  it('shows full controls to the DM', () => {
    const items = buildCombatantMenuItems({
      node: GOBLIN,
      targeted: false,
      hideHp: false,
      readOnly: false,
      isDm: true,
      onToggleTarget: vi.fn(),
      onInspect: vi.fn(),
      onAdjustHp: vi.fn(),
      onToggleCondition: vi.fn(),
      onSetSize: vi.fn(),
      onToggleHidden: vi.fn(),
      onRemove: vi.fn(),
      onMoveOrder: vi.fn(),
    });
    const keys = items.map((i) => i.key);
    expect(keys).toContain('target');
    expect(keys).toContain('inspect');
    expect(keys).toContain('hp-quick');
    expect(keys).toContain('conditions');
    expect(keys).toContain('size');
    expect(keys).toContain('toggle-hidden');
    expect(keys).toContain('remove');
    expect(keys).toContain('move-up');
  });

  it('hides stats and DM actions from players inspecting a monster', () => {
    const items = buildCombatantMenuItems({
      node: GOBLIN,
      targeted: true,
      hideHp: true,
      readOnly: true,
      isDm: false,
      onToggleTarget: vi.fn(),
      onInspect: vi.fn(),
      onAdjustHp: vi.fn(),
      onToggleCondition: vi.fn(),
      onSetSize: vi.fn(),
      onToggleHidden: vi.fn(),
      onRemove: vi.fn(),
    });
    const keys = items.map((i) => i.key);
    expect(keys).toContain('target');
    expect(keys).toContain('copy-name');
    expect(keys).not.toContain('inspect');
    expect(keys).not.toContain('hp-quick');
    expect(keys).not.toContain('conditions');
    expect(keys).not.toContain('size');
    expect(keys).not.toContain('toggle-hidden');
    expect(keys).not.toContain('remove');
  });

  it('lets a player edit their own PC without exposing DM-only items', () => {
    const items = buildCombatantMenuItems({
      node: { ...GOBLIN, kind: 'pc', name: 'Aria' },
      targeted: false,
      hideHp: false,
      readOnly: false,
      isDm: false,
      onToggleTarget: vi.fn(),
      onInspect: vi.fn(),
      onAdjustHp: vi.fn(),
      onToggleCondition: vi.fn(),
      onToggleHidden: vi.fn(),
      onRemove: vi.fn(),
    });
    const keys = items.map((i) => i.key);
    expect(keys).toContain('hp-quick');
    expect(keys).toContain('conditions');
    expect(keys).not.toContain('toggle-hidden');
    expect(keys).not.toContain('remove');
  });
});

describe('CombatantRowCard context menu', () => {
  it('opens on right-click and dispatches target, HP, and remove actions', () => {
    const onToggleTarget = vi.fn();
    const onAdjustCombatantHp = vi.fn();
    const onRemoveCombatant = vi.fn();

    render(
      <ContextMenuProvider>
        <CombatantRowCard
          node={GOBLIN}
          isActive={false}
          isExpanded={false}
          playerView={false}
          isPlayerRole={false}
          selectedTargetIds={[]}
          hpDeltaValue=""
          onHpDeltaChange={() => {}}
          onApplyDelta={() => {}}
          onToggleExpanded={() => {}}
          onToggleTarget={onToggleTarget}
          onInspectCombatant={() => {}}
          onToggleCombatantHidden={() => {}}
          onSetCombatantSize={() => {}}
          onAdjustLegendary={() => {}}
          onToggleOrRollRecharge={() => {}}
          onAdjustCombatantHp={onAdjustCombatantHp}
          onSetCombatantInitiative={() => {}}
          onToggleCombatantCondition={() => {}}
          onToggleCombatantEconomy={() => {}}
          onRemoveCombatant={onRemoveCombatant}
          onTriggerCombatantActivity={() => {}}
          onTargetAttack={() => {}}
          onTargetSave={() => {}}
          mobCond="prone"
          onMobCondChange={() => {}}
        />
      </ContextMenuProvider>
    );

    const row = document.querySelector('[data-combatant-row="gob-1"]')!;
    fireEvent.contextMenu(row, { clientX: 60, clientY: 80 });
    expect(screen.getByRole('menu', { name: 'Goblin Scout actions' })).toBeTruthy();

    fireEvent.click(screen.getByRole('menuitem', { name: '−5' }));
    expect(onAdjustCombatantHp).toHaveBeenCalledWith('gob-1', -5);

    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove from encounter' }));
    expect(onRemoveCombatant).toHaveBeenCalledWith('gob-1');
  });
});

describe('TurnStrip & ConcentrationChip context menus', () => {
  it('opens TurnStrip menu with Next turn and Sound settings link', () => {
    const onNextTurn = vi.fn();
    const onOpenSoundSettings = vi.fn();

    render(
      <ContextMenuProvider>
        <TurnStrip
          model={{
            mode: 'dm',
            turnKey: '1:gob-1',
            activeId: 'gob-1',
            activeName: 'Goblin Scout',
            round: 1,
            upNext: false,
            playerEndedTurn: false,
            economy: null,
            speedFeet: 30,
            dashed: false,
            endTurn: 'next_turn',
          }}
          onEndMyTurn={() => {}}
          onNextTurn={onNextTurn}
          onOpenSoundSettings={onOpenSoundSettings}
        />
      </ContextMenuProvider>
    );

    fireEvent.contextMenu(screen.getByRole('status', { name: 'Turn' }), { clientX: 30, clientY: 30 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Initiative alert sound…' }));
    expect(onOpenSoundSettings).toHaveBeenCalledTimes(1);

    fireEvent.contextMenu(screen.getByRole('status', { name: 'Turn' }), { clientX: 30, clientY: 30 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Next turn' }));
    expect(onNextTurn).toHaveBeenCalledTimes(1);
  });

  it('opens ConcentrationChip menu and drops concentration', () => {
    const onDrop = vi.fn();
    render(
      <ContextMenuProvider>
        <ConcentrationChip
          concentration={{ spellName: 'Bless', targetNames: ['Aria'] }}
          onDrop={onDrop}
        />
      </ContextMenuProvider>
    );

    fireEvent.contextMenu(document.querySelector('[data-concentration="Bless"]')!, { clientX: 30, clientY: 30 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Drop concentration on Bless' }));
    expect(onDrop).toHaveBeenCalledTimes(1);
  });
});
