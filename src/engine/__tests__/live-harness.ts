/**
 * In-memory stand-in for WebRTC, so Live Table sessions can be wired host <-> players in Vitest.
 * `FakeNetwork.transport()` gives each session its own transport; links find each other through the offer text,
 * exactly like the real copy-paste handshake. Delivery is asynchronous (microtask), like a real data channel.
 */
import { LiveTableMessage, LiveTableSession, LivePeerInfo, LiveSessionOptions } from '../live-sync';
import type { LiveLink, LiveLinkHandlers, LiveLinkState, LivePathKind, LiveSdp, LiveTransport } from '../live-transport';

let linkCounter = 0;

class FakeLink implements LiveLink {
  readonly id = `fl${++linkCounter}`;
  open = false;
  closed = false;
  peer: FakeLink | null = null;
  /** When true, sends are silently swallowed (a dead network that has not closed the channel). */
  blackhole = false;
  /** Every raw string this link was asked to send (for size assertions). */
  sent: string[] = [];
  path: LivePathKind;

  restartIce?: () => Promise<LiveSdp | null>;
  applyRestart?: (sdp: LiveSdp) => Promise<LiveSdp | null>;
  /** How many ICE restarts this link took part in. */
  restarts = 0;

  constructor(
    private net: FakeNetwork,
    readonly handlers: LiveLinkHandlers
  ) {
    net.links.set(this.id, this);
    this.path = net.pathForNewLinks;
    if (net.supportsRestart) {
      this.restartIce = async () => ({ type: 'offer', sdp: `fake-restart-offer:${this.id}` });
      this.applyRestart = async (sdp) => {
        this.restarts += 1;
        if (sdp.type === 'answer') return null;
        return { type: 'answer', sdp: `fake-restart-answer:${this.id}` };
      };
    }
  }

  get isOpen() {
    return this.open;
  }

  async createOffer(): Promise<LiveSdp> {
    return { type: 'offer', sdp: `fake-offer:${this.id}` };
  }

  async acceptOffer(offer: LiveSdp): Promise<LiveSdp> {
    const host = this.net.links.get(offer.sdp.trim().replace('fake-offer:', ''));
    if (!host) throw new Error('fake network: unknown offer');
    this.peer = host;
    host.peer = this;
    return { type: 'answer', sdp: `fake-answer:${host.id}` };
  }

  async acceptAnswer(): Promise<void> {
    const peer = this.peer;
    if (!peer) throw new Error('fake network: answer before the player accepted the offer');
    this.open = true;
    peer.open = true;
    queueMicrotask(() => {
      this.handlers.onState('connected');
      peer.handlers.onState('connected');
      this.handlers.onOpen();
      peer.handlers.onOpen();
    });
  }

  send(data: string): void {
    if (!this.open) throw new Error('Channel is not open.');
    this.sent.push(data);
    const peer = this.peer;
    if (!peer || !peer.open || this.blackhole || peer.blackhole) return;
    // like a real data channel, a message sent just before close() still arrives
    queueMicrotask(() => peer.handlers.onMessage(data));
  }

  close(): void {
    this.drop(false);
  }

  /** Simulates the connection dying: both sides see the channel close. */
  drop(notifyOnly = true): void {
    if (this.closed) return;
    this.closed = true;
    const peer = this.peer;
    this.open = false;
    if (notifyOnly) this.handlers.onClose();
    if (peer && !peer.closed) {
      peer.closed = true;
      peer.open = false;
      queueMicrotask(() => peer.handlers.onClose());
    }
  }

  setState(state: LiveLinkState): void {
    this.handlers.onState(state);
  }

  async getPath(): Promise<LivePathKind> {
    return this.path;
  }
}

export class FakeNetwork {
  links = new Map<string, FakeLink>();
  /** When true the fake links can do an ICE restart (like the real transport); otherwise a dead link is simply given up. */
  supportsRestart = false;
  /** The route new links report (what the real transport reads from getStats). */
  pathForNewLinks: LivePathKind = 'same-network';
  transport(): LiveTransport {
    return {
      isSupported: () => true,
      createLink: (handlers) => new FakeLink(this, handlers),
    };
  }
  /** The link a session holds towards `other` (looked up through the shared id registry). */
  all(): FakeLink[] {
    return Array.from(this.links.values());
  }
}

export type { FakeLink };

export interface Seat {
  session: LiveTableSession;
  name: string;
  received: LiveTableMessage[];
  peers: LivePeerInfo[];
}

export function makeSeat(net: FakeNetwork, name: string, options: LiveSessionOptions = {}): Seat {
  const seat: Seat = { session: undefined as unknown as LiveTableSession, name, received: [], peers: [] };
  seat.session = new LiveTableSession(
    (msg) => seat.received.push(msg),
    (peers) => {
      seat.peers = peers;
    },
    { transport: net.transport(), ...options }
  );
  return seat;
}

/** Runs the whole copy-paste handshake between a host and a player and waits until both channels are open. */
export async function connect(host: Seat, player: Seat): Promise<{ peerId: string }> {
  const { peerId, inviteCode } = await host.session.createWebRtcInvite(host.name);
  const { replyCode } = await player.session.acceptWebRtcInvite(inviteCode, player.name);
  await host.session.completeWebRtcLink(peerId, replyCode);
  await flush();
  return { peerId };
}

/** Lets queued microtasks (fake channel deliveries) run. */
export async function flush(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i++) await Promise.resolve();
}
