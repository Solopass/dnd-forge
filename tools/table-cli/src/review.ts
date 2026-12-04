/**
 * `table review`: turns a run folder (one JSONL trace per seat, plus an optional Auto-DM report) into a short `report.md`.
 * `buildReport` is pure (records in, Markdown out) so it can be tested from a fixture; `reviewRun` does the file work.
 * Parsing is tolerant: every record and field is narrowed from `unknown`, and anything odd is skipped.
 */
import fs from 'node:fs';
import path from 'node:path';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : d);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const clip = (s: string, n: number): string => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > n ? `${one.slice(0, n - 3)}...` : one;
};

export interface SeatTrace {
  seat: string;
  records: unknown[];
}

export interface ReviewInput {
  runId: string;
  seats: SeatTrace[];
  /** The Auto-DM report, any JSON value (only a few optional fields are read). */
  dm?: unknown;
}

interface Rejection {
  source: string;
  code: string;
  message: string;
}

interface TurnInfo {
  seat: string;
  round: string;
  key: string;
  rec: Obj;
  rejections: Rejection[];
  callMs: number[];
  retries: number;
  firstTry: boolean;
  fallbackCode: string | null;
  summary: string;
  score: number;
}

function readRejections(rec: Obj): Rejection[] {
  return arr(rec['rejections']).flatMap((r) => (isObj(r) ? [{ source: str(r['source'], '?'), code: str(r['code'], '?'), message: str(r['message']) }] : []));
}

function readTurn(seat: string, rec: Obj): TurnInfo {
  const rejections = readRejections(rec);
  const calls = arr(rec['calls']).filter(isObj);
  const callMs = calls.flatMap((c) => num(c['ms']) ?? []);
  const final = isObj(rec['final']) ? rec['final'] : null;
  const fallbackCode = final && final['fellBackBecause'] !== undefined ? str(final['fallbackCode'], 'unknown') : null;
  const retries = num(rec['retries']) ?? Math.max(0, calls.length - 1);
  const timeouts = rejections.filter((r) => r.code === 'timeout').length;
  const errored = rec['error'] !== undefined || rec['outcome'] === 'error';
  const slowest = callMs.length ? Math.max(...callMs) : 0;
  const score = (fallbackCode ? 100 : 0) + (errored ? 100 : 0) + rejections.length * 10 + retries * 5 + timeouts * 20 + slowest / 1000;
  return {
    seat,
    round: str(rec['round'], '?'),
    key: str(rec['turnKey'], '-'),
    rec,
    rejections,
    callMs,
    retries,
    firstTry: rec['firstTry'] === true,
    fallbackCode,
    summary: final ? str(final['summary']) : '',
    score,
  };
}

const ms = (n: number): string => `${(n / 1000).toFixed(1)} s`;

function seatSection(seat: string, turns: TurnInfo[], other: { anomalies: number; errors: number }, received: string[]): string[] {
  const all = turns.flatMap((t) => t.callMs);
  const fb = new Map<string, number>();
  for (const t of turns) if (t.fallbackCode) fb.set(t.fallbackCode, (fb.get(t.fallbackCode) ?? 0) + 1);
  const rej = turns.flatMap((t) => t.rejections);
  const fallbacks = fb.size ? [...fb].map(([c, n]) => `${c} x${n}`).join(', ') : 'none';
  return [
    `### ${seat}`,
    `- turns: ${turns.length}, valid first try: ${turns.filter((t) => t.firstTry).length}, retries: ${turns.reduce((a, t) => a + t.retries, 0)}`,
    `- fallbacks to Dodge by code: ${fallbacks}`,
    `- timeouts: ${rej.filter((r) => r.code === 'timeout').length}, cut-offs: ${rej.filter((r) => r.code === 'cut_off').length}`,
    `- model time: ${all.length ? `avg ${ms(all.reduce((a, b) => a + b, 0) / all.length)}, slowest ${ms(Math.max(...all))} (${all.length} calls)` : 'no model calls'}`,
    `- anomalies: ${other.anomalies}, errors: ${other.errors}`,
    '',
    '#### Table messages received',
    ...(received.length ? received : ['- none']),
    '',
  ];
}

