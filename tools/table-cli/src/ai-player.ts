/**
 * The AI brain of one seat. It watches the table through its `TableSeat`, and
 * - takes a turn when the active token is its own (mode rules: auto acts, approve asks the DM, paused does nothing),
 * - rolls a DM roll request at once (no model needed),
 * - answers a chat line that names it, at most once every 30 s.
 * The model only ever suggests; `checkDecision` (speed, walls, visibility, range, the sheet) has the last word.
 */
import type { LiveTableMessage } from '../../../src/engine/live-sync';
import { executeDecision, rollCheck, rollDeathSave } from './actions';
import {
  SAY_SCHEMA,
  TURN_SCHEMA,
  buildPrompt,
  buildTurnView,
  checkDecision,
  dodgeDecision,
  errorLine,
  makeError,
  parseDecision,
  rejectionFeedback,
  parseSay,
  summarizeDecision,
  toProposalAction,
  visibleOthers,
  type CheckedDecision,
  type ChatMessage,
  type DecisionError,
  type TurnView,
} from './ai-prompt';
import { LLM_TIMEOUT_MS, type LlmClient } from './llm';
import type { SeatNotice, TableSeat } from './seat';
import { healthWord } from './table-state';
import { NULL_TRACER, type Tracer } from './trace';

export interface AiPlayerOptions {
  model: string;
  llm: LlmClient;
  /** Mixed with the round number into the model seed, so the same table state gives the same answer. */
  seedBase?: number;
  /** How long to wait for the DM in approve mode before taking Dodge (default 2 minutes). */
  decisionTimeoutMs?: number;
  llmTimeoutMs?: number;
  /** Let the model think out loud first (slower, 15 s a turn on sol-fast, and the token budget grows). Default false. */
  thinking?: boolean;
  /** Least time between two chat replies (default 30 s). */
  chatCooldownMs?: number;
  /** How long to wait after acting for the host to refuse it (a `seat_notice`) before ending the turn (default 300 ms; tests use 0). */
  noticeWaitMs?: number;
  /** Where the run trace goes (default: nowhere). */
  trace?: Tracer;
  out?: (line: string) => void;
}

type Msg = Extract<LiveTableMessage, { type: 'chat' }>;
type RollReq = Extract<LiveTableMessage, { type: 'roll_request' }>;

type RejectionSource = 'rules' | 'model' | 'host' | 'dm';

/** One model call as the trace shows it. */
interface ModelCallTrace {
  kind: 'first' | 'short' | 'feedback';
  model: string;
  seed: number;
  maxTokens: number;
  thinking: boolean;
  messages: ChatMessage[];
  reply: string | null;
  truncated: boolean;
  ms: number;
  error?: { code: string; message: string };
}

/** Everything noted while one turn runs; written as one `turn` line when it ends. */
interface TurnTrace {
  round: number;
  key: string;
  startedAt: number;
  view: unknown;
  calls: ModelCallTrace[];
  rejections: Array<{ source: RejectionSource; code: string; message: string }>;
  plays: Array<{ summary: string; move?: { x: number; y: number }; action: unknown; fellBackBecause?: string; fallbackCode?: string }>;
  sent: unknown[];
  notices: unknown[];
  rolls: unknown[];
  error?: string;
}

/** The compact state the model was shown, for the trace. */
function compactView(view: TurnView): unknown {
  return {
    name: view.character.name,
    round: view.enc.round,
    hp: view.me.hp,
    ac: view.me.ac,
    pos: { x: view.me.x, y: view.me.y },
    speedFeet: view.speedFeet,
    conditions: view.me.conditions,
    activities: view.activities.map((a) => a.id),
    others: visibleOthers(view, 12).map((o) => ({ id: o.node.id, name: o.node.name, feet: o.feet, health: healthWord(o.node) })),
    log: view.log.slice(-3),
  };
}

