// @vitest-environment jsdom
// A hit that forces a save: what the store does with HP, sheets, concentration, undo and the log.
import { act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase, logTexts, type StoreHook } from './storeHarness';
import type { ResolvedActivity } from '../../types/character';
import type { Activity } from '../../types/compendium';

useFreshDatabase();

/** 14 piercing, then a save nobody makes for 12 poison (flat numbers: only the d20s are dice). */
const BITE: Activity = {
  id: 'bite', name: 'Bite', type: 'attack', actionEconomy: 'action', attackBonusFormula: '+100', damageFormula: '14', damageType: 'piercing',
  hitSave: { ability: 'con', dc: 40, damageFormula: '12', damageType: 'poison', onSuccess: 'half' },
};
const BLESS = { id: 'bless', name: 'Bless', type: 'utility', actionEconomy: 'free', computedAttackBonus: null, computedSaveDc: null, concentration: true, parentItemId: 'i', parentItemName: 'Bless' } as ResolvedActivity;

const node = (h: StoreHook, id: string) => h.result.current.encounter.combatants.find((c) => c.id === id)!;

async function newCharacter(h: StoreHook, name: string): Promise<string> {
  await act(async () => h.result.current.createNewCharacter(name));
  act(() => h.result.current.persistCharacter((c) => ({ ...c, hp: { current: 100, max: 100, temp: 0 } })));
  return h.result.current.rawChar.id;
}

/** `mate` saved, `me` open, one goblin; every d20 shows 11 afterwards. */
async function table() {
  const h = await setupStore();
  const mate = await newCharacter(h, 'Mate');
  const me = await newCharacter(h, 'Me');
  act(() => h.result.current.resetEncounter());
  act(() => h.result.current.addPartyToEncounter([me, mate]));
  let goblin = '';
  await act(async () => {
    goblin = h.result.current.spawnMonsterFromCompendium('Goblin', 1)[0] ?? '';
  });
  act(() => h.result.current.moveCombatantToken(goblin, 2, 2));
  act(() => h.result.current.moveCombatantToken(mate, 1, 2));
  act(() => h.result.current.moveCombatantToken(me, 3, 2));
  vi.spyOn(Math, 'random').mockReturnValue(0.52);
  return { h, me, mate, goblin };
}

describe('a hit that forces a save', () => {
  it('is one hit on the open sheet: one HP change, one log line, one concentration check, one undo', async () => {
    const { h, me, goblin } = await table();
    act(() => h.result.current.triggerActivity(BLESS));
    await act(async () => h.result.current.triggerCombatantActivity(goblin, BITE, [me]));
    expect(h.result.current.rawChar.hp.current).toBe(74);
    expect(node(h, me).hp.current).toBe(74);
    const lines = logTexts(h).filter((t) => t.includes('(Bite)'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/for 26 dmg, including 12 poison \(CON save \d+ vs DC 40: failed\)/);
    // half of the total, not two checks of half each part
    expect(logTexts(h).filter((t) => t.startsWith('Concentration Check'))).toHaveLength(1);
    expect(h.result.current.pendingConcDc).toBe(13);
    const card = h.result.current.consoleLines.find((l) => l.card?.label.endsWith('Bite'))!.card!;
    expect(card.damage?.map((d) => [d.total, d.type])).toEqual([[14, 'piercing'], [12, 'poison']]);
    await act(async () => h.result.current.undo());
    expect(h.result.current.rawChar.hp.current).toBe(100);
  });

  it('reaches a saved sheet that is not open, and one undo gives the token its HP back', async () => {
    const { h, mate, goblin } = await table();
    await act(async () => h.result.current.triggerCombatantActivity(goblin, BITE, [mate]));
    expect(node(h, mate).hp.current).toBe(74);
    await act(async () => h.result.current.undo());
    expect(node(h, mate).hp.current).toBe(100);
    await act(async () => h.result.current.redo());
    await act(async () => h.result.current.switchCharacter(mate));
    expect(h.result.current.rawChar.hp.current).toBe(74);
  });

  it('with no target, names the DC and the extra damage on a line of its own', async () => {
    const { h, goblin } = await table();
    await act(async () => h.result.current.triggerCombatantActivity(goblin, BITE));
    const texts = logTexts(h);
    expect(texts.some((t) => t.includes('Bite Damage: 14 piercing'))).toBe(true);
    expect(texts.some((t) => t.includes('On a hit, CON save DC 40: 12 poison (12) on a fail, 6 on a success'))).toBe(true);
  });
});

describe('a target\'s conditions on forced saves', () => {
  const BLAST: Activity = { id: 'blast', name: 'Blast', type: 'save', actionEconomy: 'action', saveAbility: 'dex', saveDcFormula: '5', damageFormula: '20', damageType: 'fire' };

  it('fails a paralyzed character automatically and names it, whatever the DM switch says', async () => {
    const { h, mate, goblin } = await table();
    act(() => h.result.current.toggleCombatantCondition(mate, 'Paralyzed'));
    act(() => h.result.current.setRollMode('advantage'));
    await act(async () => h.result.current.targetSaveCombatants('Trap', [mate, goblin], BLAST));
    expect(node(h, mate).hp.current).toBe(80);
    const texts = logTexts(h);
    expect(texts.some((t) => t.includes('Mate') && t.includes('[Automatic failure: Paralyzed]') && t.includes('for 20 dmg'))).toBe(true);
    // the goblin is not paralyzed and the DM's switch does not reach its save: one d20, mid roll
    expect(texts.some((t) => t.includes('Goblin') && t.includes('Blast') && t.includes('PASS'))).toBe(true);
    const card = h.result.current.consoleLines.find((l) => l.card?.label === 'Mate: Blast save')!.card!;
    expect(card.notes).toEqual(['Automatic failure: Paralyzed', 'DC 5: failed']);
  });

  it('uses a condition that is only on the saved sheet', async () => {
    const { h, mate, goblin } = await table();
    await act(async () => h.result.current.switchCharacter(mate));
    act(() => h.result.current.toggleCondition('Restrained'));
    await act(async () => h.result.current.triggerCombatantActivity(goblin, { ...BITE, hitSave: { ...BITE.hitSave!, ability: 'dex' } }, [mate]));
    const card = h.result.current.consoleLines.find((l) => l.card?.label.endsWith('Bite'))!.card!;
    expect(card.notes?.some((n) => n === 'Disadvantage: Restrained')).toBe(true);
  });
});
