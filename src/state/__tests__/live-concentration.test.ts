// @vitest-environment jsdom
// The concentration check in the player's own browser: who is asked, who may answer, and how it settles on both sides.
import { act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase, logTexts, type StoreHook } from './storeHarness';
import { setWebRtcTransportForTests } from '../../engine/live-transport';
import { connect, FakeNetwork, flush, makeSeat, type Seat } from '../../engine/__tests__/live-harness';
import { parseLiveTableMessage } from '../../engine/live-protocol';
import type { LiveTableMessage } from '../../engine/live-sync';
import type { ResolvedActivity } from '../../types/character';

useFreshDatabase();

const sessions: Array<{ disconnect(): void }> = [];
afterEach(() => {
  sessions.splice(0).forEach((s) => s.disconnect());
  setWebRtcTransportForTests(null);
});

const BLESS = { id: 'bless', name: 'Bless', type: 'utility', actionEconomy: 'free', computedAttackBonus: null, computedSaveDc: null, concentration: true, parentItemId: 'i', parentItemName: 'Bless' } as ResolvedActivity;

const of = <T extends LiveTableMessage['type']>(seat: Seat, type: T) => seat.received.filter((m): m is Extract<LiveTableMessage, { type: T }> => m.type === type);
const concentrating = (h: StoreHook, id: string) => h.result.current.encounter.activeEffects.some((e) => e.isConcentration && e.sourceCombatantId === id);
const step = async (fn: () => void) =>
  act(async () => {
    fn();
    await flush(30);
  });

async function hostTable() {
  const net = new FakeNetwork();
  setWebRtcTransportForTests(() => net.transport());
  const h = await setupStore();
  const id = h.result.current.rawChar.id;
  act(() => h.result.current.persistCharacter((c) => ({ ...c, hp: { current: 100, max: 100, temp: 0 } })));
  act(() => h.result.current.resetEncounter());
  act(() => h.result.current.addPartyToEncounter([id]));
  const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
  const bob = makeSeat(net, 'Bob', { playerId: 'pl-bob' });
  sessions.push(ann.session, bob.session);
  for (const seat of [ann, bob]) {
    let invite!: { peerId: string; inviteCode: string };
    await act(async () => {
      invite = await h.result.current.createWebRtcInvite();
    });
    const { replyCode } = await seat.session.acceptWebRtcInvite(invite.inviteCode, seat.name);
    await act(async () => {
      await h.result.current.completeWebRtcLink(invite.peerId, replyCode);
      await flush(30);
    });
  }
  await step(() => ann.session.broadcast({ type: 'claim_token', senderId: ann.session.senderId, senderName: 'Ann', combatantId: id }));
  const answer = (seat: Seat, passed: boolean): LiveTableMessage => ({ type: 'conc_result', senderId: seat.session.senderId, senderName: seat.name, combatantId: id, passed });
  return { h, id, ann, bob, answer };
}

describe('concentration messages', () => {
  it('are read only when well formed', () => {
    const check = { type: 'conc_check', senderId: 'dm', to: 'seat', combatantId: 'pc', dc: 12 };
    expect(parseLiveTableMessage(check)).toMatchObject({ dc: 12, to: 'seat' });
    expect(parseLiveTableMessage({ ...check, dc: 0 })).toBeNull();
    expect(parseLiveTableMessage({ ...check, dc: '12' })).toBeNull();
    expect(parseLiveTableMessage({ type: 'conc_settled', senderId: 'dm', to: 'seat', combatantId: 'pc' })).toBeNull();
    expect(parseLiveTableMessage({ type: 'conc_result', senderId: 's', senderName: 'Ann', combatantId: 'pc', passed: 'no' })).toBeNull();
  });

  it('a player cannot send the DM\'s two, and another player never receives them', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    const bob = makeSeat(net, 'Bob', { playerId: 'pl-bob' });
    sessions.push(host.session, ann.session, bob.session);
    await connect(host, ann);
    await connect(host, bob);
    ann.session.broadcast({ type: 'conc_check', senderId: ann.session.senderId, to: 'pl-bob', combatantId: 'x', dc: 10 });
    ann.session.broadcast({ type: 'conc_settled', senderId: ann.session.senderId, to: 'pl-bob', combatantId: 'x', passed: false });
    await flush(30);
    expect(of(host, 'conc_check')).toHaveLength(0);
    expect(of(bob, 'conc_check')).toHaveLength(0);
    expect(of(bob, 'conc_settled')).toHaveLength(0);
  });
});

