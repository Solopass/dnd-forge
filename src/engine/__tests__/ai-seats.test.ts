import { afterEach, describe, expect, it } from 'vitest';
import { HOST_ONLY_TYPES, RELAY_TYPES, parseLiveTableMessage } from '../live-protocol';
import type { LiveSessionEvent } from '../live-sync';
import { connect, FakeNetwork, flush, makeSeat } from './live-harness';

const sessions: Array<{ disconnect(): void }> = [];
afterEach(() => {
  sessions.splice(0).forEach((s) => s.disconnect());
});

const wait = () => new Promise((r) => setTimeout(r, 40));
const count = (seat: { received: Array<{ type: string }> }, type: string) => seat.received.filter((m) => m.type === type).length;
const proposal = { type: 'ai_proposal', senderId: 'p1', senderName: 'Bot', proposalId: 'pr-1', summary: 'Attack the goblin', action: { type: 'activity', activityId: 'act-1', targetId: 'gob-1', move: { x: 3, y: 4 } } };

describe('hello.client', () => {
  it('accepts cli and browser, ignores an unknown kind', () => {
    const hello = { type: 'hello', senderId: 'p', senderName: 'Bot', role: 'player', playerId: 'pl' };
    expect(parseLiveTableMessage({ ...hello, client: 'cli' })).toMatchObject({ client: 'cli' });
    expect(parseLiveTableMessage({ ...hello, client: 'browser' })).toMatchObject({ client: 'browser' });
    expect(parseLiveTableMessage({ ...hello, client: 'toaster' })).not.toHaveProperty('client');
    expect(parseLiveTableMessage(hello)).not.toHaveProperty('client');
  });
});

describe('ai_control / ai_decision / ai_proposal parsing', () => {
  it('host-only types are not relayed; the proposal is neither host-only nor relayed', () => {
    for (const t of ['ai_control', 'ai_decision']) {
      expect(HOST_ONLY_TYPES.has(t)).toBe(true);
      expect(RELAY_TYPES.has(t)).toBe(false);
    }
    expect(HOST_ONLY_TYPES.has('ai_proposal')).toBe(false);
    expect(RELAY_TYPES.has('ai_proposal')).toBe(false);
  });

  it('ai_control needs a seat and a known mode', () => {
    const ok = { type: 'ai_control', senderId: 'dm', seatId: 'pl-bot', mode: 'approve' };
    expect(parseLiveTableMessage(ok)).toEqual(ok);
    for (const mode of ['auto', 'paused']) expect(parseLiveTableMessage({ ...ok, mode })).toMatchObject({ mode });
    expect(parseLiveTableMessage({ ...ok, mode: 'yolo' })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, seatId: '' })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, seatId: 5 })).toBeNull();
  });

  it('ai_proposal: caps and a validated action', () => {
    expect(parseLiveTableMessage(proposal)).toEqual(proposal);
    expect(parseLiveTableMessage({ ...proposal, summary: 'x'.repeat(501) })).toBeNull();
    expect(parseLiveTableMessage({ ...proposal, summary: 'x'.repeat(500) })).not.toBeNull();
    expect(parseLiveTableMessage({ ...proposal, proposalId: '' })).toBeNull();
    expect(parseLiveTableMessage({ ...proposal, senderName: undefined })).toBeNull();
    const act = (a: unknown) => parseLiveTableMessage({ ...proposal, action: a });
    expect(act({ type: 'dodge' })).toMatchObject({ action: { type: 'dodge' } });
    expect(act({ type: 'fireball' })).toBeNull();
    expect(act('dodge')).toBeNull();
    expect(act({ type: 'activity', activityId: 'x'.repeat(81) })).toBeNull();
    expect(act({ type: 'activity', targetId: 7 })).toBeNull();
    expect(act({ type: 'dash', move: { x: 1.5, y: 2 } })).toBeNull();
    expect(act({ type: 'dash', move: { x: -1, y: 2 } })).toBeNull();
    expect(act({ type: 'dash', move: { x: 9999, y: 2 } })).toBeNull();
    expect(act({ type: 'dash', move: { x: '1', y: 2 } })).toBeNull();
    const cleaned = act({ type: 'dodge', evil: 'x', __proto__: { y: 1 } }) as unknown as { action: Record<string, unknown> };
    expect(Object.keys(cleaned.action)).toEqual(['type']);
  });

  it('ai_decision: boolean approved, addressed, capped note', () => {
    const ok = { type: 'ai_decision', senderId: 'dm', to: 'pl-bot', proposalId: 'pr-1', approved: false, note: 'Use the bow instead' };
    expect(parseLiveTableMessage(ok)).toEqual(ok);
    expect(parseLiveTableMessage({ ...ok, approved: 'yes' })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, to: '' })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, note: 'n'.repeat(301) })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, note: undefined })).not.toHaveProperty('note');
  });
});

async function aiTable() {
  const net = new FakeNetwork();
  const events: LiveSessionEvent[] = [];
  const host = makeSeat(net, 'DM', { onEvent: (e) => events.push(e) });
  const bot = makeSeat(net, 'Bot', { playerId: 'pl-bot', client: 'cli' });
  const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
  sessions.push(host.session, bot.session, ann.session);
  await connect(host, bot);
  await connect(host, ann);
  return { net, events, host, bot, ann };
}

