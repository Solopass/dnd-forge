// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase } from './storeHarness';
import { SEED_CHARACTER } from '../seed';
import { FakeNetwork, makeSeat, type Seat } from '../../engine/__tests__/live-harness';
import type { CombatEncounterState } from '../../types/combat';
import type { LiveTableMessage } from '../../engine/live-sync';
import { setWebRtcTransportForTests } from '../../engine/live-transport';

useFreshDatabase();

const SWORD = { id: 'sim-sword', name: 'Sword', type: 'attack' as const, actionEconomy: 'action' as const, attackBonusFormula: '+20', damageFormula: '1d8+5', damageType: 'slashing', description: 'Melee, reach 5 ft.' };

interface SimSeat {
  seat: Seat;
  name: string;
  charId: string;
  claimed: string | null;
  doneKey: string;
  proposed: boolean;
  movedKey: string;
}

function latestEncounter(s: Seat): CombatEncounterState | null {
  for (let i = s.received.length - 1; i >= 0; i--) {
    const m = s.received[i] as LiveTableMessage;
    if (m.type === 'encounter_state' || m.type === 'snapshot') return m.encounter;
  }
  return null;
}

/** A pretend AI seat: claims its token, hits the nearest living monster on its turn, ends the turn. */
function pump(sim: SimSeat, index: number, initiativeRolled: boolean) {
  const enc = latestEncounter(sim.seat);
  if (!enc) return;
  const token = enc.combatants.find((c) => c.kind === 'pc' && c.name === sim.name);
  if (!token) return;
  const s = sim.seat.session;
  if (sim.claimed !== token.id) {
    sim.claimed = token.id;
    s.broadcast({ type: 'claim_token', senderId: s.senderId, senderName: sim.name, combatantId: token.id });
    return;
  }
  // Like a real seat, wait until the DM has rolled initiative. Before that the order is provisional: a seat that acts on
  // "round 1, slot 2" and later lands in slot 2 again would already count that turn as done (and the table would wait for it).
  if (!initiativeRolled) return;
  const active = enc.combatants[enc.activeTurnIndex];
  if (!active || active.id !== token.id || token.hp.current <= 0) return;
  const key = `${enc.round}:${enc.activeTurnIndex}`;
  if (sim.doneKey === key) return;
  if (index === 1 && !sim.proposed) {
    sim.proposed = true;
    s.broadcast({ type: 'ai_proposal', senderId: s.senderId, senderName: sim.name, proposalId: `p-${Date.now()}`, summary: 'Attack the nearest goblin', action: { type: 'activity', activityId: 'sim-sword' } });
  }
  const target = enc.combatants.find((c) => c.kind !== 'pc' && c.healthBand !== 'down' && !c.hidden);
  if (target && sim.movedKey !== key) {
    // walk next to it first and attack on the next pass, once the host has drawn the move
    sim.movedKey = key;
    s.broadcast({ type: 'token_move', senderId: s.senderId, senderName: sim.name, combatantId: token.id, x: Math.max(0, (target.x ?? 1) - 1), y: target.y ?? 1 });
    return;
  }
  sim.doneKey = key;
  if (target) s.broadcast({ type: 'target_attack', senderId: s.senderId, senderName: sim.name, attackerName: sim.name, targetIds: [target.id], activity: SWORD });
  s.broadcast({ type: 'turn_done', senderId: s.senderId, senderName: sim.name, combatantId: token.id });
}

