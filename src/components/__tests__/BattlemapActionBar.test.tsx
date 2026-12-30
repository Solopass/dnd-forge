// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BattlemapActionBar } from '../battlemap/ActionBar';
import type { CombatantNode } from '../../types/combat';

afterEach(cleanup);

const baseMount: CombatantNode = {
  id: 'mount-1',
  name: 'Warhorse',
  kind: 'monster',
  initiative: 15,
  dexModifier: 1,
  ac: 11,
  hp: { current: 19, max: 19, temp: 0 },
  x: 1,
  y: 1,
  speedFeet: 60,
  conditions: [],
  turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
};

const baseProps = {
  showActionPicker: true,
  playerView: false,
  resolvedActions: [],
  selectedAction: null,
  selectedTargetIds: [],
  selectedToken: baseMount,
  ownedCharacterId: 'pc-1',
  draftAoE: null,
  aoeHitCombatants: [],
  tokenLightSelect: null,
  aoeStart: () => ({ x: 0, y: 0, angleDeg: 0 }),
  setSelectedActionId: vi.fn(),
  setDraftAoE: vi.fn(),
  onAddTemplate: vi.fn(),
  onDashCombatant: vi.fn(),
  onDisengageCombatant: vi.fn(),
  onDodgeCombatant: vi.fn(),
};

describe('BattlemapActionBar', () => {
  it('shows controlled-mount restriction badge when isControlledMount is true', () => {
    render(<BattlemapActionBar {...baseProps} isControlledMount={true} />);
    expect(screen.getByText('Controlled mount: Dash / Disengage / Dodge only')).toBeTruthy();
  });

  it('hides controlled-mount restriction badge when isControlledMount is false or omitted', () => {
    render(<BattlemapActionBar {...baseProps} />);
    expect(screen.queryByText('Controlled mount: Dash / Disengage / Dodge only')).toBeNull();
  });

  it('toggles strict enforcement to disable non-mount actions while keeping Dash/Disengage/Dodge enabled', () => {
    render(
      <BattlemapActionBar
        {...baseProps}
        isControlledMount={true}
        onHelpCombatant={vi.fn()}
        onReadyCombatantAction={vi.fn()}
        onHideCombatant={vi.fn()}
        onUtilizeCombatant={vi.fn()}
      />
    );
    const helpBtn = screen.getByRole('button', { name: 'Help' }) as HTMLButtonElement;
    const readyBtn = screen.getByRole('button', { name: 'Ready' }) as HTMLButtonElement;
    const hideBtn = screen.getByRole('button', { name: 'Hide' }) as HTMLButtonElement;
    const utilizeBtn = screen.getByRole('button', { name: 'Utilize' }) as HTMLButtonElement;
    const dashBtn = screen.getByRole('button', { name: 'Dash (2× Move)' }) as HTMLButtonElement;
    expect(helpBtn.disabled).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Enforce' }));
    expect(screen.getByRole('button', { name: 'Strict ON' })).toBeTruthy();
    expect(helpBtn.disabled).toBe(true);
    expect(readyBtn.disabled).toBe(true);
    expect(hideBtn.disabled).toBe(true);
    expect(utilizeBtn.disabled).toBe(true);
    expect(dashBtn.disabled).toBe(false);
    expect((screen.getByRole('button', { name: 'Disengage' }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('button', { name: 'Dodge' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('opens freeform AoE Group Save, allows editing DC, clamps 1..30, and triggers a free save activity', () => {
    const onTriggerActivity = vi.fn();
    const onAddTemplate = vi.fn();
    const onSetTargets = vi.fn();
    const setDraftAoE = vi.fn();
    const { rerender } = render(
      <BattlemapActionBar
        {...baseProps}
        draftAoE={{ kind: 'sphere', x: 2, y: 2, radiusFeet: 20, angleDeg: 0 }}
        aoeHitCombatants={[baseMount]}
        onTriggerActivity={onTriggerActivity}
        onAddTemplate={onAddTemplate}
        onSetTargets={onSetTargets}
        setDraftAoE={setDraftAoE}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Group Save' }));
    const dcInput = screen.getByLabelText('Save DC') as HTMLInputElement;
    fireEvent.change(dcInput, { target: { value: '' } });
    expect(dcInput.value).toBe('');
    fireEvent.change(dcInput, { target: { value: '99' } });
    fireEvent.change(screen.getByLabelText('Save ability'), { target: { value: 'wis' } });
    fireEvent.change(screen.getByLabelText('Damage formula'), { target: { value: '4d6' } });
    fireEvent.change(screen.getByLabelText('Damage type'), { target: { value: 'radiant' } });

    fireEvent.click(screen.getByRole('button', { name: 'Roll Save (1)' }));
    expect(onAddTemplate).toHaveBeenCalledWith('sphere', 2, 2, 20, 0);
    expect(onSetTargets).toHaveBeenCalledWith(['mount-1']);
    expect(onTriggerActivity).toHaveBeenCalledTimes(1);
    const activity = onTriggerActivity.mock.calls[0]![0];
    expect(activity.type).toBe('save');
    expect(activity.actionEconomy).toBe('free');
    expect(activity.saveAbility).toBe('wis');
    expect(activity.computedSaveDc).toBe(30);
    expect(activity.damageFormula).toBe('4d6');
    expect(activity.damageType).toBe('radiant');

    // Reopen and clear draftAoE externally -> Group Save form closes.
    fireEvent.click(screen.getByRole('button', { name: 'Group Save' }));
    expect(screen.getByRole('form', { name: 'Freeform AoE Group Save' })).toBeTruthy();
    rerender(
      <BattlemapActionBar
        {...baseProps}
        draftAoE={null}
        aoeHitCombatants={[]}
        onTriggerActivity={onTriggerActivity}
        onAddTemplate={onAddTemplate}
        onSetTargets={onSetTargets}
        setDraftAoE={setDraftAoE}
      />
    );
    expect(screen.queryByRole('form', { name: 'Freeform AoE Group Save' })).toBeNull();
  });
});
