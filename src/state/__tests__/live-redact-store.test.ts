// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase } from './storeHarness';

useFreshDatabase();
afterEach(() => vi.unstubAllGlobals());

describe('Live Table store: what the DM sends to players', () => {
  it('never puts a hidden combatant or a monster hp in a sent message', async () => {
    const posted: string[] = [];
    class FakeChannel {
      onmessage: ((ev: unknown) => void) | null = null;
      constructor(readonly name: string) {}
      postMessage(m: unknown) {
        // only the Live Table room: the DM's own player-display window is a separate local channel
        if (this.name.startsWith('dnd-forge-room-')) posted.push(JSON.stringify(m));
      }
      close() {}
    }
    vi.stubGlobal('BroadcastChannel', FakeChannel);

    const h = await setupStore();
    act(() => {
      h.result.current.addMonsterToEncounter('Hiddenwyrm', 19, 4217, 0, undefined, '5', undefined, 'secret plan');
      h.result.current.addMonsterToEncounter('Gobbo', 13, 3191, 0);
    });
    const wyrm = () => h.result.current.encounter.combatants.find((c) => c.name === 'Hiddenwyrm')!;
    const gob = () => h.result.current.encounter.combatants.find((c) => c.name === 'Gobbo')!;
    const wyrmId = wyrm().id;
    act(() => h.result.current.toggleCombatantHidden(wyrmId));
    expect(wyrm().hidden).toBe(true);

    act(() => {
      h.result.current.hostLocalTable('REDACT-TEST');
    });
    act(() => h.result.current.pushEncounterToPeers());
    // a change after hosting goes out through the automatic broadcast
    act(() => h.result.current.adjustCombatantHp(gob().id, -10));

    const sent = posted.join('\n');
    expect(sent).toContain('encounter_state');
    expect(sent).toContain(gob().id);
    expect(sent).toContain('healthBand');
    for (const secret of [wyrmId, 'Hiddenwyrm', '4217', '3191', 'secret plan']) {
      expect(sent).not.toContain(secret);
    }
    act(() => h.result.current.disconnectLiveTable());
  });
});