describe('same-computer room', () => {
  const wait = () => new Promise((r) => setTimeout(r, 40));

  it('keeps each tab\'s claim and hands the check only to the player addressed', async () => {
    if (typeof BroadcastChannel === 'undefined') return;
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    const bob = makeSeat(net, 'Bob', { playerId: 'pl-bob' });
    sessions.push(host.session, ann.session, bob.session);
    const room = host.session.startLocalRoom('host', 'CONC1', 'DM');
    ann.session.startLocalRoom('player', room, 'Ann');
    bob.session.startLocalRoom('player', room, 'Bob');
    await wait();
    ann.session.broadcast({ type: 'claim_token', senderId: ann.session.senderId, senderName: 'Ann', combatantId: 'pc-ann' });
    await wait();
    const to = host.session.holderOfToken('pc-ann')!;
    expect(to).toBe(ann.session.senderId);
    host.session.sendTo(to, { type: 'conc_check', senderId: host.session.senderId, to, combatantId: 'pc-ann', dc: 10 });
    await wait();
    expect(of(ann, 'conc_check')).toHaveLength(1);
    expect(of(bob, 'conc_check')).toHaveLength(0);
    expect(of(host, 'conc_check')).toHaveLength(0);
  });
});

describe('the DM side', () => {
  it('asks only the player of the damaged character, once, and takes only their answer', async () => {
    const { h, id, ann, bob, answer } = await hostTable();
    act(() => h.result.current.triggerActivity(BLESS));
    await step(() => h.result.current.adjustCombatantHp(id, -30));
    expect(of(ann, 'conc_check')).toEqual([expect.objectContaining({ combatantId: id, dc: 15 })]);
    expect(of(bob, 'conc_check')).toHaveLength(0);
    expect(h.result.current.pendingConcDc).toBe(15);

    await step(() => bob.session.broadcast(answer(bob, false)));
    expect(concentrating(h, id)).toBe(true);
    await step(() => ann.session.broadcast(answer(ann, false)));
    expect(concentrating(h, id)).toBe(false);
    expect(h.result.current.pendingConcDc).toBeNull();
    expect(logTexts(h).some((t) => t.includes('lost concentration (failed save)'))).toBe(true);
    // nothing pending any more: a second answer does nothing
    const lines = logTexts(h).length;
    await step(() => ann.session.broadcast(answer(ann, true)));
    expect(logTexts(h).length).toBe(lines);
  });

  it('tells the player when the DM rolls first', async () => {
    const { h, id, ann, answer } = await hostTable();
    act(() => h.result.current.triggerActivity(BLESS));
    await step(() => h.result.current.adjustCombatantHp(id, -10));
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    await step(() => h.result.current.rollConcentrationSave(10));
    expect(of(ann, 'conc_settled')).toEqual([expect.objectContaining({ combatantId: id, passed: true })]);
    await step(() => ann.session.broadcast(answer(ann, false)));
    expect(concentrating(h, id)).toBe(true);
  });

  it('sends the DC even when it knows of no concentration, without logging a check', async () => {
    const { h, id, ann } = await hostTable();
    await step(() => h.result.current.adjustCombatantHp(id, -8));
    expect(of(ann, 'conc_check')).toHaveLength(1);
    expect(logTexts(h).some((t) => t.startsWith('Concentration Check'))).toBe(false);
    expect(h.result.current.pendingConcDc).toBeNull();
  });

  it('asks nothing when the hit takes the character to 0', async () => {
    const { h, id, ann } = await hostTable();
    await step(() => h.result.current.adjustCombatantHp(id, -200));
    expect(of(ann, 'conc_check')).toHaveLength(0);
  });
});

describe('death saves at the table', () => {
  it('reads only a well formed count', () => {
    const hit = { type: 'death_hit', senderId: 'dm', to: 'seat', combatantId: 'pc', failures: 2 };
    expect(parseLiveTableMessage(hit)).toMatchObject({ failures: 2 });
    for (const failures of [0, 4, 1.5, '1']) expect(parseLiveTableMessage({ ...hit, failures })).toBeNull();
  });

  it('the DM tells only the player whose character was hit at 0 HP', async () => {
    const { h, id, ann, bob } = await hostTable();
    await step(() => h.result.current.adjustCombatantHp(id, -100));
    expect(of(ann, 'death_hit')).toHaveLength(0);
    await step(() => h.result.current.adjustCombatantHp(id, -5));
    expect(of(ann, 'death_hit')).toEqual([expect.objectContaining({ combatantId: id, failures: 1 })]);
    expect(of(bob, 'death_hit')).toHaveLength(0);
  });
});

