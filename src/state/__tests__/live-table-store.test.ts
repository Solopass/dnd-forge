// @vitest-environment jsdom
import { logTexts, setupStore, useFreshDatabase } from './storeHarness';
import { act } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LIVE_PLAYER_ID_KEY } from '../store/live-table';
import { getStoredTurn } from '../../storage/live-turn';

describe('Live Table store: join links and identity', () => {
  useFreshDatabase();

  it('reads a #join= invite from the address bar, clears it, and keeps the code for the dialog', async () => {
    window.history.replaceState(null, '', '/#join=DFO2:abc-123_x');
    const h = await setupStore();
    expect(h.result.current.incomingLiveCode).toEqual({ kind: 'invite', code: 'DFO2:abc-123_x' });
    expect(window.location.hash).toBe('');
    act(() => h.result.current.clearIncomingLiveCode());
    expect(h.result.current.incomingLiveCode).toBeNull();
  });

  it('ignores a fragment that is not a Live Table link', async () => {
    window.history.replaceState(null, '', '/#something-else');
    const h = await setupStore();
    expect(h.result.current.incomingLiveCode).toBeNull();
    window.history.replaceState(null, '', '/');
  });

  it('keeps one stable player id in localStorage once a session exists', async () => {
    const h = await setupStore();
    expect(localStorage.getItem(LIVE_PLAYER_ID_KEY)).toBeNull();
    act(() => {
      h.result.current.hostLocalTable('SIDE-TEST');
    });
    const id = localStorage.getItem(LIVE_PLAYER_ID_KEY);
    expect(id).toMatch(/^pl-/);
    act(() => h.result.current.disconnectLiveTable());
    act(() => {
      h.result.current.hostLocalTable('SIDE-TEST');
    });
    expect(localStorage.getItem(LIVE_PLAYER_ID_KEY)).toBe(id);
    act(() => h.result.current.disconnectLiveTable());
  });

  it('saves a TURN server in this browser only and logs nothing secret', async () => {
    const h = await setupStore();
    let err: string | null = 'x';
    act(() => {
      err = h.result.current.saveLiveTurn('turn:relay.example.com:3478', 'me', 'top-secret-pw');
    });
    expect(err).toBeNull();
    expect(h.result.current.liveTurn).toEqual({ url: 'turn:relay.example.com:3478', username: 'me', hasCredential: true });
    expect(JSON.stringify(h.result.current.liveTurn)).not.toContain('top-secret-pw');
    expect(logTexts(h).join(' ')).not.toContain('top-secret-pw');
    // an empty password field keeps the saved one
    act(() => {
      h.result.current.saveLiveTurn('turn:relay.example.com:3478', 'me2', '');
    });
    expect(getStoredTurn()?.credential).toBe('top-secret-pw');
    act(() => {
      err = h.result.current.saveLiveTurn('http://nope', '', '');
    });
    expect(err).toMatch(/must start with turn:/);
    act(() => h.result.current.clearLiveTurn());
    expect(h.result.current.liveTurn).toBeNull();
    expect(getStoredTurn()).toBeNull();
  });

  it('player targetAttackCombatants delegates roll to host without double-rolling locally', async () => {
    const h = await setupStore();
    act(() => {
      h.result.current.addMonsterToEncounter('Goblin Target', 10, 20, 0);
      h.result.current.joinLocalTable('SIDE-SYNC');
    });
    const gob = h.result.current.encounter.combatants.find((c) => c.name === 'Goblin Target')!;
    const beforeLogCount = h.result.current.consoleLines.length;
    act(() => {
      h.result.current.targetAttackCombatants(
        h.result.current.rawChar.name,
        [gob.id],
        {
          id: 'atk-sync',
          name: 'Longsword',
          type: 'attack',
          actionEconomy: 'action',
          attackBonusFormula: '+10',
          damageFormula: '1d8+4',
        },
        10
      );
    });
    // Player delegates roll to host and returns early, so monster HP is untouched locally and no local attack log is emitted
    const gobAfter = h.result.current.encounter.combatants.find((c) => c.id === gob.id)!;
    expect(gobAfter.hp.current).toBe(20);
    expect(h.result.current.consoleLines.length).toBe(beforeLogCount);
    act(() => h.result.current.disconnectLiveTable());
  });
});
