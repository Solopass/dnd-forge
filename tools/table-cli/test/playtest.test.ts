import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createFakeLlm } from '../src/fake-llm';
import { exampleCharacters, extractInvites, injectFirstError, playtestUrl, readInvitesFrom, runPlaytest, validateScenario } from '../src/playtest';
import { Tracer, createMemorySink } from '../src/trace';
import { BRENNA_ID, brennaSheet, playerEncounter } from './fixtures';
import { makeTable, seatAi, until, type Table } from './harness';

const closers: Array<() => void> = [];
afterEach(() => {
  for (const c of closers.splice(0)) c();
});
function turnTo(t: Table, id: string) {
  const enc = playerEncounter();
  t.setEncounter({ ...enc, activeTurnIndex: enc.combatants.findIndex((c) => c.id === id) });
  t.push();
}

describe('playtest invites', () => {
  test('codes are pulled out of pasted banner text, in order, once each', () => {
    const text = `Auto-DM: waiting for seats
Invite 0 [Copy invite] DFO2:abc_DEF-123 Reply 0 [paste]
Invite 1:
DFO1:xyz+/=9
again DFO2:abc_DEF-123 and a reply DFA2:nope`;
    expect(extractInvites(text)).toEqual(['DFO2:abc_DEF-123', 'DFO1:xyz+/=9']);
    expect(extractInvites('nothing here')).toEqual([]);
  });

  test('stdin: one per line works, and a short input is an error', async () => {
    await expect(readInvitesFrom(Readable.from(['DFO2:one\nDFO2:two\n']), 2)).resolves.toEqual(['DFO2:one', 'DFO2:two']);
    await expect(readInvitesFrom(Readable.from(['DFO2:one']), 2)).rejects.toThrow(/found 1/);
  });

  test('scenario ids are checked, the URL carries the fragment, three example characters exist', () => {
    expect(() => validateScenario('skirmish')).not.toThrow();
    expect(() => validateScenario('concentration-trio')).not.toThrow();
    expect(() => validateScenario('nope')).toThrow(/Unknown scenario "nope".*skirmish/);
    expect(playtestUrl('http://127.0.0.1:5198/', 'dark-dungeon')).toBe('http://127.0.0.1:5198/#autodm=dark-dungeon');
    const chars = exampleCharacters(3);
    expect(chars.map((c) => c.name)).toEqual(['Brenna Ashford', 'Pip Quillfeather', 'Tamsin Brightwater']);
    expect(chars[2]?.items.some((i) => i.name === 'Bless' && i.concentration === true)).toBe(true);
    expect(() => exampleCharacters(4)).toThrow(/--seats/);
  });
});

describe('--inject-errors', () => {
  test('the first reply is refused (out_of_range), the retry carries the reason, then a valid action', async () => {
    const t = makeTable(playerEncounter(1));
    closers.push(() => t.host.session.disconnect());
    const sink = createMemorySink();
    const s = await seatAi(t, brennaSheet(), { model: 'fake', llm: injectFirstError(createFakeLlm()), trace: new Tracer(sink, 'Brenna') });
    closers.push(() => s.seat.close());
    t.host.session.setAiMode(s.seatId, 'auto');
    await until(() => s.seat.mode === 'auto' && t.host.session.getSeat(s.seatId)?.claimedTokenId === BRENNA_ID, 'auto');
    turnTo(t, BRENNA_ID);
    await until(() => sink.records.some((r) => r['type'] === 'turn'), 'the turn record');
    const turn = sink.records.find((r) => r['type'] === 'turn') as Record<string, unknown>;
    const rejections = turn['rejections'] as Array<{ source: string; code: string }>;
    expect(rejections[0]).toMatchObject({ source: 'rules', code: 'out_of_range' });
    const calls = turn['calls'] as Array<{ kind: string; messages: Array<{ content: string }> }>;
    expect(calls.map((c) => c.kind)).toEqual(['first', 'feedback']);
    expect(calls[1]?.messages.at(-1)?.content).toContain('away');
    const final = turn['final'] as { action: { type: string; targetId?: string }; fellBackBecause?: string };
    expect(final.fellBackBecause).toBeUndefined();
    expect(final.action).toMatchObject({ type: 'activity', targetId: 'goblin-1' });
    expect(turn['firstTry']).toBe(false);
    await until(() => t.of('target_attack').length === 1, 'the valid attack reaches the host');
  });
});

