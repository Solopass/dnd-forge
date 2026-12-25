// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase, logTexts, type StoreHook } from './storeHarness';
import type { ResolvedActivity } from '../../types/character';

useFreshDatabase();

const node = (h: StoreHook, id: string) => h.result.current.encounter.combatants.find((c) => c.id === id)!;
const active = (h: StoreHook) => h.result.current.encounter.combatants[h.result.current.encounter.activeTurnIndex]!.id;
const step = (h: StoreHook) => act(async () => h.result.current.stepCombatTurn());

const BLESS = {
  id: 'b',
  name: 'Bless',
  type: 'utility',
  actionEconomy: 'action',
  computedAttackBonus: null,
  computedSaveDc: null,
  concentration: true,
  parentItemId: 'none',
  parentItemName: 'Bless',
} as ResolvedActivity;

async function setupEncounter() {
  const h = await setupStore();
  await act(async () => h.result.current.createNewCharacter('Hero'));
  await act(async () =>
    h.result.current.persistCharacter((c) => ({ ...c, hp: { current: 30, max: 30, temp: 0 } }))
  );
  const heroId = h.result.current.rawChar.id;
  await act(async () => h.result.current.resetEncounter());
  for (const c of h.result.current.encounter.combatants) {
    await act(async () => h.result.current.removeCombatant(c.id));
  }
  await act(async () => h.result.current.addPartyToEncounter([heroId]));
  let foeId = '';
  await act(async () => {
    foeId = h.result.current.addMonsterToEncounter('Pyro', 10, 30, 0, [], '1', {
      ac: 12,
      hp: 30,
      dexModifier: 0,
      immunities: ['fire'],
    });
  });
  await act(async () => h.result.current.rollAllInitiative());
  await act(async () => h.result.current.setCombatantInitiative(foeId, 20));
  await act(async () => h.result.current.setCombatantInitiative(heroId, 10));
  for (let i = 0; i < 2 && active(h) !== foeId; i++) await step(h);
  return { h, heroId, foeId };
}

describe('repeating turn damage (Phase 3)', () => {
  it('deals damage at the start of the target turn and asks for a concentration check', async () => {
    const { h, heroId } = await setupEncounter();
    await act(async () => h.result.current.triggerActivity(BLESS));
    await act(async () =>
      h.result.current.addTimedCombatEffect('On Fire', 2, heroId, { dice: '6', type: 'fire', when: 'start' })
    );
    expect(node(h, heroId).hp.current).toBe(30);
    await step(h); // Pyro ends -> Hero starts -> takes 6 fire damage
    expect(active(h)).toBe(heroId);
    expect(node(h, heroId).hp.current).toBe(24);
    expect(logTexts(h).some((t) => t.includes('6 fire damage from On Fire (start of turn'))).toBe(true);
    expect(h.result.current.pendingConcDc).toBe(10);
  });

  it('deals damage at the end of the target turn', async () => {
    const { h, heroId } = await setupEncounter();
    await act(async () =>
      h.result.current.addTimedCombatEffect('Burning', 2, heroId, { dice: '5', type: 'fire', when: 'end' })
    );
    await step(h); // Pyro -> Hero starts (no damage yet)
    expect(node(h, heroId).hp.current).toBe(30);
    await step(h); // Hero ends -> takes 5 fire damage
    expect(node(h, heroId).hp.current).toBe(25);
    expect(logTexts(h).some((t) => t.includes('5 fire damage from Burning (end of turn'))).toBe(true);
  });

  it('respects damage immunities', async () => {
    const { h, foeId } = await setupEncounter();
    await act(async () =>
      h.result.current.addTimedCombatEffect('On Fire', 2, foeId, { dice: '8', type: 'fire', when: 'end' })
    );
    await step(h); // Pyro ends -> immune to fire -> 0 damage
    expect(node(h, foeId).hp.current).toBe(30);
    expect(logTexts(h).some((t) => t.includes('Pyro: 0 fire damage from On Fire'))).toBe(true);
  });

  it('adds a death save failure when a PC at 0 HP takes repeating damage', async () => {
    const { h, heroId } = await setupEncounter();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    await act(async () =>
      h.result.current.persistCharacter((c) => ({ ...c, hp: { current: 0, max: 30, temp: 0 }, deathSaves: { successes: 0, failures: 0 } }))
    );
    await act(async () =>
      h.result.current.addTimedCombatEffect('On Fire', 2, heroId, { dice: '4', type: 'fire', when: 'start' })
    );
    await step(h); // Pyro -> Hero starts at 0 HP -> takes 4 fire -> 1 death save failure
    expect(h.result.current.rawChar.deathSaves.failures).toBe(1);
  });
});
