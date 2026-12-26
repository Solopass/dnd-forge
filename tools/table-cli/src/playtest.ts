/**
 * `table playtest`: the seats of an Auto-DM run. The Auto-DM (`#autodm=<scenario>` in the app) makes the invites;
 * this joins one AI seat per invite, runs them until the Auto-DM ends the session, then writes `report.md` (the `review` command).
 */
import fs from 'node:fs';
import path from 'node:path';
import { findScenario, AUTO_DM_SCENARIOS } from '../../../src/engine/auto-dm-scenarios';
import type { LiveTransport } from '../../../src/engine/live-transport';
import type { RawCharacterState } from '../../../src/types/character';
import { AiPlayer } from './ai-player';
import { AnomalyMonitor } from './anomaly';
import { visibleOthers, type TurnDecision } from './ai-prompt';
import { loadCharacter } from './character';
import { createFakeLlm } from './fake-llm';
import { createHttpLlm, type LlmClient } from './llm';
import { activityRangeFeet } from './movement';
import { reviewRun } from './review';
import { TableSeat } from './seat';
import { Tracer, createFileSink, defaultRunId, runDirFor, safeName } from './trace';
import type { Rng } from '../../../src/engine/dice';
import { createSeededRng } from '../../../src/engine/encounter-math';

/** The synthetic example characters, one per seat (a fighter, a wizard, then a cleric with concentration). */
export const EXAMPLE_CHARACTER_FILES = ['brenna-fighter.json', 'pip-wizard.json', 'tamsin-cleric.json'] as const;

export function exampleCharacters(count: number): RawCharacterState[] {
  if (!Number.isInteger(count) || count < 1 || count > EXAMPLE_CHARACTER_FILES.length) {
    throw new Error(`--seats must be 1 to ${EXAMPLE_CHARACTER_FILES.length} (one example character per seat).`);
  }
  const dir = path.resolve(import.meta.dir, '../examples/characters');
  return EXAMPLE_CHARACTER_FILES.slice(0, count).map((f) => loadCharacter(path.join(dir, f)));
}

/** Every `DFO1:` / `DFO2:` invite code in some text (a pasted banner, a file, one per line), in order, each once. */
export function extractInvites(text: string): string[] {
  const found = text.match(/DFO[12]:[A-Za-z0-9_\-+/=.]+/g) ?? [];
  return [...new Set(found)];
}

/** Waits until `count` invites have been read from the stream (or it ends). A driver can paste them all at once. */
export function readInvitesFrom(stream: NodeJS.ReadableStream, count: number): Promise<string[]> {
  return new Promise((resolve, reject) => {
    let text = '';
    const done = (): void => {
      stream.removeListener('data', onData);
      stream.removeListener('end', onEnd);
      stream.removeListener('error', reject);
      const codes = extractInvites(text);
      if (codes.length < count) reject(new Error(`Expected ${count} invite code(s) (DFO2:...) on stdin, found ${codes.length}.`));
      else resolve(codes.slice(0, count));
    };
    const onData = (chunk: Buffer | string): void => {
      text += chunk.toString();
      // a code could still be arriving: only stop early once the last one is followed by whitespace
      if (extractInvites(text).length >= count && /\s$/.test(text)) done();
    };
    const onEnd = (): void => done();
    stream.on('data', onData);
    stream.on('end', onEnd);
    stream.on('error', reject);
  });
}

/**
 * Wraps a model client so its first turn answer is a deliberately bad action (`--inject-errors`): an attack on a foe that is out of reach
 * (no move, so `out_of_range`), or on an id that does not exist (`unknown_target`) when every foe is in reach. The program's check refuses it,
 * the model gets the reason, and the second answer comes from the real client: the trace shows rejection, retry, then a valid action.
 */
export function injectFirstError(inner: LlmClient): LlmClient {
  let injected = false;
  return {
    async chat(req) {
      if (injected || req.schemaName !== 'turn' || !req.view) return inner.chat(req);
      injected = true;
      const view = req.view;
      const attack = view.activities.find((a) => a.type === 'attack' || a.type === 'save');
      const reach = attack ? activityRangeFeet(attack) : 0;
      const far = visibleOthers(view, 12).find((o) => o.node.kind !== 'pc' && o.node.kind !== 'summon' && o.node.healthBand !== 'down' && o.feet !== null && o.feet > reach);
      const bad: TurnDecision = {
        action: { type: 'activity', activityId: attack?.id ?? 'act-injected-nowhere', targetId: far ? far.node.id : 'injected-nowhere' },
        say: 'Injected bad action (test).',
      };
      return { text: JSON.stringify(bad), truncated: false };
    },
  };
}

export interface PlaytestOptions {
  scenario: string;
  seats: number;
  model: string;
  base: string;
  llmUrl: string;
  fakeLlm: boolean;
  injectErrors: boolean;
  think: boolean;
  /** Seeds each seat's dice (seat N uses seed + N) so a scripted run rolls the same every time. Default: random. */
  seed?: number;
  /** One invite per seat, in order. */
  invites: string[];
  transport: LiveTransport;
  runsRoot: string;
  run?: string;
  /** An Auto-DM report JSON to merge into report.md, if the file exists when the run ends. */
  dmFile?: string;
  out: (line: string) => void;
  /** Called with each seat's reply code once it exists (the CLI prints it; tests hand it to the host). */
  onReply?: (index: number, code: string, label: string) => void | Promise<void>;
  /** Time to let the last messages and traces settle after the end marker (default 1500 ms). */
  endGraceMs?: number;
  connectTimeoutMs?: number;
  seatTuning?: { stepDelayMs?: number; noticeWaitMs?: number; decisionTimeoutMs?: number; chatCooldownMs?: number; rng?: Rng };
}

