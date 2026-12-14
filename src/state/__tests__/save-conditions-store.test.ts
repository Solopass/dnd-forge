// @vitest-environment jsdom
// Conditions from failed saves and hits in a running fight: put on, saved against each turn, and gone with their effect.
import { act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase, logTexts, type StoreHook } from './storeHarness';
import type { RawCharacterState, ResolvedActivity } from '../../types/character';
import type { Activity, CompendiumEntity } from '../../types/compendium';

useFreshDatabase();

const HOLD = {
  id: 'hold', name: 'Hold Person', source: 'x', ruleset: '2014', category: 'spell', concentration: true, range: '60 feet', duration: 'Concentration, up to 1 minute', prepared: true, spellLevel: 2,
  entries: ['The target must succeed on a Wisdom saving throw or be paralyzed for the duration. At the end of each of its turns, the target can make another Wisdom saving throw. On a success, the spell ends on the target.'],
  activities: [{ id: 'h', name: 'Hold Person', type: 'save', actionEconomy: 'action', saveAbility: 'wis', saveDcFormula: '15', spellLevel: 2 }],
} as unknown as CompendiumEntity;
const BLESS = { id: 'b', name: 'Bless', type: 'utility', actionEconomy: 'action', computedAttackBonus: null, computedSaveDc: null, concentration: true, parentItemId: 'none', parentItemName: 'Bless' } as ResolvedActivity;
const CLAWS: Activity = { id: 'claws', name: 'Claws', type: 'attack', actionEconomy: 'action', attackBonusFormula: '+100', damageFormula: '1', damageType: 'slashing', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 1 slashing damage, and the target must succeed on a DC 30 Constitution saving throw or be paralyzed for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.' };
const SHOT: Activity = { id: 'shot', name: 'Shot', type: 'attack', actionEconomy: 'action', attackBonusFormula: '+100', damageFormula: '1', damageType: 'piercing', description: 'range 80/320 ft.' };

/** Every d20 shows this number. */
const d20 = (n: number) => vi.spyOn(Math, 'random').mockReturnValue((n - 0.5) / 20);
const node = (h: StoreHook, id: string) => h.result.current.encounter.combatants.find((c) => c.id === id)!;
const card = (h: StoreHook, label: string) => h.result.current.consoleLines.find((l) => l.card?.label.includes(label))?.card;
const active = (h: StoreHook) => h.result.current.encounter.combatants[h.result.current.encounter.activeTurnIndex]!.id;
const step = (h: StoreHook) => act(async () => h.result.current.stepCombatTurn());
const held = (h: StoreHook) => h.result.current.encounter.activeEffects.filter((e) => e.conditions);

async function newCharacter(h: StoreHook, name: string, patch: Partial<RawCharacterState> = {}) {
  await act(async () => h.result.current.createNewCharacter(name));
  await act(async () => h.result.current.persistCharacter((c) => ({ ...c, hp: { current: 30, max: 30, temp: 0 }, ...patch })));
  return h.result.current.rawChar.id;
}

/** Order: me (open sheet, knows Hold Person), goblin, mate (saved sheet). */
async function table() {
  const h = await setupStore();
  const mate = await newCharacter(h, 'Mate');
  const me = await newCharacter(h, 'Me');
  await act(async () => h.result.current.persistCharacter((c) => ({ ...c, items: [...c.items, structuredClone(HOLD)] })));
  await act(async () => h.result.current.resetEncounter());
  for (const c of h.result.current.encounter.combatants) await act(async () => h.result.current.removeCombatant(c.id));
  await act(async () => h.result.current.addPartyToEncounter([me, mate]));
  let goblin = '';
  await act(async () => { goblin = h.result.current.spawnMonsterFromCompendium('Goblin', 1)[0] ?? ''; });
  await act(async () => h.result.current.moveCombatantToken(me, 1, 2));
  await act(async () => h.result.current.moveCombatantToken(goblin, 2, 2));
  await act(async () => h.result.current.moveCombatantToken(mate, 3, 2));
  await act(async () => h.result.current.rollAllInitiative());
  for (const [id, n] of [[me, 20], [goblin, 15], [mate, 10]] as const) await act(async () => h.result.current.setCombatantInitiative(id, n));
  for (let i = 0; i < 3 && active(h) !== me; i++) await step(h);
  const cast = () => act(async () => h.result.current.triggerActivity(Object.values(h.result.current.resolvedSheet.actionsByEconomy).flat().find((a) => a.name === 'Hold Person')!, undefined, false, [goblin]));
  return { h, me, mate, goblin, cast };
}

describe('a spell that holds', () => {
  it('paralyzes on a failed save, asks again each turn, and lets go on a success', async () => {
    const { h, goblin, cast } = await table();
    d20(2);
    await cast();
    expect(node(h, goblin).conditions).toEqual(['Paralyzed']);
    expect(held(h)).toEqual([expect.objectContaining({ name: 'Hold Person', targetCombatantId: goblin, isConcentration: true, roundsRemaining: 10, repeatSave: { ability: 'wis', dc: 15, when: 'end', spell: true } })]);
    await step(h); // goblin's turn
    await step(h); // it ends: the save fails
    expect(node(h, goblin).conditions).toEqual(['Paralyzed']);
    expect(logTexts(h).some((t) => /Goblin.*WIS save .* vs DC 15 against Hold Person\. Still Paralyzed\./.test(t))).toBe(true);
    await step(h); // me
    await step(h); // goblin
    d20(19);
    await step(h);
    expect(node(h, goblin).conditions).toEqual([]);
    expect(held(h)).toEqual([]);
  });

  it('does nothing on a passed save, or to a monster that is immune', async () => {
    const { h, goblin, cast } = await table();
    d20(19);
    await cast();
    expect(node(h, goblin).conditions).toEqual([]);
    let golem = '';
    await act(async () => { golem = h.result.current.addMonsterToEncounter('Golem', 10, 50, 0, [], '1', { ac: 10, hp: 50, dexModifier: 0, conditionImmunities: ['paralyzed'], traits: ['Magic Resistance: The golem has advantage on saves against spells.'] }, '', undefined, { x: 2, y: 3 }); });
    d20(2);
    const hold = Object.values(h.result.current.resolvedSheet.actionsByEconomy).flat().find((a) => a.name === 'Hold Person')!;
    await act(async () => h.result.current.triggerActivity(hold, undefined, false, [golem]));
    expect(node(h, golem).conditions).toEqual([]);
    expect(logTexts(h).some((t) => t.includes('Golem') && t.includes('Magic Resistance'))).toBe(true);
    expect(logTexts(h).some((t) => t.includes('is immune to Paralyzed'))).toBe(true);
  });

  it('ends with the concentration, however that ends, and comes back with undo', async () => {
    const { h, me, goblin, cast } = await table();
    d20(2);
    await cast();
    await act(async () => h.result.current.dropConcentration(me));
    expect(node(h, goblin).conditions).toEqual([]);
    await act(async () => h.result.current.undo());
    expect(node(h, goblin).conditions).toEqual(['Paralyzed']);
    await act(async () => h.result.current.triggerActivity(BLESS));
    expect(node(h, goblin).conditions).toEqual([]);
    await cast();
    expect(node(h, goblin).conditions).toEqual(['Paralyzed']);
    await act(async () => h.result.current.adjustHp(-30));
    expect(node(h, goblin).conditions).toEqual([]);
  });

  it('taking the condition off by hand ends the saves too', async () => {
    const { h, goblin, cast } = await table();
    d20(2);
    await cast();
    await act(async () => h.result.current.toggleCombatantCondition(goblin, 'Paralyzed'));
    expect(held(h)).toEqual([]);
  });

  it('any damage ends an effect that says so', async () => {
    const { h, goblin } = await table();
    const daze: Activity = { id: 'd', name: 'Daze', type: 'save', actionEconomy: 'action', saveAbility: 'wis', saveDcFormula: '15', inflicts: { conditions: ['Incapacitated'], rounds: 10, endsOnDamage: true } };
    d20(2);
    await act(async () => h.result.current.triggerCombatantActivity('Me', daze, [goblin]));
    expect(node(h, goblin).conditions).toEqual(['Incapacitated']);
    await act(async () => h.result.current.adjustCombatantHp(goblin, -1));
    expect(node(h, goblin).conditions).toEqual([]);
  });
});

describe('a monster that holds a character', () => {
  it('reaches the saved sheet and the open one, and ends their concentration', async () => {
    const { h, me, mate, goblin, cast } = await table();
    d20(2);
    await cast();
    d20(11);
    await act(async () => h.result.current.triggerCombatantActivity(goblin, CLAWS, [me, mate]));
    expect(h.result.current.rawChar.conditions).toEqual(['Paralyzed']);
    expect(h.result.current.characterList.find((c) => c.id === mate)!.conditions).toEqual(['Paralyzed']);
    // my Hold Person went with my concentration
    expect(node(h, goblin).conditions).toEqual([]);
    expect(h.result.current.encounter.activeEffects.some((e) => e.isConcentration)).toBe(false);
    // one undo takes it all back, on the sheets too
    await act(async () => h.result.current.undo());
    expect(h.result.current.rawChar.conditions).toEqual([]);
    expect(h.result.current.characterList.find((c) => c.id === mate)!.conditions).toEqual([]);
    expect(node(h, goblin).conditions).toEqual(['Paralyzed']);
  });

  it('"until the end of its next turn" is not this turn', async () => {
    const { h, me, goblin } = await table();
    d20(2);
    const gaze: Activity = { id: 'g', name: 'Gaze', type: 'save', actionEconomy: 'action', saveAbility: 'wis', saveDcFormula: '30', inflicts: { conditions: ['Frightened'], until: 'end_of_source_turn' } };
    await step(h); // goblin
    await act(async () => h.result.current.triggerCombatantActivity(goblin, gaze, [me]));
    await step(h);
    expect(node(h, me).conditions).toEqual(['Frightened']);
    await step(h); // me
    await step(h); // goblin
    expect(node(h, me).conditions).toEqual(['Frightened']);
    await step(h);
    expect(node(h, me).conditions).toEqual([]);
  });
});

describe('the rest of the turn', () => {
  it('shooting with an enemy beside you is harder, unless that enemy cannot act', async () => {
    const { h, mate, goblin } = await table();
    d20(11);
    await act(async () => h.result.current.triggerCombatantActivity(goblin, SHOT, [mate]));
    expect(card(h, 'Shot')).toMatchObject({ mode: 'disadvantage', notes: ['Disadvantage: enemy within 5 ft (Me)'] });
    await act(async () => h.result.current.triggerCombatantActivity(goblin, { ...SHOT, name: 'Stab', description: 'reach 5 ft. or range 20/60 ft.' }, [mate]));
    expect(card(h, 'Stab')!.mode).toBe('normal');
  });

  it('reminds of the death save and adds up the XP', async () => {
    const { h, mate, goblin } = await table();
    await act(async () => h.result.current.adjustCombatantHp(mate, -30));
    await step(h);
    await step(h);
    expect(active(h)).toBe(mate);
    expect(logTexts(h)).toContain('Mate is at 0 HP: roll a death save.');
    await act(async () => h.result.current.adjustCombatantHp(goblin, -99));
    expect(logTexts(h)).toContain('All enemies are down: 50 XP (25 each for 2 characters).');
    await act(async () => h.result.current.adjustCombatantHp(goblin, -1));
    expect(logTexts(h).filter((t) => t.startsWith('All enemies are down'))).toHaveLength(1);
  });
});
