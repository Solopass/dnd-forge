// @vitest-environment jsdom
// Combat rules the store applies to a fight: concentration, saves, automatic hits and damage defences.
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase, logTexts, type StoreHook } from './storeHarness';
import type { RawCharacterState, ResolvedActivity } from '../../types/character';
import type { Activity } from '../../types/compendium';
import type { CombatantNode, CombatEncounterState } from '../../types/combat';
import { adjustDamageForTargetDefenses, resolveTargetAttack, splitDamageFormula } from '../../engine/target-combat';
import { endConcentrationOfFallen } from '../../engine/combat-machine';
import { SRD_AUTO_HIT_IDS, splitAutoHit } from '../../engine/auto-hit';

useFreshDatabase();

const activity = (over: Partial<ResolvedActivity>) => ({
  id: 'test-act',
  name: 'Test',
  type: 'utility',
  actionEconomy: 'free',
  computedAttackBonus: null,
  computedSaveDc: null,
  concentration: false,
  parentItemId: 'test-item',
  parentItemName: 'Test',
  ...over,
}) as ResolvedActivity;
const BLESS = activity({ name: 'Bless', parentItemName: 'Bless', concentration: true });

const node = (h: StoreHook, id: string) => h.result.current.encounter.combatants.find((c) => c.id === id);
const holds = (h: StoreHook, id: string) => h.result.current.encounter.activeEffects.some((e) => e.sourceCombatantId === id && e.isConcentration);

async function newCharacter(h: StoreHook, name: string, patch: Partial<RawCharacterState> = {}): Promise<string> {
  await act(async () => h.result.current.createNewCharacter(name));
  act(() => h.result.current.persistCharacter((c) => ({ ...c, hp: { current: 30, max: 30, temp: 0 }, ...patch })));
  return h.result.current.rawChar.id;
}

/** A table with two characters (`mate` saved, `me` open) and one goblin. */
async function table(patch: { me?: Partial<RawCharacterState>; mate?: Partial<RawCharacterState> } = {}) {
  const h = await setupStore();
  const mate = await newCharacter(h, 'Mate', patch.mate);
  const me = await newCharacter(h, 'Me', patch.me);
  act(() => h.result.current.resetEncounter());
  act(() => h.result.current.addPartyToEncounter([me, mate]));
  let goblin = '';
  await act(async () => {
    goblin = h.result.current.spawnMonsterFromCompendium('Goblin', 1)[0] ?? '';
  });
  act(() => h.result.current.moveCombatantToken(goblin, 2, 2));
  act(() => h.result.current.moveCombatantToken(mate, 1, 2));
  act(() => h.result.current.moveCombatantToken(me, 3, 2));
  return { h, me, mate, goblin };
}

const open = async (h: StoreHook, id: string) => act(async () => h.result.current.switchCharacter(id));

/** Every d20 shows 11 from here on (a natural 1 misses even with +100). Call it after `table()`, which makes the ids. */
const steadyDice = () => vi.spyOn(Math, 'random').mockReturnValue(0.52);

/** With `steadyDice`: a monster attack that hits and does 8 damage, and a save nobody makes. */
const BITE: Activity = { id: 'bite', name: 'Bite', type: 'attack', actionEconomy: 'action', attackBonusFormula: '+100', damageFormula: '8', damageType: 'piercing' };
const BLAST: Activity = { id: 'blast', name: 'Blast', type: 'save', actionEconomy: 'action', saveDcFormula: '99', saveAbility: 'con', damageFormula: '24', damageType: 'fire' };

describe('a hit on a concentrating character whose sheet is not open', () => {
  it('asks for the check, and the banner waits on that sheet', async () => {
    const { h, me, mate, goblin } = await table({ mate: { hp: { current: 100, max: 100, temp: 0 } } });
    steadyDice();
    await open(h, mate);
    act(() => h.result.current.triggerActivity(BLESS));
    await open(h, me);
    const prompts = () => logTexts(h).filter((t) => t.startsWith('Concentration Check'));

    await act(async () => h.result.current.triggerCombatantActivity(goblin, BITE, [mate]));
    expect(prompts()).toEqual(['Concentration Check: Mate (DC 10 CON save).']);
    expect(h.result.current.pendingConcDc).toBeNull();
    await act(async () => h.result.current.triggerCombatantActivity(goblin, BLAST, [mate]));
    expect(prompts()).toHaveLength(2);

    await open(h, mate);
    expect(h.result.current.pendingConcDc).toBe(12);
    await open(h, me);
    expect(h.result.current.pendingConcDc).toBeNull();
    await open(h, mate);
    await act(async () => h.result.current.rollConcentrationSave(12));
    expect(h.result.current.pendingConcDc).toBeNull();
  });
});

