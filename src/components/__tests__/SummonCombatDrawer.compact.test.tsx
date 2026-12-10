// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SummonCombatDrawer } from '../SummonCombatDrawer';
import type { CombatantNode, CombatEncounterState } from '../../types/combat';

type DrawerProps = Parameters<typeof SummonCombatDrawer>[0];

function node(id: string, name: string, kind: 'pc' | 'monster', hp: number, extra: Partial<CombatantNode> = {}): CombatantNode {
  return {
    id,
    name,
    kind,
    initiative: 10,
    dexModifier: 0,
    ac: 15,
    hp: { current: hp, max: 20, temp: 0 },
    conditions: [],
    turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    ...extra,
  };
}

const encounter: CombatEncounterState = {
  id: 'enc-c',
  name: 'Compact fight',
  round: 1,
  activeTurnIndex: 0,
  combatants: [
    node('a', 'Ann', 'pc', 20),
    node('g1', 'Goblin One', 'monster', 7, { conditions: ['Prone', 'Poisoned'] }),
    node('g2', 'Goblin Two', 'monster', 7),
  ],
  activeEffects: [],
  log: [],
};

function mount(extra: Partial<DrawerProps> = {}) {
  const base: Partial<DrawerProps> = {
    encounter,
    encounterList: [encounter],
    partyLevels: [3],
    pendingConcDc: null,
    playerView: false,
    isPlayerRole: false,
    selectedTargetIds: [],
    ...extra,
  };
  return render(<SummonCombatDrawer {...(base as DrawerProps)} />);
}

describe('combat drawer: compact rows', () => {
  afterEach(cleanup);

  it('shows the active combatant as a full card and the others as one-line rows', () => {
    const { container } = mount();
    // Ann (active) has every control; the goblins do not
    expect(screen.getByRole('spinbutton', { name: 'Ann HP delta' })).toBeTruthy();
    expect(screen.queryByRole('spinbutton', { name: 'Goblin One HP delta' })).toBeNull();
    expect(container.querySelectorAll('[data-combatant-row]')).toHaveLength(2);
    // a row keeps initiative, name, HP numbers, AC, condition dots and Target
    const row = container.querySelector('[data-combatant-row="g1"]') as HTMLElement;
    expect(row.textContent).toContain('Goblin One');
    expect(row.textContent).toContain('7/20');
    expect(row.textContent).toContain('AC 15');
    expect(row.querySelector('[aria-label="Conditions: Prone, Poisoned"]')).toBeTruthy();
    expect(row.querySelector('button')?.textContent).toBe('Target');
  });

  it('clicking a row expands it to the full card and the Collapse button folds it back', () => {
    const { container } = mount();
    fireEvent.click(screen.getByText('Goblin One'));
    expect(screen.getByRole('spinbutton', { name: 'Goblin One HP delta' })).toBeTruthy();
    expect(container.querySelector('[data-combatant-row="g1"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse Goblin One' }));
    expect(screen.queryByRole('spinbutton', { name: 'Goblin One HP delta' })).toBeNull();
    expect(container.querySelector('[data-combatant-row="g1"]')).toBeTruthy();
  });

  it('the Expand button opens a row without toggling Target', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Expand Goblin Two' }));
    expect(screen.getByRole('spinbutton', { name: 'Goblin Two HP delta' })).toBeTruthy();
  });

  it('can fold the active combatant too', () => {
    const { container } = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse Ann' }));
    expect(container.querySelector('[data-combatant-row="a"]')).toBeTruthy();
  });

  it('a player never sees monster HP numbers, in a row or in the expanded card', () => {
    const { container } = mount({ playerView: true, isPlayerRole: true });
    const row = container.querySelector('[data-combatant-row="g1"]') as HTMLElement;
    expect(row.textContent).not.toContain('7/20');
    expect(row.textContent).not.toContain('AC 15');
    expect(row.textContent).toContain('AC ?');
    fireEvent.click(screen.getByText('Goblin One'));
    const card = screen.getByText('Goblin One').closest('.card') as HTMLElement;
    expect(card.textContent).not.toMatch(/HP\s*7/);
    expect(card.textContent).toContain('Status:');
    // the player's own PC row still shows numbers
    expect(container.textContent).toContain('HP 20 / 20');
  });
});
