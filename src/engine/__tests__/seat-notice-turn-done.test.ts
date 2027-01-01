import { afterEach, describe, expect, it } from 'vitest';
import { HOST_ONLY_TYPES, RELAY_TYPES, parseLiveTableMessage } from '../live-protocol';
import type { LiveTableMessage } from '../live-sync';
import { connect, FakeNetwork, flush, makeSeat, type Seat } from './live-harness';

const sessions: Array<{ disconnect(): void }> = [];
afterEach(() => {
  sessions.splice(0).forEach((s) => s.disconnect());
});

const notices = (s: Seat) => s.received.filter((m): m is Extract<LiveTableMessage, { type: 'seat_notice' }> => m.type === 'seat_notice');
const claim = (p: Seat, id: string): LiveTableMessage => ({ type: 'claim_token', senderId: p.session.senderId, senderName: p.name, combatantId: id });
const move = (p: Seat, id: string): LiveTableMessage => ({ type: 'token_move', senderId: p.session.senderId, senderName: p.name, combatantId: id, x: 3, y: 4 });
const done = (p: Seat, id: string): LiveTableMessage => ({ type: 'turn_done', senderId: p.session.senderId, senderName: p.name, combatantId: id });

async function table(active: { id: string | null } = { id: 'pc-ann' }) {
  const net = new FakeNetwork();
  const host = makeSeat(net, 'DM', { activeCombatantId: () => active.id });
  const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
  const bob = makeSeat(net, 'Bob', { playerId: 'pl-bob' });
  sessions.push(host.session, ann.session, bob.session);
  await connect(host, ann);
  await connect(host, bob);
  return { host, ann, bob, active };
}

describe('seat_notice and turn_done parsing', () => {
  it('seat_notice is host-only and never relayed; turn_done is neither', () => {
    expect(HOST_ONLY_TYPES.has('seat_notice')).toBe(true);
    expect(RELAY_TYPES.has('seat_notice')).toBe(false);
    expect(HOST_ONLY_TYPES.has('turn_done')).toBe(false);
    expect(RELAY_TYPES.has('turn_done')).toBe(false);
  });

  it('seat_notice checks every field', () => {
    const ok = { type: 'seat_notice', senderId: 'dm', to: 'pl-ann', code: 'move_refused', message: 'nope' };
    expect(parseLiveTableMessage(ok)).toEqual(ok);
    for (const code of ['action_refused', 'claim_refused', 'claim_ok']) expect(parseLiveTableMessage({ ...ok, code })).toMatchObject({ code });
    expect(parseLiveTableMessage({ ...ok, code: 'boom' })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, to: '' })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, to: 5 })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, message: '' })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, message: 'x'.repeat(301) })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, message: 'x'.repeat(300) })).not.toBeNull();
    const cleaned = parseLiveTableMessage({ ...ok, evil: 1 }) as unknown as Record<string, unknown>;
    expect(cleaned['evil']).toBeUndefined();
  });

  it('turn_done needs a name and a token id', () => {
    const ok = { type: 'turn_done', senderId: 'p', senderName: 'Ann', combatantId: 'pc-ann' };
    expect(parseLiveTableMessage(ok)).toEqual(ok);
    expect(parseLiveTableMessage({ ...ok, combatantId: '' })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, combatantId: 'x'.repeat(121) })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, senderName: undefined })).toBeNull();
  });
});

describe('seat_notice from the host', () => {
  it('a refused move and a refused claim reach only the seat that sent them', async () => {
    const { ann, bob } = await table();
    ann.session.broadcast(claim(ann, 'pc-1'));
    await flush(10);
    expect(notices(ann).map((n) => n.code)).toEqual(['claim_ok']);
    bob.session.broadcast(claim(bob, 'pc-1'));
    bob.session.broadcast(move(bob, 'pc-1'));
    await flush(10);
    expect(notices(bob).map((n) => n.code)).toEqual(['claim_refused', 'move_refused']);
    expect(notices(bob)[0]?.message).toContain('Ann');
    expect(notices(ann).map((n) => n.code)).toEqual(['claim_ok']);
  });

  it('an attack without a claim is answered with action_refused', async () => {
    const { ann } = await table();
    const activity = { id: 'a', name: 'Sword', type: 'attack' as const, actionEconomy: 'action' as const };
    ann.session.broadcast({ type: 'target_attack', senderId: ann.session.senderId, senderName: 'Ann', attackerName: 'Ann', targetIds: ['m1'], activity });
    await flush(10);
    expect(notices(ann).map((n) => n.code)).toEqual(['action_refused']);
  });

  it('a player cannot send a notice to the DM or anyone else', async () => {
    const { host, bob, ann } = await table();
    ann.session.broadcast({ type: 'seat_notice', senderId: ann.session.senderId, to: 'pl-bob', code: 'claim_ok', message: 'fake' });
    await flush(10);
    expect(notices(host)).toHaveLength(0);
    expect(notices(bob)).toHaveLength(0);
  });
});

describe('turn_done', () => {
  it('reaches the DM (stamped with the seat id) only from the seat whose token is the active one', async () => {
    const { host, ann, bob } = await table({ id: 'pc-ann' });
    ann.session.broadcast(claim(ann, 'pc-ann'));
    bob.session.broadcast(claim(bob, 'pc-bob'));
    await flush(10);
    bob.session.broadcast(done(bob, 'pc-bob')); // not bob's turn
    ann.session.broadcast(done(ann, 'pc-bob')); // someone else's token
    await flush(10);
    expect(host.received.filter((m) => m.type === 'turn_done')).toHaveLength(0);
    expect(notices(bob).map((n) => n.code)).toContain('action_refused');
    ann.session.broadcast(done(ann, 'pc-ann'));
    await flush(10);
    const annSeatId = host.peers.find((p) => p.name === 'Ann')?.seatId ?? '';
    const got = host.received.filter((m) => m.type === 'turn_done');
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ senderId: annSeatId, combatantId: 'pc-ann' });
  });

  it('is not relayed to the other players and is ignored without a claim', async () => {
    const { bob, ann } = await table({ id: 'pc-ann' });
    ann.session.broadcast(done(ann, 'pc-ann')); // no claim yet
    await flush(10);
    ann.session.broadcast(claim(ann, 'pc-ann'));
    await flush(10);
    ann.session.broadcast(done(ann, 'pc-ann'));
    await flush(10);
    expect(bob.received.filter((m) => m.type === 'turn_done')).toHaveLength(0);
  });
});
