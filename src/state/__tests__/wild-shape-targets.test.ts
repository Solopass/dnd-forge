// @vitest-environment jsdom
// Damage and healing on a character in Wild Shape, on the open sheet and on one that is not open.
import { act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase, logTexts, type StoreHook } from './storeHarness';
import type { Activity } from '../../types/compendium';
import type { ResolvedActivity, WildShapeForm } from '../../types/character';

useFreshDatabase();

const WOLF = { id: 'wolf', name: 'Wolf', ac: 13, speed: 40, hp: { current: 11, max: 11, temp: 0 }, attacks: [] } as unknown as WildShapeForm;
const hitFor = (n: number): Activity => ({ id: 'hit', name: 'Hit', type: 'attack', actionEconomy: 'action', attackBonusFormula: '+100', damageFormula: String(n), damageType: 'piercing' });
const BLAST: Activity = { id: 'blast', name: 'Blast', type: 'save', actionEconomy: 'action', saveAbility: 'con', saveDcFormula: '40', damageFormula: '6', damageType: 'fire' };
const DARTS: Activity = { id: 'darts', name: 'Darts', type: 'utility', actionEconomy: 'action', autoHit: true, damageFormula: '6', damageType: 'force' };
/** The darts as the sheet would hand them over. */
const SHEET_DARTS = { ...DARTS, computedDamage: '6', computedAttackBonus: null, computedSaveDc: null, parentItemId: 'i', parentItemName: 'Darts' } as ResolvedActivity;

const node = (h: StoreHook, id: string) => h.result.current.encounter.combatants.find((c) => c.id === id)!;
const saved = (h: StoreHook, id: string) => h.result.current.characterList.find((c) => c.id === id)!;

async function newCharacter(h: StoreHook, name: string): Promise<string> {
  await act(async () => h.result.current.createNewCharacter(name));
  act(() => h.result.current.persistCharacter((c) => ({ ...c, hp: { current: 100, max: 100, temp: 0 } })));
  return h.result.current.rawChar.id;
}

/** `mate` is a concentrating wolf whose sheet is closed; `me` is open; every d20 shows 11. */
async function table() {
  const h = await setupStore();
  const mate = await newCharacter(h, 'Mate');
  act(() => h.result.current.enterWildShape(WOLF));
  act(() => h.result.current.toggleCondition('Concentrating'));
  const me = await newCharacter(h, 'Me');
  act(() => h.result.current.resetEncounter());
  act(() => h.result.current.addPartyToEncounter([me, mate]));
  act(() => h.result.current.moveCombatantToken(mate, 1, 2));
  act(() => h.result.current.moveCombatantToken(me, 3, 2));
  vi.spyOn(Math, 'random').mockReturnValue(0.52);
  return { h, me, mate };
}

const checks = (h: StoreHook) => logTexts(h).filter((t) => t.startsWith('Concentration Check'));

describe('Wild Shape on a sheet that is not open', () => {
  it.each([
    ['attack', (h: StoreHook, id: string) => h.result.current.targetAttackCombatants('Orc', [id], hitFor(6))],
    ['save', (h: StoreHook, id: string) => h.result.current.targetSaveCombatants('Orc', [id], BLAST)],
    ['automatic hit', (h: StoreHook, id: string) => h.result.current.triggerActivity(SHEET_DARTS, undefined, false, [id])],
    ['typed damage', (h: StoreHook, id: string) => h.result.current.adjustCombatantHp(id, -6)],
  ])('takes %s damage on the beast, asks one check and undoes in one step', async (_name, hit) => {
    const { h, mate } = await table();
    await act(async () => hit(h, mate));
    expect(saved(h, mate).wildShapeForm!.hp.current).toBe(5);
    expect(saved(h, mate).hp.current).toBe(100);
    expect(node(h, mate).hp.current).toBe(100);
    expect(checks(h)).toHaveLength(1);
    expect(logTexts(h)).toContain('Mate: Wild Shape (Wolf) took 6 damage (5/11 HP).');
    await act(async () => h.result.current.undo());
    expect(saved(h, mate).wildShapeForm!.hp.current).toBe(11);
    await act(async () => h.result.current.redo());
    expect(saved(h, mate).wildShapeForm!.hp.current).toBe(5);
  });

  it('reverts at 0 and carries the rest to the character, on the token too', async () => {
    const { h, mate } = await table();
    await act(async () => h.result.current.targetAttackCombatants('Orc', [mate], hitFor(20)));
    expect(saved(h, mate).wildShapeForm).toBeNull();
    expect(saved(h, mate).hp.current).toBe(91);
    expect(node(h, mate).hp.current).toBe(91);
    expect(checks(h)).toHaveLength(1);
    await act(async () => h.result.current.undo());
    expect(saved(h, mate).wildShapeForm!.hp.current).toBe(11);
    expect(saved(h, mate).hp.current).toBe(100);
    expect(node(h, mate).hp.current).toBe(100);
  });

  it('is hit at the beast\'s AC, and at their own once out of the form', async () => {
    const { h, mate } = await table();
    expect(node(h, mate).ac).toBe(13);
    await act(async () => h.result.current.targetAttackCombatants('Orc', [mate], hitFor(20)));
    expect(node(h, mate).ac).toBe(12);
    await act(async () => h.result.current.undo());
    expect(node(h, mate).ac).toBe(13);
    expect(saved(h, mate).wildShapeForm!.hp.current).toBe(11);
  });

  it('heals the beast, not the character', async () => {
    const { h, mate } = await table();
    await act(async () => h.result.current.adjustCombatantHp(mate, -8));
    const potion = { id: 'heal', name: 'Potion', type: 'heal', actionEconomy: 'action', damageFormula: '3', computedDamage: '3', computedAttackBonus: null, computedSaveDc: null, parentItemId: 'i', parentItemName: 'Potion' } as ResolvedActivity;
    await act(async () => h.result.current.triggerActivity(potion, undefined, false, [mate]));
    expect(saved(h, mate).wildShapeForm!.hp.current).toBe(6);
    expect(node(h, mate).hp.current).toBe(100);
    await act(async () => h.result.current.adjustCombatantHp(mate, 2));
    expect(saved(h, mate).wildShapeForm!.hp.current).toBe(8);
  });

  it('asks one check, not two, when the open sheet is knocked out of its form', async () => {
    const { h, me } = await table();
    act(() => h.result.current.enterWildShape(WOLF));
    act(() => h.result.current.toggleCondition('Concentrating'));
    await act(async () => h.result.current.targetAttackCombatants('Orc', [me], hitFor(20)));
    expect(h.result.current.rawChar.hp.current).toBe(91);
    expect(logTexts(h).filter((t) => t.startsWith('Concentration Check required'))).toHaveLength(1);
  });
});
