/**
 * The AI brain of one seat. It watches the table through its `TableSeat`, and
 * - takes a turn when the active token is its own (mode rules: auto acts, approve asks the DM, paused does nothing),
 * - rolls a DM roll request at once (no model needed),
 * - answers a chat line that names it, at most once every 30 s.
 * The model only ever suggests; `checkDecision` (speed, walls, visibility, range, the sheet) has the last word.
 */
import type { LiveTableMessage } from '../../../src/engine/live-sync';
import { executeDecision, rollCheck } from './actions';
import {
  SAY_SCHEMA,
  TURN_SCHEMA,
  buildPrompt,
  buildTurnView,
  checkDecision,
  dodgeDecision,
  parseDecision,
  parseSay,
  summarizeDecision,
  toProposalAction,
  type CheckedDecision,
  type ChatMessage,
  type TurnView,
} from './ai-prompt';
import { LLM_TIMEOUT_MS, type LlmClient } from './llm';
import type { TableSeat } from './seat';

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
  private proposalCounter = 0;
  private opts: Required<Pick<AiPlayerOptions, 'decisionTimeoutMs' | 'llmTimeoutMs' | 'chatCooldownMs'>> & AiPlayerOptions;
  private seedBase: number;
  private out: (line: string) => void;

  constructor(
    private seat: TableSeat,
    opts: AiPlayerOptions
  ) {
    this.opts = { decisionTimeoutMs: 120_000, llmTimeoutMs: LLM_TIMEOUT_MS, chatCooldownMs: 30_000, ...opts };
    this.seedBase = opts.seedBase ?? hashSeed(`${seat.state.character.id}:${seat.label}`);
    this.out = opts.out ?? (() => {});
    seat.on('change', () => void this.maybeTakeTurn());
    seat.on('mode', () => void this.maybeTakeTurn());
    seat.on('roll_request', (req: RollReq) => this.onRollRequest(req));
    seat.on('chat', (msg: Msg) => void this.onChat(msg));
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
    if (!me || me.hp.current <= 0) {
      this.doneTurnKey = key;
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
    let { decision, emergency } = await this.decide(view);
    if (!this.stillOurs(key)) return;

    if (this.seat.mode === 'approve' && !emergency) {
      for (let attempt = 0; ; attempt++) {
        this.proposalCounter += 1;
        const proposalId = `p${this.proposalCounter}-r${view.enc.round}`;
        this.seat.propose(proposalId, summarizeDecision(view, decision), toProposalAction(decision));
        this.out(`${this.seat.label}: proposed "${summarizeDecision(view, decision)}", waiting for the DM.`);
        const answer = await this.seat.waitForDecision(proposalId, this.opts.decisionTimeoutMs);
        if (!this.stillOurs(key)) return;
        if (answer.kind === 'decided' && answer.approved) break;
        if (answer.kind === 'auto') break;
        if (answer.kind === 'paused' || answer.kind === 'closed') return;
        if (answer.kind === 'timeout') {
          decision = dodgeDecision('no answer from the DM in time');
          break;
        }
        // rejected: one more try with the DM's note, then Dodge
        this.out(`${this.seat.label}: rejected${answer.kind === 'decided' && answer.note ? ` (${answer.note})` : ''}.`);
        if (attempt >= 1) {
          decision = dodgeDecision('the DM rejected the plan twice');
          break;
        }
        const retry = await this.decide(view, answer.kind === 'decided' ? (answer.note ?? '') : '');
        decision = retry.decision;
        if (retry.emergency) break;
        if (!this.stillOurs(key)) return;
      }
    }
    if (!this.stillOurs(key)) return;
    await executeDecision(this.seat, view, decision);
    this.doneTurnKey = key;
  }

  /** Asks the model; a cut-off, slow or unusable reply gets one retry with a shorter prompt, then Dodge. */
  async decide(view: TurnView, rejection?: string): Promise<{ decision: CheckedDecision; emergency: boolean }> {
    const seed = (this.seedBase + view.enc.round * 7919) >>> 0;
    const think = this.opts.thinking === true;
    const attempts: Array<{ short: boolean; maxTokens: number; seedAdd: number }> = [
      { short: false, maxTokens: think ? 3000 : 1500, seedAdd: 0 },
      { short: true, maxTokens: think ? 2000 : 800, seedAdd: 1 },
    ];
    let lastError = 'no reply';
    for (const a of attempts) {
      try {
        const reply = await this.opts.llm.chat({
          model: this.opts.model,
          messages: buildPrompt(view, { short: a.short, ...(rejection !== undefined ? { rejection } : {}) }),
          schema: TURN_SCHEMA,
          schemaName: 'turn',
          seed: (seed + a.seedAdd) >>> 0,
          maxTokens: a.maxTokens,
          timeoutMs: this.opts.llmTimeoutMs,
          thinking: think,
          view,
        });
        if (reply.truncated) {
          lastError = 'the reply was cut off (length)';
          continue;
        }
        const parsed = parseDecision(reply.text);
        if (!parsed.ok) {
          lastError = parsed.error;
          continue;
        }
        const checked = checkDecision(view, parsed.decision);
        if (checked.fellBackBecause) this.out(`${this.seat.label}: ${checked.fellBackBecause}; taking Dodge.`);
        for (const n of checked.notes) this.out(`${this.seat.label}: ${n}.`);
        return { decision: checked, emergency: false };
      } catch (e) {
        lastError = (e as Error).message;
      }
    }
    this.out(`${this.seat.label}: no usable answer from ${this.opts.model} (${lastError}); taking Dodge.`);
    return { decision: dodgeDecision(lastError), emergency: true };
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
