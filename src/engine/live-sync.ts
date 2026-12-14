import { RawCharacterState } from '../types/character';
import { CombatEncounterState } from '../types/combat';
import { Activity, CompendiumEntity } from '../types/compendium';
import { RollMode, WeaponMastery } from '../types/core';
import type { ContentFix } from '../types/content-fix';
import type { RollCard } from './game-log';
import { dealtCardIsForMe, whisperIsForMe } from './game-log';
import { CHUNK_THRESHOLD, ChunkReassembler, chunkSerialized, HOST_ONLY_TYPES, parseLiveTableMessage, RELAY_TYPES, SeenIds } from './live-protocol';
import { decodeSignal, encodeSignal, fromBase64Url, toBase64Url } from './live-signal';
import { createWebRtcTransport, type LiveLink, type LiveLinkState, type LivePathKind, type LiveTransport } from './live-transport';

export type LiveTableRole = 'idle' | 'host' | 'player';

export type LivePeerStatus = 'good' | 'slow' | 'lost';

export interface LivePeerInfo {
  /** Host side: the seat id (stable across reconnects). Player side: the link id. */
  id: string;
  name: string;
  transport: 'local' | 'webrtc';
  status?: LivePeerStatus;
  /** Host only: this player's seat. */
  seatId?: string;
  /** Host only: the battlemap token this player claimed. */
  claimedTokenId?: string | null;
  /** Host only: 'cli' for an AI seat run by the table CLI. */
  client?: LiveClientKind;
  /** Host only: how an AI seat may act (set by the DM, remembered for the seat). */
  aiMode?: AiMode;
  /** Round-trip time of the last heartbeat, in ms. */
  rttMs?: number;
  /** Which route the data takes (same network / direct / relayed), once the browser can tell. */
  path?: LivePathKind;
  /** Short plain-words note, e.g. "Reconnecting...". */
  note?: string;
}

/** How the DM lets an AI seat act: on its own, only with approval, or not at all. */
export type AiMode = 'auto' | 'approve' | 'paused';
export const AI_MODES: readonly AiMode[] = ['auto', 'approve', 'paused'];
/** What kind of program sits at a seat. Absent means a browser. */
export type LiveClientKind = 'browser' | 'cli';

/** Why the host told a seat something (`seat_notice`). */
export const SEAT_NOTICE_CODES = ['move_refused', 'action_refused', 'claim_refused', 'claim_ok'] as const;
export type SeatNoticeCode = (typeof SEAT_NOTICE_CODES)[number];

export const AI_ACTION_TYPES = ['activity', 'dash', 'dodge', 'disengage', 'help', 'none'] as const;
/** A small, validated description of what an AI seat wants to do on its turn. */
export interface AiProposalAction {
  type: (typeof AI_ACTION_TYPES)[number];
  activityId?: string;
  targetId?: string;
  move?: { x: number; y: number };
}

/** One AI proposal waiting for the DM's answer (host only). It goes away when decided or when the turn moves on. */
export interface AiProposalEntry {
  proposalId: string;
  /** The seat that proposed it (where the decision is sent). */
  seatId: string;
  name: string;
  summary: string;
  action: AiProposalAction;
  /** The encounter round and turn the proposal was made in. */
  round: number;
  turnIndex: number;
}

