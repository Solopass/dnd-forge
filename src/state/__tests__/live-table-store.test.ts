// @vitest-environment jsdom
import { setupStore, useFreshDatabase } from './storeHarness';
import { act } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LIVE_PLAYER_ID_KEY } from '../store/live-table';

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
});
