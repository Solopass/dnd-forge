// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase, logTexts, type StoreHook } from './storeHarness';

useFreshDatabase();

const node = (h: StoreHook, id: string) => h.result.current.encounter.combatants.find((c) => c.id === id)!;

async function table() {
  const h = await setupStore();
  await act(async () => h.result.current.createNewCharacter('Hero'));
  act(() => h.result.current.persistCharacter((c) => ({ ...c, hp: { current: 50, max: 50, temp: 0 } })));
  const hero = h.result.current.rawChar.id;
  act(() => h.result.current.resetEncounter());
  act(() => h.result.current.addPartyToEncounter([hero]));
  let foe = '';
  await act(async () => {
    foe = h.result.current.spawnMonsterFromCompendium('Goblin', 1)[0] ?? '';
  });
  act(() => h.result.current.moveCombatantToken(hero, 2, 2));
  act(() => h.result.current.moveCombatantToken(foe, 3, 2));
  return { h, hero, foe };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('battlemap combat actions in the store', () => {
  it('sets Disengage, Dodge, Help, Hide, Utilize, and clears/triggers Ready', async () => {
    const { h, hero, foe } = await table();

    act(() => h.result.current.disengageCombatant(hero));
    expect(node(h, hero).disengaged).toBe(true);
    expect(node(h, hero).turnEconomyUsed.action).toBe(true);

    act(() => h.result.current.dodgeCombatant(hero));
    expect(node(h, hero).dodging).toBe(true);

    act(() => h.result.current.helpCombatant(hero, foe));
    expect(node(h, foe).helped).toBe(true);

    act(() => h.result.current.readyCombatantAction(hero, 'When foe moves', 'Longsword strike'));
    expect(node(h, hero).readiedAction).toEqual({
      trigger: 'When foe moves',
      description: 'Longsword strike',
    });

    act(() => h.result.current.triggerReadyAction(hero));
    expect(node(h, hero).readiedAction).toBeUndefined();
    expect(node(h, hero).turnEconomyUsed.reaction).toBe(true);
    expect(logTexts(h).some((t) => t.includes('triggers their Readied action (Reaction)'))).toBe(true);

    vi.spyOn(Math, 'random').mockReturnValue(0.95); // roll 20
    act(() => h.result.current.hideCombatant(hero));
    expect(node(h, hero).hidden).toBe(true);

    act(() => h.result.current.utilizeCombatant(hero));
    expect(logTexts(h).some((t) => t.includes('takes the Utilize / Use an Object action'))).toBe(true);
  });

  it('escapes a grapple and clears grappledById when the escape roll succeeds', async () => {
    const { h, hero, foe } = await table();

    const rolls = [0.95, 0.01, 0.95, 0.01]; // grapple succeeds, then escape succeeds
    let i = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => rolls[i++] ?? 0.5);

    act(() => h.result.current.resolveCombatManeuver('grapple', hero, foe));
    expect(node(h, hero).conditions).toContain('Grappled');
    expect(node(h, hero).grappledById).toBe(foe);

    act(() => h.result.current.escapeCombatantGrapple(hero, foe));
    expect(node(h, hero).grappledById).toBeUndefined();
    expect(node(h, hero).conditions).not.toContain('Grappled');
  });

  it('clamps token elevation and clears active healing-block curses', async () => {
    const { h, hero } = await table();

    act(() => h.result.current.setCombatantElevation(hero, 1500));
    expect(node(h, hero).elevationFeet).toBe(1000);
    act(() => h.result.current.setCombatantElevation(hero, -10));
    expect(node(h, hero).elevationFeet).toBe(0);
    act(() => h.result.current.setCombatantElevation(hero, 25));
    expect(node(h, hero).elevationFeet).toBe(25);

    act(() => h.result.current.toggleCombatantCondition(hero, 'Mummy Rot'));
    expect(node(h, hero).conditions).toContain('Mummy Rot');
    act(() => h.result.current.clearCombatantCurse(hero));
    expect(node(h, hero).conditions).not.toContain('Mummy Rot');
  });

  it('logs why Shove (Push) cannot move a target into an occupied square', async () => {
    const { h, hero, foe } = await table();

    let blocker = '';
    await act(async () => {
      blocker = h.result.current.spawnMonsterFromCompendium('Goblin', 1)[0] ?? '';
    });
    act(() => h.result.current.moveCombatantToken(blocker, 4, 2));

    const rolls = [0.95, 0.01]; // attacker wins contest
    let i = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => rolls[i++] ?? 0.5);

    act(() => h.result.current.resolveCombatManeuver('shove_push', foe, hero));
    expect(node(h, foe).x).toBe(3);
    expect(node(h, foe).y).toBe(2);
    expect(logTexts(h).some((t) => t.includes('could not be pushed (blocked by an occupied square)'))).toBe(true);
  });

  it('resolves fall damage, clears elevation, marks Prone on damage, and ignores falls under 10 ft', async () => {
    const { h, hero } = await table();

    // Falling < 10 ft deals no damage and does not knock Prone
    act(() => h.result.current.setCombatantElevation(hero, 5));
    act(() => h.result.current.resolveCombatantFall(hero));
    expect(node(h, hero).elevationFeet).toBe(0);
    expect(node(h, hero).hp.current).toBe(50);
    expect(node(h, hero).conditions).not.toContain('Prone');
    expect(logTexts(h).some((t) => t.includes('drops 5 ft safely'))).toBe(true);

    // Falling 30 ft rolls 3d6 (Math.random = 0.5 -> 4 each -> 12 bludgeoning dmg), marks Prone, syncs sheet HP
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    act(() => h.result.current.setCombatantElevation(hero, 30));
    act(() => h.result.current.resolveCombatantFall(hero));
    expect(node(h, hero).elevationFeet).toBe(0);
    expect(node(h, hero).hp.current).toBe(38);
    expect(h.result.current.rawChar.hp.current).toBe(38);
    expect(node(h, hero).conditions).toContain('Prone');
    expect(logTexts(h).some((t) => t.includes('falls 30 ft (3d6 = 12) for 12 bludgeoning dmg, lands Prone'))).toBe(true);
  });

  it('handles mount/dismount movement cost, group-drag carry, cycle guards, and orphan cleanup', async () => {
    const { h, hero, foe } = await table();
    let third = '';
    await act(async () => {
      third = h.result.current.spawnMonsterFromCompendium('Goblin', 1)[0] ?? '';
    });
    act(() => h.result.current.moveCombatantToken(third, 6, 6));
    act(() => h.result.current.resetCombatantMovement(hero));

    // Mount snaps rider to mount and spends half speed (15 ft)
    act(() => h.result.current.setCombatantMount(hero, foe));
    expect(node(h, hero).mountedOnId).toBe(foe);
    expect(node(h, hero).x).toBe(node(h, foe).x);
    expect(node(h, hero).y).toBe(node(h, foe).y);
    expect(node(h, hero).movementUsedFeet).toBe(15);

    // Direct 2-cycle blocked
    act(() => h.result.current.setCombatantMount(foe, hero));
    expect(node(h, foe).mountedOnId).toBeUndefined();

    // 3-cycle blocked (third -> hero -> foe, so foe -> third must be rejected)
    act(() => h.result.current.setCombatantMount(third, hero));
    expect(node(h, third).mountedOnId).toBe(hero);
    act(() => h.result.current.setCombatantMount(foe, third));
    expect(node(h, foe).mountedOnId).toBeUndefined();

    // Multi-select drag of only the mount carries the un-selected rider along
    act(() => h.result.current.moveCombatants([{ id: foe, x: 5, y: 4 }]));
    expect(node(h, foe)).toMatchObject({ x: 5, y: 4 });
    expect(node(h, hero)).toMatchObject({ x: 5, y: 4 });

    // Dismount clears mountedOnId and spends half speed (15 + 15 = 30 ft)
    act(() => h.result.current.setCombatantMount(hero, undefined));
    expect(node(h, hero).mountedOnId).toBeUndefined();
    expect(node(h, hero).movementUsedFeet).toBe(30);

    // Removing a mount clears dangling mountedOnId on its rider
    act(() => h.result.current.setCombatantMount(third, hero));
    expect(node(h, third).mountedOnId).toBe(hero);
    act(() => h.result.current.removeCombatant(hero));
    expect(node(h, third).mountedOnId).toBeUndefined();
  });

  it('steps and clears chokeRoundsRemaining when starting turns in or out of water', async () => {
    const { h, hero } = await table();
    const advanceTo = (id: string) => {
      const limit = h.result.current.encounter.combatants.length + 1;
      for (let i = 0; i < limit; i++) {
        act(() => h.result.current.stepCombatTurn());
        if (h.result.current.encounter.combatants[h.result.current.encounter.activeTurnIndex]?.id === id) {
          return;
        }
      }
      throw new Error(`Did not reach ${id} within ${limit} turns`);
    };

    act(() => h.result.current.setTerrainCell(2, 2, 'water'));
    act(() => h.result.current.startCombat());

    // Turn 1 onto hero in water: default hero has CON 14 (+2) -> 30 hold-breath rounds (29 remaining after turn 1)
    advanceTo(hero);
    expect(node(h, hero).breathRoundsRemaining).toBe(29);
    expect(node(h, hero).chokeRoundsRemaining).toBeUndefined();

    // Next turn on hero in water: 29 -> 28
    advanceTo(hero);
    expect(node(h, hero).breathRoundsRemaining).toBe(28);

    // Move hero out of water, advance back to hero: counter clears
    act(() => h.result.current.moveCombatantToken(hero, 1, 1));
    advanceTo(hero);
    expect(node(h, hero).breathRoundsRemaining).toBeUndefined();
    expect(node(h, hero).chokeRoundsRemaining).toBeUndefined();
  });

  it('auto-dismounts a rider moved solo and resolves forced-dismount DC 10 DEX saves', async () => {
    const { h, hero, foe } = await table();

    // Moving a mounted rider away from its mount clears mountedOnId
    act(() => h.result.current.setCombatantMount(hero, foe));
    expect(node(h, hero).mountedOnId).toBe(foe);
    act(() => h.result.current.moveCombatantToken(hero, 5, 5));
    expect(node(h, hero).mountedOnId).toBeUndefined();
    expect(logTexts(h).some((t) => t.includes('dismounted from'))).toBe(true);

    // Forced-dismount save failure (roll 1) clears mountedOnId and applies Prone
    act(() => h.result.current.setCombatantMount(hero, foe));
    vi.spyOn(Math, 'random').mockReturnValue(0.0);
    act(() => h.result.current.resolveForcedDismountSave(hero));
    expect(node(h, hero).mountedOnId).toBeUndefined();
    expect(node(h, hero).conditions).toContain('Prone');
    expect(logTexts(h).some((t) => t.includes('fell Prone'))).toBe(true);

    // Forced-dismount save success (roll 20) clears mountedOnId without adding Prone
    act(() => h.result.current.toggleCombatantCondition(hero, 'Prone'));
    act(() => h.result.current.setCombatantMount(hero, foe));
    vi.spyOn(Math, 'random').mockReturnValue(0.95);
    act(() => h.result.current.resolveForcedDismountSave(hero));
    expect(node(h, hero).mountedOnId).toBeUndefined();
    expect(node(h, hero).conditions).not.toContain('Prone');
    expect(logTexts(h).some((t) => t.includes('landed safely on their feet'))).toBe(true);
  });

  it('logs non-blocking mount size/reach warnings and uses monster CON for breath countdown', async () => {
    const { h, hero, foe } = await table();

    // Goblin is small and hero is medium (at 2,2 and 3,2 -> 5 ft): mounting logs size warning but still mounts
    act(() => h.result.current.setCombatantMount(hero, foe));
    expect(node(h, hero).mountedOnId).toBe(foe);
    expect(logTexts(h).some((t) => t.includes('Mount warning') && t.includes('not at least one size larger'))).toBe(true);

    // Move hero 15 ft away and mount again -> reach warning logged, still mounts
    act(() => h.result.current.setCombatantMount(hero, undefined));
    act(() => h.result.current.moveCombatantToken(hero, 6, 2));
    act(() => h.result.current.setCombatantMount(hero, foe));
    expect(node(h, hero).mountedOnId).toBe(foe);
    expect(logTexts(h).some((t) => t.includes('15 ft away (must be within 5 ft)'))).toBe(true);

    // Monster CON modifier (spawn Ogre from compendium) drives initial choking rounds
    act(() => h.result.current.setCombatantMount(hero, undefined));
    let ogre = '';
    await act(async () => {
      ogre = h.result.current.spawnMonsterFromCompendium('Ogre', 1)[0] ?? '';
    });
    expect(ogre).not.toBe('');
    const ogreCon = node(h, ogre).monsterMeta?.abilities?.con;
    const expectedHold = ogreCon !== undefined ? Math.max(5, (1 + Math.max(0, Math.floor((ogreCon - 10) / 2))) * 10) : 5;
    expect(ogreCon).toBeGreaterThanOrEqual(14);
    act(() => {
      h.result.current.moveCombatantToken(ogre, 4, 2);
      h.result.current.setTerrainCell(4, 2, 'water');
    });
    act(() => h.result.current.startCombat());
    const limit = h.result.current.encounter.combatants.length + 1;
    for (let i = 0; i < limit; i++) {
      if (h.result.current.encounter.combatants[h.result.current.encounter.activeTurnIndex]?.id === ogre) break;
      act(() => h.result.current.stepCombatTurn());
    }
    if (node(h, ogre).breathRoundsRemaining === undefined) {
      act(() => h.result.current.stepCombatTurn());
      for (let i = 0; i < limit; i++) {
        if (h.result.current.encounter.combatants[h.result.current.encounter.activeTurnIndex]?.id === ogre) break;
        act(() => h.result.current.stepCombatTurn());
      }
    }
    expect(node(h, ogre).breathRoundsRemaining).toBe(expectedHold - 1);
  });

  it('syncs mount initiative on controlled mode, clears mountControl on dismount, and logs entering water', async () => {
    const { h, hero, foe } = await table();

    act(() => {
      h.result.current.setCombatantInitiative(hero, 18);
      h.result.current.setCombatantInitiative(foe, 7);
      h.result.current.setCombatantMount(hero, foe);
    });
    expect(node(h, hero).mountedOnId).toBe(foe);

    act(() => h.result.current.setCombatantMountControl(hero, 'controlled'));
    expect(node(h, hero).mountControl).toBe('controlled');
    expect(node(h, foe).initiative).toBe(18);

    act(() => h.result.current.setCombatantMountControl(hero, 'independent'));
    expect(node(h, hero).mountControl).toBe('independent');

    act(() => h.result.current.setCombatantMount(hero, undefined));
    expect(node(h, hero).mountedOnId).toBeUndefined();
    expect(node(h, hero).mountControl).toBeUndefined();

    // Entering water logs breath limit once
    act(() => h.result.current.setTerrainCell(5, 5, 'water'));
    act(() => h.result.current.moveCombatantToken(hero, 5, 5));
    expect(logTexts(h).some((t) => t.includes('entered water (breath limit:'))).toBe(true);
  });

  it('initializes breathRoundsRemaining on riders carried into water by a mount', async () => {
    const { h, hero, foe } = await table();
    act(() => {
      h.result.current.setCombatantMount(hero, foe);
      h.result.current.setTerrainCell(5, 5, 'water');
    });
    act(() => h.result.current.moveCombatantToken(foe, 5, 5));
    expect(node(h, foe).breathRoundsRemaining).toBeGreaterThanOrEqual(5);
    expect(node(h, hero).breathRoundsRemaining).toBeGreaterThanOrEqual(5);
  });

  it('supports manual hold-breath off water, ticks down on turn start, and clears on Surface / Gasp', async () => {
    const { h, hero } = await table();
    act(() => h.result.current.startCombat());
    act(() => h.result.current.startCombatantHoldBreath(hero));
    const initial = node(h, hero).breathRoundsRemaining;
    expect(node(h, hero).holdingBreath).toBe(true);
    expect(initial).toBe(30);

    const limit = h.result.current.encounter.combatants.length + 1;
    for (let i = 0; i < limit; i++) {
      act(() => h.result.current.stepCombatTurn());
      if (h.result.current.encounter.combatants[h.result.current.encounter.activeTurnIndex]?.id === hero) break;
    }
    expect(node(h, hero).breathRoundsRemaining).toBe(29);
    expect(node(h, hero).holdingBreath).toBe(true);

    act(() => h.result.current.clearCombatantBreath(hero));
    expect(node(h, hero).holdingBreath).toBeUndefined();
    expect(node(h, hero).breathRoundsRemaining).toBeUndefined();
  });
});
