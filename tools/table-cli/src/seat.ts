/**
 * One seat at a Live Table: a `LiveTableSession` joined as a player with `client: 'cli'`, the table state it keeps,
 * and the messages a player may send. A person (manual mode) or the AI brain drives it.
 */
import { EventEmitter } from 'node:events';
import type { Rng } from '../../../src/engine/dice';
import type { RollCard } from '../../../src/engine/game-log';
import { LiveTableSession, type AiMode, type AiProposalAction, type LiveCombatActionKind, type LiveTableMessage, type SeatNoticeCode } from '../../../src/engine/live-sync';
import type { LiveTransport } from '../../../src/engine/live-transport';
import type { Activity } from '../../../src/types/compendium';
import type { RawCharacterState } from '../../../src/types/character';
import type { RollMode, WeaponMastery } from '../../../src/types/core';
import { TableState } from './table-state';

export interface SeatOptions {
  /** Shown in the DM's player list (default: the character's name). */
  name?: string;
  character: RawCharacterState;
  transport: LiveTransport;
  /** Stable id so a restart gets the same seat back. */
  playerId?: string;
  rng?: Rng;
  /** Pause between a move and the next message, so the host has the new position (default 300 ms; tests use 0). */
  stepDelayMs?: number;
  /** Human-readable log lines. */
  out?: (line: string) => void;
}

export interface DecisionNote {
  proposalId: string;
  approved: boolean;
  note?: string;
}

/** What the host told this seat when it dropped something (or accepted a claim). */
export interface SeatNotice {
  code: SeatNoticeCode;
  message: string;
}

/** Events: `change` (table state updated), `mode` (AiMode), `decision` (DecisionNote), `notice` (SeatNotice), `chat`, `roll_request`, `connected`, `lost` (reason),
 * and for tracing: `sent` / `received` (every LiveTableMessage), `snapshot` ({ yourClaim }), `closed`. */
export class TableSeat extends EventEmitter {
  readonly state: TableState;
  readonly rng: Rng;
  readonly stepDelayMs: number;
  readonly session: LiveTableSession;
  readonly label: string;
  /** How the DM lets this seat act. A new AI seat starts on approve until the host says otherwise. */
  mode: AiMode = 'approve';
  connected = false;
  closed = false;
  /** True once the host said `claim_ok` (or the snapshot named this token); false after a refusal or a new claim. */
  claimConfirmed = false;
  private announcedClaim: string | null = null;
  private out: (line: string) => void;

  constructor(opts: SeatOptions) {
    super();
    this.state = new TableState(opts.character);
    this.rng = opts.rng ?? Math.random;
    this.stepDelayMs = opts.stepDelayMs ?? 300;
    this.label = opts.name ?? opts.character.name;
    this.out = opts.out ?? (() => {});
    this.session = new LiveTableSession(
      (msg) => this.onMessage(msg),
      (peers) => this.onPeers(peers.length),
      {
        transport: opts.transport,
        client: 'cli',
        playerId: opts.playerId ?? `cli-${opts.character.id}`,
        onEvent: (ev) => {
          if (ev.type === 'host_lost' || ev.type === 'kicked') this.lose(ev.type === 'kicked' ? 'the DM removed this seat' : 'lost the DM');
        },
      }
    );
  }

  get name(): string {
    return this.state.character.name;
  }

  /** Reads the DM's invite (code or link); returns the reply code to send back. */
  async accept(invite: string): Promise<string> {
    const { replyCode } = await this.session.acceptWebRtcInvite(invite, this.label);
    return replyCode;
  }

  /** The token id this seat told the host it claimed (null before the first claim). */
  get claimedTokenId(): string | null {
    return this.announcedClaim;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.emit('closed');
    this.session.disconnect();
    this.removeAllListeners();
  }

  private lose(reason: string) {
    if (this.closed) return;
    this.out(`${this.label}: ${reason}.`);
    this.emit('lost', reason);
  }

  private onPeers(count: number) {
    if (count > 0 && !this.connected) {
      this.connected = true;
      this.out(`${this.label}: connected to the DM.`);
      // the DM gets the sheet first, then the seat claims its token as soon as the table has one
      this.send({ type: 'character_share', senderId: this.session.senderId, senderName: this.name, character: this.state.character });
      this.emit('connected');
      this.claimIfNeeded(null);
    }
  }

