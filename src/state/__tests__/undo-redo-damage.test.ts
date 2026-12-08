// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { setupStore, useFreshDatabase } from './storeHarness';

useFreshDatabase();

describe('Combat damage after undo and redo', () => {
  it('applies the full amount after undo then redo', async () => {
    const h = await setupStore();
    await waitFor(() => expect(h.result.current.startupDone).toBe(true));
    await act(async () => {
      h.result.current.addMonsterToEncounter('Gobbo', 13, 40, 0);
    });
    await waitFor(() => expect(h.result.current.encounter.combatants.some((c) => c.name === 'Gobbo')).toBe(true));
    const id = h.result.current.encounter.combatants.find((c) => c.name === 'Gobbo')!.id;
    const hp = () => h.result.current.encounter.combatants.find((c) => c.id === id)!.hp.current;
    await act(async () => h.result.current.adjustCombatantHp(id, -5));
    expect(hp()).toBe(35);
    await act(async () => h.result.current.undo());
    expect(hp()).toBe(40);
    await act(async () => h.result.current.redo());
    expect(hp()).toBe(35);
    await act(async () => h.result.current.adjustCombatantHp(id, -10));
    expect(hp()).toBe(25);
    await act(async () => h.result.current.adjustCombatantHp(id, -10));
    expect(hp()).toBe(15);
    await act(async () => h.result.current.undo());
    expect(hp()).toBe(25);
  });
});