describe('Auto-DM in the store (skirmish with simulated seats)', () => {
  const sessions: Array<{ disconnect(): void }> = [];
  afterEach(() => {
    sessions.splice(0).forEach((x) => x.disconnect());
    setWebRtcTransportForTests(null);
  });

  it('runs a skirmish to the end with no invariant failures and a saved replay', async () => {
    const net = new FakeNetwork();
    setWebRtcTransportForTests(() => net.transport());
    const h = await setupStore();
    const campaignsBefore = h.result.current.campaignList.length;
    const originalCampaign = h.result.current.campaign.id;

    act(() => h.result.current.startAutoDm('skirmish', { tickMs: 15, autoApproveMs: 40, pcTimeoutMs: 60_000 }));
    await waitFor(() => expect(h.result.current.autoDm?.invites.length).toBe(2), { timeout: 20_000 });
    expect(h.result.current.autoDm?.campaignName).toMatch(/^Auto-DM skirmish \d{4}-\d{2}-\d{2}$/);
    expect(h.result.current.campaign.id).not.toBe(originalCampaign);
    expect(h.result.current.campaignList.length).toBe(campaignsBefore + 1);

    const sims: SimSeat[] = [];
    for (const [i, name] of ['Ann', 'Bob'].entries()) {
      const seat = makeSeat(net, name, { client: 'cli', playerId: `pl-sim-${i}` });
      sessions.push(seat.session);
      const sim: SimSeat = { seat, name, charId: `sim-char-${i}`, claimed: null, doneKey: '', proposed: false, movedKey: '' };
      sims.push(sim);
      const inv = h.result.current.autoDm?.invites[i];
      const { replyCode } = await seat.session.acceptWebRtcInvite(inv?.code ?? '', name);
      let ok = false;
      await act(async () => {
        ok = await h.result.current.submitAutoDmReply(i, replyCode);
      });
      expect(ok).toBe(true);
      seat.session.broadcast({
        type: 'character_share',
        senderId: seat.session.senderId,
        senderName: name,
        character: { ...structuredClone(SEED_CHARACTER), id: sim.charId, name },
      });
    }

    const rolled = () => h.result.current.consoleLines.some((l) => l.text.startsWith('Rolled Initiative for all combatants'));
    const pumpTimer = setInterval(() => sims.forEach((s, i) => pump(s, i, rolled())), 10);
    try {
      await waitFor(() => expect(['finished', 'stopped']).toContain(h.result.current.autoDm?.status), { timeout: 80_000, interval: 200 });
    } finally {
      clearInterval(pumpTimer);
    }
    const run = h.result.current.autoDm;
    expect(run?.status).toBe('finished');
    const report = run?.report;
    expect(report?.scenario).toBe('skirmish');
    expect((report?.invariantFailures ?? []).map((f) => `step ${f.step} ${f.invariant}: ${f.message}`)).toEqual([]);
    expect(report?.errors).toEqual([]);
    expect(report?.timeouts).toBe(0);
    expect(report?.replaySessionId).toBeTruthy();
    expect(report?.aiTurns.length).toBeGreaterThan(0);
    expect(JSON.parse(run?.reportJson ?? '{}').scenario).toBe('skirmish');
    expect(report?.endReason).toMatch(/monsters_down|party_down|max_rounds/);
    // the DM's own sheet is the active one again, and the first campaign was left alone
    expect(h.result.current.rawChar.id).toBe(SEED_CHARACTER.id);
  }, 120_000);

  describe('invites', () => {
    async function startRun() {
      const net = new FakeNetwork();
      setWebRtcTransportForTests(() => net.transport());
      const h = await setupStore();
      act(() => h.result.current.startAutoDm('skirmish', { tickMs: 15, pcTimeoutMs: 60_000 }));
      await waitFor(() => expect(h.result.current.autoDm?.invites.length).toBe(2), { timeout: 20_000 });
      return { net, h };
    }

    it('New invites replaces the invites of unlinked seats and leaves a linked seat alone', async () => {
      const { net, h } = await startRun();
      const before = h.result.current.autoDm?.invites.map((i) => ({ code: i.code, peerId: i.peerId })) ?? [];
      const seat = makeSeat(net, 'Ann', { client: 'cli', playerId: 'pl-renew-0' });
      sessions.push(seat.session);
      const { replyCode } = await seat.session.acceptWebRtcInvite(before[0]?.code ?? '', 'Ann');
      await act(async () => {
        expect(await h.result.current.submitAutoDmReply(0, replyCode)).toBe(true);
      });
      let made = 0;
      await act(async () => {
        made = await h.result.current.renewAutoDmInvites();
      });
      expect(made).toBe(1);
      const after = h.result.current.autoDm?.invites ?? [];
      expect(after[0]?.linked).toBe(true);
      expect(after[0]?.code).toBe(before[0]?.code);
      expect(after[1]?.linked).toBe(false);
      expect(after[1]?.code).not.toBe(before[1]?.code);
      expect(after[1]?.peerId).not.toBe(before[1]?.peerId);
      // the old invite is gone from the session, the new one is waiting
      const live = h.result.current.liveStatus.invites;
      expect(live.some((i) => i.peerId === before[1]?.peerId)).toBe(false);
      expect(live.find((i) => i.peerId === after[1]?.peerId)?.status).toBe('waiting');
      act(() => h.result.current.stopAutoDm());
    });

    it('shows a per-seat error: "too old" for an old invite, the network text for a fresh one; New invites clears it', async () => {
      const { net, h } = await startRun();
      const links = net.all();
      // a fresh invite whose link fails: the networks could not reach each other
      act(() => links[1]?.setState('failed'));
      await waitFor(() => expect(h.result.current.autoDm?.invites[1]?.error).toMatch(/could not reach each other/));
      expect(h.result.current.autoDm?.invites[0]?.error).toBeUndefined();
      // five minutes later the other invite fails: the message blames its age
      const real = Date.now.bind(Date);
      const spy = vi.spyOn(Date, 'now').mockImplementation(() => real() + 5 * 60_000);
      try {
        act(() => links[0]?.setState('failed'));
        await waitFor(() => expect(h.result.current.autoDm?.invites[0]?.error).toMatch(/too old/));
        expect(h.result.current.autoDm?.invites[0]?.stale).toBe(true);
      } finally {
        spy.mockRestore();
      }
      await act(async () => {
        await h.result.current.renewAutoDmInvites();
      });
      expect(h.result.current.autoDm?.invites.every((i) => i.error === undefined && !i.stale)).toBe(true);
      act(() => h.result.current.stopAutoDm());
    });
  });

  it('does nothing without a request and rejects unknown scenarios', async () => {
    const h = await setupStore();
    expect(h.result.current.autoDm).toBeNull();
    act(() => h.result.current.startAutoDm('no-such-scenario'));
    await waitFor(() => expect(h.result.current.consoleLines.some((l) => l.text.includes('Unknown scenario'))).toBe(true));
    expect(h.result.current.autoDm).toBeNull();
  });
});

