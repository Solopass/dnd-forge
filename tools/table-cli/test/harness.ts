/** A DM host session (the engine's LiveTableSession on the in-memory FakeNetwork) and helpers to seat CLI players at it. */
import { FakeNetwork, flush, makeSeat, type Seat } from '../../../src/engine/__tests__/live-harness';
import type { LiveTableMessage } from '../../../src/engine/live-sync';
import type { CombatEncounterState } from '../../../src/types/combat';
import { AiPlayer, type AiPlayerOptions } from '../src/ai-player';
import { TableSeat } from '../src/seat';
import type { RawCharacterState } from '../../../src/types/character';
import { playerEncounter } from './fixtures';

export async function until(cond: () => boolean, what: string, ms = 2000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for: ${what}`);
    await new Promise((r) => setTimeout(r, 2));
  }
}

export interface Table {
  net: FakeNetwork;
  host: Seat;
  /** What the DM's app would send each new player on join. */
  encounter: () => CombatEncounterState;
  setEncounter(enc: CombatEncounterState): void;
  of<T extends LiveTableMessage['type']>(type: T): Array<Extract<LiveTableMessage, { type: T }>>;
  push(): void;
}

export function makeTable(initial: CombatEncounterState = playerEncounter()): Table {
  const net = new FakeNetwork();
  let enc = initial;
  const table: Table = {
    net,
    host: undefined as unknown as Seat,
    encounter: () => enc,
    setEncounter: (e) => {
      enc = e;
    },
    of: (type) => table.host.received.filter((m) => m.type === type) as never,
    push: () => table.host.session.broadcast({ type: 'encounter_state', senderId: table.host.session.senderId, senderName: 'DM', encounter: enc }),
  };
  table.host = makeSeat(net, 'DM', {
    activeCombatantId: () => enc.combatants[enc.activeTurnIndex]?.id ?? null,
    onEvent: (ev) => {
      if (ev.type !== 'peer_joined') return;
      const seat = table.host.session.getSeat(ev.seatId);
      table.host.session.sendTo(ev.peerId, {
        type: 'snapshot',
        senderId: table.host.session.senderId,
        senderName: 'DM',
        encounter: enc,
        campaignId: 'camp-test',
        packs: [],
        partyLootGp: 0,
        partyStash: [],
        handout: null,
        yourClaim: seat?.claimedTokenId ?? null,
      });
    },
  });
  return table;
}

export interface SeatedAi {
  seat: TableSeat;
  ai: AiPlayer;
  seatId: string;
  logs: string[];
}

/** Seats one AI player at the table: invite, accept, link, wait for the DM to know the seat. */
export async function seatAi(table: Table, character: RawCharacterState, ai: Omit<AiPlayerOptions, 'out'>): Promise<SeatedAi> {
  const logs: string[] = [];
  const seat = new TableSeat({ character, transport: table.net.transport(), stepDelayMs: 0, rng: () => 0.5, out: (l) => logs.push(l) });
  const brain = new AiPlayer(seat, { decisionTimeoutMs: 400, chatCooldownMs: 60, noticeWaitMs: 40, out: (l) => logs.push(l), ...ai });
  const { peerId, inviteCode } = await table.host.session.createWebRtcInvite('DM');
  const replyCode = await seat.accept(inviteCode);
  await table.host.session.completeWebRtcLink(peerId, replyCode);
  await flush();
  await until(() => table.host.peers.some((p) => p.name === character.name && p.seatId), 'host seats the AI player');
  const seatId = table.host.peers.find((p) => p.name === character.name)?.seatId as string;
  await until(() => seat.state.encounter !== null, 'the seat gets its snapshot');
  return { seat, ai: brain, seatId, logs };
}
