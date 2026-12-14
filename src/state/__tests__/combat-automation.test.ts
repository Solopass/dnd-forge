// @vitest-environment jsdom
// What a fight does by itself: target conditions, ranges from the data, spell effects, dead monsters, hits at 0 HP.
import { act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase, logTexts, type StoreHook } from './storeHarness';
import type { RawCharacterState, ResolvedActivity } from '../../types/character';
import type { Activity, CompendiumEntity } from '../../types/compendium';
import type { CombatantNode } from '../../types/combat';
import { attackedConditionSources, critCondition } from '../../engine/conditions';
import { addDeathFailures, applyHpDelta, deathFailuresFrom } from '../../engine/hp-change';
import { isAutoHitItem } from '../../engine/auto-hit';
import { parseAttackRangeFeet } from '../../engine/vtt-aoe';
import { attackRangeOf } from '../../engine/weapon-data';
import { isDefeated } from '../../engine/combat-machine';

useFreshDatabase();

const BITE: Activity = { id: 'bite', name: 'Bite', type: 'attack', actionEconomy: 'action', attackBonusFormula: '+100', damageFormula: '1d8', damageType: 'piercing', description: 'reach 5 ft.' };
const SHOT: Activity = { ...BITE, id: 'shot', name: 'Shot', description: 'range 80/320 ft.' };
const node = (h: StoreHook, id: string) => h.result.current.encounter.combatants.find((c) => c.id === id)!;
const card = (h: StoreHook, label: string) => h.result.current.consoleLines.find((l) => l.card?.label.includes(label))?.card;

async function newCharacter(h: StoreHook, name: string, patch: Partial<RawCharacterState> = {}) {
  await act(async () => h.result.current.createNewCharacter(name));
  await act(async () => h.result.current.persistCharacter((c) => ({ ...c, hp: { current: 30, max: 30, temp: 0 }, ...patch })));
  return h.result.current.rawChar.id;
}

/** `me` (open) and `mate` (saved) beside a goblin. */
async function table() {
  const h = await setupStore();
  const mate = await newCharacter(h, 'Mate');
  const me = await newCharacter(h, 'Me');
  await act(async () => h.result.current.resetEncounter());
  for (const c of h.result.current.encounter.combatants) await act(async () => h.result.current.removeCombatant(c.id)); // the demo character
  await act(async () => h.result.current.addPartyToEncounter([me, mate]));
  let goblin = '';
  await act(async () => { goblin = h.result.current.spawnMonsterFromCompendium('Goblin', 1)[0] ?? ''; });
  await act(async () => h.result.current.moveCombatantToken(goblin, 2, 2));
  await act(async () => h.result.current.moveCombatantToken(mate, 1, 2));
  await act(async () => h.result.current.moveCombatantToken(me, 3, 2));
  return { h, me, mate, goblin };
}
const steady = () => vi.spyOn(Math, 'random').mockReturnValue(0.52);
const spellItem = (h: StoreHook, id: string) => h.result.current.compendium.find((e) => e.id === id)!;
const onSheet = (h: StoreHook, name: string) => h.result.current.rawChar.items.find((i) => i.name === name)!;
const use = (h: StoreHook, name: string) => Object.values(h.result.current.resolvedSheet.actionsByEconomy).flat().find((a) => a.parentItemName === name)!;
const SLOTS = [{ id: 'spell_slot_1', name: 'Level 1', current: 4, max: 4, recovery: 'long_rest' }] as unknown as RawCharacterState['resources'];

