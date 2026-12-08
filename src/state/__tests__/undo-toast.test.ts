// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { setupStore, useFreshDatabase } from './storeHarness';

useFreshDatabase();

describe('Undo toast', () => {
  it('names what was removed, and Undo from it brings the thing back', async () => {
    const h = await setupStore();
    await act(async () => {
      h.result.current.addMonsterToEncounter('Gobbo', 13, 40, 0);
    });
    const id = h.result.current.encounter.combatants.find((c) => c.name.startsWith('Gobbo'))!.id;
    await act(async () => h.result.current.removeCombatant(id));
    expect(h.result.current.encounter.combatants.some((c) => c.id === id)).toBe(false);

    const toast = h.result.current.toasts[0]!;
    expect(toast.text).toMatch(/^Removed Gobbo.* from the encounter\.$/);
    // the offer is live: it belongs to the newest undo step
    expect(toast.undoToken).toBe(h.result.current.undoToken);

    await act(async () => h.result.current.undo());
    expect(h.result.current.encounter.combatants.some((c) => c.id === id)).toBe(true);
    // after the undo the old offer no longer matches
    expect(toast.undoToken).not.toBe(h.result.current.undoToken);
  });

  it('goes stale as soon as something else changes', async () => {
    const h = await setupStore();
    const item = h.result.current.rawChar.items[0]!;
    await act(async () => h.result.current.removeSheetItem(item.id));
    const toast = h.result.current.toasts.find((t) => t.undoToken !== undefined)!;
    expect(toast.text).toBe(`Removed ${item.name}.`);
    expect(toast.undoToken).toBe(h.result.current.undoToken);

    await act(async () => h.result.current.adjustHp(-1));
    expect(toast.undoToken).not.toBe(h.result.current.undoToken);
  });

  it('keeps one Undo offer at a time and leaves plain toasts alone', async () => {
    const h = await setupStore();
    await act(async () => h.result.current.pushToast('hello', 'info'));
    await act(async () => h.result.current.resetEncounter());
    await act(async () => h.result.current.resetEncounter());
    const offers = h.result.current.toasts.filter((t) => t.undoToken !== undefined);
    expect(offers).toHaveLength(1);
    expect(offers[0]!.undoToken).toBe(h.result.current.undoToken);
    expect(h.result.current.toasts.some((t) => t.text === 'hello')).toBe(true);
  });
});