function summarizeSent(m: LiveTableMessage): unknown {
  switch (m.type) {
    case 'token_move':
      return { type: m.type, x: m.x, y: m.y };
    case 'target_attack':
    case 'target_save':
      return { type: m.type, targetIds: m.targetIds, activity: m.activity.name };
    case 'chat':
    case 'whisper':
      return { type: m.type, text: m.text.slice(0, 200) };
    case 'roll':
      return { type: m.type, text: m.text.split('\n')[0]?.slice(0, 200), label: m.card?.label, total: m.card?.total };
    case 'turn_done':
    case 'claim_token':
      return { type: m.type, combatantId: m.combatantId };
    case 'ai_proposal':
      return { type: m.type, proposalId: m.proposalId, summary: m.summary };
    default:
      return { type: m.type };
  }
}

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

export class AiPlayer {
  private acting = false;
  private doneTurnKey: string | null = null;
  private lastChatReplyAt = 0;
  private replying = false;
  /** Refusals from the host (move/action) since the turn began; claim notices are the seat's business. */
  private refusals: SeatNotice[] = [];
  private proposalCounter = 0;
  private cur: TurnTrace | null = null;
  private trace: Tracer;
  private opts: Required<Pick<AiPlayerOptions, 'decisionTimeoutMs' | 'llmTimeoutMs' | 'chatCooldownMs' | 'noticeWaitMs'>> & AiPlayerOptions;
  private seedBase: number;
  private out: (line: string) => void;

  constructor(
    private seat: TableSeat,
    opts: AiPlayerOptions
  ) {
    this.opts = { decisionTimeoutMs: 120_000, llmTimeoutMs: LLM_TIMEOUT_MS, chatCooldownMs: 30_000, noticeWaitMs: 300, ...opts };
    this.seedBase = opts.seedBase ?? hashSeed(`${seat.state.character.id}:${seat.label}`);
    this.out = opts.out ?? (() => {});
    this.trace = opts.trace ?? NULL_TRACER;
    this.trace.emit('session_start', {
      character: seat.state.character.name,
      model: opts.model,
      seedBase: this.seedBase,
      thinking: opts.thinking === true,
      llmTimeoutMs: this.opts.llmTimeoutMs,
      decisionTimeoutMs: this.opts.decisionTimeoutMs,
      noticeWaitMs: this.opts.noticeWaitMs,
      mode: seat.mode,
    });
    seat.on('connected', () => this.trace.emit('connection', { event: 'connected' }));
    seat.on('lost', (reason: string) => this.trace.emit('connection', { event: 'lost', reason }));
    seat.on('mode', (mode: string) => this.trace.emit('connection', { event: 'mode', mode }));
    seat.on('sent', (m: LiveTableMessage) => this.cur?.sent.push(summarizeSent(m)));
    seat.on('received', (m: LiveTableMessage) => this.onReceivedForTrace(m));
    seat.on('change', () => void this.maybeTakeTurn());
    seat.on('mode', () => void this.maybeTakeTurn());
    seat.on('roll_request', (req: RollReq) => this.onRollRequest(req));
    seat.on('chat', (msg: Msg) => void this.onChat(msg));
    seat.on('notice', (n: SeatNotice) => {
      this.trace.emit('notice', { code: n.code, message: n.message, round: this.seat.state.encounter?.round ?? null });
      this.cur?.notices.push({ code: n.code, message: n.message });
      if (n.code === 'move_refused' || n.code === 'action_refused') this.refusals.push(n);
    });
  }

  /** Read fresh each time: the DM can change the mode while a model call is running. */
  private isPaused(): boolean {
    return this.seat.mode === 'paused';
  }

  /** True while a turn is being thought through or carried out. */
  get busy(): boolean {
    return this.acting;
  }

  // ---- turns ----

