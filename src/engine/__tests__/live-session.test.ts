import { afterEach, describe, expect, it } from 'vitest';
import type { LiveSessionEvent, LiveTableMessage } from '../live-sync';
import { connect, FakeNetwork, flush, makeSeat } from './live-harness';

const sessions: Array<{ disconnect(): void }> = [];
afterEach(() => {
  sessions.splice(0).forEach((s) => s.disconnect());
});

function rollMsg(senderId: string, text: string): LiveTableMessage {
  return { type: 'roll', senderId, senderName: 'x', text, tone: 'roll', timestamp: 1 };
}

describe('live session over the fake network (step 1 harness)', () => {
  it('links a host and a player through the copy-paste handshake and passes messages both ways', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann');
    sessions.push(host.session, ann.session);
    await connect(host, ann);

    expect(host.peers.map((p) => p.name)).toEqual(['Ann']);
    expect(ann.peers.map((p) => p.name)).toEqual(['DM']);

    ann.session.broadcast(rollMsg(ann.session.senderId, 'Ann rolled 17'));
    host.session.broadcast(rollMsg(host.session.senderId, 'DM rolled 4'));
    await flush();
    expect(host.received.some((m) => m.type === 'roll' && m.text === 'Ann rolled 17')).toBe(true);
    expect(ann.received.some((m) => m.type === 'roll' && m.text === 'DM rolled 4')).toBe(true);
  });

  it('keeps the seat, marked lost, when the channel closes', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann');
    sessions.push(host.session, ann.session);
    await connect(host, ann);
    net.all()[0]?.drop();
    await flush();
    // the seat stays, marked lost, so the player can come back to it
    expect(host.peers.map((p) => [p.name, p.status])).toEqual([['Ann', 'lost']]);
  });
});

describe('host relay (step 3)', () => {
  async function table() {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann');
    const bob = makeSeat(net, 'Bob');
    sessions.push(host.session, ann.session, bob.session);
    await connect(host, ann);
    await connect(host, bob);
    return { net, host, ann, bob };
  }
  const count = (seat: { received: LiveTableMessage[] }, type: string) => seat.received.filter((m) => m.type === type).length;

  it('forwards a player roll to the other players but not back to the sender', async () => {
    const { host, ann, bob } = await table();
    ann.session.broadcast(rollMsg(ann.session.senderId, 'Ann rolled 17'));
    await flush(10);
    expect(count(host, 'roll')).toBe(1);
    expect(count(bob, 'roll')).toBe(1);
    expect(count(ann, 'roll')).toBe(0);
  });

  it('relays pings and shared characters too', async () => {
    const { ann, bob } = await table();
    ann.session.broadcast({ type: 'ping', senderId: ann.session.senderId, senderName: 'Ann', x: 1, y: 2, color: '#fff', timestamp: 3 });
    await flush(10);
    expect(count(bob, 'ping')).toBe(1);
  });

  it('drops DM-only messages a player tries to send and never forwards them', async () => {
    const { host, ann, bob } = await table();
    ann.session.broadcast({ type: 'handout_hide', senderId: ann.session.senderId });
    ann.session.broadcast({ type: 'roll_request', senderId: ann.session.senderId, senderName: 'Ann', id: 'r', label: 'x', kind: 'save', abilityOrSkill: 'dex' });
    await flush(10);
    for (const seat of [host, bob]) {
      expect(count(seat, 'handout_hide')).toBe(0);
      expect(count(seat, 'roll_request')).toBe(0);
    }
  });

  it('delivers a message that arrives twice only once', async () => {
    const { host, ann } = await table();
    const msg: LiveTableMessage = { ...rollMsg(ann.session.senderId, 'twice'), msgId: 'fixed-id' };
    ann.session.broadcast(msg);
    ann.session.broadcast(msg);
    await flush(10);
    expect(host.received.filter((m) => m.type === 'roll' && m.text === 'twice')).toHaveLength(1);
  });

  it('host broadcasts reach every player', async () => {
    const { host, ann, bob } = await table();
    host.session.broadcast({ type: 'handout_hide', senderId: host.session.senderId });
    await flush(10);
    expect(count(ann, 'handout_hide')).toBe(1);
    expect(count(bob, 'handout_hide')).toBe(1);
  });
});


describe('stable identity and seats (step 4)', () => {
  it('gives a returning player the same seat and token claim', async () => {
    const net = new FakeNetwork();
    const events: LiveSessionEvent[] = [];
    const host = makeSeat(net, 'DM', { onEvent: (e) => events.push(e) });
    const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    sessions.push(host.session, ann.session);
    await connect(host, ann);
    ann.session.broadcast({ type: 'claim_token', senderId: ann.session.senderId, senderName: 'Ann', combatantId: 'tok-9' });
    await flush();
    const first = host.peers[0];
    expect(first?.claimedTokenId).toBe('tok-9');

    // Ann reloads: old connection dies, a brand new session (new senderId, same player id) accepts a fresh invite
    net.all()[0]?.drop();
    await flush();
    expect(host.peers[0]?.status).toBe('lost');
    ann.session.disconnect();
    const ann2 = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    sessions.push(ann2.session);
    await connect(host, ann2);

    expect(host.peers).toHaveLength(1);
    expect(host.peers[0]?.seatId).toBe(first?.seatId);
    expect(host.peers[0]?.status).toBe('good');
    expect(host.peers[0]?.claimedTokenId).toBe('tok-9');
    expect(events.filter((e) => e.type === 'peer_joined').map((e) => e.type === 'peer_joined' && e.rejoined)).toEqual([false, true]);
    expect(events.some((e) => e.type === 'peer_lost')).toBe(true);
  });

  it('gives two connected players with the same player id separate seats (two tabs of one browser)', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const a = makeSeat(net, 'Tab A', { playerId: 'same' });
    const b = makeSeat(net, 'Tab B', { playerId: 'same' });
    sessions.push(host.session, a.session, b.session);
    await connect(host, a);
    await connect(host, b);
    expect(new Set(host.peers.map((p) => p.seatId)).size).toBe(2);
    expect(host.peers.every((p) => p.status === 'good')).toBe(true);
  });

  it('does not let one player take over another connected player seat', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    const evil = makeSeat(net, 'Mallory', { playerId: 'pl-ann' });
    sessions.push(host.session, ann.session, evil.session);
    await connect(host, ann);
    await connect(host, evil);
    expect(host.peers.map((p) => p.name).sort()).toEqual(['Ann', 'Mallory']);
  });
});