describe('Auto-DM in the store: a seat that goes down rolls its own death saves', () => {
  const sessions: Array<{ disconnect(): void }> = [];
  afterEach(() => {
    sessions.splice(0).forEach((x) => x.disconnect());
    setWebRtcTransportForTests(null);
  });

  const card = (d20: number) => ({ label: 'Death Save', mode: 'normal' as const, d20: { kept: [d20], dropped: [] as number[] }, total: d20 });

  it('the DM does not roll, the tally follows the seat card and the turn gets one death_save record', async () => {
    const net = new FakeNetwork();
    setWebRtcTransportForTests(() => net.transport());
    const h = await setupStore();
    act(() => h.result.current.startAutoDm('skirmish', { tickMs: 15, autoApproveMs: 40, pcTimeoutMs: 60_000 }));
    await waitFor(() => expect(h.result.current.autoDm?.invites.length).toBe(2), { timeout: 20_000 });

    const sims: SimSeat[] = [];
    for (const [i, name] of ['Ann', 'Bob'].entries()) {
      const seat = makeSeat(net, name, { client: 'cli', playerId: `pl-sim-${i}` });
      sessions.push(seat.session);
      sims.push({ seat, name, charId: `sim-char-${i}`, claimed: null, doneKey: '', proposed: true, movedKey: '' });
      const inv = h.result.current.autoDm?.invites[i];
      const { replyCode } = await seat.session.acceptWebRtcInvite(inv?.code ?? '', name);
      await act(async () => {
        await h.result.current.submitAutoDmReply(i, replyCode);
      });
      seat.session.broadcast({ type: 'character_share', senderId: seat.session.senderId, senderName: name, character: { ...structuredClone(SEED_CHARACTER), id: `sim-char-${i}`, name } });
    }
    const [ann, bob] = sims as [SimSeat, SimSeat];

    const rolled = () => h.result.current.consoleLines.some((l) => l.text.startsWith('Rolled Initiative for all combatants'));
    const seatRolls = [12, 4];
    const sent: number[] = [];
    let downed = false;
    const timer = setInterval(() => {
      // Ann is knocked out once she has a token and initiative is rolled; from then on she only rolls death saves
      const annEnc = latestEncounter(ann.seat);
      const annToken = annEnc?.combatants.find((c) => c.kind === 'pc' && c.name === 'Ann');
      if (!downed && rolled() && annToken && ann.claimed === annToken.id) {
        downed = true;
        h.result.current.adjustCombatantHp(annToken.id, -9999);
      }
      pump(bob, 1, rolled());
      if (!annEnc || !annToken) return pump(ann, 0, rolled());
      if (!downed) return pump(ann, 0, rolled());
      if (annToken.hp.current > 0) return;
      const s = ann.seat.session;
      const active = annEnc.combatants[annEnc.activeTurnIndex];
      const key = `${annEnc.round}:${annEnc.activeTurnIndex}`;
      if (!active || active.id !== annToken.id || ann.doneKey === key) return;
      const d20 = seatRolls[sent.length];
      if (d20 === undefined) return;
      ann.doneKey = key;
      sent.push(d20);
      s.broadcast({ type: 'roll', senderId: s.senderId, senderName: 'Ann', text: `Death Save: ${d20}`, tone: d20 >= 10 ? 'info' : 'warn', timestamp: Date.now(), card: card(d20) });
      s.broadcast({ type: 'turn_done', senderId: s.senderId, senderName: 'Ann', combatantId: annToken.id });
    }, 10);
    try {
      await waitFor(() => expect(sent.length).toBeGreaterThanOrEqual(2), { timeout: 60_000, interval: 100 });
    } finally {
      // let the Auto-DM read the last card and advance, then stop and read the report
      await new Promise((r) => setTimeout(r, 2_500));
      clearInterval(timer);
    }
    act(() => h.result.current.stopAutoDm());
    await waitFor(() => expect(h.result.current.autoDm?.report).toBeTruthy());
    const report = h.result.current.autoDm?.report;
    const annTurns = (report?.aiTurns ?? []).filter((t) => t.name === 'Ann');
    const downTurns = annTurns.filter((t) => t.outcome === 'death_save');
    expect(downTurns.length).toBeGreaterThanOrEqual(2);
    expect(downTurns[0]?.detail).toContain('12: success (1 successes, 0 failures)');
    expect(downTurns[1]?.detail).toContain('4: failure (1 successes, 1 failures)');
    // exactly one record per round for her
    const rounds = annTurns.map((t) => t.round);
    expect(new Set(rounds).size).toBe(rounds.length);
    expect(annTurns.some((t) => t.outcome === 'skipped_down')).toBe(false);
    // the Auto-DM never rolled for Ann
    expect(h.result.current.consoleLines.some((l) => l.text.startsWith('[Auto-DM] Ann death save'))).toBe(false);
    expect(report?.errors).toEqual([]);
  }, 120_000);
});

