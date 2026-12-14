// @vitest-environment jsdom
// 2014 exhaustion: disadvantage on checks from level 1, on attacks and saves from level 3. 2024 is a number instead.
import { act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase, type StoreHook } from './storeHarness';
import { resolveConditionRollMode, rollConditionsOf } from '../../engine/conditions';
import type { Activity } from '../../types/compendium';

useFreshDatabase();

describe('exhaustion as a cause of disadvantage', () => {
  it.each([
    [0, 'normal', 'normal', 'normal'],
    [1, 'disadvantage', 'normal', 'normal'],
    [2, 'disadvantage', 'normal', 'normal'],
    [3, 'disadvantage', 'disadvantage', 'disadvantage'],
    [5, 'disadvantage', 'disadvantage', 'disadvantage'],
  ])('2014 level %i', (level, check, attack, save) => {
    const conditions = rollConditionsOf([], level, '2014');
    expect(resolveConditionRollMode(conditions, 'check', 'str').mode).toBe(check);
    expect(resolveConditionRollMode(conditions, 'attack').mode).toBe(attack);
    expect(resolveConditionRollMode(conditions, 'save', 'con').mode).toBe(save);
  });

  it('2024 gives none', () => {
    expect(rollConditionsOf(['Prone'], 5, '2024')).toEqual(['Prone']);
  });
});

const BLAST: Activity = { id: 'blast', name: 'Blast', type: 'save', actionEconomy: 'action', saveAbility: 'con', saveDcFormula: '40', damageFormula: '6', damageType: 'fire' };
const notes = (h: StoreHook, label: RegExp) => h.result.current.consoleLines.find((l) => l.card && label.test(l.card.label))?.card?.notes ?? [];

async function tired(level: number, exhaustionRule: '2014' | '2024') {
  const h = await setupStore();
  await act(async () => h.result.current.createNewCharacter('Tired'));
  act(() => h.result.current.updateHouseRules({ ...h.result.current.houseRules, exhaustionRule }));
  act(() => h.result.current.persistCharacter((c) => ({ ...c, hp: { current: 50, max: 50, temp: 0 }, exhaustion: level })));
  const id = h.result.current.rawChar.id;
  act(() => h.result.current.resetEncounter());
  act(() => h.result.current.addPartyToEncounter([id]));
  vi.spyOn(Math, 'random').mockReturnValue(0.52);
  return { h, id };
}

describe('on the sheet', () => {
  it('reaches its own saves, the concentration save, a death save and saves forced by others', async () => {
    const { h, id } = await tired(3, '2014');
    act(() => h.result.current.rollCheck({ kind: 'save', ability: 'wis', label: 'WIS Save', modifier: 0 }));
    expect(notes(h, /^WIS Save/)).toEqual(['Disadvantage: Exhaustion 3']);
    act(() => h.result.current.rollConcentrationSave(10));
    expect(notes(h, /^Concentration Save/)).toContain('Disadvantage: Exhaustion 3');
    act(() => h.result.current.rollDeathSave());
    expect(notes(h, /^Death Save/)).toContain('Disadvantage: Exhaustion 3');
    await act(async () => h.result.current.targetSaveCombatants('Orc', [id], BLAST));
    expect(h.result.current.consoleLines.some((l) => `${l.text} ${(l.card?.notes ?? []).join(' ')}`.includes('Disadvantage: Exhaustion 3') && /Blast/.test(`${l.text}${l.card?.label}`))).toBe(true);
  });

  it('is only a penalty under the 2024 rule', async () => {
    const { h } = await tired(3, '2024');
    act(() => h.result.current.rollCheck({ kind: 'save', ability: 'wis', label: 'WIS Save', modifier: -6 }));
    expect(notes(h, /^WIS Save/)).toEqual(['Exhaustion 3']);
  });
});