  private onMessage(msg: LiveTableMessage) {
    this.emit('received', msg);
    switch (msg.type) {
      case 'seat_notice':
        if (msg.code === 'claim_ok') this.claimConfirmed = true;
        else if (msg.code === 'claim_refused') this.claimConfirmed = false;
        this.out(`${this.label}: the DM says (${msg.code}): ${msg.message}`);
        this.emit('notice', { code: msg.code, message: msg.message } satisfies SeatNotice);
        return;
      case 'snapshot':
        if (msg.yourClaim && this.state.findToken()?.id === msg.yourClaim) this.claimConfirmed = true;
        this.state.setEncounter(msg.encounter, msg.yourClaim);
        this.claimIfNeeded(msg.yourClaim);
        this.emit('snapshot', { yourClaim: msg.yourClaim ?? null });
        this.emit('change');
        return;
      case 'encounter_state':
        this.state.setEncounter(msg.encounter);
        this.claimIfNeeded(null);
        this.emit('change');
        return;
      case 'player_sync':
        this.state.applyPlayerSync(msg.characterId, msg.hp, msg.conditions);
        this.emit('change');
        return;
      case 'roll':
        this.state.pushLog(`${msg.senderName}: ${msg.text.split('\n')[0] ?? ''}`);
        return;
      case 'chat':
        this.state.pushLog(`${msg.senderName}: ${msg.text}`);
        this.emit('chat', msg);
        return;
      case 'roll_request':
        this.emit('roll_request', msg);
        return;
      case 'ai_control':
        this.mode = msg.mode;
        this.out(`${this.label}: the DM set this seat to ${msg.mode}.`);
        this.emit('mode', msg.mode);
        return;
      case 'ai_decision':
        this.emit('decision', { proposalId: msg.proposalId, approved: msg.approved, ...(msg.note ? { note: msg.note } : {}) } satisfies DecisionNote);
        return;
      default:
        return;
    }
  }

  /** The host only accepts moves and attacks through the token a seat claimed, so tell it about a token found by id or name. */
  private claimIfNeeded(restored: string | null) {
    const token = this.state.findToken();
    if (!token || !this.connected) return;
    if (this.announcedClaim === token.id || restored === token.id) {
      this.announcedClaim = token.id;
      return;
    }
    this.announcedClaim = token.id;
    this.claimConfirmed = false;
    this.send({ type: 'claim_token', senderId: this.session.senderId, senderName: this.name, combatantId: token.id });
    this.out(`${this.label}: claimed token ${token.id}.`);
  }

  private send(msg: LiveTableMessage) {
    if (this.closed) return;
    this.session.broadcast(msg);
    this.emit('sent', msg);
  }

  // ---- what a player may say ----

  chat(text: string) {
    this.send({ type: 'chat', senderId: this.session.senderId, senderName: this.name, text: text.slice(0, 500), timestamp: Date.now() });
  }

  roll(text: string, tone: 'roll' | 'crit' | 'info' | 'warn', card?: RollCard) {
    this.send({ type: 'roll', senderId: this.session.senderId, senderName: this.name, text, tone, timestamp: Date.now(), ...(card ? { card } : {}) });
  }

  /** A private line to the DM (never relayed to the other players). */
  whisperDm(text: string) {
    this.send({ type: 'whisper', senderId: this.session.senderId, senderName: this.name, to: 'dm', text: text.slice(0, 500), timestamp: Date.now() });
  }

  /** Tells the DM this turn is over. The host only takes it from the seat whose token is the active one. */
  turnDone(combatantId: string) {
    this.send({ type: 'turn_done', senderId: this.session.senderId, senderName: this.name, combatantId });
  }

  moveToken(x: number, y: number) {
    const me = this.state.me();
    if (!me) return false;
    this.send({ type: 'token_move', senderId: this.session.senderId, senderName: this.name, combatantId: me.id, x, y });
    return true;
  }

  combatAction(action: LiveCombatActionKind, opts?: { targetId?: string; trigger?: string; description?: string; didHit?: boolean }) {
    const me = this.state.me();
    if (!me) return false;
    this.send({
      type: 'combat_action',
      senderId: this.session.senderId,
      senderName: this.name,
      combatantId: me.id,
      action,
      ...(opts?.targetId ? { targetId: opts.targetId } : {}),
      ...(opts?.trigger ? { trigger: opts.trigger } : {}),
      ...(opts?.description ? { description: opts.description } : {}),
      ...(opts?.didHit !== undefined ? { didHit: opts.didHit } : {}),
    });
    return true;
  }

  mount(mountId: string, mountControl?: 'controlled' | 'independent') {
    const me = this.state.me();
    if (!me) return false;
    this.send({
      type: 'token_mount',
      senderId: this.session.senderId,
      senderName: this.name,
      combatantId: me.id,
      mountId,
      ...(mountControl ? { mountControl } : {}),
    });
    return true;
  }