describe('the player side', () => {
  async function playerTable() {
    const net = new FakeNetwork();
    setWebRtcTransportForTests(() => net.transport());
    const h = await setupStore();
    const id = h.result.current.rawChar.id;
    act(() => h.result.current.persistCharacter((c) => ({ ...c, hp: { current: 100, max: 100, temp: 0 } })));
    act(() => h.result.current.resetEncounter());
    act(() => h.result.current.addPartyToEncounter([id]));
    const dm = makeSeat(net, 'DM');
    sessions.push(dm.session);
    const { peerId, inviteCode } = await dm.session.createWebRtcInvite('DM');
    let reply!: { replyCode: string };
    await act(async () => {
      reply = await h.result.current.acceptWebRtcInvite(inviteCode);
    });
    await act(async () => {
      await dm.session.completeWebRtcLink(peerId, reply.replyCode);
      await flush(30);
    });
    await step(() => h.result.current.claimCombatantToken(id));
    const to = () => dm.session.holderOfToken(id)!;
    const ask = (dc: number) => step(() => dm.session.sendTo(to(), { type: 'conc_check', senderId: dm.session.senderId, to: to(), combatantId: id, dc }));
    /** The DM's state as it looks to them: they never heard of the player's own spell. */
    const sync = (hp: number) =>
      step(() => {
        const enc = h.result.current.encounter;
        dm.session.sendTo(to(), {
          type: 'encounter_state', senderId: dm.session.senderId, senderName: 'DM',
          encounter: { ...enc, activeEffects: [], combatants: enc.combatants.map((c) => (c.id === id ? { ...c, hp: { ...c.hp, current: hp } } : c)) },
        });
      });
    return { h, id, dm, ask, sync };
  }

  it('shows no prompt without concentration', async () => {
    const { h, ask } = await playerTable();
    await ask(12);
    expect(h.result.current.pendingConcDc).toBeNull();
  });

  it('keeps its own spell through the DM\'s update, asks, and sends the result back', async () => {
    const { h, id, dm, ask, sync } = await playerTable();
    act(() => h.result.current.triggerActivity(BLESS));
    await sync(70);
    expect(concentrating(h, id)).toBe(true);
    await ask(15);
    expect(h.result.current.pendingConcDc).toBe(15);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    await step(() => h.result.current.rollConcentrationSave(15));
    expect(of(dm, 'conc_result')).toEqual([expect.objectContaining({ combatantId: id, passed: false })]);
    expect(concentrating(h, id)).toBe(false);
  });

  it('clears the prompt, and ends the spell, when the DM rolled first', async () => {
    const { h, id, dm, ask } = await playerTable();
    act(() => h.result.current.triggerActivity(BLESS));
    await ask(10);
    await step(() => dm.session.sendTo(dm.session.holderOfToken(id)!, { type: 'conc_settled', senderId: dm.session.senderId, to: dm.session.holderOfToken(id)!, combatantId: id, passed: false }));
    expect(h.result.current.pendingConcDc).toBeNull();
    expect(concentrating(h, id)).toBe(false);
    expect(of(dm, 'conc_result')).toHaveLength(0);
  });

  it('drops the spell and the prompt when its token arrives at 0 HP', async () => {
    const { h, id, ask, sync } = await playerTable();
    act(() => h.result.current.triggerActivity(BLESS));
    await ask(10);
    await sync(0);
    expect(h.result.current.pendingConcDc).toBeNull();
    expect(concentrating(h, id)).toBe(false);
  });

  it('adds the failures the DM sends, and starts over when healed', async () => {
    const { h, id, dm, sync } = await playerTable();
    await sync(0);
    const to = dm.session.holderOfToken(id)!;
    await step(() => dm.session.sendTo(to, { type: 'death_hit', senderId: dm.session.senderId, to, combatantId: id, failures: 2 }));
    expect(h.result.current.rawChar.deathSaves.failures).toBe(2);
    await sync(7);
    expect(h.result.current.rawChar.deathSaves).toEqual({ successes: 0, failures: 0 });
  });
});

describe('conditions from the DM and the player at the same moment', () => {
  const claws = { id: 'c', name: 'Claws', type: 'attack' as const, actionEconomy: 'action' as const, attackBonusFormula: '+100', damageFormula: '1', damageType: 'slashing', inflicts: { conditions: ['Paralyzed'], rounds: 10 } };

  it('an answer to the damage does not take the new condition off; a real change does', async () => {
    const { h, id, ann } = await hostTable();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    await step(() => void h.result.current.triggerCombatantActivity('Ghoul', claws, [id]));
    const token = () => h.result.current.encounter.combatants.find((c) => c.id === id)!;
    expect(token().conditions).toEqual(['Paralyzed']);
    const sync = (conditions: string[], knownConditions: string[]): LiveTableMessage => ({ type: 'player_sync', senderId: ann.session.senderId, senderName: 'Ann', characterId: id, hp: { current: 99, max: 100, temp: 0 }, ac: 15, conditions, knownConditions });
    await step(() => ann.session.broadcast(sync([], [])));
    expect(token()).toMatchObject({ conditions: ['Paralyzed'], hp: { current: 99 } });
    await step(() => ann.session.broadcast(sync(['Prone'], [])));
    expect(token().conditions).toEqual(['Paralyzed', 'Prone']);
    await step(() => ann.session.broadcast(sync(['Prone'], ['Paralyzed', 'Prone'])));
    expect(token().conditions).toEqual(['Prone']);
    expect(h.result.current.encounter.activeEffects.filter((e) => e.conditions)).toEqual([]);
  });
});
