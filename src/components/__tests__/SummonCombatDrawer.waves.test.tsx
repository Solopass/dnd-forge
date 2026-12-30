// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SummonCombatDrawer } from '../SummonCombatDrawer';
import { saveWaveQueue } from '../../storage/encounter-waves';
import type { CombatantNode, CombatEncounterState } from '../../types/combat';

type DrawerProps = Parameters<typeof SummonCombatDrawer>[0];

const goblinNode: CombatantNode = {
  id: 'g1',
  name: 'Goblin One',
  kind: 'monster',
  initiative: 10,
  dexModifier: 2,
  ac: 15,
  hp: { current: 7, max: 7, temp: 0 },
  conditions: [],
  turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
};

const encounter: CombatEncounterState = {
  id: 'enc-w',
  name: 'Wave fight',
  round: 1,
  activeTurnIndex: 0,
  combatants: [goblinNode],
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
    onAddMonster: vi.fn(),
    ...extra,
  };
  return render(<SummonCombatDrawer {...(base as DrawerProps)} />);
}

describe('SummonCombatDrawer mid-combat wave queue', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(cleanup);

  it('shows Spawn Next Wave for DMs, updates live on saveWaveQueue, and hides for players', () => {
    mount();
    expect(screen.queryByRole('button', { name: /Spawn Next Wave/i })).toBeNull();

    act(() => {
      saveWaveQueue([
        { id: 'w1', name: 'Goblin Backup', items: [{ entityId: 'goblin', name: 'Goblin', count: 2 }] },
      ]);
    });
    expect(screen.getByRole('button', { name: 'Spawn Next Wave (1)' })).toBeTruthy();

    cleanup();
    mount({ playerView: true, isPlayerRole: true });
    expect(screen.queryByRole('button', { name: /Spawn Next Wave/i })).toBeNull();
  });

  it('spawns resolved monsters and shows a notice if a queued wave has no matching monsters', () => {
    const onAddMonster = vi.fn();
    saveWaveQueue([
      { id: 'w-bad', name: 'Phantom Wave', items: [{ entityId: 'ghost-123', name: 'Nonexistent Beast', count: 1 }] },
    ]);
    mount({ onAddMonster });

    fireEvent.click(screen.getByRole('button', { name: 'Spawn Next Wave (1)' }));
    expect(onAddMonster).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toContain('Phantom Wave');

    act(() => {
      saveWaveQueue([
        { id: 'w-good', name: 'Goblins', items: [{ entityId: 'goblin', name: 'Goblin', count: 2 }] },
      ]);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Spawn Next Wave (1)' }));
    expect(onAddMonster).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: /Spawn Next Wave/i })).toBeNull();
  });
});