describe('table playtest', () => {
  test('seats join from invites, play, and the end marker stops the run and writes report.md', async () => {
    const t = makeTable(playerEncounter(1));
    closers.push(() => t.host.session.disconnect());
    const invite = await t.host.session.createWebRtcInvite('DM');
    const runsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'playtest-'));
    closers.push(() => fs.rmSync(runsRoot, { recursive: true, force: true }));
    const lines: string[] = [];
    const done = runPlaytest({
      scenario: 'skirmish',
      seats: 1,
      model: 'fake',
      base: 'http://127.0.0.1:5198/',
      llmUrl: 'unused',
      fakeLlm: true,
      injectErrors: true,
      think: false,
      invites: [`banner text ${invite.inviteCode} more text`].flatMap(extractInvites),
      transport: t.net.transport(),
      runsRoot,
      run: 'test-run',
      out: (l) => lines.push(l),
      endGraceMs: 50,
      seatTuning: { stepDelayMs: 0, noticeWaitMs: 40, rng: () => 0.5 },
      onReply: async (_i, code) => {
        await t.host.session.completeWebRtcLink(invite.peerId, code);
      },
    });
    await until(() => t.host.peers.some((p) => p.name === 'Brenna Ashford' && p.seatId), 'host seats Brenna', 4000);
    const seatId = t.host.peers.find((p) => p.name === 'Brenna Ashford')?.seatId as string;
    t.host.session.setAiMode(seatId, 'auto');
    await until(() => t.host.session.getSeat(seatId)?.claimedTokenId === BRENNA_ID, 'claim', 4000);
    turnTo(t, BRENNA_ID);
    await until(() => t.of('target_attack').length === 1, 'the attack', 4000);
    t.host.session.broadcast({ type: 'session_marker', senderId: t.host.session.senderId, action: 'end', sessionId: 's1', number: 1, title: 'Auto-DM', timestamp: Date.now() });
    const result = await done;
    expect(result.ended).toBe('session_end');
    expect(lines.some((l) => l.startsWith('REPLY 0: DFA'))).toBe(true);
    expect(fs.existsSync(path.join(runsRoot, 'test-run', 'report.md'))).toBe(true);
    const report = fs.readFileSync(result.reportPath, 'utf8');
    expect(report).toContain('Brenna');
    expect(report).toContain('out_of_range');
  });

  test('3-seat concentration-trio: all three seats join, approve mode approves a proposal, and report lists all three', async () => {
    const enc = playerEncounter(1);
    const pipId = 'char-cli-pip';
    const tamsinId = 'char-cli-tamsin';
    const threeEnc = {
      ...enc,
      combatants: [
        ...enc.combatants,
        { ...enc.combatants[0]!, id: tamsinId, name: 'Tamsin Brightwater', characterId: tamsinId, x: 2, y: 9 },
      ],
    };
    const t = makeTable(threeEnc);
    closers.push(() => t.host.session.disconnect());
    const inv0 = await t.host.session.createWebRtcInvite('DM');
    const inv1 = await t.host.session.createWebRtcInvite('DM');
    const inv2 = await t.host.session.createWebRtcInvite('DM');
    const invites = [inv0, inv1, inv2];
    const runsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'playtest-trio-'));
    closers.push(() => fs.rmSync(runsRoot, { recursive: true, force: true }));
    const approved: string[] = [];
    const done = runPlaytest({
      scenario: 'concentration-trio',
      seats: 3,
      model: 'fake',
      base: 'http://127.0.0.1:5198/',
      llmUrl: 'unused',
      fakeLlm: true,
      injectErrors: false,
      think: false,
      seed: 42,
      invites: invites.map((i) => i.inviteCode),
      transport: t.net.transport(),
      runsRoot,
      run: 'trio-run',
      out: () => {},
      endGraceMs: 50,
      seatTuning: { stepDelayMs: 0, noticeWaitMs: 20, rng: () => 0.5 },
      onReply: async (i, code) => {
        await t.host.session.completeWebRtcLink(invites[i]!.peerId, code);
      },
    });
    const seatByName = (name: string) => t.host.peers.find((p) => p.name === name && p.seatId)?.seatId;
    await until(() => Boolean(seatByName('Brenna Ashford') && seatByName('Pip Quillfeather') && seatByName('Tamsin Brightwater')), 'all 3 seats join', 5000);
    const brennaSeat = seatByName('Brenna Ashford')!;
    const pipSeat = seatByName('Pip Quillfeather')!;
    const tamsinSeat = seatByName('Tamsin Brightwater')!;
    t.host.session.setAiMode(brennaSeat, 'auto');
    t.host.session.setAiMode(pipSeat, 'approve');
    t.host.session.setAiMode(tamsinSeat, 'auto');
    await until(
      () =>
        t.host.session.getSeat(brennaSeat)?.claimedTokenId === BRENNA_ID &&
        t.host.session.getSeat(pipSeat)?.claimedTokenId === pipId &&
        t.host.session.getSeat(tamsinSeat)?.claimedTokenId === tamsinId,
      'all 3 tokens claimed',
      5000
    );

    // Approve Pip's proposal when it arrives (poll host.received since makeTable records incoming messages there)
    const approveTimer = setInterval(() => {
      for (const m of t.of('ai_proposal')) {
        if (approved.includes(m.proposalId)) continue;
        approved.push(m.proposalId);
        t.host.session.sendTo(pipSeat, { type: 'ai_decision', senderId: t.host.session.senderId, to: pipSeat, proposalId: m.proposalId, approved: true });
      }
    }, 10);
    closers.push(() => clearInterval(approveTimer));

    // Run one turn for each of the 3 seats
    t.setEncounter({ ...threeEnc, activeTurnIndex: threeEnc.combatants.findIndex((c) => c.id === pipId) });
    t.push();
    await until(() => approved.length === 1, 'Pip proposal approved', 5000);
    await until(() => t.of('turn_done').length >= 1, 'Pip finishes turn', 5000);

    t.setEncounter({ ...threeEnc, activeTurnIndex: threeEnc.combatants.findIndex((c) => c.id === tamsinId) });
    t.push();
    await until(() => t.of('turn_done').length >= 2, 'Tamsin finishes turn', 5000);

    t.host.session.broadcast({ type: 'session_marker', senderId: t.host.session.senderId, action: 'end', sessionId: 's-trio', number: 1, title: 'Auto-DM', timestamp: Date.now() });
    const result = await done;
    expect(result.ended).toBe('session_end');
    const report = fs.readFileSync(result.reportPath, 'utf8');
    expect(report).toContain('Brenna');
    expect(report).toContain('Pip');
    expect(report).toContain('Tamsin');
  }, 15_000);
});
