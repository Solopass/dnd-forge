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
});
