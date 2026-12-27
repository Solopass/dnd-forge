// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CombatEncounterState } from '../../types/combat';
import { BattlemapDragReadout, BattlemapPrompts } from '../battlemap/BattlemapPrompts';

afterEach(cleanup);

const emptyEconomy = {
  action: false,
  bonus_action: false,
  reaction: false,
  free: false,
  special: false,
};

function makeEncounter(
  combatants: CombatEncounterState['combatants'],
  activeEffects: CombatEncounterState['activeEffects'] = []
): CombatEncounterState {
  return {
    id: 'enc-1',
    name: 'Skies',
    round: 1,
    activeTurnIndex: 0,
    initiativeRolled: true,
    activeEffects,
    log: [],
    combatants,
  };
}

describe('BattlemapPrompts fall-risk strip', () => {
  it('shows Fall button for airborne prone/stopped tokens and calls onFallToken', () => {
    const onFallToken = vi.fn();
    const enc = makeEncounter([
      {
        id: 'fly-1',
        name: 'Harpy',
        kind: 'monster',
        hp: { current: 20, max: 20, temp: 0 },
        ac: 11,
        initiative: 10,
        dexModifier: 1,
        speedFeet: 40,
        elevationFeet: 30,
        conditions: ['Prone'],
        turnEconomyUsed: { ...emptyEconomy },
      },
      {
        id: 'ground-1',
        name: 'Goblin',
        kind: 'monster',
        hp: { current: 7, max: 7, temp: 0 },
        ac: 15,
        initiative: 8,
        dexModifier: 2,
        speedFeet: 30,
        elevationFeet: 0,
        conditions: ['Prone'],
        turnEconomyUsed: { ...emptyEconomy },
      },
    ]);
    render(
      <BattlemapPrompts
        encounter={enc}
        playerView={false}
        selectedTokenId={null}
        releaseBeforeMoveId={null}
        setReleaseBeforeMoveId={vi.fn()}
        oaPrompt={null}
        setOaPrompt={vi.fn()}
        onFallToken={onFallToken}
      />
    );
    const btn = screen.getByRole('button', { name: 'Fall Harpy (30 ft)' });
    expect(btn).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Goblin/ })).toBeNull();
    fireEvent.click(btn);
    expect(onFallToken).toHaveBeenCalledWith('fly-1');
  });

  it('excludes airborne tokens with Hover or active Feather Fall', () => {
    const enc = makeEncounter(
      [
        {
          id: 'hover-1',
          name: 'Beholder',
          kind: 'monster',
          hp: { current: 180, max: 180, temp: 0 },
          ac: 18,
          initiative: 10,
          dexModifier: 2,
          speedFeet: 20,
          elevationFeet: 20,
          conditions: ['Prone'],
          monsterMeta: { ac: 18, hp: 180, dexModifier: 2, traits: ['Hover: cannot fall while hovering'] },
          turnEconomyUsed: { ...emptyEconomy },
        },
        {
          id: 'ff-1',
          name: 'Wizard',
          kind: 'pc',
          hp: { current: 16, max: 16, temp: 0 },
          ac: 12,
          initiative: 14,
          dexModifier: 2,
          speedFeet: 30,
          elevationFeet: 40,
          conditions: ['Stunned'],
          turnEconomyUsed: { ...emptyEconomy },
        },
      ],
      [
        {
          id: 'eff-1',
          name: 'Feather Fall',
          sourceCombatantId: 'ff-1',
          targetCombatantId: 'ff-1',
          isConcentration: false,
          expiration: 'rounds_remaining',
          roundsRemaining: 10,
        },
      ]
    );
    render(
      <BattlemapPrompts
        encounter={enc}
        playerView={false}
        selectedTokenId={null}
        releaseBeforeMoveId={null}
        setReleaseBeforeMoveId={vi.fn()}
        oaPrompt={null}
        setOaPrompt={vi.fn()}
        onFallToken={vi.fn()}
      />
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows Drop to 0 HP button for visible suffocating tokens in water and excludes water breathers', () => {
    const onAdjustTokenHp = vi.fn();
    const enc: CombatEncounterState = {
      ...makeEncounter([
        {
          id: 'choke-1',
          name: 'Bandit',
          kind: 'monster',
          x: 1,
          y: 1,
          hp: { current: 11, max: 11, temp: 5 },
          ac: 12,
          initiative: 10,
          dexModifier: 1,
          speedFeet: 30,
          conditions: [],
          chokeRoundsRemaining: 0,
          turnEconomyUsed: { ...emptyEconomy },
        },
        {
          id: 'fish-1',
          name: 'Merfolk',
          kind: 'monster',
          x: 1,
          y: 1,
          hp: { current: 11, max: 11, temp: 0 },
          ac: 11,
          initiative: 9,
          dexModifier: 1,
          speedFeet: 10,
          conditions: [],
          chokeRoundsRemaining: 0,
          monsterMeta: { ac: 11, hp: 11, dexModifier: 1, traits: ['Amphibious'] },
          turnEconomyUsed: { ...emptyEconomy },
        },
        {
          id: 'hidden-1',
          name: 'Lurker',
          kind: 'monster',
          x: 1,
          y: 1,
          hidden: true,
          hp: { current: 10, max: 10, temp: 0 },
          ac: 12,
          initiative: 8,
          dexModifier: 1,
          speedFeet: 30,
          conditions: [],
          chokeRoundsRemaining: 0,
          turnEconomyUsed: { ...emptyEconomy },
        },
      ]),
      map: {
        cols: 10,
        rows: 10,
        gridFeet: 5,
        templates: [],
        terrainCells: [{ x: 1, y: 1, kind: 'water' }],
      },
    };
    render(
      <BattlemapPrompts
        encounter={enc}
        playerView={false}
        selectedTokenId={null}
        releaseBeforeMoveId={null}
        setReleaseBeforeMoveId={vi.fn()}
        oaPrompt={null}
        setOaPrompt={vi.fn()}
        onAdjustTokenHp={onAdjustTokenHp}
      />
    );
    const btn = screen.getByRole('button', { name: 'Drop Bandit to 0 HP' });
    expect(btn).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Merfolk/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Lurker/ })).toBeNull();
    fireEvent.click(btn);
    expect(onAdjustTokenHp).toHaveBeenCalledWith('choke-1', -16);
  });
});

