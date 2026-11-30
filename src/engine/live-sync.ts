import { RawCharacterState } from '../types/character';
import { CombatEncounterState } from '../types/combat';
import { Activity, CompendiumEntity } from '../types/compendium';
import { WeaponMastery } from '../types/core';
import type { ContentFix } from '../types/content-fix';
import { createWebRtcTransport, type LiveLink, type LiveSdp, type LiveTransport } from './live-transport';

export type LiveTableRole = 'idle' | 'host' | 'player';

export interface LivePeerInfo {
  id: string;
  name: string;
  transport: 'local' | 'webrtc';
}

export type LiveTableMessage =
  | {
      type: 'hello';
      senderId: string;
      senderName: string;
      role: 'host' | 'player';
    }
  | {
      type: 'roll';
      senderId: string;
      senderName: string;
      text: string;
      tone: 'roll' | 'crit' | 'info' | 'warn';
      timestamp: number;
    }
  | {
      type: 'encounter_state';
      senderId: string;
      senderName: string;
      encounter: CombatEncounterState;
    }
  | {
      type: 'player_sync';
      senderId: string;
      senderName: string;
      characterId: string;
      hp: RawCharacterState['hp'];
      ac: number;
      conditions: string[];
      initiative?: number;
    }
  | {
      type: 'character_share';
      senderId: string;
      senderName: string;
      character: RawCharacterState;
    }
  | {
      type: 'ping';
      senderId: string;
      senderName: string;
      x: number;
      y: number;
      color: string;
      timestamp: number;
    }
  | {
      type: 'handout_show';
      senderId: string;
      senderName: string;
      id: string;
      title: string;
      summary: string;
      body: string;
      imageDataUrl?: string;
    }
  | {
      type: 'handout_hide';
      senderId: string;
    }
  | {
      type: 'roll_request';
      senderId: string;
      senderName: string;
      id: string;
      label: string;
      kind: 'check' | 'save';
      abilityOrSkill: string;
      dc?: number;
    }
  | {
      type: 'initiative_alert';
      senderId: string;
      senderName: string;
      encounterName: string;
      soundUrl?: string;
      timestamp: number;
    }
  | {
      type: 'token_move';
      senderId: string;
      senderName: string;
      combatantId: string;
      x: number;
      y: number;
    }
  | {
      type: 'door_toggle';
      senderId: string;
      senderName: string;
      x: number;
      y: number;
      doorOpen: boolean;
    }
  | {
      type: 'token_light';
      senderId: string;
      senderName: string;
      combatantId: string;
      brightFeet: number;
      dimFeet: number;
    }
  | {
      type: 'target_attack';
      senderId: string;
      senderName: string;
      attackerName: string;
      targetIds: string[];
      activity: Activity;
      customBonus?: number;
      weaponMastery?: WeaponMastery;
      attackerAbilityMod?: number;
    }
  | {
      type: 'target_save';
      senderId: string;
      senderName: string;
      attackerName: string;
      targetIds: string[];
      activity: Activity;
      explicitDc?: number;
    }
  | {
      /** A player's proposed content fix, sent to the host's review queue (arrives as "proposed"). */
      type: 'content_fix_proposed';
      senderId: string;
      senderName: string;
      fix: ContentFix;
    }
  | {
      /** The host's campaign packs (enabled and pinned only): players install exactly these commits. */
      type: 'campaign_packs';
      senderId: string;
      senderName: string;
      campaignId: string;
      packs: Array<{ owner: string; repo: string; sha: string }>;
    }
  | {
      type: 'claim_token';
      senderId: string;
      senderName: string;
      combatantId: string;
    }
  | {
      type: 'party_stash_sync';
      senderId: string;
      senderName: string;
      partyLootGp: number;
      partyStash: CompendiumEntity[];
    }
  | {
      type: 'target_heal';
      senderId: string;
      senderName: string;
      targetIds: string[];
      amount: number;
      sourceName: string;
    }
  | {
      type: 'target_buff';
      senderId: string;
      senderName: string;
      targetIds: string[];
      effectName: string;
      sourceCombatantId: string;
      isConcentration: boolean;
      durationRounds?: number;
    };

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(): string {
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)] ?? 'X';
  }
  return `SIDE-${suffix}`;
}

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(encoded: string): string {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((encoded.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function encodeCharacterShareCode(character: RawCharacterState): string {
  return `DFC1:${toBase64Url(JSON.stringify(character))}`;
}

export function isValidRawCharacter(value: unknown): value is RawCharacterState {
  if (typeof value !== 'object' || value === null) return false;
  const obj = value as Partial<RawCharacterState>;
  return (
    typeof obj.id === 'string' &&
    typeof obj.name === 'string' &&
    Array.isArray(obj.classes) &&
    typeof obj.baseAbilities === 'object' &&
    obj.baseAbilities !== null &&
    typeof obj.hp === 'object' &&
    obj.hp !== null
  );
}

export function decodeCharacterShareCode(rawInput: string): RawCharacterState {
  const trimmed = rawInput.trim();
  const hashIdx = trimmed.indexOf('#char=');
  const code = hashIdx >= 0 ? trimmed.slice(hashIdx + 6) : trimmed;
  const payload = code.startsWith('DFC1:') ? code.slice(5) : code;
  let parsed: unknown;
  try {
    parsed = JSON.parse(fromBase64Url(payload));
  } catch {
    throw new Error('Invalid or corrupted character share code.');
  }
  if (!isValidRawCharacter(parsed)) {
    throw new Error('Invalid character share code payload.');
  }
  return parsed;
}

interface SignalPayload {
  sdp: LiveSdp;
  senderId: string;
  senderName: string;
}

export interface LiveSessionOptions {
  /** Where the WebRTC part runs. Default: the browser's RTCPeerConnection. Tests pass an in-memory fake. */
  transport?: LiveTransport;
}

interface LinkEntry {
  id: string;
  link: LiveLink;
  name: string;
}

export class LiveTableSession {
  readonly senderId: string;
  private role: LiveTableRole = 'idle';
  private roomCode = '';
  private displayName = 'Adventurer';
  private bc: BroadcastChannel | null = null;
  private links = new Map<string, LinkEntry>();
  private peers = new Map<string, LivePeerInfo>();
  private transport: LiveTransport;
  private onMessageCb: (msg: LiveTableMessage) => void;
  private onPeersChangeCb: (peers: LivePeerInfo[]) => void;

  constructor(
    onMessage: (msg: LiveTableMessage) => void,
    onPeersChange: (peers: LivePeerInfo[]) => void,
    options: LiveSessionOptions = {}
  ) {
    this.senderId = `peer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    this.onMessageCb = onMessage;
    this.onPeersChangeCb = onPeersChange;
    this.transport = options.transport ?? createWebRtcTransport();
  }

  getState(): { role: LiveTableRole; roomCode: string; peers: LivePeerInfo[] } {
    return {
      role: this.role,
      roomCode: this.roomCode,
      peers: Array.from(this.peers.values()),
    };
  }

  private emitPeers() {
    this.onPeersChangeCb(Array.from(this.peers.values()));
  }

  private handleIncomingRaw(data: unknown, linkId?: string) {
    if (typeof data !== 'object' || data === null) return;
    const msg = data as Partial<LiveTableMessage>;
    if (!msg.senderId || msg.senderId === this.senderId || !msg.type) return;

    if (linkId && msg.type === 'hello' && typeof msg.senderName === 'string') {
      // a hello over a direct link names that link's peer; it never creates a second (local) peer
      const entry = this.links.get(linkId);
      if (entry) {
        entry.name = msg.senderName;
        this.peers.set(linkId, { id: linkId, name: msg.senderName, transport: 'webrtc' });
        this.emitPeers();
      }
    } else if (!linkId && msg.type === 'hello' && typeof msg.senderName === 'string') {
      const existing = this.peers.get(msg.senderId);
      if (!existing) {
        this.peers.set(msg.senderId, {
          id: msg.senderId,
          name: msg.senderName,
          transport: 'local',
        });
        this.emitPeers();
        // Reply with our own hello so joining peers immediately see host/others
        this.broadcast({
          type: 'hello',
          senderId: this.senderId,
          senderName: this.displayName,
          role: this.role === 'host' ? 'host' : 'player',
        });
      }
    }

    this.onMessageCb(msg as LiveTableMessage);
  }

  startLocalRoom(role: 'host' | 'player', roomCode: string, displayName: string): string {
    this.disconnect();
    const cleanCode = roomCode.trim().toUpperCase() || generateRoomCode();
    this.role = role;
    this.roomCode = cleanCode;
    this.displayName = displayName.trim() || (role === 'host' ? 'DM Host' : 'Player');

    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(`dnd-forge-room-${cleanCode}`);
      channel.onmessage = (ev: MessageEvent) => {
        this.handleIncomingRaw(ev.data);
      };
      this.bc = channel;
      this.broadcast({
        type: 'hello',
        senderId: this.senderId,
        senderName: this.displayName,
        role,
      });
    }
    this.emitPeers();
    return cleanCode;
  }

  private newLink(peerId: string, name: string): LiveLink {
    const link = this.transport.createLink({
      onOpen: () => {
        this.peers.set(peerId, { id: peerId, name: this.links.get(peerId)?.name ?? name, transport: 'webrtc' });
        this.emitPeers();
        this.sendOn(peerId, {
          type: 'hello',
          senderId: this.senderId,
          senderName: this.displayName,
          role: this.role === 'host' ? 'host' : 'player',
        });
      },
      onMessage: (raw) => {
        try {
          this.handleIncomingRaw(JSON.parse(raw), peerId);
        } catch {
          // ignore malformed message
        }
      },
      onClose: () => {
        this.peers.delete(peerId);
        this.emitPeers();
      },
      onState: () => {},
    });
    this.links.set(peerId, { id: peerId, link, name });
    return link;
  }

  private sendOn(peerId: string, msg: LiveTableMessage) {
    const entry = this.links.get(peerId);
    if (!entry?.link.isOpen) return;
    try {
      entry.link.send(JSON.stringify(msg));
    } catch {
      // ignore transient write failure
    }
  }

  private requireTransport() {
    if (!this.transport.isSupported()) {
      throw new Error('WebRTC RTCPeerConnection is not supported in this browser.');
    }
  }

  async createWebRtcInvite(displayName: string): Promise<{ peerId: string; inviteCode: string }> {
    this.requireTransport();
    if (this.role === 'idle') this.role = 'host';
    this.displayName = displayName.trim() || 'DM Host';

    const peerId = `rtc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const link = this.newLink(peerId, 'Remote Player');
    const sdp = await link.createOffer();
    const payload: SignalPayload = { sdp, senderId: this.senderId, senderName: this.displayName };
    return { peerId, inviteCode: `DFO1:${toBase64Url(JSON.stringify(payload))}` };
  }

  async acceptWebRtcInvite(
    inviteCode: string,
    displayName: string
  ): Promise<{ peerId: string; replyCode: string }> {
    this.requireTransport();
    const clean = inviteCode.trim();
    const body = clean.startsWith('DFO1:') ? clean.slice(5) : clean;
    let decoded: SignalPayload;
    try {
      decoded = JSON.parse(fromBase64Url(body)) as SignalPayload;
    } catch {
      throw new Error('Invalid or corrupted WebRTC invite code.');
    }
    if (!decoded?.sdp?.sdp) throw new Error('Invalid WebRTC invite code.');

    if (this.role === 'idle') this.role = 'player';
    this.displayName = displayName.trim() || 'Remote Player';

    const peerId = decoded.senderId || `rtc-${Date.now().toString(36)}`;
    const link = this.newLink(peerId, decoded.senderName || 'DM Host');
    const sdp = await link.acceptOffer(decoded.sdp);
    const replyPayload: SignalPayload = { sdp, senderId: this.senderId, senderName: this.displayName };
    return { peerId, replyCode: `DFA1:${toBase64Url(JSON.stringify(replyPayload))}` };
  }

  async completeWebRtcLink(peerId: string, replyCode: string): Promise<void> {
    const entry = this.links.get(peerId);
    if (!entry) throw new Error('No matching pending WebRTC invite found.');
    const clean = replyCode.trim();
    const body = clean.startsWith('DFA1:') ? clean.slice(5) : clean;
    let decoded: SignalPayload;
    try {
      decoded = JSON.parse(fromBase64Url(body)) as SignalPayload;
    } catch {
      throw new Error('Invalid or corrupted WebRTC reply code.');
    }
    if (!decoded?.sdp?.sdp) throw new Error('Invalid WebRTC reply code.');

    if (decoded.senderName) {
      entry.name = decoded.senderName;
    }
    await entry.link.acceptAnswer(decoded.sdp);
  }

  broadcast(msg: LiveTableMessage) {
    if (this.bc) {
      try {
        this.bc.postMessage(msg);
      } catch {
        // ignore channel send errors
      }
    }
    const serialized = JSON.stringify(msg);
    for (const { link } of this.links.values()) {
      if (link.isOpen) {
        try {
          link.send(serialized);
        } catch {
          // ignore open channel write failure
        }
      }
    }
  }

  disconnect() {
    if (this.bc) {
      this.bc.close();
      this.bc = null;
    }
    for (const { link } of this.links.values()) link.close();
    this.links.clear();
    this.peers.clear();
    this.role = 'idle';
    this.roomCode = '';
    this.emitPeers();
  }
}