describe('Auto-DM in the store: 3 seats (concentration-trio)', () => {
  const sessions: Array<{ disconnect(): void }> = [];
  afterEach(() => {
    sessions.splice(0).forEach((x) => x.disconnect());
    setWebRtcTransportForTests(null);
  });

  it('runs concentration-trio with 3 CLI AI seats (auto, approve, auto) to completion', async () => {
    const net = new FakeNetwork();
    setWebRtcTransportForTests(() => net.transport());
    const h = await setupStore();

    act(() => h.result.current.startAutoDm('concentration-trio', { tickMs: 15, autoApproveMs: 40, pcTimeoutMs: 60_000 }));
    await waitFor(() => expect(h.result.current.autoDm?.invites.length).toBe(3), { timeout: 20_000 });

    const sims: SimSeat[] = [];
    for (const [i, name] of ['Ann', 'Bob', 'Cara'].entries()) {
      const seat = makeSeat(net, name, { client: 'cli', playerId: `pl-trio-${i}` });
      sessions.push(seat.session);
      const sim: SimSeat = { seat, name, charId: `trio-char-${i}`, claimed: null, doneKey: '', proposed: false, movedKey: '' };
      sims.push(sim);
      const inv = h.result.current.autoDm?.invites[i];
      const { replyCode } = await seat.session.acceptWebRtcInvite(inv?.code ?? '', name);
      await act(async () => {
        expect(await h.result.current.submitAutoDmReply(i, replyCode)).toBe(true);
      });
      seat.session.broadcast({
        type: 'character_share',
        senderId: seat.session.senderId,
        senderName: name,
        character: { ...structuredClone(SEED_CHARACTER), id: sim.charId, name },
      });
    }

    const rolled = () => h.result.current.consoleLines.some((l) => l.text.startsWith('Rolled Initiative for all combatants'));
    const pumpTimer = setInterval(() => sims.forEach((s, i) => pump(s, i, rolled())), 10);
    try {
      await waitFor(() => expect(['finished', 'stopped']).toContain(h.result.current.autoDm?.status), { timeout: 80_000, interval: 200 });
    } finally {
      clearInterval(pumpTimer);
    }
    const run = h.result.current.autoDm;
    expect(run?.status).toBe('finished');
    const report = run?.report;
    expect(report?.scenario).toBe('concentration-trio');
    expect((report?.invariantFailures ?? []).map((f) => `step ${f.step} ${f.invariant}: ${f.message}`)).toEqual([]);
    expect(report?.errors).toEqual([]);
    expect(report?.timeouts).toBe(0);
    expect(report?.aiTurns.length).toBeGreaterThan(0);
    expect(report?.endReason).toMatch(/monsters_down|party_down|max_rounds/);
  }, 120_000);
});
