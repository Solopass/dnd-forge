import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LiveSessionEvent, LiveTableMessage } from '../live-sync';
import { HEARTBEAT_MS } from '../live-sync';
import { connect, FakeNetwork, flush, makeSeat } from './live-harness';

const sessions: Array<{ disconnect(): void }> = [];
afterEach(() => {
  sessions.splice(0).forEach((s) => s.disconnect());
  vi.useRealTimers();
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

describe('health and reconnect (step 5)', () => {
  async function pair(supportsRestart = false) {
    vi.useFakeTimers();
    const net = new FakeNetwork();
    net.supportsRestart = supportsRestart;
    const events: LiveSessionEvent[] = [];
    const playerEvents: LiveSessionEvent[] = [];
    const host = makeSeat(net, 'DM', { onEvent: (e) => events.push(e) });
    const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann', onEvent: (e) => playerEvents.push(e) });
    sessions.push(host.session, ann.session);
    await connect(host, ann);
    return { net, host, ann, events, playerEvents };
  }

  it('measures round-trip time with a heartbeat and shows the peer as good', async () => {
    const { host, ann } = await pair();
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS + 50);
    expect(host.peers[0]?.rttMs).toBeDefined();
    expect(host.peers[0]?.status).toBe('good');
    expect(ann.peers[0]?.rttMs).toBeDefined();
  });

  it('does not deliver heartbeats to the app', async () => {
    const { host, ann } = await pair();
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 3);
    expect(host.received.some((m) => m.type === 'heartbeat')).toBe(false);
    expect(ann.received.some((m) => m.type === 'heartbeat')).toBe(false);
  });

  it('turns slow, then lost, when the network goes silent, and both sides are told', async () => {
    const { net, host, ann, events, playerEvents } = await pair();
    for (const l of net.all()) l.blackhole = true;
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 3 + 100);
    expect(host.peers[0]?.status).toBe('slow');
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 2);
    expect(host.peers[0]?.status).toBe('lost');
    expect(events.some((e) => e.type === 'peer_lost')).toBe(true);
    expect(ann.peers[0]?.status).toBe('lost');
    expect(playerEvents.some((e) => e.type === 'host_lost')).toBe(true);
  });

  it('keeps the lost seat so a rejoin invite restores it', async () => {
    const { net, host, ann } = await pair();
    const seatId = host.peers[0]?.seatId;
    for (const l of net.all()) l.blackhole = true;
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 4);
    expect(host.peers[0]?.status).toBe('lost');
    const ann2 = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    sessions.push(ann2.session);
    ann.session.disconnect();
    await connect(host, ann2);
    expect(host.peers).toHaveLength(1);
    expect(host.peers[0]?.seatId).toBe(seatId);
    expect(host.peers[0]?.status).toBe('good');
  });

  it('tries an ICE restart over the open channel when the browser reports failed, and recovers', async () => {
    const { net, host, events } = await pair(true);
    // the host's link is the one created first (the createOffer side)
    const first = net.all()[0];
    first?.setState('failed');
    await vi.advanceTimersByTimeAsync(50);
    expect(first?.restarts).toBeGreaterThanOrEqual(1);
    expect(host.peers[0]?.status).toBe('good');
    expect(events.some((e) => e.type === 'peer_recovered')).toBe(true);
    expect(events.some((e) => e.type === 'peer_lost')).toBe(false);
  });

  it('gives up when the restart gets no answer', async () => {
    const { net, host, events } = await pair(true);
    for (const l of net.all()) l.blackhole = true;
    net.all()[0]?.setState('failed');
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 5);
    expect(host.peers[0]?.status).toBe('lost');
    expect(events.some((e) => e.type === 'peer_lost')).toBe(true);
  });

  it('runs no timers once the session is disconnected', async () => {
    const { host, ann } = await pair();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    host.session.disconnect();
    ann.session.disconnect();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('runs no timers before any link is open', () => {
    vi.useFakeTimers();
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    sessions.push(host.session);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('join events', () => {
  it('reports a join once even when the player says hello again on the same link', async () => {
    const net = new FakeNetwork();
    const events: LiveSessionEvent[] = [];
    const host = makeSeat(net, 'DM', { onEvent: (e) => events.push(e) });
    const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    sessions.push(host.session, ann.session);
    await connect(host, ann);
    ann.session.broadcast({ type: 'hello', senderId: ann.session.senderId, senderName: 'Ann', role: 'player', playerId: 'pl-ann' });
    await flush(10);
    const joins = events.filter((e) => e.type === 'peer_joined');
    expect(joins).toHaveLength(1);
    expect(joins[0]?.type === 'peer_joined' && joins[0].rejoined).toBe(false);
  });
});

describe('full-state resync (step 6)', () => {
  const encounter = { id: 'e1', name: 'Goblin ambush', round: 2, activeTurnIndex: 1, combatants: [{ id: 'c1', name: 'Goblin' }], activeEffects: [], log: [] };

  it('tells the host when a player joins and when one asks for a resync, and hands over the seat claim', async () => {
    const net = new FakeNetwork();
    const events: LiveSessionEvent[] = [];
    const host = makeSeat(net, 'DM', { onEvent: (e) => events.push(e) });
    const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    sessions.push(host.session, ann.session);
    const { peerId } = await connect(host, ann);
    const joined = events.find((e) => e.type === 'peer_joined');
    expect(joined && joined.type === 'peer_joined' ? joined.peerId : '').toBe(peerId);

    ann.session.broadcast({ type: 'claim_token', senderId: ann.session.senderId, senderName: 'Ann', combatantId: 'c1' });
    ann.session.broadcast({ type: 'resync_request', senderId: ann.session.senderId, senderName: 'Ann' });
    await flush(10);
    const asked = events.find((e) => e.type === 'resync_requested');
    expect(asked && asked.type === 'resync_requested' ? asked.peerId : '').toBe(peerId);
    expect(host.session.getSeat(peerId)?.claimedTokenId).toBe('c1');
    expect(host.received.some((m) => m.type === 'resync_request')).toBe(false);
  });

  it('delivers a snapshot to exactly one player, including a big battlemap image in chunks', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann');
    const bob = makeSeat(net, 'Bob');
    sessions.push(host.session, ann.session, bob.session);
    const { peerId } = await connect(host, ann);
    await connect(host, bob);
    const image = `data:image/png;base64,${'B'.repeat(120_000)}`;
    host.session.sendTo(peerId, {
      type: 'snapshot',
      senderId: host.session.senderId,
      senderName: 'DM',
      encounter: { ...encounter, map: { imageDataUrl: image, cols: 20, rows: 12, gridFeet: 5, templates: [] } } as never,
      campaignId: 'camp',
      packs: [],
      partyLootGp: 12,
      partyStash: [],
      handout: { id: 'h', title: 'Letter', summary: '', body: 'Dear Ann' },
      yourClaim: 'c1',
    });
    await flush(30);
    const snap = ann.received.find((m) => m.type === 'snapshot');
    expect(snap && snap.type === 'snapshot' ? snap.encounter.map?.imageDataUrl : '').toBe(image);
    expect(snap && snap.type === 'snapshot' ? snap.yourClaim : '').toBe('c1');
    expect(snap && snap.type === 'snapshot' ? snap.handout?.title : '').toBe('Letter');
    expect(bob.received.some((m) => m.type === 'snapshot')).toBe(false);
  });

  it('refuses a snapshot a player tries to send', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann');
    const bob = makeSeat(net, 'Bob');
    sessions.push(host.session, ann.session, bob.session);
    await connect(host, ann);
    await connect(host, bob);
    ann.session.broadcast({ type: 'snapshot', senderId: ann.session.senderId, senderName: 'Ann', encounter: encounter as never, campaignId: 'x', packs: [], partyLootGp: 0, partyStash: [], handout: null, yourClaim: null });
    await flush(10);
    expect(host.received.some((m) => m.type === 'snapshot')).toBe(false);
    expect(bob.received.some((m) => m.type === 'snapshot')).toBe(false);
  });

  it('rejects a malformed snapshot', async () => {
    const { parseLiveTableMessage } = await import('../live-protocol');
    const good = { type: 'snapshot', senderId: 'h', senderName: 'DM', encounter, campaignId: 'c', packs: [], partyLootGp: 0, partyStash: [], handout: null, yourClaim: null };
    expect(parseLiveTableMessage(good)).not.toBeNull();
    expect(parseLiveTableMessage({ ...good, packs: [{ owner: 1 }] })).toBeNull();
    expect(parseLiveTableMessage({ ...good, handout: { id: 1 } })).toBeNull();
    expect(parseLiveTableMessage({ ...good, encounter: { id: 'x' } })).toBeNull();
  });
});

describe('connection diagnostics (step 8)', () => {
  it('reports which route the link takes once it is open', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann');
    sessions.push(host.session, ann.session);
    await connect(host, ann);
    await flush(10);
    expect(host.peers[0]?.path).toBe('same-network');
    expect(ann.peers[0]?.path).toBe('same-network');
  });

  it('reports a relayed route', async () => {
    const net = new FakeNetwork();
    net.pathForNewLinks = 'relayed';
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann');
    sessions.push(host.session, ann.session);
    await connect(host, ann);
    await flush(10);
    expect(host.peers[0]?.path).toBe('relayed');
  });

  it('marks an invite as failed when the networks cannot reach each other, and clears it when a link opens', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann');
    sessions.push(host.session, ann.session);
    const inv = await host.session.createWebRtcInvite('DM');
    expect(host.session.getState().failed).toBe(false);
    net.all()[0]?.setState('failed');
    expect(host.session.getState().failed).toBe(true);
    expect(host.session.getState().invites[0]?.status).toBe('failed');
    const { replyCode } = await ann.session.acceptWebRtcInvite((await host.session.createWebRtcInvite('DM')).inviteCode, 'Ann');
    await host.session.completeWebRtcReply(replyCode);
    await flush();
    expect(host.session.getState().failed).toBe(false);
    expect(inv.peerId).toBeTruthy();
  });
});

