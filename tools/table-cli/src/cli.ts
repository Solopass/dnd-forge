#!/usr/bin/env bun
/**
 * Sidereroll table CLI: joins a Live Table as a player seat (an AI player, or a JSON-lines seat for a person or script).
 *   table join "<invite link or DFO2 code>" --character <sheet.json | DFC1 code> [--name N] [--ai MODEL | --manual]
 *   table seats <table.json>
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { AiPlayer } from './ai-player';
import { AnomalyMonitor } from './anomaly';
import { loadCharacter } from './character';
import { createFakeLlm } from './fake-llm';
import { DEFAULT_LLM_URL, createHttpLlm, type LlmClient } from './llm';
import { runManual, type Json } from './manual';
import { playtestUrl, readInvitesFrom, extractInvites, replyLink, runPlaytest, validateScenario } from './playtest';
import { reviewRun } from './review';
import { runScriptOnSeat, waitForSeatToken } from './script';
import { TableSeat } from './seat';
import { createCliTransport } from './transport';
import { Tracer, createFileSink, defaultRunId, runDirFor, safeName } from './trace';
import { checkCommandPermission, parseCommandScript } from '../../../src/engine/command-api';
import type { RawCharacterState } from '../../../src/types/character';

export const DEFAULT_BASE = 'https://solopass.github.io/dnd-forge/';
export const DEFAULT_MODEL = 'sol-fast';
const CONNECT_TIMEOUT_MS = 15 * 60 * 1000;

export interface SeatConfig {
  invite: string;
  character: RawCharacterState;
  name?: string;
  model?: string;
  manual?: boolean;
  /** Optional DSL or JSON command script (MacroBar / Replay-to-Script) to run once connected. */
  script?: string;
}

export interface RunOptions {
  base: string;
  llmUrl: string;
  fakeLlm: boolean;
  noStun: boolean;
  think: boolean;
  /** Run folder name under `runs/` (default: a timestamp). */
  run?: string;
  /** Where `runs/` lives (default: next to `src/`). */
  runsRoot?: string;
  /** Print concise live event lines as the seat connects, acts, and receives table messages. */
  watch?: boolean;
}

export const RUNS_ROOT = path.resolve(import.meta.dir, '../runs');

export { replyLink };

export const USAGE = `Sidereroll table CLI

  bun run table join "<invite link or DFO2 code>" --character <sheet.json | DFC1 code> [options]
  bun run table seats <table.json> [options]
  bun run table review <runDir> [--dm <auto-dm-report.json>]
  bun run table validate-script <file> [--role player|dm]
  bun run table playtest --scenario <id> [--seats 2] [--model sol-fast] [--run NAME] [--base URL] [--fake-llm] [--inject-errors] [--invites-file F] [--dm F] [--seed N]

join options
  --character X   a character JSON file (a Sidereroll sheet) or a DFC1 share code (required)
  --name N        the name shown in the DM's player list (default: the character's name)
  --ai MODEL      play with this model (default ${DEFAULT_MODEL}; for example sol-smart)
  --manual        no AI: JSON lines on stdin/stdout (state, log, move, act, check, say, end)
  --script FILE   no AI: run a MacroBar / Replay-to-Script DSL or JSON command script once connected, then exit

options for both
  --base URL      page the #reply= link points to (default ${DEFAULT_BASE}; local dev: http://127.0.0.1:5198/)
  --llm-url URL   model server, OpenAI style (default ${DEFAULT_LLM_URL})
  --fake-llm      no model: a simple built-in player (for testing the table, no GPU)
  --no-stun       skip the public STUN servers (same-computer or same-network tables)
  --think         let the model think out loud first (default off: sol-fast then needs ~2 s a turn instead of ~15 s)
  --run NAME      trace folder tools/table-cli/runs/NAME (default: a timestamp); every seat writes <seat>.jsonl there
  --watch         print concise live event lines (rolls, chat, turns, notices, actions) while running

playtest: seats for an Auto-DM run. Open <base>#autodm=<id> in the app (the command prints the URL), then give the invites on stdin (one per line or the pasted
  banner text; every DFO1:/DFO2: code is taken, in order: seat N gets invite N) or with --invites-file F. It prints "REPLY N: DFA2:..." per seat, plays until the
  Auto-DM ends the session, then writes <run>/report.md. --inject-errors makes each seat's first model reply a bad action (shows the rejection, retry, valid action).
  --seed N seeds each seat's dice (seat K uses N+K) so a scripted run rolls the same each time. Scenarios: skirmish, spells-and-saves, dark-dungeon, table-tools, last-stand. --seats is 1 or 2 (the two example characters).

review: reads <runDir>/*.jsonl and writes <runDir>/report.md (per-seat numbers, errors and anomalies, the 5 worst turns; --dm merges an Auto-DM JSON report)

validate-script: parses a DSL or JSON command script offline and checks permissions for --role player (default) or dm.

table.json: { "base": "...", "llm": { "url": "..." }, "seats": [ { "name": "...", "join": "<invite>", "character": "path/or/DFC1", "model": "sol-fast", "manual": false, "script": "path/to/turn.dsl" } ] }
The command prints one reply code (and a #reply= link) per seat: paste it into the DM's Live Table dialog.`;

