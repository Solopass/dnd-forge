// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CombatantNode } from '../../types/combat';
import { SelectedTokenBar } from '../battlemap/SelectedTokenBar';

afterEach(cleanup);

const emptyEconomy = {
  action: false,
  bonus_action: false,
  reaction: false,
  free: false,
  special: false,
};

function makeNode(overrides: Partial<CombatantNode> = {}): CombatantNode {
  return {
    id: 'pc-1',
    name: 'Paladin',
    kind: 'pc',
    x: 1,
    y: 1,
    hp: { current: 28, max: 28, temp: 0 },
    ac: 18,
    initiative: 12,
    dexModifier: 0,
    speedFeet: 30,
    conditions: [],
    turnEconomyUsed: { ...emptyEconomy },
    ...overrides,
  };
}

describe('SelectedTokenBar', () => {
  it('displays breath rounds before choking and choking rounds once suffocating', () => {
    const water = [{ x: 1, y: 1, kind: 'water' as const }];
    const { rerender } = render(
      <SelectedTokenBar
        selectedToken={makeNode({ breathRoundsRemaining: 24 })}
        terrainCells={water}
        pcConMods={{ 'pc-1': 2 }}
        tokenLightSelect={null}
        tokenDarkvisionField={null}
      />
    );
    expect(screen.getByText('In Water (Breath: 24r)')).toBeTruthy();

    rerender(
      <SelectedTokenBar
        selectedToken={makeNode({ chokeRoundsRemaining: 2 })}
        terrainCells={water}
        pcConMods={{ 'pc-1': 2 }}
        tokenLightSelect={null}
        tokenDarkvisionField={null}
      />
    );
    expect(screen.getByText('In Water (Choke: 2r)')).toBeTruthy();

    rerender(
      <SelectedTokenBar
        selectedToken={makeNode()}
        terrainCells={water}
        pcConMods={{ 'pc-1': 2 }}
        tokenLightSelect={null}
        tokenDarkvisionField={null}
      />
    );
    expect(screen.getByText('In Water')).toBeTruthy();
  });

  it('toggles mountControl and renders STR jump readout', () => {
    const onSetTokenMountControl = vi.fn();
    const mount = makeNode({ id: 'mount-1', name: 'Warhorse', kind: 'monster', speedFeet: 60 });
    const rider = makeNode({ mountedOnId: 'mount-1', mountControl: 'controlled' });

    render(
      <SelectedTokenBar
        selectedToken={rider}
        combatants={[rider, mount]}
        pcStrScores={{ 'pc-1': 16 }}
        onSetTokenMountControl={onSetTokenMountControl}
        tokenLightSelect={null}
        tokenDarkvisionField={null}
      />
    );

    expect(screen.getByText('Mounted: Warhorse')).toBeTruthy();
    expect(screen.getByText('Jump 16/6 ft (st. 8/3)')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Controlled' }));
    expect(onSetTokenMountControl).toHaveBeenCalledWith('pc-1', 'independent');
  });

  it('shows controlled-mount Dash/Disengage/Dodge shortcuts targeting the mount', () => {
    const onDash = vi.fn();
    const onDisengage = vi.fn();
    const onDodge = vi.fn();
    const mount = makeNode({ id: 'mount-1', name: 'Warhorse', kind: 'monster', speedFeet: 60 });
    const rider = makeNode({ mountedOnId: 'mount-1', mountControl: 'controlled' });

    render(
      <SelectedTokenBar
        selectedToken={rider}
        combatants={[rider, mount]}
        onDashCombatant={onDash}
        onDisengageCombatant={onDisengage}
        onDodgeCombatant={onDodge}
        tokenLightSelect={null}
        tokenDarkvisionField={null}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Mount Dash' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mount Disengage' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mount Dodge' }));
    expect(onDash).toHaveBeenCalledWith('mount-1');
    expect(onDisengage).toHaveBeenCalledWith('mount-1');
    expect(onDodge).toHaveBeenCalledWith('mount-1');
  });

  it('shows Surface / Gasp button when holding breath or choking and invokes onClearTokenBreath', () => {
    const onClearTokenBreath = vi.fn();
    render(
      <SelectedTokenBar
        selectedToken={makeNode({ breathRoundsRemaining: 10 })}
        onClearTokenBreath={onClearTokenBreath}
        tokenLightSelect={null}
        tokenDarkvisionField={null}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Surface / Gasp' }));
    expect(onClearTokenBreath).toHaveBeenCalledWith('pc-1');
  });

  it('warns when a ridden mount has a speed-0 condition', () => {
    const mount = makeNode({ id: 'mount-1', name: 'Warhorse', kind: 'monster', conditions: ['Grappled'] });
    const rider = makeNode({ mountedOnId: 'mount-1' });
    render(
      <SelectedTokenBar
        selectedToken={mount}
        combatants={[mount, rider]}
        tokenLightSelect={null}
        tokenDarkvisionField={null}
      />
    );
    expect(screen.getByText('Mount immobilized (Grappled)')).toBeTruthy();
  });

  it('shows Surface / Gasp when holdingBreath is true even without round counters', () => {
    const onClearTokenBreath = vi.fn();
    render(
      <SelectedTokenBar
        selectedToken={makeNode({ holdingBreath: true })}
        onClearTokenBreath={onClearTokenBreath}
        tokenLightSelect={null}
        tokenDarkvisionField={null}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Surface / Gasp' }));
    expect(onClearTokenBreath).toHaveBeenCalledWith('pc-1');
  });

  it('computes 3D distance badge to nearest visible token and skips hidden or NaN tokens', () => {
    const flyer = makeNode({ id: 'flyer', name: 'Aarakocra', x: 0, y: 0, elevationFeet: 20 });
    const hiddenClose = makeNode({ id: 'gob-h', name: 'Hidden Goblin', kind: 'monster', hidden: true, x: 1, y: 0, elevationFeet: 0 });
    const badCoord = makeNode({ id: 'bad', name: 'Bad Token', kind: 'monster', x: Number.NaN, y: 0, elevationFeet: 0 });
    const visibleFoe = makeNode({ id: 'orc', name: 'Orc', kind: 'monster', x: 3, y: 0, elevationFeet: 0 });

    render(
      <SelectedTokenBar
        selectedToken={flyer}
        combatants={[flyer, hiddenClose, badCoord, visibleFoe]}
        tokenLightSelect={null}
        tokenDarkvisionField={null}
      />
    );

    const badge = screen.getByText('3D: 20 ft → Orc');
    expect(badge.getAttribute('title')).toContain('5e grid');
    expect(badge.getAttribute('title')).toContain('25 ft (true diagonal)');
    expect(screen.queryByText(/Hidden Goblin/)).toBeNull();
    expect(screen.queryByText(/NaN/)).toBeNull();
  });

  it('aligns Mounted badge tooltip with Independent default when mountControl is undefined', () => {
    const mount = makeNode({ id: 'mount-1', name: 'Warhorse', kind: 'monster', speedFeet: 60 });
    const rider = makeNode({ mountedOnId: 'mount-1' });

    const { rerender } = render(
      <SelectedTokenBar
        selectedToken={rider}
        combatants={[rider, mount]}
        onSetTokenMountControl={vi.fn()}
        tokenLightSelect={null}
        tokenDarkvisionField={null}
      />
    );

    expect(screen.getByRole('button', { name: 'Independent' })).toBeTruthy();
    const badge = screen.getByText('Mounted: Warhorse');
    expect(badge.getAttribute('title')).toContain('(independent, speed 60 ft');
    expect(badge.getAttribute('title')).toContain('independent turn');

    rerender(
      <SelectedTokenBar
        selectedToken={makeNode({ mountedOnId: 'mount-1', mountControl: 'controlled' })}
        combatants={[rider, mount]}
        onSetTokenMountControl={vi.fn()}
        tokenLightSelect={null}
        tokenDarkvisionField={null}
      />
    );
    expect(badge.getAttribute('title')).toContain('(controlled, speed 60 ft');
    expect(badge.getAttribute('title')).toContain('Dash, Disengage, Dodge');
    expect(badge.getAttribute('title')).toContain('shares turn');
  });
});
