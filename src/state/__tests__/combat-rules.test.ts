// @vitest-environment jsdom
// Combat rules the store applies to a fight: concentration, saves, automatic hits and damage defences.
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { setupStore, useFreshDatabase, logTexts, type StoreHook } from './storeHarness';
import type { RawCharacterState, ResolvedActivity } from '../../types/character';

useFreshDatabase();

const activity = (over: Partial<ResolvedActivity>) => ({
  id: 'test-act',
  name: 'Test',
  type: 'utility',
  actionEconomy: 'free',
  computedAttackBonus: null,
  computedSaveDc: null,
  concentration: false,
  parentItemId: 'test-item',
  parentItemName: 'Test',
  ...over,
}) as ResolvedActivity;
const BLESS = activity({ name: 'Bless', parentItemName: 'Bless', concentration: true });

const node = (h: StoreHook, id: string) => h.result.current.encounter.combatants.find((c) => c.id === id);
const holds = (h: StoreHook, id: string) => h.result.current.encounter.activeEffects.some((e) => e.sourceCombatantId === id && e.isConcentration);

async function newCharacter(h: StoreHook, name: string, patch: Partial<RawCharacterState> = {}): Promise<string> {
  await act(async () => h.result.current.createNewCharacter(name));
  act(() => h.result.current.persistCharacter((c) => ({ ...c, hp: { current: 30, max: 30, temp: 0 }, ...patch })));
  return h.result.current.rawChar.id;
}

/** A table with two characters (`mate` saved, `me` open) and one goblin. */
async function table(patch: { me?: Partial<RawCharacterState>; mate?: Partial<RawCharacterState> } = {}) {
  const h = await setupStore();
  const mate = await newCharacter(h, 'Mate', patch.mate);
  const me = await newCharacter(h, 'Me', patch.me);
  act(() => h.result.current.resetEncounter());
  act(() => h.result.current.addPartyToEncounter([me, mate]));
  let goblin = '';
  await act(async () => {
    goblin = h.result.current.spawnMonsterFromCompendium('Goblin', 1)[0] ?? '';
  });
  return { h, me, mate, goblin };
}

const open = async (h: StoreHook, id: string) => act(async () => h.result.current.switchCharacter(id));

describe('concentration ends at 0 HP', () => {
  it('on the open sheet: one line, no save asked, and undo brings it back', async () => {
    const { h, me } = await table();
    act(() => h.result.current.triggerActivity(BLESS));
    expect(holds(h, me)).toBe(true);

    await new Promise((r) => setTimeout(r, 5));
    await act(async () => h.result.current.adjustHp(-99));
    expect(node(h, me)?.hp.current).toBe(0);
    expect(holds(h, me)).toBe(false);
    expect(h.result.current.pendingConcDc).toBeNull();
    await waitFor(() => expect(logTexts(h).filter((t) => t.includes('fell to 0 HP'))).toHaveLength(1));

    await act(async () => h.result.current.undo());
    expect(node(h, me)?.hp.current).toBe(30);
    expect(holds(h, me)).toBe(true);
  });

  it('on a saved character and on a monster hit by hand', async () => {
    const { h, me, mate, goblin } = await table();
    await open(h, mate);
    act(() => h.result.current.triggerActivity(BLESS));
    await open(h, me);
    expect(holds(h, mate)).toBe(true);
    await act(async () => h.result.current.adjustCombatantHp(mate, -99));
    expect(holds(h, mate)).toBe(false);

    act(() => h.result.current.toggleCombatantCondition(goblin, 'Concentrating'));
    await act(async () => h.result.current.adjustCombatantHp(goblin, -99));
    expect(node(h, goblin)?.conditions).not.toContain('Concentrating');
    await waitFor(() => expect(logTexts(h).filter((t) => t.includes('fell to 0 HP'))).toHaveLength(2));
  });
});
