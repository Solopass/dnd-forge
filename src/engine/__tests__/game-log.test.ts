import { afterEach, describe, expect, it } from 'vitest';
import { evaluateDiceExpression } from '../dice';
import {
  capLog,
  eventVisibleTo,
  matchesLogFilter,
  mergeAttackDamage,
  rollCardFromResult,
  rollCardText,
  rollIsHidden,
  visibilityForCombatRoll,
  whisperIsForMe,
  type GameLogEvent,
} from '../game-log';
import { cleanRollCard, parseLiveTableMessage } from '../live-protocol';
import { connect, FakeNetwork, flush, makeSeat } from './live-harness';

const sessions: Array<{ disconnect(): void }> = [];
afterEach(() => {
  sessions.splice(0).forEach((s) => s.disconnect());
});

describe('roll cards', () => {
  it('keeps both d20s on advantage so the dropped die can be struck through', () => {
    const res = evaluateDiceExpression('1d20+5', 'advantage');
    const card = rollCardFromResult('Longsword Attack', res);
    expect(card.d20?.kept).toHaveLength(1);
    expect(card.d20?.dropped).toHaveLength(1);
    expect(card.total).toBe(res.total);
  });

  it('merges an attack and a damage roll into one card and writes a plain fallback', () => {
    const atk = rollCardFromResult('Longsword Attack', evaluateDiceExpression('1d20+5', 'normal'));
    const merged = mergeAttackDamage({ ...atk, total: 17, crit: false, fumble: false }, { formula: '1d8+3', total: 8, type: 'slashing' });
    expect(merged.damage).toEqual([{ formula: '1d8+3', total: 8, type: 'slashing' }]);
    expect(rollCardText(merged)).toBe('Longsword Attack: 17 — 8 slashing damage');
  });

  it('caps a newest-first list', () => {
    expect(capLog([1, 2, 3, 4], 2)).toEqual([1, 2]);
  });

  it('filters lines', () => {
    expect(matchesLogFilter('roll', 'chat')).toBe(true);
    expect(matchesLogFilter('system', 'chat')).toBe(false);
    expect(matchesLogFilter(undefined, 'system')).toBe(true);
  });
});

describe('who sees a line', () => {
  it('hides monster rolls only when the DM chose so, and a hidden combatant always rolls hidden', () => {
    const goblin = { kind: 'monster' as const };
    const pc = { kind: 'pc' as const };
    const ambusher = { kind: 'monster' as const, hidden: true };
    expect(visibilityForCombatRoll({ attacker: goblin, dmHidesMonsterRolls: true, isHost: true })).toBe('dm_hidden');
    expect(visibilityForCombatRoll({ attacker: pc, dmHidesMonsterRolls: true, isHost: true })).toBe('public');
    expect(visibilityForCombatRoll({ attacker: goblin, dmHidesMonsterRolls: false, isHost: true })).toBe('public');
    // the switch is off but the roller is hidden: still hidden (its name must not reach the players)
    expect(visibilityForCombatRoll({ attacker: ambusher, dmHidesMonsterRolls: false, isHost: true })).toBe('dm_hidden');
    // a PC attacking a hidden target never reveals it either
    expect(visibilityForCombatRoll({ attacker: pc, targets: [ambusher], dmHidesMonsterRolls: false, isHost: true })).toBe('dm_hidden');
    expect(visibilityForCombatRoll({ attacker: goblin, dmHidesMonsterRolls: true, isHost: false })).toBe('public');
    expect(rollIsHidden('public', { hidden: true })).toBe('dm_hidden');
    expect(rollIsHidden('public', { hidden: false })).toBe('public');
  });

  it('shows a whisper only to the DM or the named player (and its sender)', () => {
    const ev: Pick<GameLogEvent, 'visibility' | 'to' | 'senderId'> = { visibility: 'whisper_dm', to: 'dm', senderId: 'ann' };
    expect(eventVisibleTo(ev, { isHost: true, ids: ['dm'] })).toBe(true);
    expect(eventVisibleTo(ev, { isHost: false, ids: ['ann'] })).toBe(true);
    expect(eventVisibleTo(ev, { isHost: false, ids: ['bob'] })).toBe(false);
    expect(eventVisibleTo({ visibility: 'dm_hidden', senderId: 'dm' }, { isHost: false, ids: ['bob'] })).toBe(false);
    expect(whisperIsForMe('bob', { isHost: false, ids: ['bob', 's1'] })).toBe(true);
    expect(whisperIsForMe('bob', { isHost: false, ids: ['ann'] })).toBe(false);
  });
});

