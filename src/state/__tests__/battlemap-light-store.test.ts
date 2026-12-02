// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { setupStore, useFreshDatabase } from './storeHarness';

useFreshDatabase();

describe('Battlemap store: group move and map lights', () => {
  it('moves several tokens in one persist and one undo step', async () => {
    const h = await setupStore();
    // undo snapshots are coalesced within one microtask, so each step is its own awaited act
    await act(async () => {
      h.result.current.addMonsterToEncounter('Gobbo', 13, 3191, 0);
      h.result.current.addMonsterToEncounter('Gobbi', 13, 3192, 0);
    });
    const ids = h.result.current.encounter.combatants.slice(-2).map((c) => c.id);
    const pos = () => ids.map((id) => h.result.current.encounter.combatants.find((c) => c.id === id)).map((c) => [c?.x, c?.y]);
    await act(async () => h.result.current.moveCombatants([{ id: ids[0]!, x: 3, y: 4 }, { id: ids[1]!, x: 5, y: 6 }]));
    expect(pos()).toEqual([[3, 4], [5, 6]]);
    const before = h.result.current.encounter.combatants.length;
    await act(async () => h.result.current.undo());
    expect(pos()).not.toEqual([[3, 4], [5, 6]]);
    expect(h.result.current.encounter.combatants.length).toBe(before);
    expect(h.result.current.encounter.combatants.find((c) => c.id === ids[0])?.x).not.toBe(3);
    expect(h.result.current.encounter.combatants.find((c) => c.id === ids[1])?.x).not.toBe(5);
  });

  it('light brush places a map light and a second click on the cell removes it', async () => {
    const h = await setupStore();
    act(() => h.result.current.toggleMapLightAt(4, 5, 20, 20));
    expect(h.result.current.encounter.map?.lights).toMatchObject([{ x: 4, y: 5, brightFeet: 20, dimFeet: 20 }]);
    act(() => h.result.current.toggleMapLightAt(4, 5, 20, 20));
    expect(h.result.current.encounter.map?.lights).toEqual([]);
    act(() => h.result.current.updateEncounterMapSettings({ ambientLight: 'dark' }));
    expect(h.result.current.encounter.map?.ambientLight).toBe('dark');
  });

  it('gives party tokens the character darkvision', async () => {
    const h = await setupStore();
    act(() => h.result.current.addPartyToEncounter());
    const pcs = h.result.current.encounter.combatants.filter((c) => c.kind === 'pc');
    expect(pcs.length).toBeGreaterThan(0);
    const dv = h.result.current.resolvedSheet.senses.darkvision;
    for (const pc of pcs.filter((c) => c.id === h.result.current.rawChar.id)) {
      expect(pc.darkvisionFeet ?? 0).toBe(dv > 0 ? dv : 0);
    }
  });
});
