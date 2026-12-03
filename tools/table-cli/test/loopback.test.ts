/** A real WebRTC data channel through node-datachannel (a host LiveTableSession and a CLI seat in one process). Skips itself if the native module cannot load. */
import { describe, expect, test } from 'bun:test';
import { LiveTableSession, type LiveTableMessage } from '../../../src/engine/live-sync';
import { TableSeat } from '../src/seat';
import { createCliTransport } from '../src/transport';
import { BRENNA_ID, brennaSheet, playerEncounter } from './fixtures';
import { until } from './harness';

let available = true;
try {
  await import('node-datachannel/polyfill');
} catch {
  available = false;
}

describe('real node-datachannel loopback', () => {
  test.skipIf(!available)(
    'handshake, snapshot, claim, chat and an AI-seat message over a real data channel',
    async () => {
      const transport = await createCliTransport([]); // no STUN: both ends are this computer
      const received: LiveTableMessage[] = [];
      const host: LiveTableSession = new LiveTableSession((m) => received.push(m), () => {}, {
        transport,
        onEvent: (ev) => {
          if (ev.type !== 'peer_joined') return;
          host.sendTo(ev.peerId, { type: 'snapshot', senderId: host.senderId, senderName: 'DM', encounter: playerEncounter(), campaignId: 'c', packs: [], partyLootGp: 0, partyStash: [], handout: null, yourClaim: null });
        },
      });
      const seat = new TableSeat({ character: brennaSheet(), transport, stepDelayMs: 0 });
      try {
        const { peerId, inviteCode } = await host.createWebRtcInvite('DM');
        const reply = await seat.accept(inviteCode);
        expect(reply.startsWith('DFA')).toBe(true);
        await host.completeWebRtcLink(peerId, reply);
        await until(() => seat.connected && seat.state.encounter !== null && host.getSeat(peerId)?.claimedTokenId === BRENNA_ID, 'connected, snapshot and claim', 15_000);
        expect(host.getSeat(peerId)?.client).toBe('cli');
        await until(() => seat.mode === 'approve', 'ai_control reaches the seat', 5000);
        seat.chat('hello over a real channel');
        await until(() => received.some((m) => m.type === 'chat' && m.text === 'hello over a real channel'), 'chat arrives', 5000);
        seat.propose('p1', 'Brenna: dodge', { type: 'dodge' });
        await until(() => received.some((m) => m.type === 'ai_proposal'), 'proposal arrives', 5000);
      } finally {
        seat.close();
        host.disconnect();
      }
    },
    30_000
  );
});
