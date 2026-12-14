// @vitest-environment jsdom
// A player's Rage switch reaches the DM, and only for the token that player claimed.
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

const rage = (seat: Seat, combatantId: string, on: boolean): LiveTableMessage => ({ type: 'token_rage', senderId: seat.session.senderId, senderName: seat.name, combatantId, on });

describe('token_rage', () => {
  it('is read only when well formed', () => {
    const base = { type: 'token_rage', senderId: 's', senderName: 'Ann', combatantId: 'pc-1', on: true };
    expect(parseLiveTableMessage(base)).toMatchObject({ type: 'token_rage', combatantId: 'pc-1', on: true });
    expect(parseLiveTableMessage({ ...base, on: 'yes' })).toBeNull();
    expect(parseLiveTableMessage({ ...base, combatantId: 7 })).toBeNull();
  });

  it('the host puts it on the claimed token only', async () => {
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
      ann.session.broadcast(rage(ann, id, true));
      await flush(20);
    });
    expect(token().raging).toBeFalsy();
    expect(ann.received.some((m) => m.type === 'seat_notice' && m.code === 'action_refused')).toBe(true);

    await act(async () => {
      ann.session.broadcast({ type: 'claim_token', senderId: ann.session.senderId, senderName: 'Ann', combatantId: id });
      await flush(20);
      ann.session.broadcast(rage(ann, id, true));
      await flush(20);
    });
    await waitFor(() => expect(token().raging).toBe(true));
    await act(async () => {
      ann.session.broadcast(rage(ann, id, false));
      await flush(20);
    });
    expect(token().raging).toBe(false);
    act(() => h.result.current.disconnectLiveTable());
  });

  it('a player sends their switch for their claimed token', async () => {
    const net = new FakeNetwork();
    setWebRtcTransportForTests(() => net.transport());
    const h = await setupStore();
    const id = h.result.current.rawChar.id;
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
      await flush(20);
    });
    act(() => h.result.current.claimCombatantToken(id));
    await act(async () => {
      h.result.current.toggleRider('rage');
      await flush(20);
    });
    const sent = dm.received.filter((m) => m.type === 'token_rage');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ combatantId: id, on: true });
    expect(h.result.current.activeBuffs.rage).toBe(true);
    act(() => h.result.current.disconnectLiveTable());
  });

  it('a switch made before the player has a token waits, and is sent once they claim one', async () => {
    const net = new FakeNetwork();
    setWebRtcTransportForTests(() => net.transport());
    const h = await setupStore();
    const id = h.result.current.rawChar.id;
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
      await flush(20);
    });
    const sent = () => dm.received.filter((m) => m.type === 'token_rage');
    await act(async () => {
      h.result.current.toggleRider('rage');
      await flush(20);
    });
    expect(h.result.current.activeBuffs.rage).toBe(true);
    expect(sent()).toHaveLength(0);
    await act(async () => {
      h.result.current.claimCombatantToken(id);
      await flush(20);
    });
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ combatantId: id, on: true });
    expect(h.result.current.activeBuffs.rage).toBe(true);
    act(() => h.result.current.disconnectLiveTable());
  });
});