export type LiveTableMessageBody =
  | {
      type: 'hello';
      senderId: string;
      senderName: string;
      role: 'host' | 'player';
      /** What kind of client this is (a table CLI says 'cli'); absent means a browser. */
      client?: LiveClientKind;
      /** The player's stable id (survives reloads), so the host can give a returning player the same seat. */
      playerId?: string;
    }
  | {
      type: 'roll';
      senderId: string;
      senderName: string;
      text: string;
      tone: 'roll' | 'crit' | 'info' | 'warn';
      timestamp: number;
      /** Structured roll card; `text` is always sent too, for older clients. */
      card?: RollCard;
    }
  | {
      type: 'chat';
      senderId: string;
      senderName: string;
      text: string;
      timestamp: number;
    }
  | {
      /** Private line. The host never relays it; the receiving session drops it unless it is addressed to this browser. */
      type: 'whisper';
      senderId: string;
      senderName: string;
      /** 'dm' or the receiving player's id. */
      to: string;
      text: string;
      timestamp: number;
      card?: RollCard;
    }
  | {
      /** The DM dealt a card to one player. Host-only; sent with `sendTo`, and the receiving session drops it unless `to` is this player. */
      type: 'card_dealt';
      senderId: string;
      senderName: string;
      /** The receiving player's id (seat id). */
      to: string;
      deckName: string;
      card: { name: string; text?: string };
      timestamp: number;
    }
  | {
      /** Host-only; sent with `sendTo`. Tells an AI seat how it may act. Dropped unless `seatId` is this player (BroadcastChannel rooms reach every tab). */
      type: 'ai_control';
      senderId: string;
      seatId: string;
      mode: AiMode;
    }
  | {
      /** Host-only; sent with `sendTo`. Tells one seat why the host dropped something it sent (or that a claim worked). Dropped unless `to` is this player. */
      type: 'seat_notice';
      senderId: string;
      to: string;
      code: SeatNoticeCode;
      message: string;
    }
  | {
      /** A player says their turn is over. For the DM only: never relayed. The host accepts it only from the seat whose claimed token is the active combatant (it then stamps `senderId` with the seat id). */
      type: 'turn_done';
      senderId: string;
      senderName: string;
      combatantId: string;
    }
  | {
      /** An AI seat's proposed turn, for the DM only. Never relayed; a player's app never receives it. On the host `senderId` is the seat id. */
      type: 'ai_proposal';
      senderId: string;
      senderName: string;
      proposalId: string;
      summary: string;
      action: AiProposalAction;
    }
  | {
      /** Host-only; sent with `sendTo`. The DM's answer to one proposal, addressed to one seat. */
      type: 'ai_decision';
      senderId: string;
      /** The seat the proposal came from. */
      to: string;
      proposalId: string;
      approved: boolean;
      note?: string;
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
      /** The conditions this player last had from the DM: only the difference is the player's own change. */
      knownConditions?: string[];
      initiative?: number;
      /** The Shield spell is up on their sheet. */
      shielded?: boolean;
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
      /** The DM started or ended a replay session; players open or close their own session with the same id and number. Host-only. */
      type: 'session_marker';
      senderId: string;
      action: 'start' | 'end';
      sessionId: string;
      number: number;
      title: string;
      timestamp: number;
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
      /** Host only, to one seat: your character took damage; roll a CON save if you are concentrating. */
      type: 'conc_check';
      senderId: string;
      to: string;
      combatantId: string;
      dc: number;
    }
  | {
      /** Host only, to one seat: your character was hit at 0 HP (or killed outright); add this many death save failures (1 to 3). */
      type: 'death_hit';
      senderId: string;
      to: string;
      combatantId: string;
      failures: number;
    }
  | {
      /** Host only, to one seat: the DM settled that check (`passed: false` ends the concentration). */
      type: 'conc_settled';
      senderId: string;
      to: string;
      combatantId: string;
      passed: boolean;
    }
  | {
      /** Player to DM: the result of their own check, for the token they claimed. */
      type: 'conc_result';
      senderId: string;
      senderName: string;
      combatantId: string;
      passed: boolean;
    }
  | {
      /** A player's Rage switch for the token they claimed; the host puts it on the token. */
      type: 'token_rage';
      senderId: string;
      senderName: string;
      combatantId: string;
      on: boolean;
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
      rollModeOverride?: RollMode;
      extraAttackBonusExpr?: string;
      /** Natural d20 value that crits (a Champion's 19); the host accepts 18-20 only. */
      critThreshold?: number;
      /** Why the roll mode is what it is (names only, shown on the host's card). */
      modeCauses?: { advantage: string[]; disadvantage: string[] };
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
      /** A player's automatic hit (Magic Missile): the host divides the damage over the targets. */
      type: 'target_auto';
      senderId: string;
      senderName: string;
      attackerName: string;
      targetIds: string[];
      activity: Activity;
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
    }
  | {
      /** The host's whole table state, sent to a player who just joined or rejoined, or on request. The player applies it as one update. */
      type: 'snapshot';
      senderId: string;
      senderName: string;
      encounter: CombatEncounterState;
      campaignId: string;
      packs: Array<{ owner: string; repo: string; sha: string }>;
      partyLootGp: number;
      partyStash: CompendiumEntity[];
      handout: { id: string; title: string; summary: string; body: string; imageDataUrl?: string } | null;
      /** The battlemap token this player's seat had claimed (null if none). */
      yourClaim: string | null;
    }
  | {
      /** The host removed this player from the table. Handled inside the session (the app only hears a `kicked` event). */
      type: 'kick';
      senderId: string;
    }
  | {
      /** A tab in a same-computer (BroadcastChannel) room is leaving (disconnect or page closed); the others drop it from their peer list. Handled inside the session. */
      type: 'leave';
      senderId: string;
    }
  | {
      /** Player asks the host for a fresh snapshot. Handled by the host's session, never delivered to the app. */
      type: 'resync_request';
      senderId: string;
      senderName: string;
    }
  | {
      /** Link health probe. The receiver answers with `reply: true`; the sender measures the round trip. Handled inside the session. */
      type: 'heartbeat';
      senderId: string;
      seq: number;
      sentAt: number;
      reply?: boolean;
    }
  | {
      /** ICE restart signalling sent over the still-open data channel. Handled inside the session. */
      type: 'rtc_restart';
      senderId: string;
      kind: 'offer' | 'answer';
      sdp: string;
    }
  | {
      /** Transport detail: one slice of a message too big for a single send. Never reaches the app. */
      type: 'chunk';
      senderId: string;
      chunkId: string;
      index: number;
      total: number;
      data: string;
    };

/** Every message may carry a unique id (the session adds one on send) so relayed copies are delivered once. */
export type LiveTableMessage = LiveTableMessageBody & { msgId?: string };

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(): string {
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)] ?? 'X';
  }
  return `SIDE-${suffix}`;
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

/** Things the app may want to react to (toasts, sending the new player their snapshot). */
export type LiveSessionEvent =
  | { type: 'peer_joined'; peerId: string; seatId: string; name: string; rejoined: boolean }
  /** Host: a player tried to claim a token another connected seat already holds (the claim was dropped). */
  | { type: 'claim_refused'; seatId: string; name: string; combatantId: string }
  /** Host: a player asked for a fresh snapshot. */
  | { type: 'resync_requested'; peerId: string; seatId: string; name: string }
  /** Host: gave up on a player's connection (the seat stays; a rejoin invite brings them back). */
  | { type: 'peer_lost'; seatId: string; name: string }
  /** Host: a player's connection came back by itself. */
  | { type: 'peer_recovered'; seatId: string; name: string }
  /** Player: the DM removed you from the table. */
  | { type: 'kicked' }
  /** Player: gave up on the DM's connection. */
  | { type: 'host_lost' }
  /** Player: the DM's connection came back by itself. */
  | { type: 'host_recovered' };

/** How often the session probes each open link. */
export const HEARTBEAT_MS = 5000;
/** No word for this long and the link shows as slow. */
export const SLOW_AFTER_MS = 10_000;
/** No word for this long and the link counts as lost (an ICE restart is tried first, if the transport can). */
export const LOST_AFTER_MS = 15_000;
/** The browser reported "disconnected" for this long without recovering: treat as lost. */
export const DISCONNECT_GRACE_MS = 8000;
/** How long an ICE restart gets before the session gives up on the link. */
export const RECOVERY_TIMEOUT_MS = 10_000;
const SLOW_RTT_MS = 800;

export type LiveInviteStatus = 'waiting' | 'connected' | 'expired' | 'failed';

/** One invite the host handed out (a paste-able code). Several can be open at once, one per player. */
export interface LiveInviteInfo {
  peerId: string;
  /** The invite code (not secret: it only describes how to reach this browser). */
  code: string;
  label: string;
  status: LiveInviteStatus;
  createdAt: number;
  expiresAt: number;
  /** Set for a rejoin invite made for a lost seat. */
  forSeatId?: string;
}

/** A waiting invite is dropped after this long. */
export const INVITE_TTL_MS = 10 * 60 * 1000;
const MAX_INVITES = 12;