describe('AI seats over the session', () => {
  it('marks a cli seat in the peer list, starts it on approve and sends ai_control only to it', async () => {
    const { host, bot, ann } = await aiTable();
    const seat = host.peers.find((p) => p.name === 'Bot');
    expect([seat?.client, seat?.aiMode]).toEqual(['cli', 'approve']);
    expect(host.peers.find((p) => p.name === 'Ann')?.client).toBeUndefined();
    expect(bot.received.filter((m) => m.type === 'ai_control')).toMatchObject([{ seatId: seat?.seatId, mode: 'approve' }]);
    expect(count(ann, 'ai_control')).toBe(0);
  });

  it('setAiMode tells that seat only, is remembered across a rejoin, and refuses a browser seat', async () => {
    const { host, net, bot, ann } = await aiTable();
    const botSeatId = host.peers.find((p) => p.name === 'Bot')?.seatId ?? '';
    const annSeatId = host.peers.find((p) => p.name === 'Ann')?.seatId ?? '';
    expect(host.session.setAiMode(botSeatId, 'auto')).toBe(true);
    expect(host.session.setAiMode(annSeatId, 'auto')).toBe(false);
    await flush(10);
    expect(bot.received.filter((m) => m.type === 'ai_control').map((m) => (m as { mode: string }).mode)).toEqual(['approve', 'auto']);
    expect(count(ann, 'ai_control')).toBe(0);
    expect(host.peers.find((p) => p.name === 'Bot')?.aiMode).toBe('auto');

    // the bot reconnects as a new session with the same player id: the DM's choice comes back
    net.all()[0]?.drop();
    await flush(10);
    bot.session.disconnect();
    const bot2 = makeSeat(net, 'Bot', { playerId: 'pl-bot', client: 'cli' });
    sessions.push(bot2.session);
    await connect(host, bot2);
    expect(bot2.received.filter((m) => m.type === 'ai_control')).toMatchObject([{ mode: 'auto' }]);
  });

  it('a proposal reaches the DM only, stamped with the seat id, and is never relayed to another player', async () => {
    const { host, bot, ann } = await aiTable();
    const botSeatId = host.peers.find((p) => p.name === 'Bot')?.seatId ?? '';
    bot.session.broadcast({ ...proposal, senderId: bot.session.senderId } as never);
    await flush(12);
    expect(host.received.filter((m) => m.type === 'ai_proposal')).toMatchObject([{ senderId: botSeatId, proposalId: 'pr-1' }]);
    expect(count(ann, 'ai_proposal')).toBe(0);
    expect(JSON.stringify(ann.received)).not.toContain('Attack the goblin');
  });

  it('a browser seat cannot make proposals', async () => {
    const { host, ann } = await aiTable();
    ann.session.broadcast({ ...proposal, senderId: ann.session.senderId } as never);
    await flush(12);
    expect(count(host, 'ai_proposal')).toBe(0);
  });

  it('a decision reaches the addressed seat only; a player cannot send one', async () => {
    const { host, bot, ann } = await aiTable();
    const botSeatId = host.peers.find((p) => p.name === 'Bot')?.seatId ?? '';
    host.session.sendTo(botSeatId, { type: 'ai_decision', senderId: host.session.senderId, to: botSeatId, proposalId: 'pr-1', approved: true });
    await flush(12);
    expect(count(bot, 'ai_decision')).toBe(1);
    expect(count(ann, 'ai_decision')).toBe(0);
    ann.session.broadcast({ type: 'ai_decision', senderId: ann.session.senderId, to: botSeatId, proposalId: 'pr-1', approved: true });
    ann.session.broadcast({ type: 'ai_control', senderId: ann.session.senderId, seatId: botSeatId, mode: 'auto' });
    await flush(12);
    expect(count(host, 'ai_decision')).toBe(0);
    expect(count(bot, 'ai_decision')).toBe(1);
    expect(bot.received.filter((m) => m.type === 'ai_control')).toHaveLength(1); // only the host's first one
  });

  it('over BroadcastChannel (every tab hears everything): proposals reach only the host, decisions and controls only the addressee', async () => {
    if (typeof BroadcastChannel === 'undefined') return;
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const bot = makeSeat(net, 'Bot', { playerId: 'pl-bot', client: 'cli' });
    const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    sessions.push(host.session, bot.session, ann.session);
    const room = host.session.startLocalRoom('host', 'AIROOM', 'DM');
    bot.session.startLocalRoom('player', room, 'Bot');
    ann.session.startLocalRoom('player', room, 'Ann');
    await wait();
    bot.session.broadcast({ ...proposal, senderId: bot.session.senderId } as never);
    await wait();
    expect(count(host, 'ai_proposal')).toBe(1);
    expect(count(ann, 'ai_proposal')).toBe(0);
    host.session.broadcast({ type: 'ai_decision', senderId: host.session.senderId, to: 'pl-bot', proposalId: 'pr-1', approved: false });
    host.session.broadcast({ type: 'ai_control', senderId: host.session.senderId, seatId: 'pl-bot', mode: 'paused' });
    await wait();
    expect(count(bot, 'ai_decision')).toBe(1);
    expect(count(bot, 'ai_control')).toBe(1);
    expect(count(ann, 'ai_decision')).toBe(0);
    expect(count(ann, 'ai_control')).toBe(0);
    expect(count(host, 'ai_decision')).toBe(0);
  });
});
