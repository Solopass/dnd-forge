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
  type CheckedDecision,
  type ChatMessage,
  type DecisionError,
  type TurnView,
} from './ai-prompt';
import { LLM_TIMEOUT_MS, type LlmClient } from './llm';
import type { SeatNotice, TableSeat } from './seat';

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
  out?: (line: string) => void;
}

type Msg = Extract<LiveTableMessage, { type: 'chat' }>;
type RollReq = Extract<LiveTableMessage, { type: 'roll_request' }>;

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
    seat.on('change', () => void this.maybeTakeTurn());
    seat.on('mode', () => void this.maybeTakeTurn());
    seat.on('roll_request', (req: RollReq) => this.onRollRequest(req));
    seat.on('chat', (msg: Msg) => void this.onChat(msg));
    seat.on('notice', (n: SeatNotice) => {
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
    const first = await this.playOnce(view, key);
    if (first === 'gone') return;
    if (first) {
      // the host refused the move or the action: tell the model why, one more try
      this.out(`${this.seat.label}: the DM refused it (${first.code}): ${first.message}`);
      this.refusals = [];
      const fresh = buildTurnView(this.seat.state) ?? view;
      const second = await this.playOnce(fresh, key, `The host refused it: ${first.message}`);
      if (second === 'gone') return;
    }
    this.doneTurnKey = key;
    this.seat.turnDone(view.me.id);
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
          decision = dodgeDecision(makeError('timeout', 'no answer from the DM in time'));
          break;
        }
        // rejected: one more try with the DM's note, then Dodge
        this.out(`${this.seat.label}: rejected${answer.kind === 'decided' && answer.note ? ` (${answer.note})` : ''}.`);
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

    const ask = async (messages: ChatMessage[], maxTokens: number, seedAdd: number): Promise<{ text: string } | DecisionError> => {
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
        if (r.truncated) return makeError('cut_off', 'the reply was cut off (length)', 'Answer with shorter JSON.');
        return { text: r.text };
      } catch (e) {
        const msg = (e as Error).message;
        return makeError(/time|abort/i.test(msg) ? 'timeout' : 'model_error', msg);
      }
    };

    for (const a of attempts) {
      const messages = buildPrompt(view, { short: a.short, ...(rejection !== undefined ? { rejection } : {}) });
      const r = await ask(messages, a.maxTokens, a.seedAdd);
      if ('code' in r) {
        lastError = r;
        continue;
      }
      const parsed = parseDecision(r.text);
      if (!parsed.ok) {
        lastError = makeError('bad_json', parsed.error, 'Reply with the JSON shape from the prompt only.');
        continue;
      }
      const checked = checkDecision(view, parsed.decision);
      if (checked.ok) return { decision: this.accept(checked.decision), emergency: false };
      rejected = { error: checked.error, fallback: checked.fallback, text: r.text, messages };
      break;
    }

    if (rejected) {
      // the same chat continues with the reason and the valid options; one retry
      this.out(`${this.seat.label}: ${errorLine(rejected.error)}; asking again.`);
      const messages: ChatMessage[] = [...rejected.messages, { role: 'assistant', content: rejected.text }, { role: 'user', content: rejectionFeedback(rejected.error) }];
      const r = await ask(messages, think ? 3000 : 1500, 2);
      const parsed = 'code' in r ? null : parseDecision(r.text);
      if (parsed?.ok) {
        const checked = checkDecision(view, parsed.decision);
        if (checked.ok) return { decision: this.accept(checked.decision), emergency: false };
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
      if (say && !this.isPaused()) this.seat.chat(say);
    } catch (e) {
      this.out(`${this.seat.label}: chat reply failed (${(e as Error).message}).`);
    } finally {
      this.replying = false;
    }
  }
}