describe('a targeted save uses the character’s own save bonus', () => {
  it('for the open sheet and a saved one', async () => {
    const tough = { baseAbilities: { str: 10, dex: 18, con: 18, int: 10, wis: 10, cha: 10 } };
    const { h, me, mate, goblin } = await table({ me: tough, mate: { ...tough, hp: { current: 100, max: 100, temp: 0 } } });
    const conSave: Activity = { ...BLAST, saveDcFormula: '15', damageFormula: '4' };
    vi.spyOn(Math, 'random').mockReturnValue(0.52); // every d20 shows 11
    await act(async () => h.result.current.triggerCombatantActivity(goblin, conSave, [me, mate]));
    // 11 + the sheet's CON save; without the sheet the token gives +0
    const saves = logTexts(h).filter((t) => t.includes('(Blast DC 15)'));
    expect(saves).toHaveLength(2);
    const own = h.result.current.resolvedSheet.abilities.con.save.final;
    expect(own).toBeGreaterThan(0);
    expect(saves.every((t) => t.includes(`Save ${11 + own} (PASS`))).toBe(true);
  });
});

describe('damage from a targeted hit respects a character’s own defences', () => {
  it('sheet resistances and Rage, each once; damage typed in by hand stays as typed', async () => {
    const hardy = { hp: { current: 100, max: 100, temp: 0 }, defenses: { resistances: ['Fire'], immunities: [], vulnerabilities: [] } };
    const { h, me, mate, goblin } = await table({ me: hardy, mate: hardy });
    steadyDice();
    await act(async () => h.result.current.triggerCombatantActivity(goblin, { ...BLAST, damageFormula: '20' }, [me, mate]));
    expect(node(h, me)?.hp.current).toBe(90);
    expect(node(h, mate)?.hp.current).toBe(90);
    expect(h.result.current.rawChar.hp.current).toBe(90);

    act(() => h.result.current.toggleRider('rage'));
    await act(async () => h.result.current.triggerCombatantActivity(goblin, BITE, [me, mate]));
    expect(node(h, me)?.hp.current).toBe(86); // 8 piercing halved while raging
    expect(node(h, mate)?.hp.current).toBe(82); // the switch belongs to the open sheet

    await act(async () => h.result.current.adjustCombatantHp(me, -8));
    expect(node(h, me)?.hp.current).toBe(78);
  });
});

describe('mixed damage types', () => {
  const goblinLike = { id: 'm', name: 'M', kind: 'monster', ac: 1, hp: { current: 99, max: 99, temp: 0 }, dexModifier: 0, conditions: [], monsterMeta: { resistances: ['fire'] } } as unknown as CombatantNode;
  const rolls = (expr: string) => ({ total: expr === '1d20+5' ? 15 : expr.startsWith('2d10') ? 20 : expr === '4d6' ? 12 : 32, isCrit: false, isFumble: false });
  const bite: Activity = { id: 'b', name: 'Bite', type: 'attack', actionEconomy: 'action', attackBonusFormula: '5', damageFormula: '2d10+10+4d6', damageType: 'piercing + fire' };

  it('halves only the fire part when the formula keeps the parts apart', () => {
    expect(resolveTargetAttack(bite, goblinLike, 'normal', 5, rolls).appliedDamage).toBe(26);
    expect(splitDamageFormula('20d6 + 20d6', ['fire', 'bludgeoning'])).toEqual(['20d6', '20d6']);
  });

  it('deals full damage with a note when the split is unknown, and halves a mix that is resisted throughout', () => {
    expect(splitDamageFormula('1d8+1d6+3', ['piercing', 'fire'])).toBeUndefined();
    expect(splitDamageFormula('6d6', ['piercing', 'fire'])).toBeUndefined();
    const whole = resolveTargetAttack({ ...bite, damageFormula: '6d6' }, goblinLike, 'normal', 5, rolls);
    expect(whole.appliedDamage).toBe(32);
    expect(whole.defenseNote).toBe('Full damage, split unknown (resists fire)');
    expect(adjustDamageForTargetDefenses(20, 'piercing + fire', goblinLike, { resistances: ['fire', 'piercing'] }).appliedDamage).toBe(10);
  });
});

