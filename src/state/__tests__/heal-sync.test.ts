// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { setupStore, useFreshDatabase, type StoreHook } from './storeHarness';
import type { ResolvedActivity } from '../../types/character';

useFreshDatabase();

const HEAL: ResolvedActivity = {
  id: 'test-heal',
  name: 'Patch Up',
  type: 'heal',
  actionEconomy: 'free',
  damageFormula: '5',
  computedDamage: '5',
  computedAttackBonus: null,
  computedSaveDc: null,
  concentration: false,
  parentItemId: 'test-heal-item',
  parentItemName: 'Patch Up',
};

const tokenHp = (h: StoreHook, id: string) => h.result.current.encounter.combatants.find((c) => c.id === id)?.hp.current;
const sheetHp = (h: StoreHook, id: string) => h.result.current.characterList.find((c) => c.id === id)?.hp.current;

describe('healing from a sheet button keeps the sheet and the token together', () => {
  it('heals the token on a self-heal, and the saved sheet on a healed ally', async () => {
    const h = await setupStore();
    // two new characters: the demo one already has a token in the demo encounter
    await act(async () => h.result.current.createNewCharacter('Healer'));
    const me = h.result.current.rawChar.id;
    await act(async () => h.result.current.createNewCharacter('Ally'));
    const ally = h.result.current.rawChar.id;
    act(() => h.result.current.persistCharacter((c) => ({ ...c, hp: { current: 1, max: 30, temp: 0 } })));
    await act(async () => h.result.current.switchCharacter(me));
    act(() => h.result.current.persistCharacter((c) => ({ ...c, hp: { current: 10, max: 30, temp: 0 } })));
    act(() => h.result.current.addPartyToEncounter([me, ally]));

    // no target picked: the heal is for the character itself
    act(() => h.result.current.triggerActivity(HEAL));
    await waitFor(() => expect(tokenHp(h, me)).toBe(15));
    expect(h.result.current.rawChar.hp.current).toBe(15);

    act(() => h.result.current.triggerActivity(HEAL, undefined, false, [ally]));
    await waitFor(() => expect(tokenHp(h, ally)).toBe(6));
    expect(sheetHp(h, ally)).toBe(6);
  });
});