describe('protocol: card, chat, whisper', () => {
  const base = { senderId: 'p1', senderName: 'Ann', timestamp: 5 };
  it('keeps a clean card and drops a malformed one', () => {
    const card = { label: 'Dex Save', mode: 'advantage', total: 14, d20: { kept: [12], dropped: [3] }, crit: true, evil: 1 };
    const msg = parseLiveTableMessage({ type: 'roll', ...base, text: 't', tone: 'roll', card });
    expect(msg && msg.type === 'roll' ? msg.card : null).toEqual({ label: 'Dex Save', mode: 'advantage', total: 14, d20: { kept: [12], dropped: [3] }, crit: true });
    expect(cleanRollCard({ label: 'x', mode: 'weird', total: 1 })).toBeNull();
    expect(cleanRollCard({ label: 'x', mode: 'normal', total: 1, d20: { kept: new Array(50).fill(1), dropped: [] } })).toBeNull();
    expect(cleanRollCard({ label: 'x', mode: 'normal', total: 1, damage: [{ formula: 'f', total: 'no' }] })).toBeNull();
    expect(parseLiveTableMessage({ type: 'roll', ...base, text: 't', tone: 'roll', card: 5 })).toBeNull();
  });

  it('cleans and caps the breakdown line of a card', () => {
    expect(cleanRollCard({ label: 'x', mode: 'normal', total: 1, breakdown: '+7 = DEX 4' })).toEqual({ label: 'x', mode: 'normal', total: 1, breakdown: '+7 = DEX 4' });
    expect(cleanRollCard({ label: 'x', mode: 'normal', total: 1, breakdown: 'y'.repeat(500) })).toBeNull();
    expect(cleanRollCard({ label: 'x', mode: 'normal', total: 1, breakdown: 5 })).toBeNull();
  });

  it('accepts a roll without a card (older clients)', () => {
    expect(parseLiveTableMessage({ type: 'roll', ...base, text: 't', tone: 'roll' })).toEqual({ type: 'roll', ...base, text: 't', tone: 'roll' });
  });

  it('parses chat and whisper and rejects bad fields', () => {
    expect(parseLiveTableMessage({ type: 'chat', ...base, text: 'hi' })).toEqual({ type: 'chat', ...base, text: 'hi' });
    expect(parseLiveTableMessage({ type: 'whisper', ...base, to: 'dm', text: 'psst' })).toEqual({ type: 'whisper', ...base, to: 'dm', text: 'psst' });
    expect(parseLiveTableMessage({ type: 'whisper', ...base, to: '', text: 'psst' })).toBeNull();
    expect(parseLiveTableMessage({ type: 'whisper', ...base, text: 'psst' })).toBeNull();
    expect(parseLiveTableMessage({ type: 'chat', ...base, text: 'x'.repeat(9000) })).toBeNull();
  });
});

describe('whisper privacy', () => {
  const count = (seat: { received: Array<{ type: string }> }, type: string) => seat.received.filter((m) => m.type === type).length;
  const wait = () => new Promise((r) => setTimeout(r, 40));

  it('over WebRTC: a whisper to the DM reaches the DM only, never the other player', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    const bob = makeSeat(net, 'Bob', { playerId: 'pl-bob' });
    sessions.push(host.session, ann.session, bob.session);
    await connect(host, ann);
    await connect(host, bob);
    ann.session.broadcast({ type: 'whisper', senderId: ann.session.senderId, senderName: 'Ann', to: 'dm', text: 'secret', timestamp: 1 });
    // a whisper aimed at Bob is not relayed by the host either
    ann.session.broadcast({ type: 'whisper', senderId: ann.session.senderId, senderName: 'Ann', to: 'pl-bob', text: 'for bob', timestamp: 2 });
    await flush(12);
    expect(host.received.filter((m) => m.type === 'whisper' && m.text === 'secret')).toHaveLength(1);
    expect(count(bob, 'whisper')).toBe(0);
    expect(count(ann, 'whisper')).toBe(0);
    expect(host.received.some((m) => m.type === 'whisper' && m.text === 'for bob')).toBe(false);
  });

  it('over WebRTC: the DM can whisper to one player and the other hears nothing', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    const bob = makeSeat(net, 'Bob', { playerId: 'pl-bob' });
    sessions.push(host.session, ann.session, bob.session);
    await connect(host, ann);
    await connect(host, bob);
    const annSeatId = host.peers.find((p) => p.name === 'Ann')?.seatId ?? '';
    host.session.sendTo(annSeatId, { type: 'whisper', senderId: host.session.senderId, senderName: 'DM', to: annSeatId, text: 'you notice a trap', timestamp: 1 });
    await flush(12);
    expect(count(ann, 'whisper')).toBe(1);
    expect(count(bob, 'whisper')).toBe(0);
  });

  it('over BroadcastChannel (every tab hears everything): only the addressee is handed the whisper', async () => {
    if (typeof BroadcastChannel === 'undefined') return;
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    const bob = makeSeat(net, 'Bob', { playerId: 'pl-bob' });
    sessions.push(host.session, ann.session, bob.session);
    const room = host.session.startLocalRoom('host', 'WHISPR', 'DM');
    ann.session.startLocalRoom('player', room, 'Ann');
    bob.session.startLocalRoom('player', room, 'Bob');
    await wait();
    ann.session.broadcast({ type: 'whisper', senderId: ann.session.senderId, senderName: 'Ann', to: 'dm', text: 'secret', timestamp: 1 });
    await wait();
    expect(host.received.filter((m) => m.type === 'whisper')).toHaveLength(1);
    expect(count(bob, 'whisper')).toBe(0);
    host.session.broadcast({ type: 'whisper', senderId: host.session.senderId, senderName: 'DM', to: 'pl-bob', text: 'for bob', timestamp: 2 });
    await wait();
    expect(bob.received.filter((m) => m.type === 'whisper')).toHaveLength(1);
    expect(count(ann, 'whisper')).toBe(0);
  });
});
