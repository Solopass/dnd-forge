import type { LivePeerInfo, LiveTableRole } from '../engine/live-sync';
import { LIVE_PATH_LABEL } from '../engine/live-transport';

/** One plain-words line about a player's connection (used by the dialog and the top bar). */
export function peerStatusText(peer: LivePeerInfo, role: LiveTableRole): string {
  const rtt = peer.rttMs !== undefined ? ` (${Math.round(peer.rttMs)} ms)` : '';
  if (peer.status === 'lost') {
    if (peer.note) return peer.note;
    return role === 'host' ? 'Lost: send a rejoin invite' : 'Lost: ask the DM for a rejoin invite';
  }
  const route = peer.path && peer.path !== 'unknown' ? `, ${LIVE_PATH_LABEL[peer.path]}` : '';
  if (peer.status === 'slow') return `Slow connection${rtt}${route}`;
  return `Connected${rtt}${route}`;
}
