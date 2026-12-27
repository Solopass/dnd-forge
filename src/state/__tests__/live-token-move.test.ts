import { describe, expect, it, vi } from 'vitest';
import type { CombatEncounterState } from '../../types/combat';
import { handleRemoteTokenMove } from '../store/live-token-move';
import { applyRemoteTokenMount } from '../store/live-table';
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
  const broadcast = vi.fn();
  const core = {
    encounterRef: { current },
    persistEncounter: (updater: (prev: CombatEncounterState) => CombatEncounterState) => {
      current = updater(current);
      core.encounterRef.current = current;
    },
    liveSessionRef: {
      current: {
        getState: () => ({ role: 'host' as const }),
        broadcast,
      },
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
    broadcast,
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

  it('auto-dismounts a solo-moving rider and carries riders when a mount moves remotely', () => {
    const base = makeEncounter();
    const withMount: CombatEncounterState = {
      ...base,
      combatants: base.combatants.map((c) =>
        c.id === 'pc-1' ? { ...c, mountedOnId: 'mon-1', x: 2, y: 2 } : c
      ),
    };
    const { core, getEncounter, appendLog, broadcast } = makeMockCore(withMount);
    handleRemoteTokenMove(core, {
      type: 'token_move',
      senderId: 'p1',
      senderName: 'Aria',
      combatantId: 'pc-1',
      x: 5,
      y: 2,
    });
    const ariaAfter = getEncounter().combatants.find((c) => c.id === 'pc-1')!;
    expect(ariaAfter.mountedOnId).toBeUndefined();
    expect(ariaAfter.x).toBe(5);
    expect(ariaAfter.y).toBe(2);
    expect(appendLog).toHaveBeenCalledWith('Aria dismounted from Guard Captain.', 'info');
    expect(broadcast).toHaveBeenCalledWith({
      type: 'token_mount',
      senderId: 'p1',
      senderName: 'Aria',
      combatantId: 'pc-1',
    });

    // When a PC mount moves, riders mounted on it move along
    const withRider: CombatEncounterState = {
      ...base,
      combatants: base.combatants.map((c) =>
        c.id === 'mon-1' ? { ...c, mountedOnId: 'pc-1', x: 1, y: 1 } : c
      ),
    };
    const mountRun = makeMockCore(withRider);
    handleRemoteTokenMove(mountRun.core, {
      type: 'token_move',
      senderId: 'p1',
      senderName: 'Aria',
      combatantId: 'pc-1',
      x: 4,
      y: 3,
    });
    expect(mountRun.getEncounter().combatants.find((c) => c.id === 'pc-1')).toMatchObject({ x: 4, y: 3 });
    expect(mountRun.getEncounter().combatants.find((c) => c.id === 'mon-1')).toMatchObject({ x: 4, y: 3 });
  });
});

describe('applyRemoteTokenMount', () => {
  it('mounts, dismounts, blocks cycles, and rejects hidden mounts on host', () => {
    const base = makeEncounter();
    // Mount pc-1 onto mon-1 (snaps coordinates)
    const mounted = applyRemoteTokenMount(
      base,
      { type: 'token_mount', senderId: 'p1', senderName: 'Aria', combatantId: 'pc-1', mountId: 'mon-1' },
      'host'
    );
    expect(mounted.combatants.find((c) => c.id === 'pc-1')).toMatchObject({ mountedOnId: 'mon-1', x: 2, y: 2 });

    // Host rejects hidden mount
    const withHidden: CombatEncounterState = {
      ...base,
      combatants: base.combatants.map((c) => (c.id === 'mon-1' ? { ...c, hidden: true } : c)),
    };
    const blockedHidden = applyRemoteTokenMount(
      withHidden,
      { type: 'token_mount', senderId: 'p1', senderName: 'Aria', combatantId: 'pc-1', mountId: 'mon-1' },
      'host'
    );
    expect(blockedHidden.combatants.find((c) => c.id === 'pc-1')?.mountedOnId).toBeUndefined();

    // Host rejects non-PC rider
    const blockedNpc = applyRemoteTokenMount(
      base,
      { type: 'token_mount', senderId: 'p1', senderName: 'Aria', combatantId: 'mon-1', mountId: 'pc-1' },
      'host'
    );
    expect(blockedNpc.combatants.find((c) => c.id === 'mon-1')?.mountedOnId).toBeUndefined();

    // Player applies cycle guard (mon-1 cannot mount pc-1 while pc-1 is mounted on mon-1)
    const blockedCycle = applyRemoteTokenMount(
      mounted,
      { type: 'token_mount', senderId: 'dm', senderName: 'DM', combatantId: 'mon-1', mountId: 'pc-1' },
      'player'
    );
    expect(blockedCycle.combatants.find((c) => c.id === 'mon-1')?.mountedOnId).toBeUndefined();

    // Dismount clears mountedOnId
    const dismounted = applyRemoteTokenMount(
      mounted,
      { type: 'token_mount', senderId: 'p1', senderName: 'Aria', combatantId: 'pc-1' },
      'host'
    );
    expect(dismounted.combatants.find((c) => c.id === 'pc-1')?.mountedOnId).toBeUndefined();

    // mountControl: 'controlled' sets rider mountControl and syncs mount initiative to rider
    const controlled = applyRemoteTokenMount(
      base,
      { type: 'token_mount', senderId: 'p1', senderName: 'Aria', combatantId: 'pc-1', mountId: 'mon-1', mountControl: 'controlled' },
      'host'
    );
    expect(controlled.combatants.find((c) => c.id === 'pc-1')?.mountControl).toBe('controlled');
    expect(controlled.combatants.find((c) => c.id === 'mon-1')?.initiative).toBe(
      controlled.combatants.find((c) => c.id === 'pc-1')?.initiative
    );
  });
});
