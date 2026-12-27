import { describe, expect, it } from 'vitest';
import type { LivePeerInfo } from '../../engine/live-sync';
import { peerStatusText } from '../liveTableText';

describe('peerStatusText', () => {
  const basePeer: LivePeerInfo = {
    id: 'p1',
    name: 'Alice',
    transport: 'webrtc',
  };

  it('shows lost note when provided, or role-specific fallback when lost', () => {
    expect(peerStatusText({ ...basePeer, status: 'lost', note: 'Reconnecting...' }, 'host')).toBe('Reconnecting...');
    expect(peerStatusText({ ...basePeer, status: 'lost' }, 'host')).toBe('Lost: send a rejoin invite');
    expect(peerStatusText({ ...basePeer, status: 'lost' }, 'player')).toBe('Lost: ask the DM for a rejoin invite');
  });

  it('formats slow and connected states with rounded RTT and non-unknown route', () => {
    expect(peerStatusText({ ...basePeer, status: 'slow', rttMs: 312.7, path: 'relayed' }, 'host')).toContain(
      'Slow connection (313 ms),'
    );
    expect(peerStatusText({ ...basePeer, status: 'good', rttMs: 18.2, path: 'unknown' }, 'player')).toBe(
      'Connected (18 ms)'
    );
    expect(peerStatusText({ ...basePeer, status: 'good' }, 'host')).toBe('Connected');
  });
});