describe('the target\'s conditions', () => {
  const modes = (c: string[], near: boolean) => attackedConditionSources(c, near).map((s) => `${s.kind[0]}:${s.cause}`);
  it('follow the rules near and far', () => {
    expect(modes(['Restrained', 'Poisoned'], false)).toEqual(['a:target Restrained']);
    expect(modes(['Prone'], true)).toEqual(['a:target Prone']);
    expect(modes(['Prone'], false)).toEqual(['d:target Prone']);
    expect(modes(['Invisible'], true)).toEqual(['d:target Invisible']);
    expect(modes(['Unconscious'], false)).toEqual(['a:target Unconscious', 'd:target Prone']);
    expect(critCondition(['Paralyzed'], true)).toBe('Paralyzed');
    expect(critCondition(['Paralyzed'], false)).toBeUndefined();
    expect(critCondition(['Stunned'], true)).toBeUndefined();
  });

  it('give advantage, name it on the card, and make a hit on a paralyzed target critical', async () => {
    const { h, me, goblin } = await table();
    steady();
    await act(async () => h.result.current.toggleCombatantCondition(me, 'Restrained'));
    await act(async () => h.result.current.triggerCombatantActivity(goblin, BITE, [me]));
    expect(card(h, 'Bite')).toMatchObject({ mode: 'advantage', notes: ['Advantage: target Restrained'] });
    await act(async () => h.result.current.toggleCombatantCondition(me, 'Restrained'));
    await act(async () => h.result.current.toggleCombatantCondition(me, 'Paralyzed'));
    await act(async () => h.result.current.triggerCombatantActivity(goblin, BITE, [me]));
    expect(card(h, 'Bite')!.notes).toContain('Critical: target Paralyzed, within 5 ft');
    expect(card(h, 'Bite')!.damage?.[0]?.crit).toBe(true);
  });

  it('a prone target is harder to shoot from afar', async () => {
    const { h, me, mate, goblin } = await table();
    steady();
    await act(async () => h.result.current.moveCombatantToken(me, 9, 2));
    await act(async () => h.result.current.moveCombatantToken(mate, 9, 4)); // nobody beside the shooter
    await act(async () => h.result.current.toggleCombatantCondition(me, 'Prone'));
    await act(async () => h.result.current.triggerCombatantActivity(goblin, SHOT, [me]));
    expect(card(h, 'Shot')).toMatchObject({ mode: 'disadvantage', notes: ['Disadvantage: target Prone'] });
  });
});

describe('range', () => {
  it('is read from the spell or weapon, not guessed from its text', () => {
    const far = (r: string, description?: string) => parseAttackRangeFeet({ attackRange: r, ...(description ? { description } : {}) });
    expect(far('120 feet', 'speed is reduced by 10 feet')).toEqual({ normalFeet: 120 });
    expect(far('Touch')).toEqual({ normalFeet: 5 });
    expect(far('1 mile').normalFeet).toBe(5280);
    expect(far('reach 5 ft. or range 20/60 ft.')).toEqual({ normalFeet: 20, longFeet: 60 });
    expect(parseAttackRangeFeet({ description: 'Melee or Ranged Attack Roll: +6, reach 5 ft. or range 120 ft. Hit: 16' })).toEqual({ normalFeet: 120 });
    expect(attackRangeOf({ category: 'weapon', weapon: { kind: 'martial', ranged: true, properties: [], range: { normal: 150, long: 600 } } } as never)).toBe('range 150/600 ft.');
    expect(attackRangeOf({ category: 'weapon', weapon: { kind: 'martial', ranged: false, properties: ['reach'] } } as never)).toBe('reach 10 ft.');
  });

  it('lets a Fire Bolt and a shortbow reach across the map, and spends nothing when out of range', async () => {
    const { h, me, goblin } = await table();
    await act(async () => h.result.current.persistCharacter((c) => ({ ...c, resources: SLOTS, items: [structuredClone(spellItem(h, 'srd14-spl-fire-bolt')), { ...structuredClone(spellItem(h, 'srd14-wpn-shortbow')), equipped: true }, { ...structuredClone(spellItem(h, 'srd14-spl-magic-missile')), prepared: true }] })));
    await act(async () => h.result.current.moveCombatantToken(me, 14, 2)); // 60 ft
    steady();
    for (const name of ['Fire Bolt', 'Shortbow']) {
      await act(async () => h.result.current.triggerActivity(use(h, name), undefined, false, [goblin]));
      expect(card(h, use(h, name).name), name).toBeDefined();
    }
    expect(logTexts(h).some((t) => t.includes('Out of range'))).toBe(false);

    await act(async () => h.result.current.moveCombatantToken(goblin, 40, 2)); // 130 ft
    const before = h.result.current.rawChar.resources;
    await act(async () => h.result.current.triggerActivity(use(h, 'Magic Missile'), undefined, false, [goblin]));
    expect(logTexts(h).some((t) => t.includes('Out of range (130 ft > 120 ft). Nothing was spent.'))).toBe(true);
    expect(h.result.current.rawChar.resources).toEqual(before);
    expect(node(h, me).turnEconomyUsed.action).toBe(true); // from the two attacks before
  });
});