function parseFlags(argv: string[]): { positional: string[]; flags: Map<string, string | true> } {
  const flags = new Map<string, string | true>();
  const positional: string[] = [];
  const boolFlags = new Set(['manual', 'fake-llm', 'no-stun', 'think', 'help', 'inject-errors', 'watch']);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const name = (eq > 0 ? a.slice(2, eq) : a.slice(2)).toLowerCase();
      if (eq > 0) flags.set(name, a.slice(eq + 1));
      else if (boolFlags.has(name)) flags.set(name, true);
      else {
        const next = argv[i + 1];
        if (next === undefined || next.startsWith('--')) throw new Error(`--${name} needs a value`);
        flags.set(name, next);
        i++;
      }
    } else positional.push(a);
  }
  return { positional, flags };
}

const flagStr = (f: Map<string, string | true>, k: string): string | undefined => {
  const v = f.get(k);
  return typeof v === 'string' ? v : undefined;
};

export function seatConfigsFromFile(file: string): { seats: SeatConfig[]; base?: string; llmUrl?: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`Cannot read ${file}: ${(e as Error).message}`);
  }
  const obj = raw as { base?: unknown; llm?: { url?: unknown }; seats?: unknown };
  if (typeof raw !== 'object' || raw === null || !Array.isArray(obj.seats) || obj.seats.length === 0) throw new Error(`${file} needs a non-empty "seats" list.`);
  const dir = path.dirname(path.resolve(file));
  const seats = (obj.seats as Array<Record<string, unknown>>).map((s, i): SeatConfig => {
    const join = typeof s['join'] === 'string' ? s['join'].trim() : '';
    if (!join || /^paste/i.test(join)) throw new Error(`Seat ${i + 1} in ${file}: put the DM's invite code or link in "join".`);
    if (typeof s['character'] !== 'string') throw new Error(`Seat ${i + 1} in ${file}: "character" must be a file path or a DFC1 code.`);
    const manual = s['manual'] === true;
    const model = typeof s['model'] === 'string' ? s['model'] : undefined;
    const scriptPath = typeof s['script'] === 'string' ? s['script'].trim() : undefined;
    if ([manual, Boolean(model), Boolean(scriptPath)].filter(Boolean).length > 1) {
      throw new Error(`Seat ${i + 1} in ${file}: use only one of "manual", "model", or "script".`);
    }
    let script: string | undefined;
    if (scriptPath) {
      const resolved = path.resolve(dir, scriptPath);
      script = fs.readFileSync(resolved, 'utf8');
      const checked = parseCommandScript(script);
      if (!checked.ok) throw new Error(`Seat ${i + 1} in ${file} (${scriptPath}): ${checked.error}`);
    }
    return {
      invite: join,
      character: loadCharacter(s['character'], dir),
      ...(typeof s['name'] === 'string' ? { name: s['name'] } : {}),
      ...(model ? { model } : {}),
      ...(manual ? { manual: true } : {}),
      ...(script !== undefined ? { script } : {}),
    };
  });
  return {
    seats,
    ...(typeof obj.base === 'string' ? { base: obj.base } : {}),
    ...(typeof obj.llm?.url === 'string' ? { llmUrl: obj.llm.url } : {}),
  };
}

