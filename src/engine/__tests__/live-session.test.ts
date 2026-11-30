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
