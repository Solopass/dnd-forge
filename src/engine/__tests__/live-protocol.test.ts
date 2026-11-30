import { afterEach, describe, expect, it } from 'vitest';
import { CHUNK_SLICE, CHUNK_THRESHOLD, CHUNK_TTL_MS, ChunkReassembler, chunkSerialized, parseLiveTableMessage } from '../live-protocol';
import { connect, FakeNetwork, flush, makeSeat } from './live-harness';

const sessions: Array<{ disconnect(): void }> = [];
afterEach(() => {
  sessions.splice(0).forEach((s) => s.disconnect());
});

const base = { senderId: 'peer-1', senderName: 'Ann' };

describe('parseLiveTableMessage', () => {
  it('accepts a well-formed message and drops unknown fields', () => {
    const msg = parseLiveTableMessage({ type: 'roll', ...base, text: 'hi', tone: 'roll', timestamp: 5, evil: '<script>' });
    expect(msg).toEqual({ type: 'roll', senderId: 'peer-1', senderName: 'Ann', text: 'hi', tone: 'roll', timestamp: 5 });
  });

  it('rejects non-objects, unknown types and missing sender ids', () => {
    expect(parseLiveTableMessage(null)).toBeNull();
    expect(parseLiveTableMessage('roll')).toBeNull();
    expect(parseLiveTableMessage([])).toBeNull();
    expect(parseLiveTableMessage({ type: 'nope', senderId: 'a' })).toBeNull();
    expect(parseLiveTableMessage({ type: 'roll', text: 'x', tone: 'roll', timestamp: 1, senderName: 'A' })).toBeNull();
  });

  it('rejects wrong field types and oversize strings', () => {
    expect(parseLiveTableMessage({ type: 'roll', ...base, text: 5, tone: 'roll', timestamp: 1 })).toBeNull();
    expect(parseLiveTableMessage({ type: 'roll', ...base, text: 'x', tone: 'weird', timestamp: 1 })).toBeNull();
    expect(parseLiveTableMessage({ type: 'roll', ...base, text: 'x', tone: 'roll', timestamp: Number.NaN })).toBeNull();
    expect(parseLiveTableMessage({ type: 'roll', ...base, senderName: 'n'.repeat(500), text: 'x', tone: 'roll', timestamp: 1 })).toBeNull();
    expect(parseLiveTableMessage({ type: 'roll', ...base, text: 't'.repeat(9000), tone: 'roll', timestamp: 1 })).toBeNull();
  });

  it('only lets image data URLs through as a handout image', () => {
    const handout = { type: 'handout_show', ...base, id: 'h', title: 'Map', summary: '', body: 'b' };
    expect(parseLiveTableMessage({ ...handout, imageDataUrl: 'data:image/png;base64,AAAA' })).not.toBeNull();
    expect(parseLiveTableMessage({ ...handout, imageDataUrl: 'https://evil.example/x.png' })).toBeNull();
    expect(parseLiveTableMessage({ ...handout, imageDataUrl: 'data:text/html;base64,AAAA' })).toBeNull();
  });

  it('checks the shape of nested payloads', () => {
    const encounter = { id: 'e', name: 'Fight', round: 1, activeTurnIndex: 0, combatants: [{ id: 'c', name: 'Orc' }], activeEffects: [], log: [] };
    expect(parseLiveTableMessage({ type: 'encounter_state', ...base, encounter })).not.toBeNull();
    expect(parseLiveTableMessage({ type: 'encounter_state', ...base, encounter: { ...encounter, combatants: 'many' } })).toBeNull();
    expect(parseLiveTableMessage({ type: 'encounter_state', ...base, encounter: { ...encounter, combatants: [{ id: 1 }] } })).toBeNull();
    expect(parseLiveTableMessage({ type: 'character_share', ...base, character: { name: 'x' } })).toBeNull();
    expect(parseLiveTableMessage({ type: 'token_move', ...base, combatantId: 'c', x: 1, y: '2' })).toBeNull();
    expect(parseLiveTableMessage({ type: 'target_heal', ...base, targetIds: [1], amount: 3, sourceName: 's' })).toBeNull();
  });

  it('validates chunk envelopes', () => {
    expect(parseLiveTableMessage({ type: 'chunk', senderId: 'a', chunkId: 'c', index: 0, total: 2, data: 'x' })).not.toBeNull();
    expect(parseLiveTableMessage({ type: 'chunk', senderId: 'a', chunkId: 'c', index: 2, total: 2, data: 'x' })).toBeNull();
    expect(parseLiveTableMessage({ type: 'chunk', senderId: 'a', chunkId: 'c', index: 0, total: 99999, data: 'x' })).toBeNull();
  });
});

describe('chunking', () => {
  it('leaves small messages alone and splits big ones into slices that reassemble exactly', () => {
    expect(chunkSerialized('{"a":1}', 'p', 'c1')).toEqual(['{"a":1}']);
    const big = JSON.stringify({ data: 'x'.repeat(CHUNK_THRESHOLD * 3) });
    const parts = chunkSerialized(big, 'p', 'c2');
    expect(parts.length).toBeGreaterThan(3);
    expect(Math.max(...parts.map((p) => p.length))).toBeLessThan(CHUNK_SLICE + 400);
    const re = new ChunkReassembler();
    let out: string | null = null;
    // out of order delivery
    for (const raw of [...parts].reverse()) out = re.accept(JSON.parse(raw)) ?? out;
    expect(out).toBe(big);
    expect(re.pending).toBe(0);
  });

  it('ignores duplicate chunks and drops incomplete messages after 30 seconds', () => {
    let now = 1000;
    const re = new ChunkReassembler(() => now);
    const parts = chunkSerialized('y'.repeat(CHUNK_THRESHOLD * 2), 'p', 'c3').map((p) => JSON.parse(p));
    expect(re.accept(parts[0])).toBeNull();
    expect(re.accept(parts[0])).toBeNull();
    expect(re.pending).toBe(1);
    now += CHUNK_TTL_MS + 1;
    re.sweep();
    expect(re.pending).toBe(0);
  });

  it('delivers a handout with a large image across the fake data channel in small frames', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann');
    sessions.push(host.session, ann.session);
    await connect(host, ann);

    const image = `data:image/png;base64,${'A'.repeat(200_000)}`;
    host.session.broadcast({ type: 'handout_show', senderId: host.session.senderId, senderName: 'DM', id: 'h1', title: 'Map', summary: '', body: 'b', imageDataUrl: image });
    await flush(20);
    const got = ann.received.find((m) => m.type === 'handout_show');
    expect(got && got.type === 'handout_show' ? got.imageDataUrl : '').toBe(image);
    const frames = net.all().flatMap((l) => l.sent);
    expect(Math.max(...frames.map((f) => f.length))).toBeLessThan(CHUNK_THRESHOLD);
  });

  it('ignores garbage sent over a link', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann');
    sessions.push(host.session, ann.session);
    await connect(host, ann);
    const before = host.received.length;
    const link = net.all().find((l) => l.peer && l.handlers) ;
    link?.peer?.handlers.onMessage('not json');
    link?.peer?.handlers.onMessage(JSON.stringify({ type: 'roll', senderId: 'x' }));
    link?.peer?.handlers.onMessage(JSON.stringify({ type: 'chunk', senderId: 'x', chunkId: 'c', index: 0, total: 3, data: 'zz' }));
    await flush();
    expect(host.received.length).toBe(before);
  });
});
