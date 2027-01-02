import { RawCharacterState } from '../types/character';
import { CombatEncounterState } from '../types/combat';
import { Activity, CompendiumEntity } from '../types/compendium';
import { RollMode, WeaponMastery } from '../types/core';
import type { ContentFix } from '../types/content-fix';
import type { RollCard } from './game-log';
import { fromBase64Url, toBase64Url } from './live-signal';
import type { LivePathKind } from './live-transport';

export type LiveTableRole = 'idle' | 'host' | 'player';

export type LivePeerStatus = 'good' | 'slow' | 'lost';

export const LIVE_COMBAT_ACTIONS = [
  'dash',
  'disengage',
  'dodge',
  'help',
  'ready',
  'trigger_ready',
  'hide',
  'utilize',
  'escape_grapple',
  'stand_up',
  'resolve_oa',
] as const;
export type LiveCombatActionKind = (typeof LIVE_COMBAT_ACTIONS)[number];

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
export const SEAT_NOTICE_CODES = ['move_refused', 'action_refused', 'claim_refused', 'claim_ok', 'reaction_prompt'] as const;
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

export interface LiveShopItem {
  id: string;
  name: string;
  category: string;
  priceGp: number;
  stock: number;
  rarity?: string;
  notes?: string;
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
      /** Host-only: share a location shop (with adjusted prices & live stock) to connected players. */
      type: 'shop_show';
      senderId: string;
      senderName: string;
      shopId: string;
      name: string;
      priceModPct: number;
      items: LiveShopItem[];
    }
  | {
      /** Host-only: close the currently shared live shop on player screens. */
      type: 'shop_hide';
      senderId: string;
    }
  | {
      /** Player to DM: request to purchase an item from the currently shared shop. Never relayed. */
      type: 'shop_buy_request';
      senderId: string;
      senderName: string;
      shopId: string;
      itemId: string;
      itemName: string;
      priceGp: number;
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
      releaseGrapples?: boolean;
      path?: Array<{ x: number; y: number }>;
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
      /** A player's hold-breath / surface toggle for the token they claimed; the host puts it on the token. */
      type: 'token_breath';
      senderId: string;
      senderName: string;
      combatantId: string;
      holding: boolean;
      rounds?: number;
    }
  | {
      /** A player's tactical combat action for the token they claimed; the host applies it to the encounter. */
      type: 'combat_action';
      senderId: string;
      senderName: string;
      combatantId: string;
      action: LiveCombatActionKind;
      targetId?: string;
      trigger?: string;
      description?: string;
      didHit?: boolean;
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
      type: 'token_mount';
      senderId: string;
      senderName: string;
      combatantId: string;
      mountId?: string;
      mountControl?: 'controlled' | 'independent';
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
      /** What changed. Receivers that understand it apply these to their own stash instead of replacing it. */
      ops?: import('./party-stash').PartyStashOp[];
      /** Change in party gold. When present, receivers add it to their own total instead of taking partyLootGp. */
      goldDelta?: number;
      /** Host-authoritative stash mode flag (optional for backwards compatibility). */
      hostAuthoritativeStash?: boolean;
    }
  | {
      /** Sent by a player when the table uses host-authoritative stash mode. The host applies it and broadcasts party_stash_sync. */
      type: 'party_stash_request';
      senderId: string;
      senderName: string;
      partyLootGp: number;
      ops: import('./party-stash').PartyStashOp[];
      goldDelta?: number;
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
      /** Currently shared live shop, if any (optional for backwards compatibility). */
      shop?: { shopId: string; name: string; priceModPct: number; items: LiveShopItem[] } | null;
      /** The battlemap token this player's seat had claimed (null if none). */
      yourClaim: string | null;
      /** Optional host-authoritative stash mode flag. */
      hostAuthoritativeStash?: boolean;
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
