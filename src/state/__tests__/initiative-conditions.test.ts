// @vitest-environment jsdom
// Initiative is a Dexterity check: conditions and 2014 exhaustion count, whoever rolls it.
import { act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase, logTexts, type StoreHook } from './storeHarness';
import { initiativeRollMode } from '../../engine/conditions';

useFreshDatabase();

describe('initiative roll mode', () => {
  it.each([
    [['Poisoned'], '2014', 'disadvantage'],
    [['Frightened'], '2024', 'disadvantage'],
    [['Exhaustion 1'], '2014', 'disadvantage'],
    [['Restrained', 'Prone'], '2024', 'normal'],
    [['Surprised'], '2024', 'disadvantage'],
    [['Surprised'], '2014', 'normal'],
    [['Stunned'], '2024', 'disadvantage'],
    [['Invisible'], '2024', 'advantage'],
    [['Invisible'], '2014', 'normal'],
    [['Invisible', 'Poisoned', 'Surprised'], '2024', 'normal'],
  ] as const)('%j under the %s rule: %s', (conditions, rule, mode) => {
    expect(initiativeRollMode(conditions, rule).mode).toBe(mode);
  });
});

/** d20s come in pairs: 20 then 1, so a normal roll shows 20 and one with disadvantage 1. */
function pairs() {
  let i = 0;
  vi.spyOn(Math, 'random').mockImplementation(() => (i++ % 2 === 0 ? 0.999 : 0));
}

async function tired(h: StoreHook) {
  await act(async () => h.result.current.createNewCharacter('Tired'));
  act(() => h.result.current.updateHouseRules({ ...h.result.current.houseRules, exhaustionRule: '2014', surpriseRule: '2014' }));
  await act(async () => h.result.current.persistCharacter((c) => ({ ...c, exhaustion: 1 })));
  return h.result.current.rawChar.id;
}

it('on the sheet, and the card says why', async () => {
  const h = await setupStore();
  const id = await tired(h);
  act(() => h.result.current.resetEncounter());
  pairs();
  act(() => h.result.current.rollCharacterInitiative());
  const card = h.result.current.consoleLines.find((l) => l.card?.label === 'Tired Initiative')!.card!;
  expect(card).toMatchObject({ mode: 'disadvantage', notes: ['Disadvantage: Exhaustion 1'] });
  expect(h.result.current.encounter.combatants.find((c) => c.id === id)!.initiative).toBe(1 + h.result.current.resolvedSheet.initiative.final);
});

it.each(['rollAllInitiative', 'startCombat'] as const)('%s counts a sheet that is not open, and never names a hidden monster', async (roll) => {
  const h = await setupStore();
  const id = await tired(h);
  await act(async () => h.result.current.createNewCharacter('Other'));
  await act(async () => h.result.current.createEncounter('Fight'));
  act(() => h.result.current.addPartyToEncounter([id]));
  act(() => h.result.current.addMonsterToEncounter('Goblin', 12, 7, 2));
  act(() => h.result.current.addMonsterToEncounter('Lurker', 12, 7, 2));
  const find = (name: string) => h.result.current.encounter.combatants.find((c) => c.name === name)!;
  act(() => h.result.current.toggleCombatantCondition(find('Goblin').id, 'Poisoned'));
  act(() => h.result.current.toggleCombatantCondition(find('Lurker').id, 'Poisoned'));
  act(() => h.result.current.toggleCombatantHidden(find('Lurker').id));
  pairs();
  await act(async () => h.result.current[roll]());
  for (const name of ['Tired', 'Goblin', 'Lurker']) expect(find(name).initiative, name).toBe(1 + find(name).dexModifier);
  const line = logTexts(h).find((t) => t.includes('Goblin (Disadvantage: Poisoned)'))!;
  expect(line).toContain('Tired (Disadvantage: Exhaustion 1)');
  expect(line).not.toContain('Lurker');
});

it.each(['rollAllInitiative', 'startCombat'] as const)('%s adds the whole initiative bonus of a sheet, the 2024 exhaustion penalty included', async (roll) => {
  const h = await setupStore();
  const id = await tired(h);
  act(() => h.result.current.updateHouseRules({ ...h.result.current.houseRules, exhaustionRule: '2024' }));
  const dex = h.result.current.resolvedSheet.abilities.dex.modifier;
  const alert = { id: 'alert', name: 'Quick', source: 'Homebrew', ruleset: 'homebrew' as const, category: 'feat' as const, activities: [], entries: [], equipped: true, modifiers: [{ target: 'initiative', value: 5 }] };
  await act(async () => h.result.current.persistCharacter((c) => ({ ...c, items: [...c.items, alert as unknown as (typeof c.items)[number]] })));
  expect(h.result.current.resolvedSheet.initiative.final).toBe(dex + 5 - 2);
  await act(async () => h.result.current.createNewCharacter('Other'));
  await act(async () => h.result.current.createEncounter('Fight'));
  act(() => h.result.current.addPartyToEncounter([id]));
  vi.spyOn(Math, 'random').mockReturnValue(0.52); // every d20 shows 11
  await act(async () => h.result.current[roll]());
  expect(h.result.current.encounter.combatants.find((c) => c.id === id)!.initiative).toBe(11 + dex + 5 - 2);
});