export interface LiveSessionOptions {
  /** Where the WebRTC part runs. Default: the browser's RTCPeerConnection. Tests pass an in-memory fake. */
  transport?: LiveTransport;
  /** This player's stable id (kept in localStorage by the app), sent in `hello` so the host can restore their seat. */
  playerId?: string;
  /** What this client is; sent in `hello`. Leave out for a browser. */
  client?: LiveClientKind;
  onEvent?: (event: LiveSessionEvent) => void;
  /** Host: the id of the combatant whose turn it is now (the app reads it from the encounter). Used to check `turn_done`. */
  activeCombatantId?: () => string | null;
}

interface InviteRecord {
  peerId: string;
  code: string;
  label: string;
  createdAt: number;
  forSeatId?: string;
  connected: boolean;
  expired: boolean;
  failed: boolean;
}

interface LinkEntry {
  id: string;
  link: LiveLink;
  name: string;
  chunks: ChunkReassembler;
  open: boolean;
  /** True once the other side's hello arrived. */
  helloed: boolean;
  seatId: string | null;
  lastHeard: number;
  rttMs?: number;
  path?: LivePathKind;
  status: LivePeerStatus;
  /** When the browser first said "disconnected" (null while connected). */
  disconnectedAt: number | null;
  /** Set while an ICE restart is being tried. */
  recovering: { since: number } | null;
  seq: number;
}

/** The host's record of one player: survives a lost connection so a rejoin gets the same seat back. */
interface Seat {
  seatId: string;
  playerId: string;
  name: string;
  claimedTokenId: string | null;
  lastSeen: number;
  linkId: string | null;
  /** From the player's hello. */
  client: LiveClientKind;
  /** The DM's choice for an AI seat; kept with the seat so a rejoin gets it back. */
  aiMode: AiMode;
}

export class LiveTableSession {
  readonly senderId: string;
  readonly playerId: string;
  private client: LiveClientKind | undefined;
  private activeCombatantId: (() => string | null) | undefined;
  private role: LiveTableRole = 'idle';
  private roomCode = '';
  private displayName = 'Adventurer';
  private bc: BroadcastChannel | null = null;
  private links = new Map<string, LinkEntry>();
  private seats = new Map<string, Seat>();
  private invites = new Map<string, InviteRecord>();
  /** People in the same-computer (BroadcastChannel) room. */
  private localPeers = new Map<string, LivePeerInfo>();
  private transport: LiveTransport;
  private onMessageCb: (msg: LiveTableMessage) => void;
  private onPeersChangeCb: (peers: LivePeerInfo[]) => void;
  private onEventCb: (event: LiveSessionEvent) => void;
  private msgCounter = 0;
  private inviteCounter = 0;
  /** A link failed before it ever opened (the networks could not reach each other). Cleared when any link opens. */
  private failed = false;
  private seenIds = new SeenIds();
  private ticker: ReturnType<typeof setInterval> | null = null;

