import { afterEach, describe, expect, it } from 'vitest';
import { parseLiveTableMessage } from '../live-protocol';
import type { LiveTableMessage } from '../live-sync';
import { connect, FakeNetwork, flush, makeSeat } from './live-harness';

const activity = { id: 'a', name: 'Sword', type: 'attack' as const, actionEconomy: 'action' as const };
const base = { type: 'target_attack', senderId: 's1', senderName: 'Ann', attackerName: 'Ann', targetIds: ['m1'], activity };

describe('target_attack carries the player\'s roll details', () => {
  it('keeps a valid mode, bonus, crit threshold and causes', () => {
    const m = parseLiveTableMessage({ ...base, rollModeOverride: 'disadvantage', extraAttackBonusExpr: '+1d4+2', critThreshold: 19, modeCauses: { advantage: [], disadvantage: ['Poisoned'] } });
    expect(m).toMatchObject({ rollModeOverride: 'disadvantage', extraAttackBonusExpr: '+1d4+2', critThreshold: 19, modeCauses: { advantage: [], disadvantage: ['Poisoned'] } });
  });
  it('an old client without the fields still works and none are invented', () => {
    const m = parseLiveTableMessage(base) as Record<string, unknown>;
    expect(m).toBeTruthy();
    for (const k of ['rollModeOverride', 'extraAttackBonusExpr', 'critThreshold', 'modeCauses']) expect(k in m).toBe(false);
  });
  it('a bad value drops the whole message (mode, bonus expression, crit range, causes)', () => {
    const bad: Array<Record<string, unknown>> = [
      { rollModeOverride: 'sideways' },
      { rollModeOverride: 3 },
      { extraAttackBonusExpr: '+1d4; alert(1)' },
      { extraAttackBonusExpr: '+@prof' },
      { extraAttackBonusExpr: '+999d999' },
      { extraAttackBonusExpr: '+1d4'.repeat(10) },
      { extraAttackBonusExpr: 5 },
      { critThreshold: 17 },
      { critThreshold: 21 },
      { critThreshold: 19.5 },
      { critThreshold: '19' },
      { modeCauses: 'x' },
      { modeCauses: { advantage: ['y'.repeat(200)], disadvantage: [] } },
      { modeCauses: { advantage: [] } },
    ];
    for (const extra of bad) expect(parseLiveTableMessage({ ...base, ...extra }), JSON.stringify(extra)).toBeNull();
  });
});

const sessions: Array<{ disconnect(): void }> = [];
afterEach(() => sessions.splice(0).forEach((s) => s.disconnect()));

describe('through the in-memory network', () => {
  it('the host receives the fields a seat sent', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    sessions.push(host.session, ann.session);
    await connect(host, ann);
    ann.session.broadcast({ type: 'claim_token', senderId: ann.session.senderId, senderName: 'Ann', combatantId: 'pc-ann' });
    await flush(10);
    const msg: LiveTableMessage = { type: 'target_attack', senderId: ann.session.senderId, senderName: 'Ann', attackerName: 'Ann', targetIds: ['m1'], activity, rollModeOverride: 'disadvantage', extraAttackBonusExpr: '+1d4', critThreshold: 19 };
    ann.session.broadcast(msg);
    await flush(20);
    const got = host.received.find((m) => m.type === 'target_attack');
    expect(got).toMatchObject({ rollModeOverride: 'disadvantage', extraAttackBonusExpr: '+1d4', critThreshold: 19 });
  });
});
