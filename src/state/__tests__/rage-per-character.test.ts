// @vitest-environment jsdom
// Rage belongs to a character, not to whichever sheet is open.
import { act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase, type StoreHook } from './storeHarness';
import type { Activity } from '../../types/compendium';

useFreshDatabase();

const AXE: Activity = { id: 'axe', name: 'Axe', type: 'attack', actionEconomy: 'action', attackBonusFormula: '+100', damageFormula: '20', damageType: 'slashing' };
const FLAME: Activity = { ...AXE, id: 'flame', name: 'Flame', damageType: 'fire' };

const node = (h: StoreHook, id: string) => h.result.current.encounter.combatants.find((c) => c.id === id)!;
const raging = (h: StoreHook) => h.result.current.activeBuffs.rage;

async function newCharacter(h: StoreHook, name: string): Promise<string> {
  await act(async () => h.result.current.createNewCharacter(name));
  act(() => h.result.current.persistCharacter((c) => ({ ...c, hp: { current: 100, max: 100, temp: 0 } })));
  return h.result.current.rawChar.id;
}

async function table() {
  const h = await setupStore();
  const grog = await newCharacter(h, 'Grog');
  const vex = await newCharacter(h, 'Vex');
  act(() => h.result.current.resetEncounter());
  act(() => h.result.current.addPartyToEncounter([grog, vex]));
  act(() => h.result.current.moveCombatantToken(grog, 1, 2));
  act(() => h.result.current.moveCombatantToken(vex, 2, 2));
  vi.spyOn(Math, 'random').mockReturnValue(0.52);
  return { h, grog, vex };
}

async function open(h: StoreHook, id: string) {
  await act(async () => h.result.current.switchCharacter(id));
}

describe('Rage per character', () => {
  it('keeps each character their own switch and halves their damage with another sheet open', async () => {
    const { h, grog, vex } = await table();
    await open(h, grog);
    act(() => h.result.current.toggleRider('rage'));
    expect(node(h, grog).raging).toBe(true);
    await open(h, vex);
    expect(raging(h)).toBe(false);
    await act(async () => h.result.current.targetAttackCombatants('Orc', [grog, vex], AXE));
    expect(node(h, grog).hp.current).toBe(90);
    expect(node(h, vex).hp.current).toBe(80);
    // only the types Rage covers
    await act(async () => h.result.current.targetAttackCombatants('Orc', [grog], FLAME));
    expect(node(h, grog).hp.current).toBe(70);
    await open(h, grog);
    expect(raging(h)).toBe(true);
    act(() => h.result.current.toggleRider('rage'));
    expect(raging(h)).toBe(false);
    await act(async () => h.result.current.targetAttackCombatants('Orc', [grog], AXE));
    expect(node(h, grog).hp.current).toBe(50);
  });

  it('ends at 0 HP and on an encounter reset, and follows a character into a fight', async () => {
    const { h, grog, vex } = await table();
    act(() => h.result.current.toggleRider('rage'));
    expect(node(h, vex).raging).toBe(true);
    await act(async () => h.result.current.adjustCombatantHp(vex, -200));
    expect(node(h, vex).raging).toBe(false);
    expect(raging(h)).toBe(false);

    await open(h, grog);
    act(() => h.result.current.toggleRider('rage'));
    act(() => h.result.current.resetEncounter());
    expect(node(h, grog).raging).toBe(false);
    expect(raging(h)).toBe(false);

    // switched on before the character has a token
    await act(async () => h.result.current.createEncounter('Next fight'));
    act(() => h.result.current.toggleRider('rage'));
    expect(raging(h)).toBe(true);
    await open(h, vex);
    expect(raging(h)).toBe(false);
    act(() => h.result.current.addPartyToEncounter([grog]));
    expect(node(h, grog).raging).toBe(true);
  });

  it('survives leaving the encounter, and an undone removal leaves no second copy', async () => {
    const { h, grog } = await table();
    await open(h, grog);
    act(() => h.result.current.toggleRider('rage'));
    act(() => h.result.current.removeCombatant(grog));
    expect(raging(h)).toBe(true);
    act(() => h.result.current.addPartyToEncounter([grog]));
    expect(node(h, grog).raging).toBe(true);

    // back through the sheet's own initiative roll too
    act(() => h.result.current.removeCombatant(grog));
    act(() => h.result.current.rollCharacterInitiative());
    expect(node(h, grog).raging).toBe(true);
    await act(async () => {});

    // awaited: everything in one tick is one undo step
    await act(async () => h.result.current.removeCombatant(grog));
    await act(async () => h.result.current.undo());
    expect(node(h, grog).raging).toBe(true);
    await act(async () => h.result.current.toggleRider('rage'));
    act(() => h.result.current.removeCombatant(grog));
    expect(raging(h)).toBe(false);
  });
});
