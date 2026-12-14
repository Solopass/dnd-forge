// @vitest-environment jsdom
// A monster put into an encounter saves with the bonus of its stat block.
import { act } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase, logTexts } from './storeHarness';
import type { Activity } from '../../types/compendium';

useFreshDatabase();

it('a spawned Ogre uses its scores for a save that is not Dexterity', async () => {
  const h = await setupStore();
  act(() => h.result.current.resetEncounter());
  await act(async () => h.result.current.spawnMonsterFromCompendium('Ogre', 1));
  const token = h.result.current.encounter.combatants.find((c) => c.name.startsWith('Ogre'))!;
  expect(token.monsterMeta!.abilities).toMatchObject({ str: 19, con: 16 });
  vi.spyOn(Math, 'random').mockReturnValue(0.52); // every d20 shows 11
  const blast = (saveAbility: 'str' | 'con' | 'int'): Activity => ({ id: saveAbility, name: `Blast ${saveAbility}`, type: 'save', actionEconomy: 'action', saveAbility, saveDcFormula: '12', damageFormula: '2', damageType: 'fire' });
  for (const [ability, total] of [['str', 15], ['con', 14], ['int', 8]] as const) {
    await act(async () => h.result.current.targetSaveCombatants('Mage', [token.id], blast(ability)));
    expect(logTexts(h).find((t) => t.includes(`Blast ${ability}`)), ability).toMatch(new RegExp(`\\b${total}\\b`));
  }
});