  async maybeTakeTurn(): Promise<void> {
    if (this.acting || this.seat.closed || this.seat.mode === 'paused') return;
    const key = this.seat.state.myTurnKey();
    if (!key || key === this.doneTurnKey) return;
    const me = this.seat.state.me();
    if (!me) {
      this.doneTurnKey = key;
      return;
    }
    if (me.hp.current <= 0) {
      // down: a death save (no model), then the turn is over
      this.acting = true;
      try {
        const r = rollDeathSave(this.seat);
        this.trace.emit('death_save', { round: this.seat.state.encounter?.round ?? null, turnKey: key, result: r ?? null });
        this.out(`${this.seat.label}: down at 0 HP, ${r ? `death save ${r.d20} (${r.outcome}, ${r.successes} successes, ${r.failures} failures)` : 'no death save needed'}.`);
        this.doneTurnKey = key;
        this.seat.turnDone(me.id);
      } finally {
        this.acting = false;
      }
      return;
    }
    this.acting = true;
    try {
      await this.takeTurn(key);
    } catch (e) {
      this.out(`${this.seat.label}: turn failed (${(e as Error).message}).`);
      this.trace.emit('error', { where: 'turn', turnKey: key, message: (e as Error).message });
      this.doneTurnKey = key;
    } finally {
      this.acting = false;
    }
    // the table may have moved on while this turn was running (a mode change, the next round)
    void this.maybeTakeTurn();
  }

  /** The turn is still ours, and the DM has not paused us. */
  private stillOurs(key: string): boolean {
    return !this.seat.closed && this.seat.mode !== 'paused' && this.seat.state.myTurnKey() === key;
  }

  private async takeTurn(key: string): Promise<void> {
    const view = buildTurnView(this.seat.state);
    if (!view) return;
    this.out(`${this.seat.label}: its turn (round ${view.enc.round}).`);
    this.refusals = [];
    const tt: TurnTrace = { round: view.enc.round, key, startedAt: Date.now(), view: compactView(view), calls: [], rejections: [], plays: [], sent: [], notices: [], rolls: [] };
    this.cur = tt;
    let outcome = 'gone';
    try {
      const first = await this.playOnce(view, key);
      if (first === 'gone') return;
      if (first) {
        // the host refused the move or the action: tell the model why, one more try
        this.out(`${this.seat.label}: the DM refused it (${first.code}): ${first.message}`);
        tt.rejections.push({ source: 'host', code: first.code, message: first.message });
        this.refusals = [];
        const fresh = buildTurnView(this.seat.state) ?? view;
        const second = await this.playOnce(fresh, key, `The host refused it: ${first.message}`);
        if (second === 'gone') return;
      }
      this.doneTurnKey = key;
      this.seat.turnDone(view.me.id);
      outcome = 'done';
    } catch (e) {
      tt.error = (e as Error).message;
      outcome = 'error';
      throw e;
    } finally {
      this.endTurn(tt, outcome);
    }
  }

  private endTurn(tt: TurnTrace, outcome: string): void {
    if (this.cur === tt) this.cur = null;
    const last = tt.plays[tt.plays.length - 1];
    const retries = Math.max(0, tt.calls.length - 1);
    const firstTry = tt.calls.length === 1 && tt.rejections.length === 0 && tt.plays.length === 1 && !last?.fellBackBecause;
    this.trace.emit('turn', {
      round: tt.round,
      turnKey: tt.key,
      outcome,
      ms: Date.now() - tt.startedAt,
      mode: this.seat.mode,
      model: this.opts.model,
      view: tt.view,
      calls: tt.calls,
      rejections: tt.rejections,
      retries,
      firstTry,
      final: last ?? null,
      plays: tt.plays.length,
      sent: tt.sent,
      notices: tt.notices,
      rolls: tt.rolls,
      ...(tt.error ? { error: tt.error } : {}),
    });
  }

  private reject(source: RejectionSource, e: { code: string; message: string }): void {
    this.cur?.rejections.push({ source, code: e.code, message: e.message });
  }

