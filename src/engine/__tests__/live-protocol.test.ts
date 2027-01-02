import { afterEach, describe, expect, it } from 'vitest';
import { CHUNK_SLICE, CHUNK_THRESHOLD, CHUNK_TTL_MS, ChunkReassembler, chunkSerialized, parseLiveTableMessage } from '../live-protocol';
import type { CompendiumEntity } from '../../types/compendium';
import { applyPartyStashOps, diffPartyStash } from '../party-stash';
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

  it('checks an automatic hit: names, targets and a short damage formula', () => {
    const activity = { id: 'mm', name: 'Magic Missile', type: 'utility', damageFormula: '3d4 + 3' };
    const msg = { type: 'target_auto', ...base, attackerName: 'Ann', targetIds: ['m1', 'm2'], activity };
    expect(parseLiveTableMessage({ ...msg, extra: 1 })).toEqual(msg);
    expect(parseLiveTableMessage({ ...msg, targetIds: 'm1' })).toBeNull();
    expect(parseLiveTableMessage({ ...msg, activity: { ...activity, damageFormula: undefined } })).toBeNull();
    expect(parseLiveTableMessage({ ...msg, activity: { ...activity, damageFormula: '1d4+'.repeat(40) } })).toBeNull();
  });

  it('only lets image data URLs through as a handout image', () => {
    const handout = { type: 'handout_show', ...base, id: 'h', title: 'Map', summary: '', body: 'b' };
    expect(parseLiveTableMessage({ ...handout, imageDataUrl: 'data:image/png;base64,AAAA' })).not.toBeNull();
    expect(parseLiveTableMessage({ ...handout, imageDataUrl: 'https://evil.example/x.png' })).toBeNull();
    expect(parseLiveTableMessage({ ...handout, imageDataUrl: 'data:text/html;base64,AAAA' })).toBeNull();
  });

  it('cleans the lighting fields of a received map', () => {
    const encounter = { id: 'e', name: 'Fight', round: 1, activeTurnIndex: 0, combatants: [{ id: 'c', name: 'Orc' }], activeEffects: [], log: [] };
    const lights = [
      { id: 'ok', x: 3, y: 4, brightFeet: 20, dimFeet: 9999 },
      { id: 'bad', x: 'a', y: 1, brightFeet: 5, dimFeet: 5 },
      { id: 'far', x: 5000, y: 1, brightFeet: 5, dimFeet: 5 },
      'junk',
      ...Array.from({ length: 200 }, (_, i) => ({ id: `n${i}`, x: 1, y: 1, brightFeet: 1, dimFeet: 1 })),
    ];
    const msg = parseLiveTableMessage({
      type: 'encounter_state',
      ...base,
      encounter: { ...encounter, map: { cols: 10, rows: 10, gridFeet: 5, templates: [], ambientLight: 'dark', lights } },
    });
    const map = (msg as { encounter: { map: { ambientLight?: string; lights: Array<{ id: string; dimFeet: number }> } } }).encounter.map;
    expect(map.ambientLight).toBe('dark');
    expect(map.lights.length).toBeLessThanOrEqual(100);
    expect(map.lights[0]).toMatchObject({ id: 'ok', x: 3, y: 4, brightFeet: 20, dimFeet: 300 });
    expect(map.lights.some((l) => l.id === 'bad' || l.id === 'far')).toBe(false);
    const odd = parseLiveTableMessage({
      type: 'encounter_state',
      ...base,
      encounter: { ...encounter, map: { cols: 10, rows: 10, gridFeet: 5, templates: [], ambientLight: 'pitch' } },
    });
    expect((odd as { encounter: { map: { ambientLight?: string } } }).encounter.map.ambientLight).toBeUndefined();

    const colored = parseLiveTableMessage({
      type: 'encounter_state',
      ...base,
      encounter: {
        ...encounter,
        map: {
          cols: 10,
          rows: 10,
          gridFeet: 5,
          templates: [],
          lights: [
            { id: 'torch', x: 2, y: 2, brightFeet: 20, dimFeet: 20, color: '#FFB347', flicker: true },
            { id: 'bad-color', x: 3, y: 3, brightFeet: 10, dimFeet: 10, color: 'javascript:alert(1)', flicker: 'yes' },
          ],
        },
      },
    });
    const coloredLights = (colored as unknown as { encounter: { map: { lights: Array<Record<string, unknown>> } } }).encounter.map.lights;
    expect(coloredLights[0]).toMatchObject({ id: 'torch', color: '#ffb347', flicker: true });
    expect(coloredLights[1]?.color).toBeUndefined();
    expect(coloredLights[1]?.flicker).toBeUndefined();
  });

  it('keeps initiativeRolled only when it is a real boolean', () => {
    const encounter = { id: 'e', name: 'Fight', round: 1, activeTurnIndex: 0, combatants: [{ id: 'c', name: 'Orc' }], activeEffects: [], log: [] };
    const read = (v: unknown) => (parseLiveTableMessage({ type: 'encounter_state', ...base, encounter: { ...encounter, initiativeRolled: v } }) as { encounter: { initiativeRolled?: unknown } }).encounter.initiativeRolled;
    expect(read(true)).toBe(true);
    expect(read(false)).toBe(false);
    expect(read('yes')).toBeUndefined();
    expect(read(1)).toBeUndefined();
    expect((parseLiveTableMessage({ type: 'encounter_state', ...base, encounter }) as { encounter: object }).encounter).not.toHaveProperty('initiativeRolled');
  });

  it('checks the shape of nested payloads', () => {
    const encounter = { id: 'e', name: 'Fight', round: 1, activeTurnIndex: 0, combatants: [{ id: 'c', name: 'Orc' }], activeEffects: [], log: [] };
    expect(parseLiveTableMessage({ type: 'encounter_state', ...base, encounter })).not.toBeNull();
    expect(parseLiveTableMessage({ type: 'encounter_state', ...base, encounter: { ...encounter, combatants: 'many' } })).toBeNull();
    expect(parseLiveTableMessage({ type: 'encounter_state', ...base, encounter: { ...encounter, combatants: [{ id: 1 }] } })).toBeNull();
    expect(parseLiveTableMessage({ type: 'character_share', ...base, character: { name: 'x' } })).toBeNull();
    expect(parseLiveTableMessage({ type: 'token_move', ...base, combatantId: 'c', x: 1, y: '2' })).toBeNull();
    expect(parseLiveTableMessage({ type: 'token_move', ...base, combatantId: 'c', x: 1, y: 2, releaseGrapples: true })).toMatchObject({ type: 'token_move', combatantId: 'c', x: 1, y: 2, releaseGrapples: true });
    expect(parseLiveTableMessage({ type: 'token_move', ...base, combatantId: 'c', x: 1, y: 2, releaseGrapples: 'yes' })).toBeNull();
    expect(parseLiveTableMessage({ type: 'token_mount', ...base, combatantId: 'c1', mountId: 'h1', extra: 1 })).toEqual({
      type: 'token_mount',
      ...base,
      combatantId: 'c1',
      mountId: 'h1',
    });
    expect(parseLiveTableMessage({ type: 'token_mount', ...base, combatantId: 'c1' })).toEqual({
      type: 'token_mount',
      ...base,
      combatantId: 'c1',
    });
    expect(parseLiveTableMessage({ type: 'token_mount', ...base, combatantId: 'c1', mountId: 'h1', mountControl: 'controlled' })).toEqual({
      type: 'token_mount',
      ...base,
      combatantId: 'c1',
      mountId: 'h1',
      mountControl: 'controlled',
    });
    expect(parseLiveTableMessage({ type: 'token_mount', ...base, combatantId: 'c1', mountId: 'h1', mountControl: 'flying' })).toBeNull();
    expect(parseLiveTableMessage({ type: 'token_mount', ...base, combatantId: 'c1', mountId: 123 })).toBeNull();
    expect(parseLiveTableMessage({ type: 'token_mount', ...base, combatantId: 'c'.repeat(200) })).toBeNull();
    expect(
      parseLiveTableMessage({
        type: 'token_move',
        ...base,
        combatantId: 'c',
        x: 4,
        y: 2,
        path: [
          { x: 1, y: 1 },
          { x: 2, y: 3 },
          { x: 4, y: 2 },
        ],
      })
    ).toMatchObject({
      type: 'token_move',
      combatantId: 'c',
      x: 4,
      y: 2,
      path: [
        { x: 1, y: 1 },
        { x: 2, y: 3 },
        { x: 4, y: 2 },
      ],
    });
    expect(parseLiveTableMessage({ type: 'token_move', ...base, combatantId: 'c', x: 1, y: 2, path: 'bad' })).toBeNull();
    expect(parseLiveTableMessage({ type: 'token_move', ...base, combatantId: 'c', x: 1, y: 2, path: [{ x: 1.5, y: 2 }] })).toBeNull();
    expect(parseLiveTableMessage({ type: 'token_move', ...base, combatantId: 'c', x: 1, y: 2, path: [{ x: -1, y: 0 }] })).toBeNull();
    expect(parseLiveTableMessage({ type: 'token_move', ...base, combatantId: 'c', x: 1, y: 2, path: [{ x: 0, y: 201 }] })).toBeNull();
    expect(
      parseLiveTableMessage({
        type: 'token_move',
        ...base,
        combatantId: 'c',
        x: 1,
        y: 2,
        path: Array.from({ length: 21 }, (_, i) => ({ x: i, y: 0 })),
      })
    ).toBeNull();
    expect(parseLiveTableMessage({ type: 'target_heal', ...base, targetIds: [1], amount: 3, sourceName: 's' })).toBeNull();
    expect(parseLiveTableMessage({ type: 'target_heal', ...base, targetIds: ['c1'], amount: -5, sourceName: 's' })).toBeNull();
    expect(parseLiveTableMessage({ type: 'target_heal', ...base, targetIds: ['c1'], amount: 1e308, sourceName: 's' })).toBeNull();
    expect(parseLiveTableMessage({ type: 'target_heal', ...base, targetIds: ['c1'], amount: 12, sourceName: 'Cure Wounds' })).not.toBeNull();
    expect(parseLiveTableMessage({ type: 'target_auto', ...base, attackerName: 'Ann', targetIds: ['m1'], activity: { id: 'a', name: 'Boom', type: 'utility', damageFormula: '999d6' } })).toBeNull();
    expect(parseLiveTableMessage({ type: 'party_stash_sync', ...base, partyLootGp: -10, partyStash: [] })).toBeNull();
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

describe('received darkvision', () => {
  const enc = (c: Record<string, unknown>) => ({
    id: 'e', name: 'E', round: 1, activeTurnIndex: 0, activeEffects: [], log: [], combatants: [{ id: 'a', name: 'A', hp: { current: 1, max: 1, temp: 0 }, ...c }],
  });
  const read = (v: unknown) => {
    const msg = parseLiveTableMessage({ type: 'encounter_state', ...base, timestamp: 1, encounter: enc({ darkvisionFeet: v }) }) as unknown as { encounter: { combatants: Array<Record<string, unknown>> } };
    return msg.encounter.combatants[0];
  };
  it('keeps a valid number (capped to 300, steps of 5) and drops anything else', () => {
    expect(read(60)?.['darkvisionFeet']).toBe(60);
    expect(read(9999)?.['darkvisionFeet']).toBe(300);
    expect(read(62)?.['darkvisionFeet']).toBe(60);
    for (const bad of ['60', -5, 0, null, NaN, {}]) expect(read(bad)).not.toHaveProperty('darkvisionFeet');
  });

  it('sanitizes movementUsedFeet on received combatants', () => {
    const readUsed = (v: unknown) => {
      const msg = parseLiveTableMessage({ type: 'encounter_state', ...base, timestamp: 1, encounter: enc({ movementUsedFeet: v }) }) as unknown as { encounter: { combatants: Array<Record<string, unknown>> } };
      return msg.encounter.combatants[0];
    };
    expect(readUsed(15)?.['movementUsedFeet']).toBe(15);
    expect(readUsed(0)?.['movementUsedFeet']).toBe(0);
    expect(readUsed(9999)?.['movementUsedFeet']).toBe(1000);
    for (const bad of ['15', -5, null, NaN, {}]) expect(readUsed(bad)).not.toHaveProperty('movementUsedFeet');
  });
});

describe('live shop messages', () => {
  it('validates shop_show, shop_hide, and shop_buy_request and rejects malformed payloads', () => {
    const show = parseLiveTableMessage({
      type: 'shop_show',
      ...base,
      shopId: 'shop-1',
      name: 'Harbor Smithy',
      priceModPct: 10,
      items: [{ id: 'it-1', name: 'Dagger', category: 'weapon', priceGp: 2, stock: 3, rarity: 'common', notes: 'Sharp' }],
    });
    expect(show && show.type === 'shop_show' ? show.items[0]?.name : '').toBe('Dagger');
    expect(parseLiveTableMessage({ type: 'shop_show', ...base, shopId: 'shop-1', name: 'X', priceModPct: 0, items: [{ id: 'i', name: 'N', category: 'c', priceGp: -1, stock: 1 }] })).toBeNull();
    expect(parseLiveTableMessage({ type: 'shop_show', ...base, shopId: 'shop-1', name: 'X', priceModPct: 0, items: [{ id: 'i', name: 'N', category: 'c', priceGp: 5, stock: 1.5 }] })).toBeNull();

    expect(parseLiveTableMessage({ type: 'shop_hide', senderId: 'p1' })).toEqual({ type: 'shop_hide', senderId: 'p1' });

    const req = parseLiveTableMessage({
      type: 'shop_buy_request',
      ...base,
      shopId: 'shop-1',
      itemId: 'it-1',
      itemName: 'Dagger',
      priceGp: 2,
    });
    expect(req && req.type === 'shop_buy_request' ? req.priceGp : -1).toBe(2);
    expect(parseLiveTableMessage({ type: 'shop_buy_request', ...base, shopId: 'shop-1', itemId: 'it-1', itemName: 'Dagger', priceGp: -5 })).toBeNull();
  });

  it('blocks player-sent shop_show and shop_hide and delivers shop_buy_request only to the host', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann');
    const bob = makeSeat(net, 'Bob');
    sessions.push(host.session, ann.session, bob.session);
    await connect(host, ann);
    await connect(host, bob);

    ann.session.broadcast({ type: 'shop_show', senderId: ann.session.senderId, senderName: 'Ann', shopId: 's', name: 'Fake', priceModPct: 0, items: [] });
    ann.session.broadcast({ type: 'shop_hide', senderId: ann.session.senderId });
    ann.session.broadcast({ type: 'shop_buy_request', senderId: ann.session.senderId, senderName: 'Ann', shopId: 's1', itemId: 'i1', itemName: 'Rope', priceGp: 1 });
    await flush();

    expect(host.received.some((m) => m.type === 'shop_show')).toBe(false);
    expect(host.received.some((m) => m.type === 'shop_hide')).toBe(false);
    expect(host.received.some((m) => m.type === 'shop_buy_request')).toBe(true);
    expect(bob.received.some((m) => m.type === 'shop_buy_request')).toBe(false);
  });
});

describe('party stash ops', () => {
  const item = { id: 's1', name: 'Rope', category: 'gear', quantity: 2, activities: [], entries: [] };
  it('diffs and applies so two edits made at the same moment both survive', () => {
    const start = [{ ...item, id: 'a', name: 'Arrows', quantity: 5 }] as unknown as CompendiumEntity[];
    const mine = diffPartyStash(start, [...start, item] as never[]);
    const theirs = diffPartyStash(start, [{ ...start[0]!, quantity: 3 }] as never[]);
    expect(mine).toEqual([{ id: 's1', name: 'Rope', category: 'gear', delta: 2, item }]);
    expect(theirs).toEqual([{ id: 'a', name: 'Arrows', category: 'gear', delta: -2 }]);
    const merged = applyPartyStashOps(applyPartyStashOps(start, theirs), mine);
    expect(merged.map((e) => [e.name, e.quantity]).sort()).toEqual([['Arrows', 3], ['Rope', 2]]);
    expect(applyPartyStashOps(start, [{ id: 'a', name: 'Arrows', category: 'gear', delta: -5 }])).toEqual([]);
  });

  it('validates ops in a party_stash_sync', () => {
    const ok = { type: 'party_stash_sync', ...base, partyLootGp: 1, partyStash: [], ops: [{ id: 'a', name: 'A', category: 'gear', delta: 1 }] };
    expect(parseLiveTableMessage(ok)).toMatchObject({ ops: [{ id: 'a', delta: 1 }] });
    expect(parseLiveTableMessage({ ...ok, ops: [{ id: 'a', name: 'A', category: 'gear', delta: 1.5 }] })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, ops: 'x' })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, ops: undefined })).not.toBeNull();
    expect(parseLiveTableMessage({ ...ok, goldDelta: -25.5 })).toMatchObject({ goldDelta: -25.5 });
    expect(parseLiveTableMessage({ ...ok, goldDelta: 1e12 })).toBeNull();
    expect(parseLiveTableMessage({ ...ok, goldDelta: 'x' })).toBeNull();
    const req = { type: 'party_stash_request', ...base, partyLootGp: 10, ops: [{ id: 'a', name: 'A', category: 'gear', delta: 2 }], goldDelta: -5 };
    expect(parseLiveTableMessage(req)).toMatchObject({ type: 'party_stash_request', ops: [{ id: 'a', delta: 2 }], goldDelta: -5 });
    expect(parseLiveTableMessage({ ...req, ops: 'bad' })).toBeNull();
    expect(parseLiveTableMessage({ ...req, partyLootGp: -1 })).toBeNull();
  });
});