// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { buildIceServers, classifyCandidateTypes, DEFAULT_STUN_URLS, describeLiveFailure } from '../live-transport';
import { clearTurn, getStoredTurn, isValidTurnUrl, LIVE_TURN_KEY, saveTurn } from '../../storage/live-turn';
import { db, exportFullBundle } from '../../storage/db';

afterEach(() => localStorage.clear());

describe('ICE servers and TURN settings', () => {
  it('always has two STUN servers and adds TURN only when it is configured and valid', () => {
    expect(DEFAULT_STUN_URLS.length).toBeGreaterThanOrEqual(2);
    expect(buildIceServers(null)).toHaveLength(DEFAULT_STUN_URLS.length);
    const withTurn = buildIceServers({ url: 'turn:relay.example.com:3478', username: 'u', credential: 'p' });
    expect(withTurn).toHaveLength(DEFAULT_STUN_URLS.length + 1);
    expect(withTurn[withTurn.length - 1]).toEqual({ urls: 'turn:relay.example.com:3478', username: 'u', credential: 'p' });
    expect(buildIceServers({ url: 'https://not-turn', username: '', credential: '' })).toHaveLength(DEFAULT_STUN_URLS.length);
  });

  it('only accepts turn: and turns: addresses and keeps them in localStorage', () => {
    expect(isValidTurnUrl('turn:a.b:3478')).toBe(true);
    expect(isValidTurnUrl('turns:a.b:5349')).toBe(true);
    expect(isValidTurnUrl('http://a.b')).toBe(false);
    expect(saveTurn({ url: 'nope', username: 'u', credential: 'p' })).toBe(false);
    expect(getStoredTurn()).toBeNull();
    expect(saveTurn({ url: ' turn:a.b:3478 ', username: 'u', credential: 'p' })).toBe(true);
    expect(getStoredTurn()).toEqual({ url: 'turn:a.b:3478', username: 'u', credential: 'p' });
    clearTurn();
    expect(getStoredTurn()).toBeNull();
  });

  it('survives corrupt stored data', () => {
    localStorage.setItem(LIVE_TURN_KEY, '{not json');
    expect(getStoredTurn()).toBeNull();
    localStorage.setItem(LIVE_TURN_KEY, JSON.stringify({ url: 'http://x' }));
    expect(getStoredTurn()).toBeNull();
  });

  it('never puts the TURN password in a backup', async () => {
    await db.open();
    saveTurn({ url: 'turn:relay.example.com:3478', username: 'turn-user-xyz', credential: 'super-secret-credential' });
    const bundle = JSON.stringify(await exportFullBundle());
    expect(bundle).not.toContain('super-secret-credential');
    expect(bundle).not.toContain('turn-user-xyz');
    expect(bundle).not.toContain('relay.example.com');
  });
});

describe('route labels and failure text', () => {
  it('classifies candidate pairs', () => {
    expect(classifyCandidateTypes('host', 'host')).toBe('same-network');
    expect(classifyCandidateTypes('srflx', 'host')).toBe('direct');
    expect(classifyCandidateTypes('srflx', 'prflx')).toBe('direct');
    expect(classifyCandidateTypes('relay', 'srflx')).toBe('relayed');
    expect(classifyCandidateTypes('host', 'relay')).toBe('relayed');
    expect(classifyCandidateTypes('', '')).toBe('unknown');
  });

  it('explains a failed link in plain words, differently with and without a TURN server', () => {
    expect(describeLiveFailure(false)).toMatch(/same Wi-Fi.*hotspot.*TURN/);
    expect(describeLiveFailure(true)).toMatch(/TURN server.*password/);
  });
});
