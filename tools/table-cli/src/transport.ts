/** WebRTC for the CLI: node-datachannel's browser-style polyfill plugged into the engine's transport. */
import { createWebRtcTransport, type LiveTransport } from '../../../src/engine/live-transport';

/** Loads the native module lazily so a missing binary gives one clear error instead of a crash at import time. */
export async function createCliTransport(iceServers?: RTCIceServer[]): Promise<LiveTransport> {
  const mod = (await import('node-datachannel/polyfill')) as unknown as { RTCPeerConnection: typeof RTCPeerConnection };
  return createWebRtcTransport({
    RTCPeerConnection: mod.RTCPeerConnection,
    ...(iceServers ? { iceServers } : {}),
  });
}
