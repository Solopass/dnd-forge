import { describe, expect, it, vi } from 'vitest';
import type { CombatEncounterState } from '../../types/combat';
import { handleRemoteTokenMove } from '../store/live-token-move';
import type { StoreCore } from '../store/core';

const emptyEconomy = {
  action: false,
  bonus_action: false,
  reaction: false,
  free: false,
  special: false,
};

function makeEncounter(): CombatEncounterState {
  return {
    id: 'enc-1',
    name: 'Bridge Fight',
    round: 1,
    activeTurnIndex: 0,
    initiativeRolled: true,
    activeEffects: [],
    log: [],
    map: {
      cols: 20,
      rows: 20,
      gridFeet: 5,
      terrainCells: [],
      fogCells: [],
      templates: [],
    },
    combatants: [
      {
        id: 'pc-1',
        name: 'Aria',
        kind: 'pc',
        hp: { current: 24, max: 24, temp: 0 },
        ac: 15,
        initiative: 15,
        dexModifier: 3,
        speedFeet: 30,
        conditions: [],
        turnEconomyUsed: { ...emptyEconomy },
        x: 1,
        y: 1,
      },
      {
        id: 'mon-1',
        name: 'Guard Captain',
        kind: 'monster',
        hp: { current: 30, max: 30, temp: 0 },
        ac: 16,
        initiative: 12,
        dexModifier: 2,
        speedFeet: 30,
        conditions: [],
        hasSentinel: true,
        turnEconomyUsed: { ...emptyEconomy },
        x: 2,
        y: 2,
      },
    ],
  };
}

function makeMockCore(initial: CombatEncounterState) {
  let current = initial;
  const appendLog = vi.fn();
  const pushToast = vi.fn();
  const setPendingOaPrompt = vi.fn();
  const core = {
    encounterRef: { current },
    persistEncounter: (updater: (prev: CombatEncounterState) => CombatEncounterState) => {
      current = updater(current);
      core.encounterRef.current = current;
    },
    appendLog,
    pushToast,
    setPendingOaPrompt,
  } as unknown as StoreCore;
  return {
    core,
    getEncounter: () => current,
    appendLog,
    pushToast,
    setPendingOaPrompt,
  };
}

describe('handleRemoteTokenMove', () => {
  it('sums multi-leg movement cost from msg.path and warns when over speed', () => {
    const { core, getEncounter, appendLog, pushToast } = makeMockCore(makeEncounter());
    handleRemoteTokenMove(core, {
      type: 'token_move',
      senderId: 'player-1',
      senderName: 'Aria',
      combatantId: 'pc-1',
      x: 5,
      y: 1,
      path: [
        { x: 1, y: 1 },
        { x: 1, y: 5 },
        { x: 5, y: 5 },
        { x: 5, y: 1 },
      ],
    });
    const aria = getEncounter().combatants.find((c) => c.id === 'pc-1')!;
    expect(aria.x).toBe(5);
    expect(aria.y).toBe(1);
    expect(aria.movementUsedFeet).toBe(60);
    expect(appendLog).toHaveBeenCalledWith(expect.stringContaining('exceeds 30 ft speed'), 'warn');
    expect(pushToast).toHaveBeenCalledWith(expect.stringContaining('60 ft'), 'warn');
  });

  it('deduplicates multi-leg OA triggers, annotates Sentinel, and opens pendingOaPrompt', () => {
    const enc = makeEncounter();
    const { core, appendLog, pushToast, setPendingOaPrompt } = makeMockCore(enc);
    handleRemoteTokenMove(core, {
      type: 'token_move',
      senderId: 'player-1',
      senderName: 'Aria',
      combatantId: 'pc-1',
      x: 5,
      y: 1,
      path: [
        { x: 1, y: 1 },
        { x: 1, y: 4 },
        { x: 2, y: 3 },
        { x: 5, y: 1 },
      ],
    });
    expect(setPendingOaPrompt).toHaveBeenCalledTimes(1);
    expect(setPendingOaPrompt).toHaveBeenCalledWith({
      moverId: 'pc-1',
      moverName: 'Aria',
      triggers: [{ attackerId: 'mon-1', attackerName: 'Guard Captain', reachFeet: 5 }],
    });
    expect(appendLog).toHaveBeenCalledWith(
      'Opportunity Attack! Aria left the reach of Guard Captain [Sentinel: hit stops speed].',
      'warn'
    );
    expect(pushToast).toHaveBeenCalledWith(
      'Opportunity Attack! Aria left the reach of Guard Captain [Sentinel: hit stops speed].',
      'warn'
    );
  });

  it('falls back to straight-line movement cost when msg.path is omitted', () => {
    const { core, getEncounter, setPendingOaPrompt } = makeMockCore(makeEncounter());
    handleRemoteTokenMove(core, {
      type: 'token_move',
      senderId: 'player-1',
      senderName: 'Aria',
      combatantId: 'pc-1',
      x: 4,
      y: 1,
    });
    const aria = getEncounter().combatants.find((c) => c.id === 'pc-1')!;
    expect(aria.movementUsedFeet).toBe(15);
    expect(setPendingOaPrompt).toHaveBeenCalledTimes(1);
  });

  it('anchors mismatched msg.path endpoints to actual mover origin and destination', () => {
    const { core, getEncounter, setPendingOaPrompt } = makeMockCore(makeEncounter());
    handleRemoteTokenMove(core, {
      type: 'token_move',
      senderId: 'player-1',
      senderName: 'Aria',
      combatantId: 'pc-1',
      x: 4,
      y: 1,
      path: [
        { x: 0, y: 0 },
        { x: 0, y: 0 },
      ],
    });
    const aria = getEncounter().combatants.find((c) => c.id === 'pc-1')!;
    expect(aria.x).toBe(4);
    expect(aria.y).toBe(1);
    expect(aria.movementUsedFeet).toBe(25);
    expect(setPendingOaPrompt).toHaveBeenCalledTimes(1);
  });
});
