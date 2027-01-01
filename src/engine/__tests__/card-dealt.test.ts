import { afterEach, describe, expect, it } from 'vitest';
import { HOST_ONLY_TYPES, RELAY_TYPES, parseLiveTableMessage } from '../live-protocol';
import { connect, FakeNetwork, flush, makeSeat } from './live-harness';

const sessions: Array<{ disconnect(): void }> = [];
afterEach(() => {
  sessions.splice(0).forEach((s) => s.disconnect());
});

const base = { senderId: 'dm1', senderName: 'DM', timestamp: 5 };
const wait = () => new Promise((r) => setTimeout(r, 40));
const count = (seat: { received: Array<{ type: string }> }, type: string) => seat.received.filter((m) => m.type === type).length;

describe('card_dealt message', () => {
  it('is host-only and never relayed', () => {
    expect(HOST_ONLY_TYPES.has('card_dealt')).toBe(true);
    expect(RELAY_TYPES.has('card_dealt')).toBe(false);
  });

  it('parses a valid card and rejects bad fields', () => {
    const ok = { type: 'card_dealt', ...base, to: 'pl-ann', deckName: 'Fate', card: { name: 'The Sun', text: 'Warmth.' } };
    expect(parseLiveTableMessage(ok)).toEqual(ok);
    expect(parseLiveTableMessage({ ...ok, to: '' })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, to: undefined })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, card: 'The Sun' })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, card: { name: '' } })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, card: { name: 'x'.repeat(500) } })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, card: { name: 'x', text: 'y'.repeat(900) } })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, deckName: 7 })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, timestamp: 'now' })).toBeNull();
  });

  it('keeps only known card fields', () => {
    const msg = parseLiveTableMessage({ type: 'card_dealt', ...base, to: 'p', deckName: 'D', card: { name: 'A', extra: 'no' } });
    expect(msg).toMatchObject({ card: { name: 'A' } });
    expect((msg as unknown as { card: Record<string, unknown> }).card).not.toHaveProperty('extra');
  });
});

describe('card_dealt privacy', () => {
  it('over WebRTC: the dealt card reaches only the named player', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    const bob = makeSeat(net, 'Bob', { playerId: 'pl-bob' });
    sessions.push(host.session, ann.session, bob.session);
    await connect(host, ann);
    await connect(host, bob);
    const annSeatId = host.peers.find((p) => p.name === 'Ann')?.seatId ?? '';
    host.session.sendTo(annSeatId, { type: 'card_dealt', senderId: host.session.senderId, senderName: 'DM', to: annSeatId, deckName: 'Fate', card: { name: 'The Sun' }, timestamp: 1 });
    await flush(12);
    expect(count(ann, 'card_dealt')).toBe(1);
    expect(count(bob, 'card_dealt')).toBe(0);
  });

  it('over WebRTC: a player cannot deal cards; the host drops it and Bob never hears it', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    const bob = makeSeat(net, 'Bob', { playerId: 'pl-bob' });
    sessions.push(host.session, ann.session, bob.session);
    await connect(host, ann);
    await connect(host, bob);
    ann.session.broadcast({ type: 'card_dealt', senderId: ann.session.senderId, senderName: 'Ann', to: 'pl-bob', deckName: 'Fate', card: { name: 'Fake' }, timestamp: 1 });
    await flush(12);
    expect(count(host, 'card_dealt')).toBe(0);
    expect(count(bob, 'card_dealt')).toBe(0);
  });

  it('over BroadcastChannel (every tab hears everything): only the addressee is handed the card', async () => {
    if (typeof BroadcastChannel === 'undefined') return;
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    const bob = makeSeat(net, 'Bob', { playerId: 'pl-bob' });
    sessions.push(host.session, ann.session, bob.session);
    const room = host.session.startLocalRoom('host', 'CARDS1', 'DM');
    ann.session.startLocalRoom('player', room, 'Ann');
    bob.session.startLocalRoom('player', room, 'Bob');
    await wait();
    host.session.broadcast({ type: 'card_dealt', senderId: host.session.senderId, senderName: 'DM', to: 'pl-bob', deckName: 'Fate', card: { name: 'The Moon' }, timestamp: 2 });
    await wait();
    expect(count(bob, 'card_dealt')).toBe(1);
    expect(count(ann, 'card_dealt')).toBe(0);
    expect(count(host, 'card_dealt')).toBe(0);
  });
});