describe('kicking a player (step 10)', () => {
  it('tells the player, closes the link, forgets the seat and leaves the others connected', async () => {
    const net = new FakeNetwork();
    const playerEvents: LiveSessionEvent[] = [];
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann', onEvent: (e) => playerEvents.push(e) });
    const bob = makeSeat(net, 'Bob', { playerId: 'pl-bob' });
    sessions.push(host.session, ann.session, bob.session);
    await connect(host, ann);
    await connect(host, bob);
    const annSeat = host.peers.find((p) => p.name === 'Ann')?.seatId ?? '';
    expect(host.session.kickSeat(annSeat)).toBe(true);
    await flush(10);
    expect(host.peers.map((p) => p.name)).toEqual(['Bob']);
    expect(playerEvents.some((e) => e.type === 'kicked')).toBe(true);
    expect(ann.session.getState().role).toBe('idle');
    // Bob is untouched and still hears the DM
    host.session.broadcast({ type: 'handout_hide', senderId: host.session.senderId });
    await flush(10);
    expect(bob.received.some((m) => m.type === 'handout_hide')).toBe(true);
    expect(host.session.kickSeat('nobody')).toBe(false);
  });

  it('ignores a kick sent by a player, and a kick when you are the host', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann');
    const bob = makeSeat(net, 'Bob');
    sessions.push(host.session, ann.session, bob.session);
    await connect(host, ann);
    await connect(host, bob);
    ann.session.broadcast({ type: 'kick', senderId: ann.session.senderId });
    await flush(10);
    expect(bob.session.getState().role).toBe('player');
    expect(host.session.getState().role).toBe('host');
    expect(host.peers.map((p) => p.status)).toEqual(['good', 'good']);
  });

  it('only the host can kick', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann');
    sessions.push(host.session, ann.session);
    await connect(host, ann);
    expect(ann.session.kickSeat('anything')).toBe(false);
  });
});

