import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AnomalyMonitor } from '../src/anomaly';
import { createFakeLlm, heuristicDecision } from '../src/fake-llm';
import { buildReport, reviewRun } from '../src/review';
import { Tracer, createFileSink, createMemorySink, defaultRunId, runDirFor, scrub } from '../src/trace';
import { BRENNA_ID, brennaSheet, pipSheet, playerEncounter } from './fixtures';
import { makeTable, seatAi, until, type SeatedAi, type Table } from './harness';

const closers: Array<() => void> = [];
afterEach(() => {
  for (const c of closers.splice(0)) c();
});

async function setup(llm = createFakeLlm()) {
  const t = makeTable(playerEncounter(1));
  closers.push(() => t.host.session.disconnect());
  const sink = createMemorySink();
  const trace = new Tracer(sink, 'Brenna');
  const brenna = await seatAi(t, brennaSheet(), { model: 'fake', llm, trace });
  closers.push(() => brenna.seat.close());
  t.host.session.setAiMode(brenna.seatId, 'auto');
  await until(() => brenna.seat.mode === 'auto' && t.host.session.getSeat(brenna.seatId)?.claimedTokenId === BRENNA_ID, 'auto');
  return { t, sink, trace, brenna, llm };
}
function turnTo(t: Table, id: string) {
  const enc = playerEncounter();
  t.setEncounter({ ...enc, activeTurnIndex: enc.combatants.findIndex((c) => c.id === id) });
  t.push();
}
const turnsOf = (sink: ReturnType<typeof createMemorySink>) => sink.records.filter((r) => r['type'] === 'turn');
const anomalies = (sink: ReturnType<typeof createMemorySink>) => sink.records.filter((r) => r['type'] === 'anomaly');

