// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { setupStore, useFreshDatabase } from './storeHarness';

useFreshDatabase();

describe('the character combat row follows the sheet AC', () => {
  it('changing worn armor or a shield changes the AC on the character row', async () => {
    const h = await setupStore();
    await waitFor(() => expect(h.result.current.startupDone).toBe(true));
    await act(async () => h.result.current.addPartyToEncounter());
    const rowAc = (): number | undefined =>
      h.result.current.encounter.combatants.find((c) => c.id === h.result.current.rawChar.id)?.ac;
    await waitFor(() => expect(rowAc()).toBe(h.result.current.resolvedSheet.ac.final));
    const start = h.result.current.resolvedSheet.ac.final;
    const armor = h.result.current.rawChar.items.find((i) => i.category === 'armor' && i.equipped);
    expect(armor).toBeDefined();
    await act(async () => h.result.current.toggleItemEquipped(armor!.id));
    expect(h.result.current.resolvedSheet.ac.final).not.toBe(start);
    await waitFor(() => expect(rowAc()).toBe(h.result.current.resolvedSheet.ac.final));
  });
});