describe('what a player receives (redacted encounter) and token_light ownership', () => {
  it('never carries a hidden combatant or a monster hp over the wire', async () => {
    const { redactEncounterForPlayers } = await import('../live-redact');
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann');
    sessions.push(host.session, ann.session);
    const { peerId } = await connect(host, ann);
    const econ = { action: false, bonus_action: false, reaction: false, free: false, special: false };
    const enc = {
      id: 'e1', name: 'Fight', round: 1, activeTurnIndex: 0, activeEffects: [], log: [],
      combatants: [
        { id: 'pc-ann', name: 'Ann', kind: 'pc', initiative: 10, dexModifier: 0, ac: 16, hp: { current: 21, max: 25, temp: 0 }, conditions: [], turnEconomyUsed: econ },
        { id: 'mob-secret-77', name: 'Hiddenwyrm', kind: 'monster', hidden: true, initiative: 5, dexModifier: 0, ac: 19, hp: { current: 4217, max: 4217, temp: 0 }, conditions: [], turnEconomyUsed: econ },
        { id: 'mob-open-1', name: 'Gob', kind: 'monster', initiative: 4, dexModifier: 0, ac: 13, hp: { current: 3191, max: 3191, temp: 0 }, conditions: [], notes: 'weak to fire', turnEconomyUsed: econ },
      ],
    };
    const safe = redactEncounterForPlayers(enc as never);
    host.session.sendTo(peerId, { type: 'snapshot', senderId: host.session.senderId, senderName: 'DM', encounter: safe, campaignId: 'c', packs: [], partyLootGp: 0, partyStash: [], handout: null, yourClaim: 'pc-ann' });
    host.session.broadcast({ type: 'encounter_state', senderId: host.session.senderId, senderName: 'DM', encounter: safe });
    await flush(20);
    const wire = net.all().flatMap((l) => l.sent).join('\n');
    const got = JSON.stringify(ann.received);
    for (const text of [wire, got]) {
      expect(text).not.toContain('mob-secret-77');
      expect(text).not.toContain('Hiddenwyrm');
      expect(text).not.toContain('4217');
      expect(text).not.toContain('3191');
      expect(text).not.toContain('weak to fire');
    }
    expect(got).toContain('mob-open-1');
    expect(got).toContain('"healthBand":"healthy"');
  });

  it('accepts token_light only for the token the sender claimed', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann');
    sessions.push(host.session, ann.session);
    await connect(host, ann);
    ann.session.broadcast({ type: 'claim_token', senderId: ann.session.senderId, senderName: 'Ann', combatantId: 'c1' });
    await flush(10);
    ann.session.broadcast({ type: 'token_light', senderId: ann.session.senderId, senderName: 'Ann', combatantId: 'c2', brightFeet: 20, dimFeet: 40 });
    await flush(10);
    expect(host.received.some((m) => m.type === 'token_light')).toBe(false);
    ann.session.broadcast({ type: 'token_light', senderId: ann.session.senderId, senderName: 'Ann', combatantId: 'c1', brightFeet: 20, dimFeet: 40 });
    await flush(10);
    expect(host.received.filter((m) => m.type === 'token_light')).toHaveLength(1);
  });

  it('accepts token_mount only for the token the sender claimed', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann');
    sessions.push(host.session, ann.session);
    await connect(host, ann);
    ann.session.broadcast({ type: 'claim_token', senderId: ann.session.senderId, senderName: 'Ann', combatantId: 'c1' });
    await flush(10);
    ann.session.broadcast({ type: 'token_mount', senderId: ann.session.senderId, senderName: 'Ann', combatantId: 'c2', mountId: 'horse' });
    await flush(10);
    expect(host.received.some((m) => m.type === 'token_mount')).toBe(false);
    ann.session.broadcast({ type: 'token_mount', senderId: ann.session.senderId, senderName: 'Ann', combatantId: 'c1', mountId: 'horse' });
    await flush(10);
    expect(host.received.filter((m) => m.type === 'token_mount')).toHaveLength(1);
  });

  it('rebinds a disconnected seat via forSeatId even when the player rejoins with a new playerId', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const annOld = makeSeat(net, 'Ann', { playerId: 'pl-ann-old' });
    const annNew = makeSeat(net, 'Ann', { playerId: 'pl-ann-new' });
    sessions.push(host.session, annOld.session, annNew.session);
    await connect(host, annOld);
    const annSeatId = host.peers.find((p) => p.name === 'Ann')?.seatId ?? '';
    expect(annSeatId).toBeTruthy();
    expect(annSeatId).not.toBe('pl-ann-old');

    annOld.session.disconnect();
    await flush(10);

    const rejoinInvite = await host.session.createWebRtcInvite('DM', { forSeatId: annSeatId });
    const { replyCode } = await annNew.session.acceptWebRtcInvite(rejoinInvite.inviteCode, 'Ann');
    await host.session.completeWebRtcReply(replyCode);
    await flush(10);

    expect(host.peers).toHaveLength(1);
    expect(host.peers[0]?.seatId).toBe(annSeatId);
    expect(host.peers[0]?.status).toBe('good');
  });

  it('replaces a stale still-open link via forSeatId rejoin invite and preserves claimedTokenId', async () => {
    const net = new FakeNetwork();
    const hostEvents: LiveSessionEvent[] = [];
    const host = makeSeat(net, 'DM', { onEvent: (e) => hostEvents.push(e) });
    const annOld = makeSeat(net, 'Ann', { playerId: 'pl-ann-old' });
    const annNew = makeSeat(net, 'Ann', { playerId: 'pl-ann-old' });
    sessions.push(host.session, annOld.session, annNew.session);
    await connect(host, annOld);
    const annSeatId = host.peers.find((p) => p.name === 'Ann')?.seatId ?? '';

    // Claim a token on the original connection
    annOld.session.broadcast({ type: 'claim_token', senderId: annOld.session.senderId, senderName: 'Ann', combatantId: 'pc-ann' });
    await flush(10);
    expect(host.session.getSeat(annSeatId)?.claimedTokenId).toBe('pc-ann');

    // Rejoin via DM rejoin invite BEFORE annOld times out on the host
    const rejoinInvite = await host.session.createWebRtcInvite('DM', { forSeatId: annSeatId });
    const { replyCode } = await annNew.session.acceptWebRtcInvite(rejoinInvite.inviteCode, 'Ann');
    await host.session.completeWebRtcReply(replyCode);
    await flush(10);

    // Must reuse the single seat, preserve the claim, and not refuse a re-claim or combat_action
    expect(host.peers).toHaveLength(1);
    expect(host.peers[0]?.seatId).toBe(annSeatId);
    expect(host.peers[0]?.status).toBe('good');
    expect(host.session.getSeat(annSeatId)?.claimedTokenId).toBe('pc-ann');

    annNew.session.broadcast({ type: 'claim_token', senderId: annNew.session.senderId, senderName: 'Ann', combatantId: 'pc-ann' });
    annNew.session.broadcast({ type: 'combat_action', senderId: annNew.session.senderId, senderName: 'Ann', combatantId: 'pc-ann', action: 'stand_up' });
    await flush(10);

    expect(hostEvents.some((e) => e.type === 'claim_refused')).toBe(false);
    expect(host.received.some((m) => m.type === 'combat_action' && m.action === 'stand_up')).toBe(true);
  });
});
