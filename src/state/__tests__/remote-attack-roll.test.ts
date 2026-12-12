// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase } from './storeHarness';
import type { Activity } from '../../types/compendium';

useFreshDatabase();
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const SWORD: Activity = { id: 'sw', name: 'Sword', type: 'attack', actionEconomy: 'action', attackBonusFormula: '+5', damageFormula: '1d8+3', damageType: 'slashing' };

/** A room channel the test can push messages into (as a player's browser would). */
function room() {
  const channels: Array<{ name: string; onmessage: ((ev: unknown) => void) | null }> = [];
  const posted: Array<Record<string, unknown>> = [];
  class FakeChannel {
    onmessage: ((ev: unknown) => void) | null = null;
    constructor(readonly name: string) {
      channels.push(this);
    }
    postMessage(m: unknown) {
      if (this.name.startsWith('dnd-forge-room-')) posted.push(m as Record<string, unknown>);
    }
    close() {}
  }
  vi.stubGlobal('BroadcastChannel', FakeChannel);
  return { posted, deliver: (m: Record<string, unknown>) => channels.filter((c) => c.name.startsWith('dnd-forge-room-')).forEach((c) => c.onmessage?.({ data: m })) };
}

async function hostWithRat() {
  vi.spyOn(Math, 'random').mockReturnValue(0.5); // d20 11
  const r = room();
  const h = await setupStore();
  act(() => {
    h.result.current.addMonsterToEncounter('Giant Rat 1', 12, 7, 0);
    h.result.current.hostLocalTable('REMOTE-ATK');
  });
  r.posted.length = 0;
  const rat = h.result.current.encounter.combatants.find((c) => c.name === 'Giant Rat 1')!;
  const send = (extra: Record<string, unknown>) =>
    act(() => r.deliver({ type: 'target_attack', senderId: 'pl-x', senderName: 'Ann', attackerName: 'Ann', targetIds: [rat.id], activity: SWORD, ...extra }));
  const cardOf = () => r.posted.filter((m) => m['type'] === 'roll').map((m) => m['card'] as { mode: string; notes?: string[]; total: number }).find((c) => c?.mode !== undefined);
  return { h, send, cardOf };
}

describe('the host rolls a remote player\'s attack as the player sent it', () => {
  it('disadvantage + Bless reach the roll while the DM\'s own switch is on advantage', async () => {
    const { h, send, cardOf } = await hostWithRat();
    act(() => h.result.current.setRollMode('advantage'));
    send({ rollModeOverride: 'disadvantage', extraAttackBonusExpr: '+1d4', modeCauses: { advantage: [], disadvantage: ['Poisoned'] } });
    const card = cardOf();
    expect(card?.mode).toBe('disadvantage');
    expect(card?.notes).toEqual(['Disadvantage: Poisoned']);
    // d20 11 + 5 + d4 (0.5 -> 3) = 19
    expect(card?.total).toBe(19);
  });
  it('with no mode in the message the attack is normal, never the DM\'s switch', async () => {
    const { h, send, cardOf } = await hostWithRat();
    act(() => h.result.current.setRollMode('advantage'));
    send({});
    const card = cardOf();
    expect(card?.mode).toBe('normal');
    expect(card?.notes).toBeUndefined();
  });
  it('a mode sent without causes is not labelled "chosen by hand"', async () => {
    const { h, send, cardOf } = await hostWithRat();
    act(() => h.result.current.setRollMode('advantage'));
    send({ rollModeOverride: 'advantage' });
    const card = cardOf();
    expect(card?.mode).toBe('advantage');
    expect(JSON.stringify(card?.notes ?? [])).not.toContain('chosen by hand');
  });
  it('the crit threshold counts: a natural 19 crits at 19-20', async () => {
    const { send, cardOf } = await hostWithRat();
    vi.spyOn(Math, 'random').mockReturnValue(0.9); // d20 19
    send({ critThreshold: 19 });
    expect((cardOf() as unknown as { crit?: boolean }).crit).toBe(true);
  });
});