function worstTurn(t: TurnInfo, n: number): string[] {
  const calls = arr(t.rec['calls']).filter(isObj);
  const lines = [`#### ${n}. ${t.seat}, round ${t.round}, ${t.key} (score ${Math.round(t.score)})`];
  const lastCall = calls[calls.length - 1];
  const messages = lastCall ? arr(lastCall['messages']).filter(isObj) : [];
  const userMsg = [...messages].reverse().find((m) => m['role'] === 'user');
  const chars = messages.reduce((a, m) => a + str(m['content']).length, 0);
  lines.push(`- prompt (${calls.length} call${calls.length === 1 ? '' : 's'}, last ${chars} chars): ${userMsg ? `"${clip(str(userMsg['content']), 240)}"` : 'not recorded'}`);
  for (const c of calls) {
    const err = isObj(c['error']) ? ` [${str(c['error']['code'])}]` : '';
    lines.push(`- reply (${str(c['kind'], '?')}, ${ms(num(c['ms']) ?? 0)}${c['truncated'] === true ? ', cut off' : ''})${err}: ${c['reply'] === null ? 'none' : `"${clip(str(c['reply']), 300)}"`}`);
  }
  lines.push(`- why it failed: ${t.rejections.length ? t.rejections.map((r) => `${r.source}/${r.code}: ${clip(r.message, 160)}`).join(' | ') : 'no rejection recorded'}${t.rec['error'] !== undefined ? ` | error: ${clip(str(t.rec['error']), 160)}` : ''}`);
  lines.push(`- final: ${t.summary || 'none'}${t.fallbackCode ? ` (fallback: ${t.fallbackCode})` : ''}`);
  lines.push('');
  return lines;
}

function dmSection(dm: unknown): string[] {
  const lines = ['## Auto-DM report', ''];
  if (!isObj(dm)) return [...lines, '_The file is not a JSON object; nothing to show._', ''];
  const scalar = (k: string) => (dm[k] !== undefined && (typeof dm[k] === 'string' || typeof dm[k] === 'number') ? `- ${k}: ${str(dm[k])}` : null);
  const shown = ['scenario', 'seed', 'rounds', 'timeouts', 'replaySessionId'].flatMap((k) => scalar(k) ?? []);
  lines.push(...shown);
  const listOf = (k: string): string[] | null => {
    const v = dm[k];
    if (!Array.isArray(v)) return null;
    return v.map((x) => (typeof x === 'string' ? x : isObj(x) ? clip(JSON.stringify(x), 200) : String(x)));
  };
  for (const k of ['invariantFailures', 'errors']) {
    const l = listOf(k);
    if (l === null) continue;
    lines.push(`- ${k}: ${l.length}`);
    for (const x of l.slice(0, 20)) lines.push(`  - ${clip(x, 200)}`);
    if (l.length > 20) lines.push(`  - ... ${l.length - 20} more`);
  }
  const turns = dm['aiTurns'];
  if (Array.isArray(turns)) lines.push(`- aiTurns: ${turns.length}`);
  else if (num(turns) !== null) lines.push(`- aiTurns: ${num(turns)}`);
  if (shown.length === 0 && !['invariantFailures', 'errors', 'aiTurns'].some((k) => dm[k] !== undefined)) lines.push('_None of the known fields are present._');
  lines.push('');
  return lines;
}