export function replyLink(base: string, code: string): string {
  const b = base.endsWith('/') || base.includes('#') ? base : `${base}/`;
  return `${b}#reply=${code}`;
}

export function playtestUrl(base: string, scenario: string): string {
  const b = base.includes('#') ? base.slice(0, base.indexOf('#')) : base;
  return `${b}#autodm=${scenario}`;
}

export function validateScenario(id: string): void {
  if (!findScenario(id)) throw new Error(`Unknown scenario "${id}". Choose one of: ${AUTO_DM_SCENARIOS.map((s) => s.id).join(', ')}.`);
}

export async function runPlaytest(opts: PlaytestOptions): Promise<{ runDir: string; reportPath: string; report: string; ended: 'session_end' | 'lost' | 'timeout' }> {
  validateScenario(opts.scenario);
  const characters = exampleCharacters(opts.seats);
  if (opts.invites.length < opts.seats) throw new Error(`Need ${opts.seats} invite(s), got ${opts.invites.length}.`);
  const runId = opts.run ?? defaultRunId();
  const runDir = runDirFor(opts.runsRoot, runId);
  const baseLlm: LlmClient = opts.fakeLlm ? createFakeLlm() : createHttpLlm(opts.llmUrl);
  opts.out(`Run traces: ${runDir}`);

  const seats: TableSeat[] = [];
  const monitors: AnomalyMonitor[] = [];
  const alive = new Set<TableSeat>();
  let finish: (why: 'session_end' | 'lost' | 'timeout') => void = () => {};
  const finished = new Promise<'session_end' | 'lost' | 'timeout'>((r) => (finish = r));
  const t = opts.seatTuning ?? {};

  for (const [i, character] of characters.entries()) {
    const label = character.name;
    const seat = new TableSeat({
      character,
      transport: opts.transport,
      name: label,
      out: opts.out,
      ...(t.stepDelayMs !== undefined ? { stepDelayMs: t.stepDelayMs } : {}),
      ...(t.rng ? { rng: t.rng } : opts.seed !== undefined ? { rng: createSeededRng(opts.seed + i) } : {}),
    });
    seats.push(seat);
    alive.add(seat);
    seat.on('lost', () => {
      alive.delete(seat);
      if (alive.size === 0) finish('lost');
    });
    seat.on('received', (m: { type: string; action?: string }) => {
      if (m.type === 'session_marker' && m.action === 'end') finish('session_end');
    });
    let code: string;
    try {
      code = await seat.accept(opts.invites[i] as string);
    } catch (e) {
      for (const s of seats) s.close();
      throw new Error(`${label}: cannot use invite ${i} (${(e as Error).message})`);
    }
    const trace = new Tracer(createFileSink(runDir, safeName(label)), label);
    trace.emit('run_start', { runId, scenario: opts.scenario, fakeLlm: opts.fakeLlm, llmUrl: opts.fakeLlm ? null : opts.llmUrl, model: opts.model, thinking: opts.think, injectErrors: opts.injectErrors });
    monitors.push(new AnomalyMonitor(seat, trace));
    new AiPlayer(seat, {
      model: opts.model,
      llm: opts.injectErrors ? injectFirstError(baseLlm) : baseLlm,
      thinking: opts.think,
      trace,
      out: opts.out,
      ...(t.noticeWaitMs !== undefined ? { noticeWaitMs: t.noticeWaitMs } : {}),
      ...(t.decisionTimeoutMs !== undefined ? { decisionTimeoutMs: t.decisionTimeoutMs } : {}),
      ...(t.chatCooldownMs !== undefined ? { chatCooldownMs: t.chatCooldownMs } : {}),
    });
    opts.out(`REPLY ${i}: ${code}`);
    opts.out(`REPLY_LINK ${i}: ${replyLink(opts.base, code)}`);
    await opts.onReply?.(i, code, label);
  }

  const timer = setTimeout(() => {
    if (seats.some((s) => !s.connected)) {
      opts.out('Not every seat connected within the time limit: stopping. Invites last 10 minutes; make new ones.');
      finish('timeout');
    }
  }, opts.connectTimeoutMs ?? 15 * 60 * 1000);
  const stop = (): void => finish('lost');
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  const ended = await finished;
  clearTimeout(timer);
  process.removeListener('SIGINT', stop);
  process.removeListener('SIGTERM', stop);
  if (ended === 'session_end') await new Promise<void>((r) => setTimeout(r, opts.endGraceMs ?? 1500));
  for (const m of monitors) m.dispose();
  for (const s of seats) s.close();
  const dm = opts.dmFile && fs.existsSync(opts.dmFile) ? opts.dmFile : undefined;
  const { reportPath, report } = reviewRun(runDir, dm);
  opts.out(`Session ended (${ended}). Wrote ${reportPath}`);
  return { runDir, reportPath, report, ended };
}
