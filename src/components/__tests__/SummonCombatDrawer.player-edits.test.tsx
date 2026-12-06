// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SummonCombatDrawer } from '../SummonCombatDrawer';
import type { CombatantNode, CombatEncounterState } from '../../types/combat';

type DrawerProps = Parameters<typeof SummonCombatDrawer>[0];

function pc(id: string, name: string, characterId?: string): CombatantNode {
  return {
    id,
    name,
    kind: 'pc',
    characterId,
    initiative: 10,
    dexModifier: 0,
    ac: 15,
    hp: { current: 20, max: 20, temp: 0 },
    conditions: ['Prone'],
    turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
  };
}

const encounter: CombatEncounterState = {
  id: 'enc-t',
  name: 'Test fight',
  round: 1,
  activeTurnIndex: 0,
  combatants: [pc('tok-ann', 'Ann', 'char-ann'), pc('tok-bob', 'Bob', 'char-bob')],
  activeEffects: [],
  log: [],
};

function mount(extra: Partial<DrawerProps>) {
  const base: Partial<DrawerProps> = {
    encounter,
    encounterList: [encounter],
    partyLevels: [3, 3],
    pendingConcDc: null,
    playerView: true,
    isPlayerRole: true,
    selectedTargetIds: [],
    ...extra,
  };
  // Callbacks are left out: these tests only render and expand cards, which call none of them.
  const props = base as DrawerProps;
  const view = render(<SummonCombatDrawer {...props} />);
  // Only the active combatant's card starts expanded; open Bob's too (clicking the card toggles it).
  fireEvent.click(screen.getByText('Bob'));
  return view;
}

describe('combat drawer: what a Live Table player can edit', () => {
  afterEach(cleanup);

  it('without a limit (DM or offline player view) every PC row has HP controls', () => {
    mount({});
    expect(screen.getByRole('spinbutton', { name: 'Ann HP delta' })).toBeTruthy();
    expect(screen.getByRole('spinbutton', { name: 'Bob HP delta' })).toBeTruthy();
  });

  it('a connected player edits only their own token, by token id or character id', () => {
    mount({ editableCombatantId: 'tok-ann' });
    expect(screen.getByRole('spinbutton', { name: 'Ann HP delta' })).toBeTruthy();
    expect(screen.queryByRole('spinbutton', { name: 'Bob HP delta' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Bob turn economy' })).toBeNull();
    expect((screen.getByRole('spinbutton', { name: 'Bob initiative' }) as HTMLInputElement).disabled).toBe(true);
    cleanup();

    mount({ editableCombatantId: 'char-bob' });
    expect(screen.queryByRole('spinbutton', { name: 'Ann HP delta' })).toBeNull();
    expect(screen.getByRole('spinbutton', { name: 'Bob HP delta' })).toBeTruthy();
  });

  it('with no own token (null) every row is read-only', () => {
    mount({ editableCombatantId: null });
    expect(screen.queryByRole('spinbutton', { name: 'Ann HP delta' })).toBeNull();
    expect(screen.queryByRole('spinbutton', { name: 'Bob HP delta' })).toBeNull();
  });
});
