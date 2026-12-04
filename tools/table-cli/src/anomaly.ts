/**
 * Player-side anomaly checks. A seat only knows what the host tells it, so these look for things that should not happen:
 * the turn never coming, the claimed token vanishing, a move that never shows up, a hit with no visible effect,
 * a notice from the host, a claim the host does not agree with. Each finding is one `anomaly` line in the seat's trace.
 * Timers are cleared on `dispose()`, when the seat closes and when it is lost.
 */
import type { LiveTableMessage } from '../../../src/engine/live-sync';
import type { SeatNotice, TableSeat } from './seat';
import { healthWord } from './table-state';
import type { Tracer } from './trace';

export interface AnomalyOptions {
  /** Rounds without a turn before it is reported (default 3). */
  missedRounds?: number;
  /** How long a sent move may take to show in the state (default 5000 ms). */
  moveWaitMs?: number;
  /** How long a seat may be without its token in a state that has combatants before it is reported (default 10000 ms): the DM may still be adding the party. */
  tokenGraceMs?: number;
  /** Rounds after a hit in which the target's health word must change (default 2). */
  hitRounds?: number;
}

export const ANOMALY_CODES = ['turn_missed', 'token_missing', 'move_not_reflected', 'hit_no_effect', 'host_notice', 'claim_mismatch'] as const;
export type AnomalyCode = (typeof ANOMALY_CODES)[number];

export class AnomalyMonitor {
  private opts: Required<AnomalyOptions>;
  private reported = new Set<string>();
  private encId: string | null = null;
  private lastTurnRound: number | null = null;
  private lastTurnKey: string | null = null;
  private moveTimer: ReturnType<typeof setTimeout> | null = null;
  private tokenTimer: ReturnType<typeof setTimeout> | null = null;
  private lastAttackTarget: string | null = null;
  private pendingHit: { targetId: string; word: string; round: number } | null = null;
  private wasConfirmed = false;
  private disposed = false;
  private off: Array<() => void> = [];