describe('BattlemapDragReadout movement cost parity', () => {
  it('applies squeezing extra cost and ignores water difficult terrain for swim speeds', () => {
    const enc: CombatEncounterState = {
      ...makeEncounter([
        {
          id: 'sq-1',
          name: 'Knight',
          kind: 'pc',
          x: 0,
          y: 0,
          hp: { current: 20, max: 20, temp: 0 },
          ac: 18,
          initiative: 10,
          dexModifier: 0,
          speedFeet: 30,
          conditions: ['Squeezing'],
          turnEconomyUsed: { ...emptyEconomy },
        },
        {
          id: 'sw-1',
          name: 'Merfolk',
          kind: 'monster',
          x: 0,
          y: 0,
          hp: { current: 11, max: 11, temp: 0 },
          ac: 11,
          initiative: 9,
          dexModifier: 1,
          speedFeet: 40,
          conditions: [],
          monsterMeta: { ac: 11, hp: 11, dexModifier: 1, speeds: '10 ft., swim 40 ft.' },
          turnEconomyUsed: { ...emptyEconomy },
        },
      ]),
      map: {
        cols: 10,
        rows: 10,
        gridFeet: 5,
        templates: [],
        terrainCells: [{ x: 1, y: 0, kind: 'water' }],
      },
    };
    const { rerender } = render(
      <BattlemapDragReadout
        encounter={enc}
        dragPreview={{ id: 'sq-1', origX: 0, origY: 0, x: 2, y: 0 }}
        gridFeet={5}
        activeCharSpeedFeet={30}
        releaseBeforeMoveId={null}
      />
    );
    // 2 squares: 1 water (10+5=15) + 1 open (5+5=10) = 25 ft
    expect(screen.getByRole('status').textContent).toContain('25 / 30 ft');

    rerender(
      <BattlemapDragReadout
        encounter={enc}
        dragPreview={{ id: 'sw-1', origX: 0, origY: 0, x: 2, y: 0 }}
        gridFeet={5}
        activeCharSpeedFeet={40}
        releaseBeforeMoveId={null}
      />
    );
    // Swim speed ignores water difficult terrain: 2 open squares = 10 ft
    expect(screen.getByRole('status').textContent).toContain('10 / 40 ft');
  });

  it('shows Carrying names for mounts and Solo drag will dismount for mounted riders', () => {
    const enc = makeEncounter([
      {
        id: 'mount-1',
        name: 'Warhorse',
        kind: 'monster',
        x: 2,
        y: 2,
        hp: { current: 19, max: 19, temp: 0 },
        ac: 11,
        initiative: 12,
        dexModifier: 1,
        speedFeet: 60,
        conditions: [],
        turnEconomyUsed: { ...emptyEconomy },
      },
      {
        id: 'rider-1',
        name: 'Paladin',
        kind: 'pc',
        x: 2,
        y: 2,
        mountedOnId: 'mount-1',
        hp: { current: 28, max: 28, temp: 0 },
        ac: 18,
        initiative: 12,
        dexModifier: 0,
        speedFeet: 30,
        conditions: [],
        turnEconomyUsed: { ...emptyEconomy },
      },
    ]);
    const { rerender } = render(
      <BattlemapDragReadout
        encounter={enc}
        dragPreview={{ id: 'mount-1', origX: 2, origY: 2, x: 4, y: 2 }}
        gridFeet={5}
        activeCharSpeedFeet={60}
        releaseBeforeMoveId={null}
      />
    );
    expect(screen.getByRole('status').textContent).toContain('Carrying Paladin');

    rerender(
      <BattlemapDragReadout
        encounter={enc}
        dragPreview={{ id: 'rider-1', origX: 2, origY: 2, x: 4, y: 2 }}
        gridFeet={5}
        activeCharSpeedFeet={30}
        releaseBeforeMoveId={null}
      />
    );
    expect(screen.getByRole('status').textContent).toContain('Solo drag will dismount');
  });
});