  constructor(
    onMessage: (msg: LiveTableMessage) => void,
    onPeersChange: (peers: LivePeerInfo[]) => void,
    options: LiveSessionOptions = {}
  ) {
    this.senderId = `peer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    this.playerId = options.playerId || this.senderId;
    this.client = options.client;
    this.activeCombatantId = options.activeCombatantId;
    this.onMessageCb = onMessage;
    this.onPeersChangeCb = onPeersChange;
    this.onEventCb = options.onEvent ?? (() => {});
    this.transport = options.transport ?? createWebRtcTransport();
  }

  getState(): { role: LiveTableRole; roomCode: string; peers: LivePeerInfo[]; invites: LiveInviteInfo[]; failed: boolean } {
    return { role: this.role, roomCode: this.roomCode, peers: this.computePeers(), invites: this.computeInvites(), failed: this.failed };
  }

  private computeInvites(): LiveInviteInfo[] {
    this.pruneInvites();
    return Array.from(this.invites.values()).map((i) => ({
      peerId: i.peerId,
      code: i.code,
      label: i.label,
      status: i.connected ? 'connected' : i.failed ? 'failed' : i.expired ? 'expired' : 'waiting',
      createdAt: i.createdAt,
      expiresAt: i.createdAt + INVITE_TTL_MS,
      ...(i.forSeatId ? { forSeatId: i.forSeatId } : {}),
    }));
  }

  /** Waiting invites that are too old are closed (checked whenever the state is read; no timer). */
  private pruneInvites() {
    const now = Date.now();
    for (const inv of this.invites.values()) {
      if (inv.connected || inv.expired || now - inv.createdAt <= INVITE_TTL_MS) continue;
      inv.expired = true;
      const entry = this.links.get(inv.peerId);
      if (entry && !entry.open) {
        entry.link.close();
        this.links.delete(inv.peerId);
      }
    }
  }

  private computePeers(): LivePeerInfo[] {
    const out: LivePeerInfo[] = Array.from(this.localPeers.values());
    if (this.role === 'host') {
      for (const seat of this.seats.values()) {
        const entry = seat.linkId ? this.links.get(seat.linkId) : undefined;
        out.push({
          id: seat.seatId,
          name: seat.name,
          transport: 'webrtc',
          status: entry?.open ? entry.status : 'lost',
          seatId: seat.seatId,
          claimedTokenId: seat.claimedTokenId,
          ...(seat.client === 'cli' ? { client: seat.client, aiMode: seat.aiMode } : {}),
          ...(entry?.open && entry.rttMs !== undefined ? { rttMs: entry.rttMs } : {}),
          ...(entry?.open && entry.path ? { path: entry.path } : {}),
          ...(entry?.recovering ? { note: 'Reconnecting...' } : {}),
        });
      }
    } else if (this.role === 'player') {
      for (const entry of this.links.values()) {
        if (!entry.helloed) continue;
        out.push({
          id: entry.id,
          name: entry.name,
          transport: 'webrtc',
          status: entry.open ? entry.status : 'lost',
          ...(entry.open && entry.rttMs !== undefined ? { rttMs: entry.rttMs } : {}),
          ...(entry.open && entry.path ? { path: entry.path } : {}),
          ...(entry.recovering ? { note: 'Reconnecting...' } : {}),
        });
      }
    }
    return out;
  }

  private emitPeers() {
    this.onPeersChangeCb(this.computePeers());
  }

  private emitEvent(event: LiveSessionEvent) {
    try {
      this.onEventCb(event);
    } catch {
      // a failing listener must not break the session
    }
  }

  private stamp(msg: LiveTableMessage): LiveTableMessage {
    if (msg.msgId) return msg;
    this.msgCounter += 1;
    return { ...msg, msgId: `${this.senderId}:${this.msgCounter}` };
  }

  /** Raw JSON text from a direct link: validate, reassemble chunks, then hand to the normal path. */
  private handleLinkText(raw: string, linkId: string) {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return;
    }
    const first = parseLiveTableMessage(json);
    if (!first) return;
    const heard = this.links.get(linkId);
    if (heard) this.markHeard(heard);
    if (first.type === 'chunk') {
      const entry = this.links.get(linkId);
      const full = entry?.chunks.accept(first);
      if (full === null || full === undefined) return;
      try {
        const inner = parseLiveTableMessage(JSON.parse(full));
        if (inner && inner.type !== 'chunk') this.handleIncomingRaw(inner, linkId);
      } catch {
        // ignore a corrupt reassembled message
      }
      return;
    }
    this.handleIncomingRaw(first, linkId);
  }

  private handleIncomingRaw(data: unknown, linkId?: string) {
    const parsed = parseLiveTableMessage(data);
    if (!parsed || parsed.type === 'chunk') return;
    const msg: LiveTableMessage = parsed;
    if (msg.senderId === this.senderId) return;
    if (this.seenIds.seen(msg.msgId)) return;

    if (linkId && msg.type === 'heartbeat') {
      this.onHeartbeat(linkId, msg);
      return;
    }
    if (msg.type === 'leave') {
      // only BroadcastChannel peers say goodbye this way; direct links have heartbeats and their own close
      if (!linkId && this.localPeers.delete(msg.senderId)) this.emitPeers();
      return;
    }
    if (msg.type === 'resync_request') {
      if (this.role === 'host') {
        const seat = linkId ? this.seatOfLink(linkId) : undefined;
        this.emitEvent({ type: 'resync_requested', peerId: linkId ?? msg.senderId, seatId: seat?.seatId ?? msg.senderId, name: msg.senderName });
      }
      return;
    }
    if (linkId && msg.type === 'kick') {
      // only the DM can remove a player; the host never accepts a kick, and a player only from their own host link
      if (this.role === 'player') {
        this.emitEvent({ type: 'kicked' });
        this.disconnect();
      }
      return;
    }
    if (linkId && msg.type === 'rtc_restart') {
      void this.onRestartSignal(linkId, msg);
      return;
    }

    if (linkId && this.role === 'host') {
      // a player can never speak with the DM's voice, and what players say is passed on to the rest of the table
      if (HOST_ONLY_TYPES.has(msg.type)) return;
      const seat = this.seatOfLink(linkId);
      // a player may only act through the token they claimed (check before relaying!)
      const claimed = seat?.claimedTokenId ?? null;
      if ((msg.type === 'token_light' || msg.type === 'token_move') && claimed !== msg.combatantId) {
        this.notifySeat(seat, 'move_refused', claimed === null ? 'The move was ignored: you have not claimed a token yet.' : `The move was ignored: your claimed token is "${claimed}", not "${msg.combatantId}".`);
        return;
      }
      if (msg.type === 'token_rage' && claimed !== msg.combatantId) {
        this.notifySeat(seat, 'action_refused', 'The Rage switch was ignored: it only works for your claimed token.');
        return;
      }
      if (msg.type === 'conc_result') {
        // only the seat whose token it is; the DM gets it stamped with the seat id
        if (!seat || claimed !== msg.combatantId) return;
        seat.lastSeen = Date.now();
        this.onMessageCb({ ...msg, senderId: seat.seatId });
        return;
      }
      if ((msg.type === 'target_attack' || msg.type === 'target_save' || msg.type === 'target_auto' || msg.type === 'target_heal') && claimed === null) {
        this.notifySeat(seat, 'action_refused', 'The action was ignored: you have not claimed a token yet.');
        return;
      }
      if (msg.type === 'target_buff' && claimed !== msg.sourceCombatantId) {
        this.notifySeat(seat, 'action_refused', `The effect was ignored: it must come from your claimed token${claimed ? ` "${claimed}"` : ''}.`);
        return;
      }
      if (msg.type === 'claim_token' && seat) {
        const holder = this.connectedHolderOf(msg.combatantId, seat.seatId);
        if (holder) {
          this.emitEvent({ type: 'claim_refused', seatId: seat.seatId, name: seat.name, combatantId: msg.combatantId });
          this.notifySeat(seat, 'claim_refused', `The claim was refused: "${msg.combatantId}" is held by ${holder.name}.`);
          return;
        }
      }
      if (msg.type === 'turn_done') {
        // only the player whose token is the active combatant may end the turn; the DM gets it stamped with the seat id
        if (!seat) return;
        const active = this.activeCombatantId?.() ?? null;
        if (claimed === null || claimed !== msg.combatantId || active !== msg.combatantId) {
          this.notifySeat(seat, 'action_refused', 'End turn ignored: it is not your turn.');
          return;
        }
        seat.lastSeen = Date.now();
        this.onMessageCb({ ...msg, senderId: seat.seatId });
        return;
      }
      if (msg.type === 'ai_proposal') {
        // only an AI seat (said so in its hello) may propose, and the host stamps the seat id itself (a seat cannot speak as another)
        if (!seat || seat.client !== 'cli') return;
        seat.lastSeen = Date.now();
        this.onMessageCb({ ...msg, senderId: seat.seatId });
        return;
      }
      if (RELAY_TYPES.has(msg.type)) this.relayFrom(linkId, msg);
      if (seat) {
        seat.lastSeen = Date.now();
        if (msg.type === 'claim_token') {
          seat.claimedTokenId = msg.combatantId;
          this.emitPeers();
          this.notifySeat(seat, 'claim_ok', `Token "${msg.combatantId}" is yours.`);
        }
      }
    }

    if (linkId && msg.type === 'hello') {
      this.onLinkHello(linkId, msg);
    } else if (!linkId && msg.type === 'hello') {
      if (!this.localPeers.has(msg.senderId)) {
        this.localPeers.set(msg.senderId, { id: msg.senderId, name: msg.senderName, transport: 'local', status: 'good' });
        this.emitPeers();
        // Reply with our own hello so joining peers immediately see host/others
        this.broadcast(this.helloMessage());
        if (this.role === 'host' && msg.role === 'player') {
          this.emitEvent({ type: 'peer_joined', peerId: msg.senderId, seatId: msg.senderId, name: msg.senderName, rejoined: false });
        }
      }
    }

    // a same-computer tab's claim is kept too, so the DM can address that player (a direct link keeps it on the seat)
    if (!linkId && this.role === 'host' && msg.type === 'claim_token') {
      const peer = this.localPeers.get(msg.senderId);
      if (peer) peer.claimedTokenId = msg.combatantId;
    }
    if (msg.type === 'conc_result' && this.role !== 'host') return;
    if ((msg.type === 'conc_check' || msg.type === 'conc_settled' || msg.type === 'death_hit') && !this.aiMessageIsForMe(msg.to, linkId !== undefined)) return;

    // a whisper is only ever handed to the browser it is addressed to (BroadcastChannel rooms deliver everything to every tab)
    if (msg.type === 'whisper' && !whisperIsForMe(msg.to, { isHost: this.role === 'host', ids: [this.playerId, this.senderId] })) return;

    // AI seat control: only the addressed seat's app gets ai_control / ai_decision; a proposal only ever reaches the DM's app
    if (msg.type === 'ai_proposal' && this.role !== 'host') return;
    // a notice is for one seat; a turn end only ever reaches the DM's app
    if (msg.type === 'seat_notice' && !this.aiMessageIsForMe(msg.to, linkId !== undefined)) return;
    if (msg.type === 'turn_done' && this.role !== 'host') return;
    if ((msg.type === 'ai_control' || msg.type === 'ai_decision') && !this.aiMessageIsForMe(msg.type === 'ai_control' ? msg.seatId : msg.to, linkId !== undefined)) return;

    // a dealt card is only ever handed to the player it is addressed to (BroadcastChannel rooms deliver everything to every tab)
    if (msg.type === 'card_dealt' && (this.role === 'host' || !dealtCardIsForMe(msg.to, [this.playerId, this.senderId]))) return;

    // a roll that came over a seat's link is handed to the DM's app with the seat id (the host knows the seat; a roll's own senderId is
    // whatever the sender wrote), so the Auto-DM can tell whose death-save card it is. The copy relayed to the other players is untouched.
    if (msg.type === 'roll' && linkId && this.role === 'host') {
      const seat = this.seatOfLink(linkId);
      if (seat) {
        this.onMessageCb({ ...msg, senderId: seat.seatId });
        return;
      }
    }
    this.onMessageCb(msg);
  }

  private helloMessage(): LiveTableMessage {
    return {
      type: 'hello',
      senderId: this.senderId,
      senderName: this.displayName,
      role: this.role === 'host' ? 'host' : 'player',
      playerId: this.playerId,
      ...(this.client ? { client: this.client } : {}),
    };
  }

  /** A hello over a direct link names that link's peer; on the host it also finds or creates the player's seat. */
  private onLinkHello(linkId: string, msg: Extract<LiveTableMessage, { type: 'hello' }>) {
    const entry = this.links.get(linkId);
    if (!entry) return;
    entry.name = msg.senderName;
    // a link can say hello more than once (each side greets on open and answers a greeting): only the first one seats the player
    const alreadySeated = entry.helloed && entry.seatId !== undefined && entry.seatId !== null;
    entry.helloed = true;
    if (alreadySeated) {
      const seat = this.seatOfLink(linkId);
      if (seat) seat.name = msg.senderName;
      this.emitPeers();
      return;
    }
    if (this.role === 'host' && msg.role === 'player') {
      const seat = this.bindSeat(entry, msg.playerId ?? `anon:${msg.senderId}`, msg.senderName);
      seat.seat.client = msg.client === 'cli' ? 'cli' : 'browser';
      this.emitPeers();
      this.emitEvent({ type: 'peer_joined', peerId: entry.id, seatId: seat.seat.seatId, name: msg.senderName, rejoined: seat.rejoined });
      // an AI seat is told its mode right away (a new one starts on 'approve'; a returning one gets the DM's last choice back)
      if (seat.seat.client === 'cli') this.sendAiControl(seat.seat);
      return;
    }
    this.emitPeers();
  }

  private bindSeat(entry: LinkEntry, playerId: string, name: string): { seat: Seat; rejoined: boolean } {
    let seat: Seat | undefined;
    const forSeatId = this.invites.get(entry.id)?.forSeatId;
    if (forSeatId) {
      const target = this.seats.get(forSeatId);
      if (target && (target.linkId === null || target.linkId === entry.id || this.links.get(target.linkId)?.open !== true)) {
        seat = target;
        seat.playerId = playerId;
      }
    }
    if (!seat) {
      for (const s of this.seats.values()) {
        if (s.playerId === playerId && (s.linkId === null || s.linkId === entry.id || this.links.get(s.linkId)?.open !== true)) {
          seat = s;
          break;
        }
      }
    }
    const rejoined = Boolean(seat);
    if (!seat) {
      // a second tab or device with the same player id gets its own seat while the first is still connected
      let seatId = playerId;
      for (let n = 2; this.seats.has(seatId); n++) seatId = `${playerId}~${n}`;
      seat = { seatId, playerId, name, claimedTokenId: null, lastSeen: Date.now(), linkId: null, client: 'browser', aiMode: 'approve' };
      this.seats.set(seatId, seat);
    }
    seat.linkId = entry.id;
    seat.name = name;
    seat.lastSeen = Date.now();
    entry.seatId = seat.seatId;
    return { seat, rejoined };
  }

  private aiMessageIsForMe(to: string, overLink: boolean): boolean {
    if (this.role !== 'player') return false;
    // over a direct link the message can only be for this client; a shared BroadcastChannel room reaches every tab
    return overLink || to === this.playerId || to === this.senderId;
  }

  /** Host: tells one seat why something it sent was dropped (or that its claim worked). Sent to that seat only. */
  private notifySeat(seat: Seat | undefined, code: SeatNoticeCode, message: string): void {
    if (!seat || this.role !== 'host') return;
    this.sendTo(seat.seatId, { type: 'seat_notice', senderId: this.senderId, to: seat.seatId, code, message });
  }

  private sendAiControl(seat: Seat): boolean {
    return this.sendTo(seat.seatId, { type: 'ai_control', senderId: this.senderId, seatId: seat.seatId, mode: seat.aiMode });
  }

  /** Host: sets how an AI seat may act, remembers it for the seat and tells the seat. False when there is no such AI seat. */
  setAiMode(seatId: string, mode: AiMode): boolean {
    if (this.role !== 'host') return false;
    const seat = this.seats.get(seatId);
    if (!seat || seat.client !== 'cli') return false;
    seat.aiMode = mode;
    this.emitPeers();
    return this.sendAiControl(seat);
  }

  /** Another seat that holds this token and is connected right now. */
  private connectedHolderOf(combatantId: string, exceptSeatId: string): Seat | undefined {
    for (const s of this.seats.values()) {
      if (s.seatId === exceptSeatId || s.claimedTokenId !== combatantId) continue;
      if (s.linkId && this.links.get(s.linkId)?.open === true) return s;
    }
    return undefined;
  }

  private seatOfLink(linkId: string): Seat | undefined {
    const seatId = this.links.get(linkId)?.seatId;
    return seatId ? this.seats.get(seatId) : undefined;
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
      this.broadcast(this.helloMessage());
    }
    this.emitPeers();
    return cleanCode;
  }

  private newLink(peerId: string, name: string): LiveLink {
    // events from a replaced (older) link with the same id must not touch the new one
    const current = () => this.links.get(peerId)?.link === link;
    const link: LiveLink = this.transport.createLink({
      onOpen: () => {
        if (!current()) return;
        const entry = this.links.get(peerId);
        if (!entry) return;
        entry.open = true;
        const invite = this.invites.get(peerId);
        if (invite) invite.connected = true;
        entry.lastHeard = Date.now();
        this.failed = false;
        this.sendOn(peerId, this.helloMessage());
        this.startTicker();
        this.refreshPath(entry);
      },
      onMessage: (raw) => {
        if (current()) this.handleLinkText(raw, peerId);
      },
      onClose: () => {
        if (current()) this.onLinkClosed(peerId);
      },
      onState: (state) => {
        if (current()) this.onLinkState(peerId, state);
      },
    });
    this.links.set(peerId, {
      id: peerId,
      link,
      name,
      chunks: new ChunkReassembler(),
      open: false,
      helloed: false,
      seatId: null,
      lastHeard: Date.now(),
      status: 'good',
      disconnectedAt: null,
      recovering: null,
      seq: 0,
    });
    return link;
  }

  // ---- health: heartbeat, status, recovery (timers run only while a link is open) ----

  private startTicker() {
    if (this.ticker !== null) return;
    this.ticker = setInterval(() => this.tick(), HEARTBEAT_MS);
  }

  private stopTicker() {
    if (this.ticker === null) return;
    clearInterval(this.ticker);
    this.ticker = null;
  }

  private tick() {
    const now = Date.now();
    let anyOpen = false;
    for (const entry of Array.from(this.links.values())) {
      entry.chunks.sweep();
      if (!entry.open) continue;
      anyOpen = true;
      entry.seq += 1;
      this.sendOn(entry.id, { type: 'heartbeat', senderId: this.senderId, seq: entry.seq, sentAt: now });
      this.evaluateHealth(entry, now);
    }
    if (!anyOpen) this.stopTicker();
  }

  private evaluateHealth(entry: LinkEntry, now: number) {
    if (entry.recovering) {
      if (now - entry.recovering.since > RECOVERY_TIMEOUT_MS) this.giveUp(entry);
      return;
    }
    const silent = now - entry.lastHeard;
    const disconnectedFor = entry.disconnectedAt === null ? 0 : now - entry.disconnectedAt;
    if (silent > LOST_AFTER_MS || disconnectedFor > DISCONNECT_GRACE_MS) {
      this.tryRecover(entry, now);
      return;
    }
    const next: LivePeerStatus = silent > SLOW_AFTER_MS || (entry.rttMs ?? 0) > SLOW_RTT_MS ? 'slow' : 'good';
    if (next !== entry.status) {
      entry.status = next;
      this.emitPeers();
    }
  }

  /** Host: try an ICE restart over the still-open channel. Anyone else (or a transport that cannot): give up on the link. */
  private tryRecover(entry: LinkEntry, now: number) {
    if (this.role === 'host' && entry.link.restartIce) {
      entry.recovering = { since: now };
      entry.status = 'lost';
      this.emitPeers();
      void entry.link
        .restartIce()
        .then((offer) => {
          if (!offer) return;
          this.sendOn(entry.id, { type: 'rtc_restart', senderId: this.senderId, kind: 'offer', sdp: offer.sdp });
        })
        .catch(() => {
          // the recovery timeout gives up on the link
        });
      return;
    }
    this.giveUp(entry);
  }

  private async onRestartSignal(linkId: string, msg: Extract<LiveTableMessage, { type: 'rtc_restart' }>) {
    const entry = this.links.get(linkId);
    if (!entry?.open || !entry.link.applyRestart) return;
    try {
      if (msg.kind === 'offer' && this.role === 'player') {
        const answer = await entry.link.applyRestart({ type: 'offer', sdp: msg.sdp });
        if (answer) this.sendOn(linkId, { type: 'rtc_restart', senderId: this.senderId, kind: 'answer', sdp: answer.sdp });
      } else if (msg.kind === 'answer' && this.role === 'host') {
        await entry.link.applyRestart({ type: 'answer', sdp: msg.sdp });
      }
    } catch {
      // a failed restart is handled by the recovery timeout
    }
  }

  private giveUp(entry: LinkEntry) {
    entry.recovering = null;
    entry.link.close();
    this.onLinkClosed(entry.id);
  }

  private markHeard(entry: LinkEntry) {
    entry.lastHeard = Date.now();
    if (entry.recovering) {
      entry.recovering = null;
      entry.status = 'good';
      entry.disconnectedAt = null;
      this.emitPeers();
      if (this.role === 'host') {
        const seat = entry.seatId ? this.seats.get(entry.seatId) : undefined;
        if (seat) this.emitEvent({ type: 'peer_recovered', seatId: seat.seatId, name: seat.name });
      } else {
        this.emitEvent({ type: 'host_recovered' });
      }
    } else if (entry.status === 'slow' && (entry.rttMs ?? 0) <= SLOW_RTT_MS) {
      entry.status = 'good';
      this.emitPeers();
    }
  }

  private onHeartbeat(linkId: string, msg: Extract<LiveTableMessage, { type: 'heartbeat' }>) {
    const entry = this.links.get(linkId);
    if (!entry) return;
    if (!msg.reply) {
      this.sendOn(linkId, { type: 'heartbeat', senderId: this.senderId, seq: msg.seq, sentAt: msg.sentAt, reply: true });
      return;
    }
    const rtt = Math.max(0, Date.now() - msg.sentAt);
    entry.rttMs = rtt;
    entry.status = rtt > SLOW_RTT_MS ? 'slow' : 'good';
    this.emitPeers();
  }

  private onLinkState(linkId: string, state: LiveLinkState) {
    const entry = this.links.get(linkId);
    if (!entry) return;
    if (state === 'disconnected') {
      entry.disconnectedAt ??= Date.now();
    } else if (state === 'connected') {
      entry.disconnectedAt = null;
      if (entry.open) this.refreshPath(entry);
    } else if (state === 'failed' && entry.open) {
      this.tryRecover(entry, Date.now());
    } else if (state === 'failed') {
      // never got as far as an open channel: the networks cannot reach each other
      this.failed = true;
      const invite = this.invites.get(linkId);
      if (invite) invite.failed = true;
      this.emitPeers();
    }
  }

  /** Asks the transport which route the data takes (once after open and after a recovery; no polling). */
  private refreshPath(entry: LinkEntry) {
    void entry.link
      .getPath()
      .then((path) => {
        if (this.links.get(entry.id) !== entry || !entry.open || entry.path === path) return;
        entry.path = path;
        this.emitPeers();
      })
      .catch(() => undefined);
  }

  private onLinkClosed(peerId: string) {
    const entry = this.links.get(peerId);
    if (!entry || !entry.open) return;
    entry.open = false;
    entry.recovering = null;
    if (this.role === 'player' && entry.helloed) this.emitEvent({ type: 'host_lost' });
    if (this.role === 'host') {
      // the seat stays so the player can come back to it; the dead link and its invite do not
      this.links.delete(peerId);
      this.invites.delete(peerId);
      const seat = entry.seatId ? this.seats.get(entry.seatId) : undefined;
      if (seat && seat.linkId === peerId) {
        seat.linkId = null;
        seat.lastSeen = Date.now();
        this.emitEvent({ type: 'peer_lost', seatId: seat.seatId, name: seat.name });
      }
    }
    this.emitPeers();
  }

  private sendOn(peerId: string, msg: LiveTableMessage) {
    const entry = this.links.get(peerId);
    if (!entry?.link.isOpen) return;
    this.writeTo(entry, JSON.stringify(this.stamp(msg)));
  }

  /** Sends one serialized message on a link, split into chunks when it is big. */
  private writeTo(entry: LinkEntry, serialized: string) {
    if (!entry.link.isOpen) return;
    const parts = serialized.length > CHUNK_THRESHOLD ? chunkSerialized(serialized, this.senderId, `${this.senderId}:c${++this.msgCounter}`) : [serialized];
    try {
      for (const part of parts) entry.link.send(part);
    } catch {
      // ignore transient write failure
    }
  }

  /** Host: forwards a player's message to every other connected player. */
  private relayFrom(originLinkId: string, msg: LiveTableMessage) {
    const serialized = JSON.stringify(msg);
    for (const entry of this.links.values()) {
      if (entry.id !== originLinkId) this.writeTo(entry, serialized);
    }
  }

  /** Host: who to address about a token: the connected seat that claimed it, or a same-computer tab. */
  holderOfToken(combatantId: string): string | null {
    for (const seat of this.seats.values()) {
      if (seat.claimedTokenId === combatantId && seat.linkId && this.links.get(seat.linkId)?.link.isOpen) return seat.seatId;
    }
    for (const peer of this.localPeers.values()) if (peer.claimedTokenId === combatantId) return peer.id;
    return null;
  }

  /** Sends to one person: a seat id or link id for a WebRTC peer. Same-computer peers share one channel, so they all get it. */
  sendTo(peerOrSeatId: string, input: LiveTableMessage): boolean {
    const msg = this.stamp(input);
    const seat = this.seats.get(peerOrSeatId);
    const linkId = seat?.linkId ?? peerOrSeatId;
    const entry = this.links.get(linkId);
    if (entry) {
      if (!entry.link.isOpen) return false;
      this.writeTo(entry, JSON.stringify(msg));
      return true;
    }
    if (this.localPeers.has(peerOrSeatId) && this.bc) {
      try {
        this.bc.postMessage(msg);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  /** Host: removes a player from the table. They are told, their link closes and the seat is forgotten (a new invite makes a new seat). */
  kickSeat(seatId: string): boolean {
    if (this.role !== 'host') return false;
    const seat = this.seats.get(seatId);
    if (!seat) return false;
    const entry = seat.linkId ? this.links.get(seat.linkId) : undefined;
    if (entry) {
      this.sendOn(entry.id, { type: 'kick', senderId: this.senderId });
      entry.open = false;
      this.links.delete(entry.id);
      this.invites.delete(entry.id);
      setTimeout(() => entry.link.close(), 150);
    }
    this.seats.delete(seatId);
    this.emitPeers();
    return true;
  }

  /** What the host knows about a seat (name, claimed token); used to build per-player snapshots. */
  getSeat(peerOrSeatId: string): { seatId: string; name: string; claimedTokenId: string | null; client: LiveClientKind; aiMode: AiMode } | null {
    const seat = this.seats.get(peerOrSeatId) ?? this.seatOfLink(peerOrSeatId);
    return seat ? { seatId: seat.seatId, name: seat.name, claimedTokenId: seat.claimedTokenId, client: seat.client, aiMode: seat.aiMode } : null;
  }

  private requireTransport() {
    if (!this.transport.isSupported()) {
      throw new Error('WebRTC RTCPeerConnection is not supported in this browser.');
    }
  }

  /** Host: makes an invite (one per player). `forSeatId` makes a rejoin invite for a player whose connection was lost. */
  async createWebRtcInvite(
    displayName: string,
    options: { forSeatId?: string } = {}
  ): Promise<{ peerId: string; inviteCode: string; label: string }> {
    this.requireTransport();
    if (this.role === 'idle') this.role = 'host';
    this.displayName = displayName.trim() || 'DM Host';

    const peerId = `rtc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const link = this.newLink(peerId, 'Remote Player');
    const sdp = await link.createOffer();
    const inviteCode = await encodeSignal('invite', { sdp, senderId: this.senderId, senderName: this.displayName, inviteId: peerId });
    const seatName = options.forSeatId ? this.seats.get(options.forSeatId)?.name : undefined;
    this.inviteCounter += 1;
    const label = seatName ? `Rejoin: ${seatName}` : `Player ${this.inviteCounter}`;
    this.invites.set(peerId, { peerId, code: inviteCode, label, createdAt: Date.now(), ...(options.forSeatId ? { forSeatId: options.forSeatId } : {}), connected: false, expired: false, failed: false });
    while (this.invites.size > MAX_INVITES) {
      const oldest = Array.from(this.invites.values()).find((i) => !i.connected);
      if (!oldest) break;
      this.invites.delete(oldest.peerId);
      const entry = this.links.get(oldest.peerId);
      if (entry && !entry.open) {
        entry.link.close();
        this.links.delete(oldest.peerId);
      }
    }
    this.emitPeers();
    return { peerId, inviteCode, label };
  }