  dismount() {
    const me = this.state.me();
    if (!me) return false;
    this.send({
      type: 'token_mount',
      senderId: this.session.senderId,
      senderName: this.name,
      combatantId: me.id,
    });
    return true;
  }

  setLight(brightFeet: number, dimFeet: number) {
    const me = this.state.me();
    if (!me) return false;
    this.send({ type: 'token_light', senderId: this.session.senderId, senderName: this.name, combatantId: me.id, brightFeet, dimFeet });
    return true;
  }

  setRage(on: boolean) {
    const me = this.state.me();
    if (!me) return false;
    this.send({ type: 'token_rage', senderId: this.session.senderId, senderName: this.name, combatantId: me.id, on });
    return true;
  }

  setBreath(holding: boolean, rounds?: number) {
    const me = this.state.me();
    if (!me) return false;
    this.send({
      type: 'token_breath',
      senderId: this.session.senderId,
      senderName: this.name,
      combatantId: me.id,
      holding,
      ...(holding && rounds !== undefined ? { rounds: Math.max(1, Math.min(600, Math.round(rounds))) } : {}),
    });
    return true;
  }

  targetAttack(p: {
    targetIds: string[];
    activity: Activity;
    customBonus?: number;
    weaponMastery?: WeaponMastery;
    attackerAbilityMod?: number;
    rollModeOverride?: RollMode;
    extraAttackBonusExpr?: string;
  }) {
    const me = this.state.me();
    this.send({
      type: 'target_attack',
      senderId: this.session.senderId,
      senderName: this.name,
      attackerName: me?.name ?? this.name,
      targetIds: p.targetIds,
      activity: p.activity,
      ...(p.customBonus !== undefined ? { customBonus: p.customBonus } : {}),
      ...(p.weaponMastery ? { weaponMastery: p.weaponMastery } : {}),
      ...(p.attackerAbilityMod !== undefined ? { attackerAbilityMod: p.attackerAbilityMod } : {}),
      ...(p.rollModeOverride ? { rollModeOverride: p.rollModeOverride } : {}),
      ...(p.extraAttackBonusExpr ? { extraAttackBonusExpr: p.extraAttackBonusExpr } : {}),
    });
  }

  targetSave(p: { targetIds: string[]; activity: Activity; explicitDc?: number }) {
    const me = this.state.me();
    this.send({
      type: 'target_save',
      senderId: this.session.senderId,
      senderName: this.name,
      attackerName: me?.name ?? this.name,
      targetIds: p.targetIds,
      activity: p.activity,
      ...(p.explicitDc !== undefined ? { explicitDc: p.explicitDc } : {}),
    });
  }

  targetAuto(p: { targetIds: string[]; activity: Activity }) {
    const me = this.state.me();
    this.send({ type: 'target_auto', senderId: this.session.senderId, senderName: this.name, attackerName: me?.name ?? this.name, targetIds: p.targetIds, activity: p.activity });
  }

  targetHeal(targetIds: string[], amount: number, sourceName: string) {
    this.send({ type: 'target_heal', senderId: this.session.senderId, senderName: this.name, targetIds, amount, sourceName });
  }

  propose(proposalId: string, summary: string, action: AiProposalAction) {
    this.send({ type: 'ai_proposal', senderId: this.session.senderId, senderName: this.name, proposalId, summary, action });
  }

  /** Waits for the DM's answer to one proposal. Resolves early if the DM pauses the seat or switches it to auto. */
  waitForDecision(proposalId: string, timeoutMs: number): Promise<{ kind: 'decided'; approved: boolean; note?: string } | { kind: 'timeout' } | { kind: 'paused' } | { kind: 'auto' } | { kind: 'closed' }> {
    return new Promise((resolve) => {
      const done = (r: Parameters<typeof resolve>[0]) => {
        clearTimeout(timer);
        this.off('decision', onDecision);
        this.off('mode', onMode);
        this.off('lost', onLost);
        resolve(r);
      };
      const onDecision = (d: DecisionNote) => {
        if (d.proposalId === proposalId) done({ kind: 'decided', approved: d.approved, ...(d.note ? { note: d.note } : {}) });
      };
      const onMode = (mode: AiMode) => {
        if (mode === 'paused') done({ kind: 'paused' });
        else if (mode === 'auto') done({ kind: 'auto' });
      };
      const onLost = () => done({ kind: 'closed' });
      const timer = setTimeout(() => done({ kind: 'timeout' }), timeoutMs);
      this.on('decision', onDecision);
      this.on('mode', onMode);
      this.on('lost', onLost);
    });
  }
}
