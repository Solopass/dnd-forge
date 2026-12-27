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
});