  /** Public roll and chat lines go into the trace as they arrive; rolls also join the running turn. */
  private onReceivedForTrace(m: LiveTableMessage): void {
    const round = this.seat.state.encounter?.round ?? null;
    // private messages the session handed to this seat: a dealt card, a whisper (the review shows that the right seat got them)
    if (m.type === 'card_dealt') {
      this.trace.emit('card', { round, from: m.senderName, deck: m.deckName, card: m.card.name, ...(m.card.text ? { text: m.card.text.slice(0, 200) } : {}) });
      return;
    }
    if (m.type === 'whisper') {
      this.trace.emit('whisper_received', { round, from: m.senderName, text: m.text.slice(0, 300), ...(m.card ? { card: m.card.label } : {}) });
      return;
    }
    if (m.type !== 'roll' && m.type !== 'chat') return;
    const text = m.text.split('\n')[0]?.slice(0, 300) ?? '';
    if (m.type === 'roll') {
      const card = m.card
        ? { label: m.card.label, total: m.card.total, hit: m.card.attack?.hit, vsAc: m.card.attack?.vsAc, damage: m.card.damage?.map((d) => d.total) }
        : undefined;
      this.cur?.rolls.push({ from: m.senderName, text, ...(card ? { card } : {}) });
      this.trace.emit('log', { kind: 'roll', round, from: m.senderName, text, ...(card ? { card } : {}) });
    } else this.trace.emit('log', { kind: 'chat', round, from: m.senderName, text });
  }

  /**
   * One round of decide -> (approve) -> act. Returns a refusal the host sent while it ran, 'gone' when the turn is no longer ours
   * (the caller stops), or null when all went through.
   */
  private async playOnce(view: TurnView, key: string, rejection?: string): Promise<SeatNotice | 'gone' | null> {
    let { decision, emergency } = await this.decide(view, rejection);
    if (!this.stillOurs(key)) return 'gone';

    if (this.seat.mode === 'approve' && !emergency) {
      for (let attempt = 0; ; attempt++) {
        this.proposalCounter += 1;
        const proposalId = `p${this.proposalCounter}-r${view.enc.round}`;
        this.seat.propose(proposalId, summarizeDecision(view, decision), toProposalAction(decision));
        this.out(`${this.seat.label}: proposed "${summarizeDecision(view, decision)}", waiting for the DM.`);
        const answer = await this.seat.waitForDecision(proposalId, this.opts.decisionTimeoutMs);
        if (!this.stillOurs(key)) return 'gone';
        if (answer.kind === 'decided' && answer.approved) break;
        if (answer.kind === 'auto') break;
        if (answer.kind === 'paused' || answer.kind === 'closed') return 'gone';
        if (answer.kind === 'timeout') {
          this.reject('dm', { code: 'timeout', message: 'no answer from the DM in time' });
          decision = dodgeDecision(makeError('timeout', 'no answer from the DM in time'));
          break;
        }
        // rejected: one more try with the DM's note, then Dodge
        this.out(`${this.seat.label}: rejected${answer.kind === 'decided' && answer.note ? ` (${answer.note})` : ''}.`);
        this.reject('dm', { code: 'dm_rejected', message: answer.kind === 'decided' ? (answer.note ?? '') : '' });
        if (attempt >= 1) {
          decision = dodgeDecision(makeError('model_error', 'the DM rejected the plan twice'));
          break;
        }
        const retry = await this.decide(view, answer.kind === 'decided' ? (answer.note ?? '') : '');
        decision = retry.decision;
        if (retry.emergency) break;
        if (!this.stillOurs(key)) return 'gone';
      }
    }
    if (!this.stillOurs(key)) return 'gone';
    this.cur?.plays.push({
      summary: summarizeDecision(view, decision),
      ...(decision.move ? { move: decision.move } : {}),
      action: decision.action,
      ...(decision.fellBackBecause ? { fellBackBecause: decision.fellBackBecause, fallbackCode: decision.fallbackError?.code ?? /^(\w+):/.exec(decision.fellBackBecause)?.[1] ?? 'unknown' } : {}),
    });
    await executeDecision(this.seat, view, decision);
    if (decision.fellBackBecause) this.seat.whisperDm(`${this.seat.label} took Dodge instead (${decision.fellBackBecause}).`);
    // give the host a moment to refuse what was just sent
    if (this.opts.noticeWaitMs > 0) await new Promise<void>((r) => setTimeout(r, this.opts.noticeWaitMs));
    return this.refusals[0] ?? null;
  }

