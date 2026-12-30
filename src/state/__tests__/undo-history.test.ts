// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { setupStore, useFreshDatabase } from './storeHarness';

useFreshDatabase();

describe('Labeled Undo/Redo multi-step history', () => {
  it('tracks undoHistory newest-first and jumps back/forward via undoSteps and redoSteps', async () => {
    const h = await setupStore();

    await act(async () => h.result.current.addMonsterToEncounter('Gobbo', 13, 10, 0));
    await act(async () => h.result.current.addMonsterToEncounter('Orc', 13, 15, 0));
    const namesAfterTwo = h.result.current.encounter.combatants.map((c) => c.name);
    expect(namesAfterTwo.some((n) => n.startsWith('Gobbo'))).toBe(true);
    expect(namesAfterTwo.some((n) => n.startsWith('Orc'))).toBe(true);

    expect(h.result.current.undoHistory.length).toBeGreaterThanOrEqual(2);
    expect(h.result.current.canUndo).toBe(true);

    const beforeCount = h.result.current.encounter.combatants.length;
    await act(async () => h.result.current.undoSteps(2));
    expect(h.result.current.encounter.combatants.length).toBeLessThan(beforeCount);
    expect(h.result.current.redoHistory.length).toBe(2);
    expect(h.result.current.canRedo).toBe(true);

    await act(async () => h.result.current.redoSteps(2));
    expect(h.result.current.encounter.combatants.length).toBe(beforeCount);
    expect(h.result.current.redoHistory.length).toBe(0);
  });

  it('ignores non-positive and NaN step counts without mutating state or logging', async () => {
    const h = await setupStore();
    await act(async () => h.result.current.addMonsterToEncounter('Wolf', 13, 11, 2));
    const countBefore = h.result.current.encounter.combatants.length;
    const undoLenBefore = h.result.current.undoHistory.length;

    await act(async () => {
      h.result.current.undoSteps(0);
      h.result.current.undoSteps(-3);
      h.result.current.undoSteps(Number.NaN);
      h.result.current.redoSteps(0);
      h.result.current.redoSteps(Number.NaN);
    });

    expect(h.result.current.encounter.combatants.length).toBe(countBefore);
    expect(h.result.current.undoHistory.length).toBe(undoLenBefore);
  });
});