describe('spell effects switch themselves', () => {
  const FAITH = { id: 'faith', name: 'Shield of Faith', source: 'x', ruleset: '2014', category: 'spell', concentration: true, range: '60 feet', duration: 'Concentration, up to 10 minutes', prepared: true, entries: [], activities: [{ id: 'f', name: 'Shield of Faith', type: 'utility', actionEconomy: 'bonus_action' }] } as unknown as CompendiumEntity;
  const BLESS = { id: 'b', name: 'Bless', type: 'utility', actionEconomy: 'action', computedAttackBonus: null, computedSaveDc: null, concentration: true, parentItemId: 'none', parentItemName: 'Bless' } as ResolvedActivity;

  it('on with the cast, off when concentration is dropped, replaced or lost at 0 HP', async () => {
    const { h, me } = await table();
    await act(async () => h.result.current.persistCharacter((c) => ({ ...c, items: [...c.items, structuredClone(FAITH)] })));
    const ac = h.result.current.resolvedSheet.ac.final;
    const cast = () => act(async () => h.result.current.triggerActivity(use(h, 'Shield of Faith')));
    const now = () => h.result.current.resolvedSheet.ac.final - ac;
    await cast();
    expect(now()).toBe(2);
    await act(async () => h.result.current.dropConcentration(me));
    expect(now()).toBe(0);
    await act(async () => h.result.current.undo());
    expect(now()).toBe(2);
    await act(async () => h.result.current.triggerActivity(BLESS));
    expect(now()).toBe(0);
    await cast();
    await act(async () => h.result.current.adjustHp(-30));
    expect(now()).toBe(0);
  });

  it('stays off the caster when it is cast on someone else', async () => {
    const { h, mate } = await table();
    await act(async () => h.result.current.persistCharacter((c) => ({ ...c, items: [...c.items, structuredClone(FAITH)] })));
    await act(async () => h.result.current.triggerActivity(use(h, 'Shield of Faith'), undefined, false, [mate]));
    expect(onSheet(h, 'Shield of Faith').effectActive).toBeFalsy();
  });

  it('Shield stops Magic Missile and ends when the caster\'s next turn starts', async () => {
    const { h, me, goblin } = await table();
    await act(async () => h.result.current.persistCharacter((c) => ({ ...c, resources: SLOTS, items: [...c.items, { ...structuredClone(spellItem(h, 'srd14-spl-shield')), prepared: true }] })));
    await act(async () => h.result.current.rollAllInitiative());
    while (h.result.current.encounter.combatants[h.result.current.encounter.activeTurnIndex]!.id !== goblin) await act(async () => h.result.current.stepCombatTurn());
    await act(async () => h.result.current.triggerActivity(use(h, 'Shield'), undefined, false, [goblin])); // a chosen target does not matter for a "Self" spell
    expect(onSheet(h, 'Shield').effectActive).toBe(true);
    const missile: Activity = { id: 'mm', name: 'Magic Missile', type: 'utility', actionEconomy: 'action', autoHit: true, damageFormula: '3d4 + 3', damageType: 'force' };
    const zap = () => act(async () => h.result.current.triggerCombatantActivity(goblin, missile, [me]));
    await zap();
    expect(card(h, 'Magic Missile')!.notes).toContain('stopped by Shield');
    expect(h.result.current.rawChar.hp.current).toBe(30);
    for (let i = 0; i < 3 && h.result.current.encounter.combatants[h.result.current.encounter.activeTurnIndex]!.id !== me; i++) await act(async () => h.result.current.stepCombatTurn());
    expect(onSheet(h, 'Shield').effectActive).toBe(false);
    await zap();
    expect(h.result.current.rawChar.hp.current).toBeLessThan(30);
  });

  it('Magic Missile from any pack hits by itself', () => {
    expect(isAutoHitItem({ id: 'free5e-spell-x', name: 'Magic Missile', category: 'spell' })).toBe(true);
    expect(isAutoHitItem({ id: 'free5e-spell-x', name: 'Magic Weapon', category: 'spell' })).toBe(false);
  });
});