/** Joins every configured seat and keeps running until all are lost or the process is stopped. */
export async function runSeats(configs: SeatConfig[], opts: RunOptions): Promise<{ failed: boolean }> {
  let failed = false;
  const manualOnly = configs.length === 1 && configs[0]?.manual === true;
  const stdoutJson = (obj: Json) => process.stdout.write(`${JSON.stringify(obj)}\n`);
  const human = (line: string) => (manualOnly ? process.stderr.write(`${line}\n`) : process.stdout.write(`${line}\n`));
  const runId = opts.run ?? defaultRunId();
  const runDir = runDirFor(opts.runsRoot ?? RUNS_ROOT, runId);
  const usedNames = new Set<string>();
  const monitors: AnomalyMonitor[] = [];
  const transport = await createCliTransport(opts.noStun ? [] : undefined);
  const llm: LlmClient = opts.fakeLlm ? createFakeLlm() : createHttpLlm(opts.llmUrl);
  human(`Run traces: ${runDir}`);
  const seats: TableSeat[] = [];
  const alive = new Set<TableSeat>();
  let finish: () => void = () => {};
  const allGone = new Promise<void>((r) => (finish = r));

  for (const cfg of configs) {
    const label = cfg.name ?? cfg.character.name;
    const seat = new TableSeat({ character: cfg.character, transport, name: label, out: (l) => human(l) });
    seats.push(seat);
    alive.add(seat);
    seat.on('lost', () => {
      alive.delete(seat);
      if (alive.size === 0) finish();
    });
    if (opts.watch) {
      const tag = `[watch ${label}]`;
      const emit = (text: string) => human(`${new Date().toISOString().slice(11, 19)} ${tag} ${text}`);
      seat.on('connected', () => emit('connected'));
      seat.on('mode', (mode: string) => emit(`mode -> ${mode}`));
      seat.on('notice', (n: { code: string; message: string }) => emit(`notice (${n.code}): ${n.message}`));
      seat.on('roll_request', (r: { label: string; abilityOrSkill: string; dc?: number }) => emit(`roll_request: ${r.label} (${r.abilityOrSkill}${r.dc !== undefined ? ` DC ${r.dc}` : ''})`));
      seat.on('chat', (m: { senderName: string; text: string }) => emit(`chat ${m.senderName}: ${m.text}`));
      seat.on('sent', (m: { type: string; action?: string; combatantId?: string; mountId?: string }) => {
        if (m.type === 'heartbeat' || m.type === 'chunk') return;
        const extra = m.type === 'combat_action' && m.action ? ` (${m.action})` : m.type === 'token_mount' ? (m.mountId ? ` (mount ${m.mountId})` : ' (dismount)') : '';
        emit(`sent ${m.type}${extra}`);
      });
    }
    let code: string;
    try {
      code = await seat.accept(cfg.invite);
    } catch (e) {
      throw new Error(`${label}: cannot use that invite (${(e as Error).message})`);
    }
    human(`\n[${label}] reply code (paste it into the DM's Live Table dialog):\n${code}\n[${label}] or open / paste this link:\n${replyLink(opts.base, code)}`);
    if (cfg.manual) {
      const rl = readline.createInterface({ input: process.stdin });
      stdoutJson({ event: 'reply', seat: label, code, link: replyLink(opts.base, code) });
      seat.once('lost', () => rl.close());
      void runManual(seat, rl, stdoutJson)
        .finally(() => rl.close())
        .then(() => seat.emit('lost', 'input ended'));
    } else if (cfg.script) {
      const scriptText = cfg.script;
      const controller = new AbortController();
      const abort = () => controller.abort();
      seat.once('lost', abort);
      seat.once('closed', abort);
      human(`[${label}] waiting for token on the map to run script...`);
      void waitForSeatToken(seat, CONNECT_TIMEOUT_MS).then(async (ready) => {
        if (!ready) {
          seat.off('lost', abort);
          seat.off('closed', abort);
          failed = true;
          human(`[${label}] script aborted: seat disconnected or no token arrived before timeout.`);
          seat.emit('lost', 'script aborted');
          return;
        }
        try {
          const res = await runScriptOnSeat(seat, scriptText, {
            signal: controller.signal,
            onStep: (entry) => human(`[${label}] ${entry.ok ? 'OK' : 'ERR'} ${entry.index + 1}. ${entry.message}`),
          });
          if (!res.ok) failed = true;
          human(res.ok ? `[${label}] script done: ${res.executed} step(s).` : `[${label}] script failed at step ${(res.failedAt ?? 0) + 1}: ${res.error}`);
          seat.emit('lost', res.ok ? 'script complete' : 'script failed');
        } finally {
          seat.off('lost', abort);
          seat.off('closed', abort);
        }
      });
    } else {
      const model = cfg.model ?? DEFAULT_MODEL;
      let fileName = safeName(label);
      for (let n = 2; usedNames.has(fileName); n++) fileName = `${safeName(label)}-${n}`;
      usedNames.add(fileName);
      const trace = new Tracer(createFileSink(runDir, fileName), label);
      trace.emit('run_start', { runId, fakeLlm: opts.fakeLlm, llmUrl: opts.fakeLlm ? null : opts.llmUrl, model, thinking: opts.think, noStun: opts.noStun });
      monitors.push(new AnomalyMonitor(seat, trace));
      new AiPlayer(seat, { model, llm, thinking: opts.think, trace, out: human });
      human(`[${label}] AI player on ${opts.fakeLlm ? 'the built-in fake model' : `${model} at ${opts.llmUrl}`}; the DM sets Auto / Approve / Paused.`);
    }
  }

  const timer = setTimeout(() => {
    if (seats.some((s) => !s.connected)) {
      human('Nobody finished the connection within 15 minutes: stopping. Invites last 10 minutes; make a new one.');
      for (const s of seats) s.close();
      finish();
    }
  }, CONNECT_TIMEOUT_MS);
  const stop = () => {
    for (const m of monitors) m.dispose();
    for (const s of seats) s.close();
    finish();
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  await allGone;
  clearTimeout(timer);
  for (const m of monitors) m.dispose();
  for (const s of seats) s.close();
  return { failed };
}

export async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (!command || command === 'help' || command === '--help') {
    console.log(USAGE);
    return command ? 0 : 1;
  }
  try {
    const { positional, flags } = parseFlags(rest);
    const base: string = flagStr(flags, 'base') ?? DEFAULT_BASE;
    const llmUrl = flagStr(flags, 'llm-url') ?? DEFAULT_LLM_URL;
    const run = flagStr(flags, 'run');
    const common = { fakeLlm: flags.has('fake-llm'), noStun: flags.has('no-stun'), think: flags.has('think'), watch: flags.has('watch'), ...(run ? { run } : {}) };
    if (command === 'join') {
      const invite = positional[0];
      const charSrc = flagStr(flags, 'character');
      if (!invite || !charSrc) throw new Error('join needs an invite and --character (see: bun run table help).');
      const character = loadCharacter(charSrc);
      const ai = flagStr(flags, 'ai');
      const manual = flags.has('manual');
      const scriptFile = flagStr(flags, 'script');
      if ([Boolean(manual), Boolean(ai), Boolean(scriptFile)].filter(Boolean).length > 1) {
        throw new Error('Use only one of --manual, --ai, or --script.');
      }
      let script: string | undefined;
      if (scriptFile) {
        script = fs.readFileSync(scriptFile, 'utf8');
        const checked = parseCommandScript(script);
        if (!checked.ok) throw new Error(`${scriptFile}: ${checked.error}`);
      }
      const res = await runSeats(
        [
          {
            invite,
            character,
            ...(flagStr(flags, 'name') ? { name: flagStr(flags, 'name') as string } : {}),
            ...(ai ? { model: ai } : {}),
            ...(manual ? { manual: true } : {}),
            ...(script !== undefined ? { script } : {}),
          },
        ],
        { base, llmUrl, ...common }
      );
      return res.failed ? 1 : 0;
    }
    if (command === 'seats') {
      const file = positional[0];
      if (!file) throw new Error('seats needs a table.json file (see tools/table-cli/examples/two-goblin-hunters.json).');
      const cfg = seatConfigsFromFile(file);
      const res = await runSeats(cfg.seats, { base: flagStr(flags, 'base') ?? cfg.base ?? DEFAULT_BASE, llmUrl: flagStr(flags, 'llm-url') ?? cfg.llmUrl ?? DEFAULT_LLM_URL, ...common });
      return res.failed ? 1 : 0;
    }
    if (command === 'validate-script') {
      const file = positional[0];
      if (!file) throw new Error('validate-script needs a script file path (DSL or JSON).');
      const roleRaw = (flagStr(flags, 'role') ?? 'player').toLowerCase();
      if (roleRaw !== 'player' && roleRaw !== 'dm') throw new Error('--role must be "player" or "dm".');
      const raw = fs.readFileSync(file, 'utf8');
      const parsed = parseCommandScript(raw);
      if (!parsed.ok) {
        console.error(`Invalid script (${file}): ${parsed.error}`);
        return 1;
      }
      if (roleRaw === 'player') {
        const ctx = { liveRole: 'player' as const, ownedTokenId: 'self' };
        const errors: string[] = [];
        for (let i = 0; i < parsed.commands.length; i++) {
          const perm = checkCommandPermission(parsed.commands[i]!, ctx);
          if (!perm.ok) errors.push(`Step ${i + 1} (${parsed.commands[i]!.type}): ${perm.error}`);
        }
        if (errors.length > 0) {
          console.error(`Permission check failed (${file}, role=player):`);
          for (const err of errors) console.error(`  - ${err}`);
          return 1;
        }
      }
      console.log(`Valid script (${file}, role=${roleRaw}): ${parsed.commands.length} command(s).`);
      return 0;
    }
    if (command === 'review') {
      const dir = positional[0];
      if (!dir) throw new Error('review needs a run folder (for example tools/table-cli/runs/<name>).');
      const { reportPath, report } = reviewRun(path.resolve(dir), flagStr(flags, 'dm'));
      console.log(report);
      console.log(`Wrote ${reportPath}`);
      return 0;
    }
    if (command === 'playtest') {
      const scenario = flagStr(flags, 'scenario');
      if (!scenario) throw new Error('playtest needs --scenario <id> (skirmish, spells-and-saves, dark-dungeon, table-tools, last-stand).');
      validateScenario(scenario);
      const seatsN = Number(flagStr(flags, 'seats') ?? '2');
      const model = flagStr(flags, 'model') ?? DEFAULT_MODEL;
      const seedText = flagStr(flags, 'seed');
      const seed = seedText === undefined ? undefined : Number(seedText);
      if (seed !== undefined && !Number.isInteger(seed)) throw new Error('--seed needs a whole number.');
      const url = playtestUrl(base, scenario);
      console.log(`Open this in the app (the Auto-DM banner shows one invite per seat):
  ${url}`);
      const invitesFile = flagStr(flags, 'invites-file');
      let invites: string[];
      if (invitesFile) {
        invites = extractInvites(fs.readFileSync(invitesFile, 'utf8'));
        if (invites.length < seatsN) throw new Error(`${invitesFile} has ${invites.length} invite code(s), need ${seatsN}.`);
      } else {
        console.log(`Paste the ${seatsN} invite(s) (DFO2:...) or the banner text on stdin, then wait for the REPLY lines.`);
        invites = await readInvitesFrom(process.stdin, seatsN);
      }
      const transport = await createCliTransport(flags.has('no-stun') ? [] : undefined);
      const dmFile = flagStr(flags, 'dm');
      const result = await runPlaytest({
        scenario,
        seats: seatsN,
        model,
        base,
        llmUrl,
        fakeLlm: flags.has('fake-llm'),
        injectErrors: flags.has('inject-errors'),
        think: flags.has('think'),
        ...(seed !== undefined ? { seed } : {}),
        invites,
        transport,
        runsRoot: RUNS_ROOT,
        ...(run ? { run } : {}),
        ...(dmFile ? { dmFile } : {}),
        out: (l) => console.log(l),
      });
      console.log(result.report);
      return 0;
    }
    throw new Error(`Unknown command "${command}". Try: bun run table help`);
  } catch (e) {
    console.error(`table: ${(e as Error).message}`);
    return 1;
  }
}

if (import.meta.main) {
  const code = await main(process.argv.slice(2));
  // node-datachannel keeps native threads alive; exit explicitly
  process.exit(code);
}