describe('Magic Missile', () => {
  it('deals one dart to each target in turn, never the whole casting to each, and leaves no effect', async () => {
    const { h, me, mate, goblin } = await table({ mate: { hp: { current: 100, max: 100, temp: 0 } } });
    vi.spyOn(Math, 'random').mockReturnValue(0); // every d4 shows 1: each dart does 2
    const missile = activity({ name: 'Magic Missile', actionEconomy: 'action', autoHit: true, damageFormula: '3d4 + 3', computedDamage: '3d4 + 3', damageType: 'force' });
    await act(async () => h.result.current.triggerActivity(missile, undefined, false, [goblin, mate]));
    expect(node(h, goblin)?.hp.current).toBe(3); // two darts
    expect(node(h, mate)?.hp.current).toBe(98); // one
    expect(h.result.current.encounter.activeEffects.filter((e) => e.sourceCombatantId === me)).toEqual([]);
    expect(logTexts(h).filter((t) => t.includes('hit automatically'))).toHaveLength(2);
  });

  it('is marked on the built-in entries, and other utility spells with dice are not', async () => {
    const h = await setupStore();
    const all = h.result.current.compendium;
    for (const e of all.filter((x) => SRD_AUTO_HIT_IDS.has(x.id))) expect(e.activities?.[0]?.autoHit).toBe(true);
    expect(all.filter((e) => e.activities?.some((a) => a.autoHit)).every((e) => SRD_AUTO_HIT_IDS.has(e.id))).toBe(true);
    expect(splitAutoHit('4d4 + 3 + 1', 2, () => 3)).toEqual([{ damage: 6, darts: 2 }, { damage: 6, darts: 2 }]);
    expect(splitAutoHit('2d6', 3, () => 7).map((s) => s.damage)).toEqual([3, 2, 2]);
  });
});

describe('concentration ends at 0 HP', () => {
  it('on the open sheet: one line, no save asked, and undo brings it back', async () => {
    const { h, me } = await table();
    act(() => h.result.current.triggerActivity(BLESS));
    expect(holds(h, me)).toBe(true);

    await new Promise((r) => setTimeout(r, 5));
    await act(async () => h.result.current.adjustHp(-99));
    expect(node(h, me)?.hp.current).toBe(0);
    expect(holds(h, me)).toBe(false);
    expect(h.result.current.pendingConcDc).toBeNull();
    await waitFor(() => expect(logTexts(h).filter((t) => t.includes('fell to 0 HP'))).toHaveLength(1));

    await act(async () => h.result.current.undo());
    expect(node(h, me)?.hp.current).toBe(30);
    expect(holds(h, me)).toBe(true);
  });

  it('on a saved character and on a monster hit by hand', async () => {
    const { h, me, mate, goblin } = await table();
    await open(h, mate);
    act(() => h.result.current.triggerActivity(BLESS));
    await open(h, me);
    expect(holds(h, mate)).toBe(true);
    await act(async () => h.result.current.adjustCombatantHp(mate, -99));
    expect(holds(h, mate)).toBe(false);

    act(() => h.result.current.toggleCombatantCondition(goblin, 'Concentrating'));
    await act(async () => h.result.current.adjustCombatantHp(goblin, -99));
    expect(node(h, goblin)?.conditions).not.toContain('Concentrating');
    await waitFor(() => expect(logTexts(h).filter((t) => t.includes('fell to 0 HP'))).toHaveLength(2));
  });
});

it('a fallen token with an id of its own clears the check of the character behind it', () => {
  const caster = { id: 'tok-1', characterId: 'char-1', name: 'Mate', kind: 'pc', hp: { current: 5, max: 5, temp: 0 }, conditions: [] } as unknown as CombatantNode;
  const before = {
    combatants: [caster],
    activeEffects: [{ id: 'e', name: 'Bless', sourceCombatantId: 'tok-1', targetCombatantId: 'tok-1', isConcentration: true, expiration: 'concentration' }],
    log: [],
  } as unknown as CombatEncounterState;
  const after = { ...before, combatants: [{ ...caster, hp: { ...caster.hp, current: 0 } }] };
  const { state, ids } = endConcentrationOfFallen(before, after);
  expect(ids).toEqual(['char-1']);
  expect(state.activeEffects).toEqual([]);
});
