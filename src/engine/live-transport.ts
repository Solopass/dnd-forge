/**
 * Live Table transport: the one seam between `LiveTableSession` and the network.
 * The default is real WebRTC (`createWebRtcTransport`); tests pass an in-memory fake (see `__tests__/live-harness.ts`).
 * Pure engine file: no React, no storage.
 */

export interface LiveSdp {
  type: 'offer' | 'answer';
  sdp: string;
}

export type LivePathKind = 'same-network' | 'direct' | 'relayed' | 'unknown';

export type LiveLinkState = 'connecting' | 'connected' | 'disconnected' | 'failed' | 'closed';

export interface LiveLinkHandlers {
  onOpen(): void;
  onMessage(data: string): void;
  onClose(): void;
  onState(state: LiveLinkState): void;
}

export interface LiveLink {
  readonly isOpen: boolean;
  /** Host side: first step of the manual handshake. Resolves once the offer is complete (ICE gathered). */
  createOffer(): Promise<LiveSdp>;
  /** Player side: reads the host's offer and returns the answer. */
  acceptOffer(offer: LiveSdp): Promise<LiveSdp>;
  /** Host side: last step of the manual handshake. */
  acceptAnswer(answer: LiveSdp): Promise<void>;
  /** Throws when the channel is not open. */
  send(data: string): void;
  close(): void;
  /** Which route the data takes (from the browser's connection stats). */
  getPath(): Promise<LivePathKind>;
  /** Host side: starts an ICE restart and returns the new offer (to be sent over the still-open path), or null if unsupported. */
  restartIce?(): Promise<LiveSdp | null>;
  /** Either side: applies a restart offer (returns the answer) or a restart answer (returns null). */
  applyRestart?(sdp: LiveSdp): Promise<LiveSdp | null>;
}

export interface LiveTransport {
  createLink(handlers: LiveLinkHandlers): LiveLink;
  /** False when the browser cannot do this at all (RTCPeerConnection missing). */
  isSupported(): boolean;
}

export const LIVE_PATH_LABEL: Record<LivePathKind, string> = {
  'same-network': 'same network',
  direct: 'direct over the internet',
  relayed: 'relayed through a TURN server',
  unknown: 'route unknown',
};

/** Plain-words explanation shown when a link could not be made. */
export function describeLiveFailure(hasTurn: boolean, inviteAgeMs?: number): string {
  if (inviteAgeMs !== undefined && inviteIsStale(inviteAgeMs)) {
    return `This invite is too old (made ${formatInviteAge(inviteAgeMs)} ago), so the link could not open. Make a new invite and answer it within a minute.`;
  }
  return hasTurn
    ? 'The connection failed, even through your TURN server. Check its address, user name and password, or try the same Wi-Fi or a phone hotspot.'
    : 'The two networks could not reach each other directly. Try the same Wi-Fi, a phone hotspot, or add a TURN server under Connection settings.';
}

/**
 * A manual WebRTC invite holds the addresses its browser found when it was made (including the router's temporary port
 * mapping from the STUN server). Those go out of date: an invite answered after about a minute may fail even when the
 * networks are fine. The session keeps an invite for `INVITE_TTL_MS`, but the link is only reliable inside this window.
 */
export const INVITE_FRESH_MS = 60_000;

export function inviteIsStale(ageMs: number): boolean {
  return ageMs > INVITE_FRESH_MS;
}

/** "45 s", "2 min". */
export function formatInviteAge(ageMs: number): string {
  const s = Math.max(0, Math.round(ageMs / 1000));
  return s < 90 ? `${s} s` : `${Math.round(s / 60)} min`;
}

/**
 * What to tell the person about one invite that is not linked yet, or undefined when nothing is wrong (yet).
 * `status` is the session's invite status; `ageMs` is how long ago the invite was made.
 */