  /** Player: reads the DM's invite (code or link) and returns the reply to send back. */
  async acceptWebRtcInvite(
    inviteCode: string,
    displayName: string
  ): Promise<{ peerId: string; replyCode: string }> {
    this.requireTransport();
    const decoded = await decodeSignal('invite', inviteCode);
    if (decoded.sdp.type !== 'offer') throw new Error('Invalid WebRTC invite code.');

    if (this.role === 'idle') this.role = 'player';
    this.displayName = displayName.trim() || 'Remote Player';
    // a player has exactly one host: joining again replaces the old (dead or stale) link
    if (this.role === 'player') {
      for (const old of this.links.values()) old.link.close();
      this.links.clear();
    }

    const peerId = decoded.senderId || `rtc-${Date.now().toString(36)}`;
    const link = this.newLink(peerId, decoded.senderName || 'DM Host');
    const sdp = await link.acceptOffer(decoded.sdp);
    const replyCode = await encodeSignal('reply', { sdp, senderId: this.senderId, senderName: this.displayName, ...(decoded.inviteId ? { inviteId: decoded.inviteId } : {}) });
    return { peerId, replyCode };
  }

  /** Host: finishes the link for a known invite. */
  async completeWebRtcLink(peerId: string, replyCode: string): Promise<void> {
    const entry = this.links.get(peerId);
    if (!entry) throw new Error('No matching pending WebRTC invite found.');
    const decoded = await decodeSignal('reply', replyCode);
    if (decoded.sdp.type !== 'answer') throw new Error('Invalid WebRTC reply code.');
    if (decoded.senderName) entry.name = decoded.senderName;
    await entry.link.acceptAnswer(decoded.sdp);
  }