describe('BattlemapPrompts repeat condition save banner', () => {
  it('renders Roll, Pass, Fail, and Dismiss controls for queued repeat saves', () => {
    const onResolve = vi.fn();
    const onClear = vi.fn();
    const enc: CombatEncounterState = {
      ...makeEncounter([
        {
          id: 'pc-1',
          name: 'Bryn',
          kind: 'pc',
          x: 0,
          y: 0,
          hp: { current: 20, max: 20, temp: 0 },
          ac: 14,
          initiative: 10,
          dexModifier: 2,
          conditions: ['Paralyzed'],
          turnEconomyUsed: { ...emptyEconomy },
        },
      ]),
      activeEffects: [
        {
          id: 'eff-1',
          name: 'Hold Person',
          sourceCombatantId: 'caster-1',
          targetCombatantId: 'pc-1',
          isConcentration: true,
          expiration: 'end_of_target_turn',
          conditions: ['Paralyzed'],
          repeatSave: { ability: 'wis', dc: 14, when: 'end', spell: true },
        },
      ],
    };
    render(
      <BattlemapPrompts
        encounter={enc}
        playerView={false}
        selectedTokenId={null}
        releaseBeforeMoveId={null}
        setReleaseBeforeMoveId={vi.fn()}
        oaPrompt={null}
        setOaPrompt={vi.fn()}
        pendingRepeatSavePrompts={[
          {
            id: 'pc-1:eff-1:end',
            combatantId: 'pc-1',
            combatantName: 'Bryn',
            effectId: 'eff-1',
            effectName: 'Hold Person',
            conditions: ['Paralyzed'],
            ability: 'wis',
            dc: 14,
            when: 'end',
          },
          {
            id: 'pc-2:stale-eff:end',
            combatantId: 'pc-2',
            combatantName: 'Ghost',
            effectId: 'stale-eff',
            effectName: 'Ended Spell',
            conditions: ['Frightened'],
            ability: 'wis',
            dc: 12,
            when: 'end',
          },
        ]}
        onResolveRepeatSavePrompt={onResolve}
        onClearRepeatSavePrompt={onClear}
      />
    );
    expect(screen.getByRole('alert').textContent).toContain('Bryn — Hold Person (DC 14 WIS, end of turn)');
    expect(screen.getByRole('alert').textContent).not.toContain('Ghost');
    fireEvent.click(screen.getByRole('button', { name: 'Roll Bryn' }));
    expect(onResolve).toHaveBeenCalledWith('pc-1:eff-1:end', 'roll');
    fireEvent.click(screen.getByRole('button', { name: 'Pass' }));
    expect(onResolve).toHaveBeenCalledWith('pc-1:eff-1:end', 'pass');
    fireEvent.click(screen.getByRole('button', { name: 'Fail' }));
    expect(onResolve).toHaveBeenCalledWith('pc-1:eff-1:end', 'fail');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onClear).toHaveBeenCalledWith('pc-1:eff-1:end');
  });
});
