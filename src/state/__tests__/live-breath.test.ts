// @vitest-environment jsdom
// A player's breath-hold state reaches the DM, only for the token that player claimed.
import { act, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setupStore, useFreshDatabase } from './storeHarness';
import { setWebRtcTransportForTests } from '../../engine/live-transport';
import { FakeNetwork, flush, makeSeat, type Seat } from '../../engine/__tests__/live-harness';
import { parseLiveTableMessage } from '../../engine/live-protocol';
import type { LiveTableMessage } from '../../engine/live-sync';

useFreshDatabase();

const sessions: Array<{ disconnect(): void }> = [];
afterEach(() => {
  sessions.splice(0).forEach((s) => s.disconnect());
  setWebRtcTransportForTests(null);
});

const breath = (seat: Seat, combatantId: string, holding: boolean, rounds?: number): LiveTableMessage => ({
  type: 'token_breath',
  senderId: seat.session.senderId,
  senderName: seat.name,
  combatantId,
  holding,
  ...(rounds !== undefined ? { rounds } : {}),
});

describe('token_breath', () => {
  it('is read only when well formed', () => {
    const base = { type: 'token_breath', senderId: 's', senderName: 'Ann', combatantId: 'pc-1', holding: true };
    expect(parseLiveTableMessage(base)).toMatchObject({ type: 'token_breath', combatantId: 'pc-1', holding: true });
    expect(parseLiveTableMessage({ ...base, rounds: 30 })).toMatchObject({ type: 'token_breath', combatantId: 'pc-1', holding: true, rounds: 30 });
    expect(parseLiveTableMessage({ ...base, holding: 'yes' })).toBeNull();
    expect(parseLiveTableMessage({ ...base, combatantId: 7 })).toBeNull();
    expect(parseLiveTableMessage({ ...base, rounds: 0 })).toBeNull();
    expect(parseLiveTableMessage({ ...base, rounds: 601 })).toBeNull();
  });

  it('the host applies it to the claimed token only and clears breath/choke fields on surface', async () => {
    const net = new FakeNetwork();
    setWebRtcTransportForTests(() => net.transport());
    const h = await setupStore();
    const id = h.result.current.rawChar.id;
    act(() => h.result.current.resetEncounter());
    act(() => h.result.current.addPartyToEncounter([id]));
    const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    sessions.push(ann.session);
    let invite!: { peerId: string; inviteCode: string };
    await act(async () => {
      invite = await h.result.current.createWebRtcInvite();
    });
    const { replyCode } = await ann.session.acceptWebRtcInvite(invite.inviteCode, 'Ann');
    await act(async () => {
      await h.result.current.completeWebRtcLink(invite.peerId, replyCode);
      await flush(20);
    });
    const token = () => h.result.current.encounter.combatants.find((c) => c.id === id)!;

    // before a claim: refused
    await act(async () => {
      ann.session.broadcast(breath(ann, id, true, 30));
      await flush(20);
    });
    expect(token().holdingBreath).toBeFalsy();
    expect(ann.received.some((m) => m.type === 'seat_notice' && m.code === 'action_refused')).toBe(true);

    // claim and hold breath
    await act(async () => {
      ann.session.broadcast({ type: 'claim_token', senderId: ann.session.senderId, senderName: 'Ann', combatantId: id });
      await flush(20);
      ann.session.broadcast(breath(ann, id, true, 30));
      await flush(20);
    });
    await waitFor(() => expect(token().holdingBreath).toBe(true));
    expect(token().breathRoundsRemaining).toBe(30);

    await act(async () => {
      ann.session.broadcast(breath(ann, id, false));
      await flush(20);
    });
    await waitFor(() => expect(token().holdingBreath).toBeUndefined());
    expect(token().breathRoundsRemaining).toBeUndefined();
    expect(token().chokeRoundsRemaining).toBeUndefined();
    act(() => h.result.current.disconnectLiveTable());
  });

  it('ignores holding: true when the PC can breathe underwater', async () => {
    const net = new FakeNetwork();
    setWebRtcTransportForTests(() => net.transport());
    const h = await setupStore();
    const id = h.result.current.rawChar.id;
    act(() => h.result.current.resetEncounter());
    act(() => h.result.current.addPartyToEncounter([id]));
    act(() => h.result.current.toggleCombatantCondition(id, 'Water Breathing'));
    const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    sessions.push(ann.session);
    let invite!: { peerId: string; inviteCode: string };
    await act(async () => {
      invite = await h.result.current.createWebRtcInvite();
    });
    const { replyCode } = await ann.session.acceptWebRtcInvite(invite.inviteCode, 'Ann');
    await act(async () => {
      await h.result.current.completeWebRtcLink(invite.peerId, replyCode);
      await flush(20);
    });
    const token = () => h.result.current.encounter.combatants.find((c) => c.id === id)!;

    await act(async () => {
      ann.session.broadcast({ type: 'claim_token', senderId: ann.session.senderId, senderName: 'Ann', combatantId: id });
      await flush(20);
      ann.session.broadcast(breath(ann, id, true, 30));
      await flush(20);
    });
    expect(token().holdingBreath).toBeFalsy();
    expect(token().breathRoundsRemaining).toBeUndefined();
    act(() => h.result.current.disconnectLiveTable());
  });
});