  constructor(
    private seat: TableSeat,
    private trace: Tracer,
    opts: AnomalyOptions = {}
  ) {
    this.opts = { missedRounds: 3, moveWaitMs: 5000, hitRounds: 2, tokenGraceMs: 10_000, ...opts };
    const on = <A extends unknown[]>(ev: string, fn: (...a: A) => void) => {
      const h = (...a: unknown[]) => fn(...(a as A));
      seat.on(ev, h);
      this.off.push(() => seat.off(ev, h));
    };
    on('change', () => this.onChange());
    on('notice', (n: SeatNotice) => this.onNotice(n));
    on('sent', (m: LiveTableMessage) => this.onSent(m));
    on('received', (m: LiveTableMessage) => this.onReceived(m));
    on('snapshot', (s: { yourClaim: string | null }) => this.onSnapshot(s.yourClaim));
    on('closed', () => this.dispose());
    on('lost', () => this.dispose());
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.moveTimer) clearTimeout(this.moveTimer);
    this.moveTimer = null;
    this.clearTokenTimer();
    for (const f of this.off.splice(0)) f();
  }

  /** True while a move timer is pending (tests check that dispose clears it). */
  get waitingForMove(): boolean {
    return this.moveTimer !== null;
  }

  private round(): number | null {
    return this.seat.state.encounter?.round ?? null;
  }

  /** `once` = the same finding is reported only once until `reset(key)` (so a stuck state is not one line per update). */
  private flag(code: AnomalyCode, detail: string, extra: Record<string, unknown> = {}, onceKey?: string): void {
    if (this.disposed) return;
    if (onceKey !== undefined) {
      if (this.reported.has(onceKey)) return;
      this.reported.add(onceKey);
    }
    this.trace.emit('anomaly', { code, detail, round: this.round(), turnKey: this.seat.state.myTurnKey() ?? this.lastTurnKey, ...extra });
  }

  private reset(key: string): void {
    this.reported.delete(key);
  }

  private onChange(): void {
    const { state } = this.seat;
    const enc = state.encounter;
    if (!enc) return;
    if (this.encId !== enc.id) {
      this.encId = enc.id;
      this.lastTurnRound = enc.round;
      this.reported.clear();
    }

    // the claimed token is gone from the state (or no token at all)
    const me = state.me();
    if (state.claim && !enc.combatants.some((c) => c.id === state.claim)) {
      this.flag('token_missing', `claimed token ${state.claim} is not in the encounter`, {}, 'token_missing');
    } else if (!me && this.seat.connected && enc.combatants.length > 0) {
      // the DM may still be adding the party: only a token that stays missing for the grace period is a finding
      this.waitForToken();
    } else {
      this.clearTokenTimer();
      this.reset('token_missing');
    }

    // its turn never comes
    const key = state.myTurnKey();
    if (key) {
      this.lastTurnRound = enc.round;
      this.lastTurnKey = key;
      this.reset('turn_missed');
    } else if (me && this.lastTurnRound !== null && enc.round - this.lastTurnRound >= this.opts.missedRounds) {
      this.flag('turn_missed', `no turn for ${enc.round - this.lastTurnRound} rounds (last turn in round ${this.lastTurnRound})`, {}, 'turn_missed');
    }

    // a sent move shows up
    if (this.moveTimer && this.moveReached()) this.clearMove();

    // a hit shows an effect
    const hit = this.pendingHit;
    if (hit) {
      const target = enc.combatants.find((c) => c.id === hit.targetId);
      if (!target) this.pendingHit = null;
      else if (healthWord(target) !== hit.word) this.pendingHit = null;
      else if (healthWord(target) !== 'down' && enc.round >= hit.round + this.opts.hitRounds) {
        this.flag('hit_no_effect', `a hit on ${target.name} left it "${hit.word}" for ${this.opts.hitRounds} rounds`, { soft: true, targetId: hit.targetId });
        this.pendingHit = null;
      }
    }
  }

  private waitForToken(): void {
    if (this.tokenTimer || this.reported.has('token_missing')) return;
    this.tokenTimer = setTimeout(() => {
      this.tokenTimer = null;
      if (this.disposed || this.seat.state.me()) return;
      this.flag('token_missing', `no token for this character in the encounter (${Math.round(this.opts.tokenGraceMs / 1000)} s after the first state with combatants)`, {}, 'token_missing');
    }, this.opts.tokenGraceMs);
    this.tokenTimer.unref?.();
  }

  private clearTokenTimer(): void {
    if (this.tokenTimer) clearTimeout(this.tokenTimer);
    this.tokenTimer = null;
  }

  /** True while the "no token yet" grace timer runs (tests check that dispose clears it). */
  get waitingForToken(): boolean {
    return this.tokenTimer !== null;
  }

  private pendingMove: { x: number; y: number } | null = null;

  private moveReached(): boolean {
    const me = this.seat.state.me();
    const m = this.pendingMove;
    return !m || (me !== undefined && me.x === m.x && me.y === m.y);
  }

  private clearMove(): void {
    if (this.moveTimer) clearTimeout(this.moveTimer);
    this.moveTimer = null;
    this.pendingMove = null;
  }

  private onSent(m: LiveTableMessage): void {
    if (m.type === 'token_move') {
      this.clearMove();
      this.pendingMove = { x: m.x, y: m.y };
      if (this.moveReached()) {
        this.pendingMove = null;
        return;
      }
      const sent = { x: m.x, y: m.y };
      this.moveTimer = setTimeout(() => {
        this.moveTimer = null;
        const me = this.seat.state.me();
        if (this.pendingMove && !this.moveReached()) {
          this.flag('move_not_reflected', `sent a move to (${sent.x},${sent.y}); the token is at (${me?.x ?? '?'},${me?.y ?? '?'}) ${this.opts.moveWaitMs} ms later`, { sent, now: me ? { x: me.x, y: me.y } : null });
        }
        this.pendingMove = null;
      }, this.opts.moveWaitMs);
      this.moveTimer.unref?.();
    } else if (m.type === 'target_attack') {
      this.lastAttackTarget = m.targetIds[0] ?? null;
    }
  }

  /** A hit roll card from the host (after this seat's attack): remember the target's health word. */
  private onReceived(m: LiveTableMessage): void {
    if (m.type !== 'roll' || m.card?.attack?.hit !== true || !this.lastAttackTarget) return;
    const enc = this.seat.state.encounter;
    const target = enc?.combatants.find((c) => c.id === this.lastAttackTarget);
    if (!enc || !target) return;
    this.pendingHit = { targetId: target.id, word: healthWord(target), round: enc.round };
  }

  private onNotice(n: SeatNotice): void {
    if (n.code === 'claim_ok') return;
    this.flag('host_notice', `${n.code}: ${n.message}`, { noticeCode: n.code });
  }

  private onSnapshot(yourClaim: string | null): void {
    const mine = this.seat.claimedTokenId;
    if (yourClaim && mine && yourClaim !== mine) {
      this.flag('claim_mismatch', `the host says this seat holds ${yourClaim}, but it claimed ${mine}`, {}, `claim_mismatch:${yourClaim}:${mine}`);
    } else if (!yourClaim && mine && this.wasConfirmed) {
      this.flag('claim_mismatch', `the host's snapshot has no claim for this seat, but it claimed ${mine}`, {}, `claim_mismatch:none:${mine}`);
    }
    if (this.seat.claimConfirmed) this.wasConfirmed = true;
  }
}