  /**
   * Host: finishes the link for whichever invite this reply answers (the reply carries the invite id).
   * An older reply without an id works when exactly one invite is waiting.
   */
  async completeWebRtcReply(replyCode: string): Promise<{ peerId: string; name: string }> {
    const decoded = await decodeSignal('reply', replyCode);
    if (decoded.sdp.type !== 'answer') throw new Error('Invalid WebRTC reply code.');
    this.pruneInvites();
    let peerId = decoded.inviteId && this.links.has(decoded.inviteId) ? decoded.inviteId : '';
    if (!peerId) {
      const waiting = Array.from(this.invites.values()).filter((i) => !i.connected && !i.expired);
      if (waiting.length === 1 && waiting[0]) peerId = waiting[0].peerId;
    }
    const entry = peerId ? this.links.get(peerId) : undefined;
    if (!entry) throw new Error('No waiting invite matches this reply. It may have expired: create a new invite.');
    if (entry.open) throw new Error('That player is already connected.');
    if (decoded.senderName) entry.name = decoded.senderName;
    await entry.link.acceptAnswer(decoded.sdp);
    return { peerId, name: entry.name };
  }

  /** Host: forgets an invite that is not connected (waiting or expired). */
  dismissInvite(peerId: string) {
    const invite = this.invites.get(peerId);
    if (!invite || invite.connected) return;
    this.invites.delete(peerId);
    const entry = this.links.get(peerId);
    if (entry && !entry.open) {
      entry.link.close();
      this.links.delete(peerId);
    }
    this.emitPeers();
  }

  broadcast(input: LiveTableMessage) {
    const msg = this.stamp(input);
    if (this.bc) {
      try {
        this.bc.postMessage(msg);
      } catch {
        // ignore channel send errors
      }
    }
    const serialized = JSON.stringify(msg);
    for (const entry of this.links.values()) this.writeTo(entry, serialized);
  }

  /** Same-computer rooms: tell the other tabs this one is leaving (the app calls it when the page is closed or reloaded). */
  announceLeave() {
    if (!this.bc) return;
    try {
      this.bc.postMessage({ type: 'leave', senderId: this.senderId });
    } catch {
      // the channel is already closed
    }
  }

  disconnect() {
    if (this.bc) {
      this.announceLeave();
      this.bc.close();
      this.bc = null;
    }
    for (const { link } of this.links.values()) link.close();
    this.links.clear();
    this.seats.clear();
    this.invites.clear();
    this.localPeers.clear();
    this.seenIds.clear();
    this.stopTicker();
    this.failed = false;
    this.role = 'idle';
    this.roomCode = '';
    this.emitPeers();
  }
}
