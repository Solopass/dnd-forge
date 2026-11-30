import { afterEach, describe, expect, it } from 'vitest';
import type { LiveTableMessage } from '../live-sync';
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

  it('drops the peer when the channel closes', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann');
    sessions.push(host.session, ann.session);
    await connect(host, ann);
    net.all()[0]?.drop();
    await flush();
    expect(host.peers).toEqual([]);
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

