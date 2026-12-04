/**
 * Run traces: every seat writes one JSON object per line to `runs/<runId>/<seat>.jsonl`, so a run can be reviewed afterwards
 * (`bun run table review <runDir>`). The writer is a small injectable interface: a file sink for real runs, a memory sink for tests.
 * Nothing secret goes in: handshake codes and anything named like a credential are scrubbed before a line is written.
 */
import fs from 'node:fs';
import path from 'node:path';

export type TraceFields = Record<string, unknown>;

/** Where finished lines go. Records are plain JSON-able objects. */
export interface TraceSink {
  write(record: TraceFields): void;
  close(): void;
}

const SECRET_KEY = /credential|password|passwd|secret|api[-_]?key|authorization|turn[-_]?(user|pass|cred)/i;
const HANDSHAKE_CODE = /^DF[OA][0-9]:/;

/** A deep copy with secret-looking keys and handshake codes replaced. */
export function scrub(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return HANDSHAKE_CODE.test(value.trim()) ? '[redacted code]' : value;
  if (value === null || typeof value !== 'object') return value;
  if (depth > 12) return '[too deep]';
  if (Array.isArray(value)) return value.map((v) => scrub(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = SECRET_KEY.test(k) ? '[redacted]' : scrub(v, depth + 1);
  return out;
}

export function createMemorySink(): TraceSink & { records: TraceFields[] } {
  const records: TraceFields[] = [];
  return {
    records,
    write: (r) => void records.push(structuredClone(r)),
    close: () => {},
  };
}

/** Appends to `<dir>/<name>.jsonl` (created on first write); a line is on disk as soon as it is written. */
export function createFileSink(dir: string, name: string): TraceSink {
  const file = path.join(dir, `${safeName(name)}.jsonl`);
  let made = false;
  return {
    write(r) {
      if (!made) {
        fs.mkdirSync(dir, { recursive: true });
        made = true;
      }
      fs.appendFileSync(file, `${JSON.stringify(r)}\n`);
    },
    close: () => {},
  };
}

export const NULL_SINK: TraceSink = { write: () => {}, close: () => {} };

export function safeName(name: string): string {
  const s = name.replace(/[^\w.-]+/g, '_').replace(/^\.+/, '').slice(0, 60);
  return s || 'seat';
}

/** Stamps every record with the time and the seat, scrubs it and hands it to the sink. */
export class Tracer {
  constructor(
    private sink: TraceSink,
    readonly seat: string,
    private now: () => number = Date.now
  ) {}

  emit(type: string, fields: TraceFields = {}): void {
    const t = this.now();
    try {
      this.sink.write(scrub({ type, t, at: new Date(t).toISOString(), seat: this.seat, ...fields }) as TraceFields);
    } catch {
      // a full disk must never stop a game
    }
  }

  close(): void {
    this.sink.close();
  }
}

export const NULL_TRACER = new Tracer(NULL_SINK, '-');

/** `20261203-141507`, the default run folder name. */
export function defaultRunId(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function runDirFor(runsRoot: string, runId: string): string {
  if (!/^[\w][\w.-]*$/.test(runId)) throw new Error(`--run "${runId}": use letters, digits, dot, dash and underscore only.`);
  return path.join(runsRoot, runId);
}