export function buildReport(input: ReviewInput): string {
  const out: string[] = [`# Run review: ${input.runId}`, ''];
  const sections: string[] = [];
  const problems: string[] = [];
  const allTurns: TurnInfo[] = [];

  for (const s of input.seats) {
    const turns: TurnInfo[] = [];
    let anomalies = 0;
    let errors = 0;
    const received: string[] = [];
    for (const r of s.records) {
      if (!isObj(r)) continue;
      const type = str(r['type']);
      if (type === 'turn') {
        const t = readTurn(s.seat, r);
        turns.push(t);
        for (const rj of t.rejections) problems.push(`- [${s.seat}] round ${t.round}, ${t.key}: ${rj.source} ${rj.code}: ${clip(rj.message, 200)}`);
        if (r['error'] !== undefined) {
          errors++;
          problems.push(`- [${s.seat}] round ${t.round}, ${t.key}: error: ${clip(str(r['error']), 200)}`);
        }
      } else if (type === 'anomaly') {
        anomalies++;
        problems.push(`- [${s.seat}] round ${str(r['round'], '?')}, ${str(r['turnKey'], '-')}: ANOMALY ${str(r['code'], '?')}${r['soft'] === true ? ' (soft)' : ''}: ${clip(str(r['detail']), 200)}`);
      } else if (type === 'card') {
        received.push(`- round ${str(r['round'], '?')}: card dealt by ${str(r['from'], '?')}: ${clip(str(r['card'], '?'), 80)} (${clip(str(r['deck'], '?'), 60)})${r['text'] !== undefined ? ` - ${clip(str(r['text']), 100)}` : ''}`);
      } else if (type === 'whisper_received') {
        received.push(`- round ${str(r['round'], '?')}: whisper from ${str(r['from'], '?')}: ${clip(str(r['text']), 200)}`);
      } else if (type === 'error') {
        errors++;
        problems.push(`- [${s.seat}] round ?, ${str(r['turnKey'], '-')}: error in ${str(r['where'], '?')}: ${clip(str(r['message']), 200)}`);
      }
    }
    allTurns.push(...turns);
    sections.push(...seatSection(s.seat, turns, { anomalies, errors }, received));
  }

  out.push('## Seats', '', ...(sections.length ? sections : ['_No seat traces found._', '']));
  out.push(`## Errors and anomalies (${problems.length})`, '', ...(problems.length ? problems : ['None.']), '');
  const worst = allTurns.filter((t) => t.score >= 5).sort((a, b) => b.score - a.score).slice(0, 5);
  out.push('## Worst turns', '');
  if (worst.length === 0) out.push('No turn needed a retry, a fallback or an error.', '');
  worst.forEach((t, i) => out.push(...worstTurn(t, i + 1)));
  if (input.dm !== undefined) out.push(...dmSection(input.dm));
  return `${out.join('\n').trimEnd()}\n`;
}

/** Reads `<runDir>/*.jsonl` (lines that are not JSON are skipped), merges the DM report if given, writes `<runDir>/report.md`. */
export function reviewRun(runDir: string, dmFile?: string): { reportPath: string; report: string } {
  if (!fs.existsSync(runDir) || !fs.statSync(runDir).isDirectory()) throw new Error(`${runDir} is not a run folder.`);
  const seats: SeatTrace[] = fs
    .readdirSync(runDir)
    .filter((f) => f.endsWith('.jsonl'))
    .sort()
    .map((f) => ({
      seat: f.replace(/\.jsonl$/, ''),
      records: fs
        .readFileSync(path.join(runDir, f), 'utf8')
        .split(/\r?\n/)
        .filter((l) => l.trim())
        .flatMap((l): unknown[] => {
          try {
            return [JSON.parse(l)];
          } catch {
            return [];
          }
        }),
    }));
  if (seats.length === 0) throw new Error(`${runDir} has no .jsonl traces.`);
  let dm: unknown;
  if (dmFile) {
    try {
      dm = JSON.parse(fs.readFileSync(dmFile, 'utf8'));
    } catch (e) {
      throw new Error(`Cannot read the DM report ${dmFile}: ${(e as Error).message}`);
    }
  }
  const report = buildReport({ runId: path.basename(path.resolve(runDir)), seats, ...(dm !== undefined ? { dm } : {}) });
  const reportPath = path.join(runDir, 'report.md');
  fs.writeFileSync(reportPath, report);
  return { reportPath, report };
}