describe('0 HP', () => {
  it('a dead monster has no turn, one that regenerates does', async () => {
    const { h, me, mate, goblin } = await table();
    for (const [id, n] of [[me, 20], [goblin, 15], [mate, 10]] as const) await act(async () => h.result.current.setCombatantInitiative(id, n));
    await act(async () => h.result.current.adjustCombatantHp(goblin, -99));
    const active = () => h.result.current.encounter.combatants[h.result.current.encounter.activeTurnIndex]!.id;
    while (active() !== me) await act(async () => h.result.current.stepCombatTurn());
    const round = h.result.current.encounter.round;
    await act(async () => h.result.current.stepCombatTurn());
    expect(active()).toBe(mate);
    expect(h.result.current.encounter.round).toBe(round);
    expect(logTexts(h).some((t) => t.includes('Turn started: Goblin'))).toBe(false);
    const dead = node(h, goblin);
    expect(isDefeated(dead)).toBe(true);
    expect(isDefeated({ ...dead, actions: [{ ...BITE, name: 'Regeneration' }] } as CombatantNode)).toBe(false);
  });

  it('counts death save failures', () => {
    const hp = { current: 0, max: 20, temp: 0 };
    expect([deathFailuresFrom(hp, 5), deathFailuresFrom(hp, 5, true), deathFailuresFrom(hp, 20), deathFailuresFrom({ ...hp, temp: 5 }, 5)]).toEqual([1, 2, 3, 0]);
    expect([deathFailuresFrom({ ...hp, current: 10 }, 29), deathFailuresFrom({ ...hp, current: 10 }, 30)]).toEqual([0, 3]);
    expect(addDeathFailures({ successes: 3, failures: 0 }, 1)).toEqual({ successes: 0, failures: 1 });
    expect(applyHpDelta({ hp, deathSaves: { successes: 1, failures: 1 } }, 4).sheet.deathSaves).toEqual({ successes: 0, failures: 0 });
  });

  it('a hit on a downed character adds two, on the open sheet and on a saved one', async () => {
    const { h, me, mate, goblin } = await table();
    for (const id of [me, mate]) await act(async () => h.result.current.adjustCombatantHp(id, -30));
    steady();
    await act(async () => h.result.current.triggerCombatantActivity(goblin, BITE, [me, mate])); // within 5 ft: a critical hit
    expect(h.result.current.rawChar.deathSaves.failures).toBe(2);
    expect(h.result.current.characterList.find((c) => c.id === mate)!.deathSaves.failures).toBe(2);
    expect(logTexts(h)).toContain('Mate was hit at 0 HP: 2 failed death saves (2/3).');
    await act(async () => h.result.current.adjustCombatantHp(mate, -1));
    expect(logTexts(h)).toContain('Mate is dead (third failed death save).');
  });
});