describe('run traces', () => {
  test('a fake-LLM turn writes session_start, connection and one full turn record', async () => {
    const { t, sink } = await setup();
    turnTo(t, BRENNA_ID);
    await until(() => turnsOf(sink).length === 1, 'the turn record');
    expect(sink.records[0]?.['type']).toBe('session_start');
    expect(sink.records[0]).toMatchObject({ model: 'fake', thinking: false, seat: 'Brenna' });
    expect(sink.records.some((r) => r['type'] === 'connection' && r['event'] === 'connected')).toBe(true);
    const turn = turnsOf(sink)[0] as Record<string, unknown>;
    expect(turn).toMatchObject({ round: 1, outcome: 'done', firstTry: true, retries: 0, model: 'fake' });
    expect(String(turn['turnKey'])).toContain(BRENNA_ID);
    const calls = turn['calls'] as Array<Record<string, unknown>>;
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ kind: 'first', model: 'fake', thinking: false, truncated: false });
    expect(typeof calls[0]?.['seed']).toBe('number');
    expect((calls[0]?.['messages'] as unknown[]).length).toBe(2);
    expect(String(calls[0]?.['reply'])).toContain('act-srd14-wpn-longsword');
    expect((turn['final'] as { summary: string }).summary).toContain('Longsword on Goblin 1');
    const sent = (turn['sent'] as Array<{ type: string }>).map((m) => m.type);
    expect(sent).toEqual(expect.arrayContaining(['token_move', 'target_attack', 'turn_done']));
    expect((turn['view'] as { others: Array<{ id: string }> }).others.map((o) => o.id)).toContain('goblin-1');
    expect(JSON.stringify(sink.records)).not.toMatch(/DF[OA][0-9]:/);
  });

  test('a rejection and the retry with feedback are recorded', async () => {
    const far = { action: { type: 'activity', activityId: 'act-srd14-wpn-longsword', targetId: 'goblin-1' } };
    const llm = createFakeLlm((req, call) => (call === 1 ? (far as never) : heuristicDecision(req)));
    const { t, sink } = await setup(llm);
    turnTo(t, BRENNA_ID);
    await until(() => turnsOf(sink).length === 1, 'the turn record');
    const turn = turnsOf(sink)[0] as Record<string, unknown>;
    expect(turn).toMatchObject({ firstTry: false, retries: 1 });
    const rej = turn['rejections'] as Array<Record<string, unknown>>;
    expect(rej).toHaveLength(1);
    expect(rej[0]).toMatchObject({ source: 'rules', code: 'out_of_range' });
    expect(String(rej[0]?.['message'])).toContain('30 ft');
    expect((turn['calls'] as Array<{ kind: string }>).map((c) => c.kind)).toEqual(['first', 'feedback']);
  });

  test('a fallback keeps its error code in the final play', async () => {
    const far = { action: { type: 'activity', activityId: 'act-srd14-wpn-longsword', targetId: 'goblin-1' } };
    const { t, sink } = await setup(createFakeLlm(() => far as never));
    turnTo(t, BRENNA_ID);
    await until(() => turnsOf(sink).length === 1, 'the turn record');
    const turn = turnsOf(sink)[0] as { final: { fallbackCode: string }; rejections: unknown[] };
    expect(turn.final.fallbackCode).toBe('out_of_range');
    expect(turn.rejections).toHaveLength(2);
  });

  test('roll requests and chat replies get their own records', async () => {
    const { t, sink } = await setup(createFakeLlm((req) => (req.schemaName === 'say' ? ({ action: { type: 'none' }, say: 'Hm.' } as never) : heuristicDecision(req))));
    t.host.session.broadcast({ type: 'roll_request', senderId: t.host.session.senderId, senderName: 'DM', id: 'rr1', label: 'Athletics', kind: 'check', abilityOrSkill: 'athletics', dc: 10 });
    await until(() => sink.records.some((r) => r['type'] === 'roll_request'), 'roll_request record');
    expect(sink.records.find((r) => r['type'] === 'roll_request')).toMatchObject({ label: 'Athletics', dc: 10 });
    t.host.session.broadcast({ type: 'chat', senderId: t.host.session.senderId, senderName: 'DM', text: 'Brenna, what now?', timestamp: Date.now() });
    await until(() => sink.records.some((r) => r['type'] === 'chat_reply'), 'chat_reply record');
    expect(sink.records.find((r) => r['type'] === 'chat_reply')).toMatchObject({ say: 'Hm.', sent: true });
  });

  test('scrub drops credentials and handshake codes; the file sink writes JSONL in a temp dir', () => {
    const dirty = { turnCredential: 'abc', nested: { password: 'x', ok: 1 }, invite: 'DFO2:AAAA', note: 'fine' };
    expect(scrub(dirty)).toEqual({ turnCredential: '[redacted]', nested: { password: '[redacted]', ok: 1 }, invite: '[redacted code]', note: 'fine' });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'table-trace-'));
    try {
      const tr = new Tracer(createFileSink(path.join(dir, 'run1'), 'Brenna Ashford'), 'Brenna Ashford', () => 5000);
      tr.emit('x', { n: 1, invite: 'DFA2:zzz' });
      tr.emit('y');
      const lines = fs.readFileSync(path.join(dir, 'run1', 'Brenna_Ashford.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
      expect(lines).toHaveLength(2);
      expect(lines[0]).toMatchObject({ type: 'x', t: 5000, seat: 'Brenna Ashford', n: 1, invite: '[redacted code]' });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('run names: default is a timestamp, odd names are refused', () => {
    expect(defaultRunId(new Date(2026, 11, 3, 14, 5, 7))).toBe('20261203-140507');
    expect(runDirFor('/r', 'my-run_1')).toContain('my-run_1');
    expect(() => runDirFor('/r', '../x')).toThrow(/--run/);
  });
});

describe('private messages in the seat trace', () => {
  test('a dealt card and a whisper are recorded for the seat that got them, and for no other', async () => {
    const { t, sink, brenna } = await setup();
    const other = createMemorySink();
    const pip = await seatAi(t, pipSheet(), { model: 'fake', llm: createFakeLlm(), trace: new Tracer(other, 'Pip') });
    closers.push(() => pip.seat.close());
    const dm = t.host.session.senderId;
    t.host.session.sendTo(brenna.seatId, { type: 'card_dealt', senderId: dm, senderName: 'DM', to: brenna.seatId, deckName: 'Playing cards', card: { name: 'Ace of Clubs', text: 'Lucky.' }, timestamp: 1 });
    t.host.session.sendTo(pip.seatId, { type: 'whisper', senderId: dm, senderName: 'DM', to: pip.seatId, text: 'You notice one rat limping.', timestamp: 2 });
    const kinds = (s: ReturnType<typeof createMemorySink>) => s.records.filter((r) => r['type'] === 'card' || r['type'] === 'whisper_received');
    await until(() => kinds(sink).length === 1 && kinds(other).length === 1, 'both private messages');
    expect(kinds(sink)[0]).toMatchObject({ type: 'card', seat: 'Brenna', round: 1, from: 'DM', deck: 'Playing cards', card: 'Ace of Clubs', text: 'Lucky.' });
    expect(kinds(other)[0]).toMatchObject({ type: 'whisper_received', seat: 'Pip', round: 1, from: 'DM', text: 'You notice one rat limping.' });
    await new Promise((r) => setTimeout(r, 40));
    expect(kinds(sink)).toHaveLength(1);
    expect(kinds(other)).toHaveLength(1);
    const report = buildReport({ runId: 'r', seats: [{ seat: 'Brenna', records: sink.records }, { seat: 'Pip', records: other.records }] });
    expect(report).toContain('card dealt by DM: Ace of Clubs (Playing cards) - Lucky.');
    expect(report).toContain('whisper from DM: You notice one rat limping.');
  });
});

describe('anomaly checks', () => {
  async function watched(opts: ConstructorParameters<typeof AnomalyMonitor>[2] = {}) {
    const t = makeTable(playerEncounter(1));
    closers.push(() => t.host.session.disconnect());
    const sink = createMemorySink();
    const trace = new Tracer(sink, 'Brenna');
    const brenna: SeatedAi = await seatAi(t, brennaSheet(), { model: 'fake', llm: createFakeLlm() });
    closers.push(() => brenna.seat.close());
    const monitor = new AnomalyMonitor(brenna.seat, trace, opts);
    closers.push(() => monitor.dispose());
    await until(() => t.host.session.getSeat(brenna.seatId)?.claimedTokenId === BRENNA_ID, 'claim');
    return { t, sink, brenna, monitor };
  }

  test('the claimed token missing from the state is reported once', async () => {
    const { t, sink } = await watched();
    const enc = playerEncounter(1);
    t.setEncounter({ ...enc, combatants: enc.combatants.filter((c) => c.id !== BRENNA_ID) });
    t.push();
    await until(() => anomalies(sink).length >= 1, 'token_missing');
    t.push();
    await new Promise((r) => setTimeout(r, 40));
    expect(anomalies(sink)).toHaveLength(1);
    expect(anomalies(sink)[0]).toMatchObject({ type: 'anomaly', code: 'token_missing', round: 1 });
    expect(String(anomalies(sink)[0]?.['detail'])).toContain(BRENNA_ID);
  });

  test('a host notice is an anomaly (claim_ok is not)', async () => {
    const { t, sink, brenna } = await watched();
    t.host.session.sendTo(brenna.seatId, { type: 'seat_notice', senderId: t.host.session.senderId, to: brenna.seatId, code: 'move_refused', message: 'that move was not accepted' });
    await until(() => anomalies(sink).length === 1, 'host_notice');
    expect(anomalies(sink)[0]).toMatchObject({ code: 'host_notice', detail: 'move_refused: that move was not accepted' });
    t.host.session.sendTo(brenna.seatId, { type: 'seat_notice', senderId: t.host.session.senderId, to: brenna.seatId, code: 'claim_ok', message: 'ok' });
    await new Promise((r) => setTimeout(r, 40));
    expect(anomalies(sink)).toHaveLength(1);
  });

  test('a snapshot claim that differs from the seat\'s own claim is reported', async () => {
    const { sink, brenna } = await watched();
    brenna.seat.emit('snapshot', { yourClaim: 'goblin-1' });
    expect(anomalies(sink)[0]).toMatchObject({ code: 'claim_mismatch' });
  });

  test('a sent move that never shows up is reported after the wait; dispose clears the timer', async () => {
    const { sink, brenna, monitor } = await watched({ moveWaitMs: 30 });
    brenna.seat.moveToken(11, 9);
    expect(monitor.waitingForMove).toBe(true);
    await until(() => anomalies(sink).some((a) => a['code'] === 'move_not_reflected'), 'move_not_reflected');
    expect(monitor.waitingForMove).toBe(false);
    brenna.seat.moveToken(12, 9);
    expect(monitor.waitingForMove).toBe(true);
    monitor.dispose();
    expect(monitor.waitingForMove).toBe(false);
  });

  test('no turn for 3 rounds is reported', async () => {
    const { t, sink } = await watched();
    const enc = playerEncounter(1);
    t.push(); // the monitor sees round 1 first
    await new Promise((r) => setTimeout(r, 20));
    t.setEncounter({ ...enc, round: 5 });
    t.push();
    await until(() => anomalies(sink).some((a) => a['code'] === 'turn_missed'), 'turn_missed');
  });
});

describe('review', () => {
  const fixture = path.resolve(import.meta.dir, 'fixtures/run-sample');

  test('report.md is built from the committed fixture run, with the DM report merged', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'table-review-'));
    try {
      const run = path.join(dir, 'run-sample');
      fs.cpSync(fixture, run, { recursive: true });
      const { reportPath, report } = reviewRun(run, path.join(run, 'dm.json'));
      expect(fs.readFileSync(reportPath, 'utf8')).toBe(report);
      expect(report).toContain('# Run review: run-sample');
      expect(report).toContain('### Brenna');
      expect(report).toContain('- turns: 2, valid first try: 1, retries: 1');
      expect(report).toContain('- fallbacks to Dodge by code: out_of_range x1');
      expect(report).toContain('- model time: avg 3.5 s, slowest 6.2 s (3 calls)');
      expect(report).toContain('### Pip');
      expect(report).toContain('#### Table messages received');
      expect(report).toContain('- round 1: card dealt by DM: Ace of Clubs (Playing cards)');
      expect(report).toContain('- round 2: whisper from DM: You notice one rat limping.');
      // Brenna received nothing
      expect(report.slice(report.indexOf('### Brenna'), report.indexOf('### Pip'))).toContain('- none');
      expect(report).toContain('- timeouts: 1, cut-offs: 1');
      expect(report).toContain('[Brenna] round 2, enc:2:brenna: ANOMALY host_notice: move_refused: the move was not accepted');
      expect(report).toContain('[Pip] round 3, -: ANOMALY token_missing');
      expect(report).toContain('[Pip] round ?, -: error in chat_reply: model server answered 500');
      expect(report).toContain('[Brenna] round 2, enc:2:brenna: rules out_of_range: Goblin 2 is 30 ft away');
      const worst = report.slice(report.indexOf('## Worst turns'), report.indexOf('## Auto-DM report'));
      expect(worst.indexOf('Pip, round 1')).toBeGreaterThan(-1);
      expect(worst.indexOf('Pip, round 1')).toBeLessThan(worst.indexOf('Brenna, round 2'));
      expect(worst).not.toContain('Brenna, round 1');
      expect(worst).toContain('why it failed');
      expect(report).toContain('- scenario: goblin-ambush');
      expect(report).toContain('- invariantFailures: 1');
      expect(report).toContain('- aiTurns: 3');
      expect(report).toContain('- replaySessionId: sess-abc');
      expect(report).not.toContain('ignored');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a DM report of the wrong shape is tolerated; an empty run folder is an error', () => {
    expect(buildReport({ runId: 'r', seats: [], dm: 5 })).toContain('not a JSON object');
    expect(buildReport({ runId: 'r', seats: [], dm: { odd: true } })).toContain('None of the known fields');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'table-review-'));
    try {
      expect(() => reviewRun(dir)).toThrow(/no .jsonl/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('token_missing grace period', () => {
  const withoutBrenna = () => {
    const enc = playerEncounter(1);
    return { ...enc, combatants: enc.combatants.filter((c) => c.id !== BRENNA_ID) };
  };
  async function seated(opts: ConstructorParameters<typeof AnomalyMonitor>[2]) {
    const t = makeTable(withoutBrenna());
    closers.push(() => t.host.session.disconnect());
    const sink = createMemorySink();
    const brenna: SeatedAi = await seatAi(t, brennaSheet(), { model: 'fake', llm: createFakeLlm() });
    closers.push(() => brenna.seat.close());
    const monitor = new AnomalyMonitor(brenna.seat, new Tracer(sink, 'Brenna'), opts);
    closers.push(() => monitor.dispose());
    t.push(); // a state with combatants (monsters and Pip) but no token for Brenna yet
    return { t, sink, brenna, monitor };
  }

  test('a token that shows up within the grace period is no anomaly', async () => {
    const { t, sink, monitor } = await seated({ tokenGraceMs: 80 });
    await until(() => monitor.waitingForToken, 'the grace timer');
    expect(anomalies(sink)).toHaveLength(0);
    t.setEncounter(playerEncounter(1)); // the DM adds the party
    t.push();
    await until(() => !monitor.waitingForToken, 'timer cleared');
    await new Promise((r) => setTimeout(r, 120));
    expect(anomalies(sink)).toHaveLength(0);
  });

  test('a token that stays missing is reported once, after the grace period', async () => {
    const { t, sink } = await seated({ tokenGraceMs: 40 });
    await new Promise((r) => setTimeout(r, 15));
    expect(anomalies(sink)).toHaveLength(0);
    await until(() => anomalies(sink).length === 1, 'token_missing after the grace');
    t.push();
    await new Promise((r) => setTimeout(r, 80));
    expect(anomalies(sink)).toHaveLength(1);
    expect(anomalies(sink)[0]).toMatchObject({ code: 'token_missing' });
  });

  test('dispose clears the grace timer, so nothing is reported later', async () => {
    const { sink, monitor } = await seated({ tokenGraceMs: 40 });
    await until(() => monitor.waitingForToken, 'the grace timer');
    monitor.dispose();
    expect(monitor.waitingForToken).toBe(false);
    await new Promise((r) => setTimeout(r, 90));
    expect(anomalies(sink)).toHaveLength(0);
  });

  test('a seat that is lost clears the timer too', async () => {
    const { brenna, sink, monitor } = await seated({ tokenGraceMs: 40 });
    await until(() => monitor.waitingForToken, 'the grace timer');
    brenna.seat.emit('lost', 'test');
    expect(monitor.waitingForToken).toBe(false);
    await new Promise((r) => setTimeout(r, 90));
    expect(anomalies(sink)).toHaveLength(0);
  });
});
