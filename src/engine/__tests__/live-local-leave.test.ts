import { afterEach, describe, expect, it } from 'vitest';
import { parseLiveTableMessage } from '../live-protocol';
import { FakeNetwork, makeSeat } from './live-harness';

const sessions: Array<{ disconnect(): void }> = [];
afterEach(() => {
  sessions.splice(0).forEach((s) => s.disconnect());
});

const wait = () => new Promise((r) => setTimeout(r, 40));
const names = (seat: { peers: Array<{ name: string }> }) => seat.peers.map((p) => p.name).sort();

describe('same-computer rooms: a leaving tab', () => {
  it('parses leave with only a sender', () => {
    expect(parseLiveTableMessage({ type: 'leave', senderId: 'peer-a' })).toEqual({ type: 'leave', senderId: 'peer-a' });
    expect(parseLiveTableMessage({ type: 'leave' })).toBeNull();
  });

  it('drops out of the peer list on disconnect or page close, and a reload shows one seat, not two', async () => {
    if (typeof BroadcastChannel === 'undefined') return;
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    const bob = makeSeat(net, 'Bob', { playerId: 'pl-bob' });
    sessions.push(host.session, ann.session, bob.session);
    const room = host.session.startLocalRoom('host', 'LEAVE1', 'DM');
    ann.session.startLocalRoom('player', room, 'Ann');
    bob.session.startLocalRoom('player', room, 'Bob');
    await wait();
    expect(names(host)).toEqual(['Ann', 'Bob']);

    // Bob's page closes (pagehide): the others forget him
    bob.session.announceLeave();
    await wait();
    expect(names(host)).toEqual(['Ann']);
    expect(names(ann)).toEqual(['DM']);
    bob.session.disconnect(); // the closed page's session is gone (left open, it would greet the next joiner again)

    // Ann's tab reloads: the old session disconnects, a new one joins under a new sender id
    ann.session.disconnect();
    const annAgain = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    sessions.push(annAgain.session);
    annAgain.session.startLocalRoom('player', room, 'Ann');
    await wait();
    expect(names(host)).toEqual(['Ann']);
  });
});