export function inviteProblem(status: 'waiting' | 'connected' | 'expired' | 'failed' | undefined, ageMs: number, hasTurn: boolean): string | undefined {
  if (status === 'failed') return describeLiveFailure(hasTurn, ageMs);
  if (status === 'expired' || status === undefined) return `This invite is gone (made ${formatInviteAge(ageMs)} ago). Make a new invite.`;
  return undefined;
}

/** Optional relay server the owner may configure; kept in localStorage by the UI, never serialized anywhere else. */
export interface LiveTurnConfig {
  url: string;
  username: string;
  credential: string;
}

export const DEFAULT_STUN_URLS = ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'];

export function buildIceServers(turn?: LiveTurnConfig | null): RTCIceServer[] {
  const servers: RTCIceServer[] = DEFAULT_STUN_URLS.map((urls) => ({ urls }));
  const url = turn?.url.trim();
  if (turn && url && /^turns?:/i.test(url)) {
    servers.push({ urls: url, username: turn.username, credential: turn.credential });
  }
  return servers;
}

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 2500): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', onChange);
      resolve();
    }, timeoutMs);
    const onChange = () => {
      if (pc.iceGatheringState === 'complete') {
        clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onChange);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', onChange);
  });
}

function localSdp(pc: RTCPeerConnection): LiveSdp {
  const d = pc.localDescription;
  if (!d || (d.type !== 'offer' && d.type !== 'answer')) throw new Error('Failed to gather the WebRTC description.');
  return { type: d.type, sdp: d.sdp };
}

function mapConnectionState(state: RTCPeerConnectionState): LiveLinkState {
  if (state === 'connected') return 'connected';
  if (state === 'disconnected') return 'disconnected';
  if (state === 'failed') return 'failed';
  if (state === 'closed') return 'closed';
  return 'connecting';
}

class WebRtcLink implements LiveLink {
  private pc: RTCPeerConnection;
  private dc: RTCDataChannel | null = null;
  private iceTimeoutMs: number;

  constructor(
    private handlers: LiveLinkHandlers,
    iceServers: RTCIceServer[],
    PeerConnection: typeof RTCPeerConnection
  ) {
    this.iceTimeoutMs = iceServers.some((s) =>
      (Array.isArray(s.urls) ? s.urls : [s.urls]).some((u) => /^turns?:/i.test(u))
    )
      ? 5000
      : 2500;
    this.pc = new PeerConnection({ iceServers });
    this.pc.onconnectionstatechange = () => this.handlers.onState(mapConnectionState(this.pc.connectionState));
    this.pc.ondatachannel = (ev: RTCDataChannelEvent) => this.attach(ev.channel);
  }

  get isOpen(): boolean {
    return this.dc?.readyState === 'open';
  }

  private attach(dc: RTCDataChannel) {
    this.dc = dc;
    dc.onopen = () => this.handlers.onOpen();
    dc.onclose = () => this.handlers.onClose();
    dc.onmessage = (ev: MessageEvent) => {
      if (typeof ev.data === 'string') this.handlers.onMessage(ev.data);
    };
    if (dc.readyState === 'open') this.handlers.onOpen();
  }

  async createOffer(): Promise<LiveSdp> {
    this.attach(this.pc.createDataChannel('dnd-forge'));
    await this.pc.setLocalDescription(await this.pc.createOffer());
    await waitForIceGathering(this.pc, this.iceTimeoutMs);
    return localSdp(this.pc);
  }

  async acceptOffer(offer: LiveSdp): Promise<LiveSdp> {
    await this.pc.setRemoteDescription(offer);
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    await waitForIceGathering(this.pc, this.iceTimeoutMs);
    return localSdp(this.pc);
  }

  async acceptAnswer(answer: LiveSdp): Promise<void> {
    await this.pc.setRemoteDescription(answer);
  }

  send(data: string): void {
    if (!this.dc || this.dc.readyState !== 'open') throw new Error('Channel is not open.');
    this.dc.send(data);
  }

  close(): void {
    try {
      this.dc?.close();
      this.pc.close();
    } catch {
      // already closed
    }
  }