  /**
   * Asks the model for one decision.
   * - A cut-off, slow or unusable reply gets one retry with a shorter prompt.
   * - A reply the rules check rejects goes back into the same chat as "That action was rejected: ... Answer again." (one retry).
   * - After that it falls back to Dodge and keeps the reason (`fellBackBecause`).
   * `emergency` means the model produced nothing usable (the DM is told; no proposal is made).
   */
  async decide(view: TurnView, rejection?: string): Promise<{ decision: CheckedDecision; emergency: boolean }> {
    const seed = (this.seedBase + view.enc.round * 7919) >>> 0;
    const think = this.opts.thinking === true;
    const attempts: Array<{ short: boolean; maxTokens: number; seedAdd: number }> = [
      { short: false, maxTokens: think ? 3000 : 1500, seedAdd: 0 },
      { short: true, maxTokens: think ? 2000 : 800, seedAdd: 1 },
    ];
    let lastError: DecisionError = makeError('model_error', 'no reply');
    let rejected: { error: DecisionError; fallback: CheckedDecision; text: string; messages: ChatMessage[] } | null = null;

    const ask = async (kind: ModelCallTrace['kind'], messages: ChatMessage[], maxTokens: number, seedAdd: number): Promise<{ text: string } | DecisionError> => {
      const started = Date.now();
      const call: ModelCallTrace = { kind, model: this.opts.model, seed: (seed + seedAdd) >>> 0, maxTokens, thinking: think, messages, reply: null, truncated: false, ms: 0 };
      this.cur?.calls.push(call);
      try {
        const r = await this.opts.llm.chat({
          model: this.opts.model,
          messages,
          schema: TURN_SCHEMA,
          schemaName: 'turn',
          seed: (seed + seedAdd) >>> 0,
          maxTokens,
          timeoutMs: this.opts.llmTimeoutMs,
          thinking: think,
          view,
        });
        call.ms = Date.now() - started;
        call.reply = r.text;
        call.truncated = r.truncated;
        if (r.truncated) {
          const err = makeError('cut_off', 'the reply was cut off (length)', 'Answer with shorter JSON.');
          call.error = { code: err.code, message: err.message };
          this.reject('model', err);
          return err;
        }
        return { text: r.text };
      } catch (e) {
        const msg = (e as Error).message;
        call.ms = Date.now() - started;
        const err = makeError(/time|abort/i.test(msg) ? 'timeout' : 'model_error', msg);
        call.error = { code: err.code, message: err.message };
        this.reject('model', err);
        return err;
      }
    };

    for (const a of attempts) {
      const messages = buildPrompt(view, { short: a.short, ...(rejection !== undefined ? { rejection } : {}) });
      const r = await ask(a.short ? 'short' : 'first', messages, a.maxTokens, a.seedAdd);
      if ('code' in r) {
        lastError = r;
        continue;
      }
      const parsed = parseDecision(r.text);
      if (!parsed.ok) {
        lastError = makeError('bad_json', parsed.error, 'Reply with the JSON shape from the prompt only.');
        this.reject('model', lastError);
        continue;
      }
      const checked = checkDecision(view, parsed.decision);
      if (checked.ok) return { decision: this.accept(checked.decision), emergency: false };
      rejected = { error: checked.error, fallback: checked.fallback, text: r.text, messages };
      this.reject('rules', checked.error);
      break;
    }

    if (rejected) {
      // the same chat continues with the reason and the valid options; one retry
      this.out(`${this.seat.label}: ${errorLine(rejected.error)}; asking again.`);
      const messages: ChatMessage[] = [...rejected.messages, { role: 'assistant', content: rejected.text }, { role: 'user', content: rejectionFeedback(rejected.error) }];
      const r = await ask('feedback', messages, think ? 3000 : 1500, 2);
      const parsed = 'code' in r ? null : parseDecision(r.text);
      if (parsed && !parsed.ok) this.reject('model', makeError('bad_json', parsed.error));
      if (parsed?.ok) {
        const checked = checkDecision(view, parsed.decision);
        if (checked.ok) return { decision: this.accept(checked.decision), emergency: false };
        this.reject('rules', checked.error);
        this.out(`${this.seat.label}: ${errorLine(checked.error)}; taking Dodge.`);
        return { decision: checked.fallback, emergency: false };
      }
      // the retry gave nothing usable: Dodge with the reason of the first rejection
      this.out(`${this.seat.label}: ${errorLine(rejected.error)}; taking Dodge.`);
      return { decision: rejected.fallback, emergency: false };
    }
    this.out(`${this.seat.label}: no usable answer from ${this.opts.model} (${errorLine(lastError)}); taking Dodge.`);
    return { decision: dodgeDecision(lastError), emergency: true };
  }

