// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase, logTexts, type StoreHook } from './storeHarness';
import type { Activity } from '../../types/compendium';

useFreshDatabase();

const LIFE_DRAIN_SAVE: Activity = {
  id: 'life-drain-save',
  name: 'Life Drain',
  type: 'attack',
  actionEconomy: 'action',
  attackBonusFormula: '+100',
  damageFormula: '14',
  damageType: 'necrotic',
  description:
    'Melee Weapon Attack: +4 to hit, reach 5 ft., one creature. Hit: 14 necrotic damage. The target must succeed on a DC 40 Constitution saving throw or its hit point maximum is reduced by an amount equal to the damage taken.',
};

const LIFE_DRAIN_DIRECT: Activity = {
  id: 'life-drain-direct',
  name: 'Bite',
  type: 'attack',
  actionEconomy: 'action',
  attackBonusFormula: '+100',
  damageFormula: '10',
  damageType: 'necrotic',
  description:
    'Melee Attack Roll: +6, reach 5 ft. Hit: 10 Necrotic damage. If the target is a creature, its Hit Point maximum decreases by an amount equal to the damage taken.',
};

const node = (h: StoreHook, id: string) => h.result.current.encounter.combatants.find((c) => c.id === id)!;

async function table() {
  const h = await setupStore();
  await act(async () => h.result.current.createNewCharacter('Hero'));
  act(() => h.result.current.persistCharacter((c) => ({ ...c, hp: { current: 50, max: 50, temp: 0 } })));
  const hero = h.result.current.rawChar.id;
  act(() => h.result.current.resetEncounter());
  act(() => h.result.current.addPartyToEncounter([hero]));
  let foe = '';
  await act(async () => {
    foe = h.result.current.spawnMonsterFromCompendium('Goblin', 1)[0] ?? '';
  });
  act(() => h.result.current.moveCombatantToken(foe, 2, 2));
  act(() => h.result.current.moveCombatantToken(hero, 3, 2));
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  return { h, hero, foe };
}

describe('max HP reduction in the store', () => {
  it('reduces max HP on a failed Life Drain save, caps healing, and clears on Long Rest', async () => {
    const { h, hero, foe } = await table();

    await act(async () => h.result.current.triggerCombatantActivity(foe, LIFE_DRAIN_SAVE, [hero]));
    expect(node(h, hero).hp.current).toBe(36);
    expect(node(h, hero).hp.maxPenalty).toBe(14);
    expect(h.result.current.rawChar.hp.maxPenalty).toBe(14);
    expect(logTexts(h).some((t) => t.includes('Hit point maximum reduced by 14 (now 36/50)'))).toBe(true);

    // Healing cannot push past the reduced max (36)
    act(() => h.result.current.adjustCombatantHp(hero, 20));
    expect(node(h, hero).hp.current).toBe(36);
    expect(h.result.current.rawChar.hp.current).toBe(36);

    // Long Rest clears maxPenalty and restores full HP
    act(() => h.result.current.takeRest('long_rest'));
    expect(h.result.current.rawChar.hp.maxPenalty).toBeUndefined();
    expect(h.result.current.rawChar.hp.current).toBe(50);
  });

  it('reduces max HP immediately on a direct 2024 Life Drain hit without a save', async () => {
    const { h, hero, foe } = await table();

    await act(async () => h.result.current.triggerCombatantActivity(foe, LIFE_DRAIN_DIRECT, [hero]));
    expect(node(h, hero).hp.current).toBe(40);
    expect(node(h, hero).hp.maxPenalty).toBe(10);
    expect(h.result.current.rawChar.hp.maxPenalty).toBe(10);
  });
});
