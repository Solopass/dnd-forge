import { describe, expect, it, vi } from 'vitest';
import { createWebRtcTransport, describeLiveFailure, formatInviteAge, INVITE_FRESH_MS, inviteIsStale, inviteProblem } from '../live-transport';
import type { LiveLinkHandlers } from '../live-transport';

const handlers = (): LiveLinkHandlers => ({ onOpen: vi.fn(), onClose: vi.fn(), onMessage: vi.fn(), onState: vi.fn() });

/** Minimal stand-in for RTCPeerConnection: records the config and the channel it creates. */
function makeStub() {
  const made: { config: unknown; pc: StubPc }[] = [];
  class StubPc {
    connectionState = 'new';
    localDescription: { type: string; sdp: string } | null = null;
    iceGatheringState = 'complete';
    onconnectionstatechange: (() => void) | null = null;
    ondatachannel: ((ev: unknown) => void) | null = null;
    channel = { readyState: 'open', send: vi.fn(), close: vi.fn(), onopen: null, onclose: null, onmessage: null };
    constructor(public config: unknown) {
      made.push({ config, pc: this });
    }
    addEventListener() {}
    removeEventListener() {}
    createDataChannel() { return this.channel; }
    async createOffer() { return { type: 'offer', sdp: 'v=0 stub' }; }
    async setLocalDescription(d: { type: string; sdp: string }) { this.localDescription = d; }
    close() {}
  }
  return { Ctor: StubPc as unknown as typeof RTCPeerConnection, made };
}

describe('createWebRtcTransport with an injected RTCPeerConnection', () => {
  it('is supported without a browser global and builds the link from the injected constructor', async () => {
    const { Ctor, made } = makeStub();
    const ice = [{ urls: 'stun:example.test:3478' }];
    const t = createWebRtcTransport({ RTCPeerConnection: Ctor, iceServers: ice });
    expect(t.isSupported()).toBe(true);
    const link = t.createLink(handlers());
    expect(made).toHaveLength(1);
    expect(made[0]?.config).toEqual({ iceServers: ice });
    const offer = await link.createOffer();
    expect(offer).toEqual({ type: 'offer', sdp: 'v=0 stub' });
    expect(link.isOpen).toBe(true);
    link.send('hi');
    expect(made[0]?.pc.channel.send).toHaveBeenCalledWith('hi');
  });

  it('reads an ice-server function each time a link is made, and still takes the old function argument', () => {
    const { Ctor, made } = makeStub();
    const fn = vi.fn(() => [{ urls: 'stun:a.test' }]);
    createWebRtcTransport({ RTCPeerConnection: Ctor, iceServers: fn }).createLink(handlers());
    expect(fn).toHaveBeenCalledTimes(1);
    expect(made[0]?.config).toEqual({ iceServers: [{ urls: 'stun:a.test' }] });
  });

  it('without any implementation it reports unsupported', () => {
    // node/jsdom here has no RTCPeerConnection global
    expect(typeof (globalThis as { RTCPeerConnection?: unknown }).RTCPeerConnection).toBe('undefined');
    const t = createWebRtcTransport();
    expect(t.isSupported()).toBe(false);
    expect(() => t.createLink(handlers())).toThrow();
  });
});

describe('stale invites', () => {
  it('an invite is stale after the fresh window', () => {
    expect(inviteIsStale(INVITE_FRESH_MS)).toBe(false);
    expect(inviteIsStale(INVITE_FRESH_MS + 1)).toBe(true);
  });
  it('formats the age in seconds, then minutes', () => {
    expect(formatInviteAge(45_000)).toBe('45 s');
    expect(formatInviteAge(120_000)).toBe('2 min');
  });
  it('a failed old invite says it is too old; a fresh one keeps the network text', () => {
    expect(describeLiveFailure(false, 150_000)).toMatch(/too old/);
    expect(describeLiveFailure(false, 5_000)).toMatch(/could not reach each other/);
    expect(describeLiveFailure(true)).toMatch(/TURN server/);
    expect(describeLiveFailure(true, 150_000)).toMatch(/too old/);
  });
  it('inviteProblem: failed, expired and missing invites are problems, waiting and connected are not', () => {
    expect(inviteProblem('failed', 150_000, false)).toMatch(/too old/);
    expect(inviteProblem('failed', 1000, false)).toMatch(/could not reach/);
    expect(inviteProblem('expired', 700_000, false)).toMatch(/Make a new invite/);
    expect(inviteProblem(undefined, 1000, false)).toMatch(/gone/);
    expect(inviteProblem('waiting', 150_000, false)).toBeUndefined();
    expect(inviteProblem('connected', 150_000, false)).toBeUndefined();
  });
});
