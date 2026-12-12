// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase } from './storeHarness';
import type { Activity } from '../../types/compendium';

useFreshDatabase();
beforeEach(() => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const claw: Activity = { id: 'act-claw', name: 'Claw', type: 'attack', actionEconomy: 'action', attackBonusFormula: '+4', damageFormula: '1d6+2', damageType: 'slashing' };

function stubRoomChannel() {
  const posted: string[] = [];
  class FakeChannel {
    onmessage: ((ev: unknown) => void) | null = null;
    constructor(readonly name: string) {}
    postMessage(m: unknown) {
      if (this.name.startsWith('dnd-forge-room-')) posted.push(JSON.stringify(m));
    }
    close() {}
  }
  vi.stubGlobal('BroadcastChannel', FakeChannel);
  return posted;
}

describe('why a roll has advantage or disadvantage (card notes)', () => {
  it('a Poisoned check names the condition and the table gets the same note', async () => {
    const posted = stubRoomChannel();
    const h = await setupStore();
    act(() => h.result.current.hostLocalTable('RR-1'));
    act(() => h.result.current.toggleCondition('Poisoned'));
    posted.length = 0;
    act(() => h.result.current.rollCheck({ label: 'Stealth', modifier: 5, kind: 'skill', skill: 'stealth' }));
    const line = h.result.current.consoleLines.find((l) => l.text.startsWith('Stealth'));
    expect(line?.card?.mode).toBe('disadvantage');
    expect(line?.card?.notes).toEqual(['Disadvantage: Poisoned']);
    expect(posted.join('\n')).toContain('Disadvantage: Poisoned');
    act(() => h.result.current.disconnectLiveTable());
  });

  it('the hand switch is named, and hand advantage against Poisoned names both and cancels', async () => {
    const h = await setupStore();
    act(() => h.result.current.setRollMode('advantage'));
    act(() => h.result.current.rollCheck({ label: 'Athletics', modifier: 2, kind: 'skill', skill: 'athletics' }));
    expect(h.result.current.consoleLines.find((l) => l.text.startsWith('Athletics'))?.card?.notes).toEqual(['Advantage: chosen by hand']);
    act(() => h.result.current.toggleCondition('Poisoned'));
    act(() => h.result.current.rollCheck({ label: 'Acrobatics', modifier: 2, kind: 'skill', skill: 'acrobatics' }));
    const card = h.result.current.consoleLines.find((l) => l.text.startsWith('Acrobatics'))?.card;
    expect(card?.mode).toBe('normal');
    expect(card?.notes).toEqual(['Advantage: chosen by hand', 'Disadvantage: Poisoned', 'Cancel out: rolled normally']);
  });

  it('initiative and a plain roll with no switch have no reason notes', async () => {
    const h = await setupStore();
    act(() => h.result.current.rollCheck({ label: 'Stealth', modifier: 5, kind: 'skill', skill: 'stealth' }));
    expect(h.result.current.consoleLines.find((l) => l.text.startsWith('Stealth'))?.card?.notes).toBeUndefined();
    act(() => h.result.current.setRollMode('disadvantage'));
    act(() => h.result.current.rollCharacterInitiative());
    expect(h.result.current.consoleLines.find((l) => l.text.includes('Initiative'))?.card?.notes).toEqual(['Disadvantage: chosen by hand']);
  });

  it('a hidden Poisoned monster: the reason stays on the DM side and never reaches the wire', async () => {
    const posted = stubRoomChannel();
    const h = await setupStore();
    act(() => h.result.current.addMonsterToEncounter('Lurkerwyrm', 12, 22, 2));
    act(() => h.result.current.setDmRollsHidden(false));
    const wyrm = () => h.result.current.encounter.combatants.find((c) => c.name === 'Lurkerwyrm')!;
    act(() => h.result.current.toggleCombatantHidden(wyrm().id));
    act(() => h.result.current.toggleCombatantCondition(wyrm().id, 'Poisoned'));
    act(() => h.result.current.hostLocalTable('RR-2'));
    posted.length = 0;
    act(() => h.result.current.triggerCombatantActivity(wyrm().id, claw));
    const line = h.result.current.consoleLines.find((l) => l.text.includes('Claw Attack'));
    expect(line?.visibility).toBe('dm_hidden');
    expect(line?.card?.notes).toContain('Disadvantage: Poisoned');
    expect(posted.join('\n')).not.toContain('Poisoned');
    expect(posted.join('\n')).not.toContain('Lurkerwyrm');
    act(() => h.result.current.disconnectLiveTable());
  });
});
