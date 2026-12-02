import { afterEach, describe, expect, it } from 'vitest';
import { HOST_ONLY_TYPES, RELAY_TYPES, parseLiveTableMessage } from '../live-protocol';
import { connect, FakeNetwork, flush, makeSeat } from './live-harness';

const sessions: Array<{ disconnect(): void }> = [];
afterEach(() => {
  sessions.splice(0).forEach((s) => s.disconnect());
});

const ok = { type: 'session_marker', senderId: 'dm1', action: 'start', sessionId: 'ses-1', number: 12, title: 'The Ambush', timestamp: 5 };
const count = (seat: { received: Array<{ type: string }> }, type: string) => seat.received.filter((m) => m.type === type).length;

describe('session_marker message', () => {
  it('is host-only and never relayed', () => {
    expect(HOST_ONLY_TYPES.has('session_marker')).toBe(true);
    expect(RELAY_TYPES.has('session_marker')).toBe(false);
  });

  it('parses a valid marker and rejects bad fields', () => {
    expect(parseLiveTableMessage(ok)).toEqual(ok);
    expect(parseLiveTableMessage({ ...ok, action: 'end' })).toEqual({ ...ok, action: 'end' });
    expect(parseLiveTableMessage({ ...ok, action: 'pause' })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, sessionId: '' })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, sessionId: 's'.repeat(500) })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, number: 0 })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, number: 1.5 })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, number: 'twelve' })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, title: 't'.repeat(500) })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, timestamp: 'now' })).toBeNull();
  });

  it('keeps only known fields', () => {
    const msg = parseLiveTableMessage({ ...ok, extra: 'no' });
    expect(msg).not.toHaveProperty('extra');
  });
});

describe('session_marker over the table', () => {
  it('reaches players from the host, and a player cannot send one', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    const bob = makeSeat(net, 'Bob', { playerId: 'pl-bob' });
    sessions.push(host.session, ann.session, bob.session);
    await connect(host, ann);
    await connect(host, bob);
    host.session.broadcast({ type: 'session_marker', senderId: host.session.senderId, action: 'start', sessionId: 's1', number: 3, title: 'T', timestamp: 1 });
    await flush(12);
    expect(count(ann, 'session_marker')).toBe(1);
    expect(count(bob, 'session_marker')).toBe(1);
    ann.session.broadcast({ type: 'session_marker', senderId: ann.session.senderId, action: 'end', sessionId: 's1', number: 3, title: 'T', timestamp: 2 });
    await flush(12);
    expect(count(host, 'session_marker')).toBe(0);
    expect(count(bob, 'session_marker')).toBe(1);
  });
});
