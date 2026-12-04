// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase } from './storeHarness';
import type { Activity } from '../../types/compendium';

useFreshDatabase();
afterEach(() => vi.unstubAllGlobals());

const MISSING_BOLT: Activity = { id: 'bolt', name: 'Fire Bolt', type: 'attack', actionEconomy: 'action', attackBonusFormula: '-30', damageFormula: '1d10', damageType: 'fire', description: 'Ranged spell attack, range 120 ft.' };

function captureRoom() {
  const posted: Array<Record<string, unknown>> = [];
  class FakeChannel {
    onmessage: ((ev: unknown) => void) | null = null;
    constructor(readonly name: string) {}
    postMessage(m: unknown) {
      if (this.name.startsWith('dnd-forge-room-')) posted.push(m as Record<string, unknown>);
    }
    close() {}
  }
  vi.stubGlobal('BroadcastChannel', FakeChannel);
  return posted;
}

describe('Live Table store: the result of a seat attack reaches the players', () => {
  it('sends a MISS as a roll card (it used to be kept on the DM screen)', async () => {
    const posted = captureRoom();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const h = await setupStore();
    act(() => {
      h.result.current.addMonsterToEncounter('Giant Rat 1', 12, 7, 0);
      h.result.current.hostLocalTable('MISS-TEST');
    });
    const rat = h.result.current.encounter.combatants.find((c) => c.name === 'Giant Rat 1')!;
    act(() => h.result.current.targetAttackCombatants(h.result.current.rawChar.name, [rat.id], MISSING_BOLT));
    const rolls = posted.filter((m) => m['type'] === 'roll');
    const miss = rolls.find((m) => String(m['text']).includes('MISS'));
    expect(miss).toBeDefined();
    expect(miss?.['card']).toBeDefined();
    act(() => h.result.current.disconnectLiveTable());
  });

  it('keeps a hidden target\'s result off the players\' channel', async () => {
    const posted = captureRoom();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const h = await setupStore();
    act(() => {
      h.result.current.addMonsterToEncounter('Hidden Rat', 12, 7, 0);
      h.result.current.hostLocalTable('HIDDEN-TEST');
    });
    const rat = h.result.current.encounter.combatants.find((c) => c.name === 'Hidden Rat')!;
    act(() => h.result.current.toggleCombatantHidden(rat.id));
    act(() => h.result.current.targetAttackCombatants(h.result.current.rawChar.name, [rat.id], MISSING_BOLT));
    expect(posted.filter((m) => m['type'] === 'roll' && String(m['text']).includes('MISS'))).toEqual([]);
    // but the DM's own log has it, with a card
    const line = h.result.current.consoleLines.find((l) => l.text.includes('MISS'));
    expect(line?.card).toBeDefined();
    expect(line?.visibility).toBe('dm_hidden');
    act(() => h.result.current.disconnectLiveTable());
  });

  it('says so when the target is gone instead of dropping the attack silently', async () => {
    captureRoom();
    const h = await setupStore();
    act(() => h.result.current.hostLocalTable('GONE-TEST'));
    act(() => h.result.current.targetAttackCombatants(h.result.current.rawChar.name, ['no-such-id'], MISSING_BOLT));
    expect(h.result.current.consoleLines.some((l) => l.text.includes('no longer in the encounter'))).toBe(true);
    act(() => h.result.current.disconnectLiveTable());
  });
});