  async restartIce(): Promise<LiveSdp | null> {
    if (typeof this.pc.restartIce === 'function') {
      this.pc.restartIce();
    }
    await this.pc.setLocalDescription(await this.pc.createOffer({ iceRestart: true }));
    await waitForIceGathering(this.pc, this.iceTimeoutMs);
    return localSdp(this.pc);
  }

  async applyRestart(sdp: LiveSdp): Promise<LiveSdp | null> {
    await this.pc.setRemoteDescription(sdp);
    if (sdp.type === 'answer') return null;
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    await waitForIceGathering(this.pc, this.iceTimeoutMs);
    return localSdp(this.pc);
  }

  async getPath(): Promise<LivePathKind> {
    try {
      const stats = await this.pc.getStats();
      const byId = new Map<string, Record<string, unknown>>();
      let selectedPairId = '';
      stats.forEach((report: Record<string, unknown>) => {
        const id = report['id'];
        if (typeof id === 'string') byId.set(id, report);
        if (report['type'] === 'transport' && typeof report['selectedCandidatePairId'] === 'string') {
          selectedPairId = report['selectedCandidatePairId'];
        }
      });
      let pair = selectedPairId ? byId.get(selectedPairId) : undefined;
      if (!pair) {
        for (const report of byId.values()) {
          if (report['type'] === 'candidate-pair' && (report['selected'] === true || report['nominated'] === true) && report['state'] === 'succeeded') {
            pair = report;
            break;
          }
        }
      }
      if (!pair) return 'unknown';
      const localId = pair['localCandidateId'];
      const remoteId = pair['remoteCandidateId'];
      const local = typeof localId === 'string' ? byId.get(localId) : undefined;
      const remote = typeof remoteId === 'string' ? byId.get(remoteId) : undefined;
      return classifyCandidateTypes(String(local?.['candidateType'] ?? ''), String(remote?.['candidateType'] ?? ''));
    } catch {
      return 'unknown';
    }
  }
}

/** host+host = same network, anything through a TURN relay = relayed, otherwise the networks reached each other directly. */
export function classifyCandidateTypes(local: string, remote: string): LivePathKind {
  if (local === 'relay' || remote === 'relay') return 'relayed';
  if (local === 'host' && remote === 'host') return 'same-network';
  if (local && remote) return 'direct';
  return 'unknown';
}

export interface WebRtcTransportOptions {
  /** A WebRTC implementation to use instead of the browser's (the table CLI passes node-datachannel's polyfill). */
  RTCPeerConnection?: typeof RTCPeerConnection;
  /** ICE servers, or a function read each time a link is made (the TURN field can change). */
  iceServers?: RTCIceServer[] | (() => RTCIceServer[]);
}

let testTransport: (() => LiveTransport) | null = null;
/** Tests only (store tests have no WebRTC): while set, `createWebRtcTransport` returns this transport instead. Pass null to undo. */
export function setWebRtcTransportForTests(make: (() => LiveTransport) | null): void {
  testTransport = make;
}

/** `createWebRtcTransport()` uses the browser's RTCPeerConnection; a function argument is the old form of `{ iceServers }`. */
export function createWebRtcTransport(opts: WebRtcTransportOptions | (() => RTCIceServer[]) = {}): LiveTransport {
  if (testTransport) return testTransport();
  const o: WebRtcTransportOptions = typeof opts === 'function' ? { iceServers: opts } : opts;
  const resolveCtor = (): typeof RTCPeerConnection | undefined =>
    o.RTCPeerConnection ?? (typeof RTCPeerConnection !== 'undefined' ? RTCPeerConnection : undefined);
  const getIceServers = (): RTCIceServer[] => {
    const given = o.iceServers;
    if (typeof given === 'function') return given();
    return given ?? buildIceServers();
  };
  return {
    isSupported: () => resolveCtor() !== undefined,
    createLink: (handlers) => {
      const Ctor = resolveCtor();
      if (!Ctor) throw new Error('WebRTC is not available here.');
      return new WebRtcLink(handlers, getIceServers(), Ctor);
    },
  };
}
