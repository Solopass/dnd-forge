import { afterEach, describe, expect, it } from 'vitest';
import type { LiveSessionEvent, LiveTableMessage } from '../live-sync';
import { connect, FakeNetwork, flush, makeSeat, type Seat } from './live-harness';

const sessions: Array<{ disconnect(): void }> = [];
afterEach(() => {
  sessions.splice(0).forEach((s) => s.disconnect());
});

async function table() {
  const net = new FakeNetwork();
  const events: LiveSessionEvent[] = [];
  const host = makeSeat(net, 'DM', { onEvent: (e) => events.push(e) });
  const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
  const bob = makeSeat(net, 'Bob', { playerId: 'pl-bob' });
  sessions.push(host.session, ann.session, bob.session);
  await connect(host, ann);
  await connect(host, bob);
  return { net, events, host, ann, bob };
}

const claim = (p: Seat, id: string): LiveTableMessage => ({ type: 'claim_token', senderId: p.session.senderId, senderName: p.name, combatantId: id });
const move = (p: Seat, id: string): LiveTableMessage => ({ type: 'token_move', senderId: p.session.senderId, senderName: p.name, combatantId: id, x: 3, y: 4 });
const count = (host: Seat, type: LiveTableMessage['type']) => host.received.filter((m) => m.type === type).length;

describe('host seat rules for non-DM links', () => {
  it('token_move only for the seat\'s own claimed token', async () => {
    const { host, ann } = await table();
    ann.session.broadcast(move(ann, 'pc-ann')); // nothing claimed yet
    await flush(10);
    expect(count(host, 'token_move')).toBe(0);
    ann.session.broadcast(claim(ann, 'pc-ann'));
    await flush(10);
    ann.session.broadcast(move(ann, 'pc-bob')); // someone else's token
    await flush(10);
    expect(count(host, 'token_move')).toBe(0);
    ann.session.broadcast(move(ann, 'pc-ann'));
    await flush(10);
    expect(count(host, 'token_move')).toBe(1);
  });

  it('refuses a claim on a token another connected seat holds, with an event for the system line', async () => {
    const { host, ann, bob, events } = await table();
    ann.session.broadcast(claim(ann, 'pc-1'));
    await flush(10);
    bob.session.broadcast(claim(bob, 'pc-1'));
    await flush(10);
    expect(count(host, 'claim_token')).toBe(1);
    const refused = events.find((e) => e.type === 'claim_refused');
    expect(refused && refused.type === 'claim_refused' ? [refused.name, refused.combatantId] : []).toEqual(['Bob', 'pc-1']);
    expect(host.peers.find((p) => p.name === 'Bob')?.claimedTokenId ?? null).toBeNull();
    // Bob cannot move it either
    bob.session.broadcast(move(bob, 'pc-1'));
    await flush(10);
    expect(count(host, 'token_move')).toBe(0);
  });

  it('lets a seat re-claim its own token and take one whose holder is disconnected', async () => {
    const { host, net, ann, bob } = await table();
    ann.session.broadcast(claim(ann, 'pc-1'));
    ann.session.broadcast(claim(ann, 'pc-1'));
    await flush(10);
    expect(count(host, 'claim_token')).toBe(2);
    net.all()[0]?.drop(); // Ann's link dies
    await flush(10);
    bob.session.broadcast(claim(bob, 'pc-1'));
    await flush(10);
    expect(host.peers.find((p) => p.name === 'Bob')?.claimedTokenId).toBe('pc-1');
  });

  it('target_attack, target_save and target_heal need a claimed token; target_buff must name it as the source', async () => {
    const { host, ann } = await table();
    const activity = { id: 'a', name: 'Sword', type: 'attack' as const, actionEconomy: 'action' as const };
    const msgs = (): LiveTableMessage[] => [
      { type: 'target_attack', senderId: ann.session.senderId, senderName: 'Ann', attackerName: 'Ann', targetIds: ['m1'], activity },
      { type: 'target_save', senderId: ann.session.senderId, senderName: 'Ann', attackerName: 'Ann', targetIds: ['m1'], activity, explicitDc: 12 },
      { type: 'target_auto', senderId: ann.session.senderId, senderName: 'Ann', attackerName: 'Ann', targetIds: ['m1'], activity: { ...activity, damageFormula: '3d4 + 3' } },
      { type: 'target_heal', senderId: ann.session.senderId, senderName: 'Ann', targetIds: ['m1'], amount: 5, sourceName: 'Cure' },
      { type: 'target_buff', senderId: ann.session.senderId, senderName: 'Ann', targetIds: ['m1'], effectName: 'Bless', sourceCombatantId: 'pc-ann', isConcentration: true },
    ];
    for (const m of msgs()) ann.session.broadcast(m);
    await flush(20);
    for (const t of ['target_attack', 'target_save', 'target_auto', 'target_heal', 'target_buff'] as const) expect(count(host, t)).toBe(0);

    ann.session.broadcast(claim(ann, 'pc-ann'));
    await flush(10);
    for (const m of msgs()) ann.session.broadcast(m);
    // a buff that names someone else's token as its source is still dropped
    ann.session.broadcast({ type: 'target_buff', senderId: ann.session.senderId, senderName: 'Ann', targetIds: ['m1'], effectName: 'Bless', sourceCombatantId: 'pc-bob', isConcentration: true });
    await flush(20);
    for (const t of ['target_attack', 'target_save', 'target_auto', 'target_heal', 'target_buff'] as const) expect(count(host, t)).toBe(1);
  });

  it('the DM (host) is unrestricted: its own broadcasts reach players unchanged', async () => {
    const { host, ann } = await table();
    host.session.broadcast({ type: 'token_move', senderId: host.session.senderId, senderName: 'DM', combatantId: 'mob-1', x: 1, y: 1 });
    await flush(10);
    expect(ann.received.filter((m) => m.type === 'token_move')).toHaveLength(1);
  });
});
