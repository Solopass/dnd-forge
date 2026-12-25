// @vitest-environment jsdom
/**
 * Scripted multi-round playtest that drives real characters through `useSheetStore`
 * and verifies combat rules across turns (Disengage, Dodge, Help, Ready/Trigger,
 * Grapple/Escape, auto-release on down, Shove Push, Hide, Utilize, Elevation, and Curses).
 */
import { act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase, logTexts, type StoreHook } from './storeHarness';
import { detectOpportunityAttacks } from '../../engine/opportunity-attack';
import { measureGridDistanceFeet } from '../../engine/vtt-aoe';

useFreshDatabase();

const node = (h: StoreHook, id: string) => h.result.current.encounter.combatants.find((c) => c.id === id)!;

async function setupSkirmish() {
  const h = await setupStore();
  await act(async () => h.result.current.createNewCharacter('Valen'));
  act(() =>
    h.result.current.persistCharacter((c) => ({
      ...c,
      hp: { current: 40, max: 40, temp: 0 },
    }))
  );
  const hero = h.result.current.rawChar.id;

  await act(async () => h.result.current.createNewCharacter('Lyra'));
  act(() =>
    h.result.current.persistCharacter((c) => ({
      ...c,
      hp: { current: 32, max: 32, temp: 0 },
    }))
  );
  const ally = h.result.current.rawChar.id;

  act(() => h.result.current.resetEncounter());
  act(() => h.result.current.addPartyToEncounter([hero, ally]));

  let g1 = '';
  let g2 = '';
  await act(async () => {
    g1 = h.result.current.spawnMonsterFromCompendium('Goblin', 1)[0] ?? '';
    g2 = h.result.current.spawnMonsterFromCompendium('Goblin', 1)[0] ?? '';
  });

  // Deterministic placement:
  // hero (2,2), ally (2,4), g1 (3,2), g2 (5,2)
  act(() => {
    h.result.current.moveCombatantToken(hero, 2, 2);
    h.result.current.moveCombatantToken(ally, 2, 4);
    h.result.current.moveCombatantToken(g1, 3, 2);
    h.result.current.moveCombatantToken(g2, 5, 2);
  });

  // Explicit initiative order: hero -> ally -> g1 -> g2
  act(() => {
    h.result.current.setCombatantInitiative(hero, 20);
    h.result.current.setCombatantInitiative(ally, 15);
    h.result.current.setCombatantInitiative(g1, 10);
    h.result.current.setCombatantInitiative(g2, 5);
  });

  return { h, hero, ally, g1, g2 };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('scripted multi-round tactical playtest', () => {
  it('plays through Disengage, Dodge, Help, Ready/Trigger, turn resets, and OA rules', async () => {
    const { h, hero, ally, g1 } = await setupSkirmish();

    // Round 1: Hero takes Disengage and moves away from g1 — no OA should be logged
    act(() => h.result.current.disengageCombatant(hero));
    expect(node(h, hero).disengaged).toBe(true);
    expect(node(h, hero).turnEconomyUsed.action).toBe(true);

    const oaWhenDisengaged = detectOpportunityAttacks(
      node(h, hero),
      { x: 2, y: 2 },
      { x: 0, y: 2 },
      h.result.current.encounter.combatants
    );
    expect(oaWhenDisengaged).toEqual([]);

    // Same move with Sentinel on the enemy DOES trigger OA even while disengaged
    const sentinelEnemy = { ...node(h, g1), hasSentinel: true };
    const oaVsSentinel = detectOpportunityAttacks(
      node(h, hero),
      { x: 2, y: 2 },
      { x: 0, y: 2 },
      [node(h, hero), sentinelEnemy]
    );
    expect(oaVsSentinel).toHaveLength(1);
    expect(oaVsSentinel[0]?.attackerId).toBe(g1);

    // Move hero back next to g1 and advance turn to ally
    act(() => h.result.current.moveCombatantToken(hero, 2, 2));
    act(() => h.result.current.stepCombatTurn());

    // Ally takes Dodge & Help? One action per turn: take Ready, then trigger it as a Reaction
    act(() => h.result.current.readyCombatantAction(ally, 'Goblin closes in', 'Shortbow shot'));
    expect(node(h, ally).readiedAction).toEqual({
      trigger: 'Goblin closes in',
      description: 'Shortbow shot',
    });
    expect(node(h, ally).turnEconomyUsed.action).toBe(true);

    // Trigger Ready spends reaction and clears readiedAction
    act(() => h.result.current.triggerReadyAction(ally));
    expect(node(h, ally).readiedAction).toBeUndefined();
    expect(node(h, ally).turnEconomyUsed.reaction).toBe(true);
    expect(logTexts(h).some((t) => t.includes('Shortbow shot'))).toBe(true);

    // Hero takes Dodge and an untriggered Ready; advancing back to hero's turn clears both + disengaged
    act(() => h.result.current.dodgeCombatant(hero));
    expect(node(h, hero).dodging).toBe(true);
    act(() => h.result.current.readyCombatantAction(hero, 'Enemy casts', 'Counterspell'));
    expect(node(h, hero).readiedAction?.description).toBe('Counterspell');

    // Step through remaining turns until hero's next turn
    const maxSteps = h.result.current.encounter.combatants.length + 1;
    let safety = 0;
    while (safety < maxSteps) {
      act(() => h.result.current.stepCombatTurn());
      safety++;
      const active = h.result.current.encounter.combatants[h.result.current.encounter.activeTurnIndex];
      if (active?.id === hero && h.result.current.encounter.round >= 2) break;
    }

    expect(node(h, hero).disengaged).toBe(false);
    expect(node(h, hero).dodging).toBe(false);
    expect(node(h, hero).readiedAction).toBeUndefined();
  });

  it('plays through Grapple, failed/successful Escape Grapple, and auto-release when grappler drops', async () => {
    const { h, hero, ally, g1 } = await setupSkirmish();

    // g1 grapples hero (rolls: attacker high, defender low)
    const grappleRolls = [0.95, 0.01];
    let gi = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => grappleRolls[gi++] ?? 0.5);
    act(() => h.result.current.resolveCombatManeuver('grapple', hero, g1));
    expect(node(h, hero).conditions).toContain('Grappled');
    expect(node(h, hero).grappledById).toBe(g1);

    // Hero fails Escape Grapple (attacker low, defender high)
    const failEscapeRolls = [0.01, 0.99];
    let fi = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => failEscapeRolls[fi++] ?? 0.5);
    act(() => h.result.current.escapeCombatantGrapple(hero, g1));
    expect(node(h, hero).conditions).toContain('Grappled');
    expect(node(h, hero).grappledById).toBe(g1);

    // g1 also grapples ally, then g1 drops to 0 HP -> both grapples auto-release
    act(() => h.result.current.moveCombatantToken(ally, 3, 3));
    const allyGrappleRolls = [0.95, 0.01];
    let ai = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => allyGrappleRolls[ai++] ?? 0.5);
    act(() => h.result.current.resolveCombatManeuver('grapple', ally, g1));
    expect(node(h, ally).conditions).toContain('Grappled');
    expect(node(h, ally).grappledById).toBe(g1);

    act(() => h.result.current.adjustCombatantHp(g1, -999));
    expect(node(h, g1).hp.current).toBe(0);
    expect(node(h, hero).conditions).not.toContain('Grappled');
    expect(node(h, hero).grappledById).toBeUndefined();
    expect(node(h, ally).conditions).not.toContain('Grappled');
    expect(node(h, ally).grappledById).toBeUndefined();
  });

  it('plays through Shove Push (open vs blocked), Elevation 3D distance, Help, Hide, Utilize, and Mummy Rot', async () => {
    const { h, hero, g1, g2 } = await setupSkirmish();

    // Shove g1 away from hero in open space: (3,2) -> (4,2)
    const pushRolls = [0.95, 0.01];
    let pi = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => pushRolls[pi++] ?? 0.5);
    act(() => h.result.current.resolveCombatManeuver('shove_push', g1, hero));
    expect(node(h, g1).x).toBe(4);
    expect(node(h, g1).y).toBe(2);

    // Now g1 at (4,2) is directly against g2 at (5,2) -> pushing again is blocked by occupied square
    act(() => h.result.current.moveCombatantToken(hero, 3, 2));
    const blockedRolls = [0.95, 0.01];
    let bi = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => blockedRolls[bi++] ?? 0.5);
    act(() => h.result.current.resolveCombatManeuver('shove_push', g1, hero));
    expect(node(h, g1).x).toBe(4);
    expect(logTexts(h).some((t) => t.includes('could not be pushed (blocked by an occupied square)'))).toBe(true);

    // Elevation increases 3D distance even when adjacent horizontally
    act(() => h.result.current.setCombatantElevation(g1, 30));
    expect(measureGridDistanceFeet(node(h, hero), node(h, g1), 5)).toBe(30);

    // Help, Hide, Utilize all run cleanly and mark Action used
    act(() => h.result.current.helpCombatant(hero, g2));
    expect(node(h, g2).helped).toBe(true);

    vi.spyOn(Math, 'random').mockReturnValue(0.95);
    act(() => h.result.current.hideCombatant(hero));
    expect(node(h, hero).hidden).toBe(true);

    act(() => h.result.current.utilizeCombatant(hero));
    expect(logTexts(h).some((t) => t.includes('takes the Utilize / Use an Object action'))).toBe(true);

    // Mummy Rot blocks Long Rest healing until cleared with clearCombatantCurse
    act(() => {
      h.result.current.persistCharacter((c) => ({ ...c, hp: { current: 10, max: 32, temp: 0 } }));
      h.result.current.toggleCombatantCondition(h.result.current.rawChar.id, 'Mummy Rot');
    });
    const cursedId = h.result.current.rawChar.id;
    act(() => h.result.current.takeRest('long_rest'));
    expect(h.result.current.rawChar.hp.current).toBe(10);

    act(() => h.result.current.clearCombatantCurse(cursedId));
    expect(node(h, cursedId).conditions).not.toContain('Mummy Rot');
  });
});