  private accept(decision: CheckedDecision): CheckedDecision {
    for (const n of decision.notes) this.out(`${this.seat.label}: ${n}.`);
    return decision;
  }

  // ---- roll requests ----

  /** Rolls what the DM asked for at once. Not done while paused. */
  onRollRequest(req: RollReq): void {
    if (this.seat.mode === 'paused' || this.seat.closed) return;
    const label = `${req.label}${req.dc ? ` (DC ${req.dc})` : ''}`;
    const total = rollCheck(this.seat, req.kind, req.abilityOrSkill, label);
    this.trace.emit('roll_request', { round: this.seat.state.encounter?.round ?? null, label: req.label, kind: req.kind, ability: req.abilityOrSkill, dc: req.dc ?? null, total });
    this.out(total === null ? `${this.seat.label}: cannot roll "${req.abilityOrSkill}".` : `${this.seat.label}: rolled ${label}: ${total}.`);
  }

  // ---- chat ----

  /** An in-character reply when a chat line names this character (not while paused; at most one per cooldown). */
  async onChat(msg: Msg): Promise<void> {
    if (this.seat.mode === 'paused' || this.replying || this.seat.closed) return;
    const character = this.seat.state.character;
    if (msg.senderName === character.name || msg.senderId === this.seat.session.senderId) return;
    const names = [character.name, character.name.split(/\s+/)[0] ?? character.name].filter((n) => n.length >= 3);
    const named = names.some((n) => new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(msg.text));
    if (!named) return;
    const now = Date.now();
    if (now - this.lastChatReplyAt < this.opts.chatCooldownMs) return;
    this.lastChatReplyAt = now;
    this.replying = true;
    try {
      const persona = character.details?.traits ?? '';
      const messages: ChatMessage[] = [
        { role: 'system', content: `You play ${character.name} at a D&D table.${persona ? ` ${persona}` : ''} Answer in character in one short sentence (under 25 words). Reply with JSON only.` },
        { role: 'user', content: `${this.seat.state.log.slice(-5).join('\n')}\n${msg.senderName} said: ${msg.text}\nReply as ${character.name}: {"say":".."}` },
      ];
      const started = Date.now();
      const reply = await this.opts.llm.chat({
        model: this.opts.model,
        messages,
        schema: SAY_SCHEMA,
        schemaName: 'say',
        seed: (this.seedBase + hashSeed(msg.text)) >>> 0,
        maxTokens: this.opts.thinking === true ? 1500 : 500,
        timeoutMs: this.opts.llmTimeoutMs,
        thinking: this.opts.thinking === true,
      });
      const say = reply.truncated ? null : parseSay(reply.text);
      this.trace.emit('chat_reply', { round: this.seat.state.encounter?.round ?? null, from: msg.senderName, heard: msg.text.slice(0, 200), say, ms: Date.now() - started, truncated: reply.truncated, raw: reply.text.slice(0, 300), sent: Boolean(say && !this.isPaused()) });
      if (say && !this.isPaused()) this.seat.chat(say);
    } catch (e) {
      this.out(`${this.seat.label}: chat reply failed (${(e as Error).message}).`);
      this.trace.emit('error', { where: 'chat_reply', message: (e as Error).message });
    } finally {
      this.replying = false;
    }
  }
}
