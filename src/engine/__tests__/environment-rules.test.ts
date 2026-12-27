import { describe, expect, it } from 'vitest';
import {
  canBreatheUnderwater,
  computeBreathLimits,
  computeDismountCostFeet,
  computeHoldBreathRounds,
  computeJumpDistances,
  computeMountFallSaveDc,
  computeMoveWithRiders,
  evaluateSqueezing,
  evaluateUnderwaterAttack,
  hasCombatantSwimSpeed,
  isExemptUnderwaterRangedWeapon,
  isMountAtFallRisk,
  isTokenAtFallRisk,
  isTokenInWater,
  stepBreathCounter,
} from '../environment-rules';

import { adjustDamageForTargetDefenses, targetSaveState } from '../target-combat';
import type { CombatantNode } from '../../types/combat';

const dummyTarget = (conditions: string[] = []): CombatantNode => ({
  id: 't1',
  name: 'Dummy',
  kind: 'monster',
  hp: { current: 20, max: 20, temp: 0 },
  ac: 12,
  dexModifier: 0,
  initiative: 10,
  conditions,
  turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
});

describe('environment-rules', () => {
  it('detects grounded tokens standing on water cells', () => {
    const terrain = [{ x: 3, y: 4, kind: 'water' as const }];
    expect(isTokenInWater({ x: 3, y: 4, elevationFeet: 0 }, terrain)).toBe(true);
    expect(isTokenInWater({ x: 3, y: 4, elevationFeet: 10 }, terrain)).toBe(false);
    expect(isTokenInWater({ x: 1, y: 1, elevationFeet: 0 }, terrain)).toBe(false);
  });

  it('applies underwater melee, ranged, and fire resistance rules', () => {
    expect(
      evaluateUnderwaterAttack({ attackKind: 'melee', damageType: 'slashing', hasSwimSpeed: false })
    ).toMatchObject({ disadvantage: true, autoMiss: false });
    expect(
      evaluateUnderwaterAttack({ attackKind: 'melee', damageType: 'piercing', hasSwimSpeed: false })
    ).toMatchObject({ disadvantage: false, autoMiss: false });
    expect(
      evaluateUnderwaterAttack({ attackKind: 'melee', damageType: 'bludgeoning', hasSwimSpeed: true })
    ).toMatchObject({ disadvantage: false, autoMiss: false });
    expect(
      evaluateUnderwaterAttack({ attackKind: 'ranged', beyondNormalRange: true })
    ).toMatchObject({ autoMiss: true });
    expect(
      evaluateUnderwaterAttack({ attackKind: 'ranged', isExemptRangedWeapon: true, targetSubmerged: true })
    ).toMatchObject({ disadvantage: false, autoMiss: false, targetFireResistance: true });
    expect(isExemptUnderwaterRangedWeapon('Light Crossbow')).toBe(true);
    expect(isExemptUnderwaterRangedWeapon('Trident', 'thrown 20/60')).toBe(true);
    expect(isExemptUnderwaterRangedWeapon('Longbow')).toBe(false);
  });

  it('applies squeezing penalties when Squeezing condition is present', () => {
    expect(evaluateSqueezing({ conditions: [] })).toEqual({
      active: false,
      moveCostMultiplier: 1,
      attackDisadvantage: false,
      dexSaveDisadvantage: false,
      attackersHaveAdvantage: false,
    });
    expect(evaluateSqueezing({ conditions: ['Squeezing'] })).toEqual({
      active: true,
      moveCostMultiplier: 2,
      attackDisadvantage: true,
      dexSaveDisadvantage: true,
      attackersHaveAdvantage: true,
    });
  });

  it('computes running/standing jump distances, breath limits, and mounted helpers', () => {
    expect(computeJumpDistances(16, true)).toEqual({ longJumpFeet: 16, highJumpFeet: 6 });
    expect(computeJumpDistances(16, false)).toEqual({ longJumpFeet: 8, highJumpFeet: 3 });
    expect(computeJumpDistances(6, true)).toEqual({ longJumpFeet: 6, highJumpFeet: 1 });
    expect(computeBreathLimits(2)).toEqual({ holdMinutes: 3, chokeRounds: 2 });
    expect(computeBreathLimits(-2)).toEqual({ holdMinutes: 0.5, chokeRounds: 1 });
    expect(computeDismountCostFeet(30)).toBe(15);
    expect(computeMountFallSaveDc()).toBe(10);
  });

  it('wires squeezing DEX save disadvantage and submerged fire resistance into target-combat', () => {
    expect(targetSaveState(['Squeezing'], 'dex')).toMatchObject({
      mode: 'disadvantage',
    });
    expect(targetSaveState(['Squeezing'], 'dex', true)).toMatchObject({
      mode: 'normal',
    });
    expect(targetSaveState(['Squeezing'], 'str')).toMatchObject({
      mode: 'normal',
    });

    const target = dummyTarget();
    expect(adjustDamageForTargetDefenses(10, 'fire', target, undefined, undefined, true)).toEqual({
      appliedDamage: 5,
      note: 'Resistant (fire) ½',
    });
    expect(adjustDamageForTargetDefenses(10, 'cold', target, undefined, undefined, true)).toEqual({
      appliedDamage: 10,
      note: '',
    });
    expect(
      adjustDamageForTargetDefenses(
        14,
        'piercing + fire',
        target,
        undefined,
        [
          { amount: 6, type: 'piercing' },
          { amount: 8, type: 'fire' },
        ],
        true
      )
    ).toEqual({
      appliedDamage: 10,
      note: 'Resistant (fire) ½',
      parts: [
        { amount: 6, type: 'piercing' },
        { amount: 4, type: 'fire' },
      ],
    });
  });

  it('checks Large+ footprints for water and never treats a creature name containing hover as Hover trait', () => {
    const terrain = [{ x: 3, y: 4, kind: 'water' as const }];
    expect(isTokenInWater({ x: 2, y: 3, size: 'large', elevationFeet: 0 }, terrain)).toBe(true);
    expect(isTokenInWater({ x: 2, y: 3, size: 'medium', elevationFeet: 0 }, terrain)).toBe(false);

    expect(
      isTokenAtFallRisk({
        id: 'f1',
        elevationFeet: 30,
        conditions: ['Prone'],
        monsterMeta: { cr: '1', ac: 12, hp: 10, dexModifier: 1 },
      })
    ).toBe(true);
    expect(
      isTokenAtFallRisk({
        id: 'f2',
        elevationFeet: 30,
        conditions: ['Prone'],
        monsterMeta: { cr: '1', ac: 12, hp: 10, dexModifier: 1, speeds: '0 ft, Fly 40 ft (hover)' },
      })
    ).toBe(false);
    expect(
      isTokenAtFallRisk({
        id: 'f3',
        elevationFeet: 30,
        conditions: ['Prone'],
        monsterMeta: { cr: '1', ac: 12, hp: 10, dexModifier: 1, traits: ['Hover'] },
      })
    ).toBe(false);
    expect(
      isTokenAtFallRisk(
        { id: 'f4', elevationFeet: 30, conditions: ['Prone'] },
        [{ name: 'Feather Fall', targetCombatantId: 'f4' }]
      )
    ).toBe(false);
  });

  it('moves mounted riders with their mount, flags mounts at fall risk, and steps breath countdown', () => {
    const moved = computeMoveWithRiders(
      [
        { id: 'horse', x: 1, y: 1 },
        { id: 'knight', x: 1, y: 1, mountedOnId: 'horse' },
        { id: 'imp', x: 1, y: 1, mountedOnId: 'knight' },
        { id: 'goblin', x: 5, y: 5 },
      ],
      'horse',
      4,
      3
    );
    expect(moved).toEqual([
      { id: 'horse', x: 4, y: 3 },
      { id: 'knight', x: 4, y: 3, mountedOnId: 'horse' },
      { id: 'imp', x: 4, y: 3, mountedOnId: 'knight' },
      { id: 'goblin', x: 5, y: 5 },
    ]);

    expect(isMountAtFallRisk({ hp: { current: 10, max: 10, temp: 0 }, conditions: [] })).toBe(false);
    expect(isMountAtFallRisk({ hp: { current: 0, max: 10, temp: 0 }, conditions: [] })).toBe(true);
    expect(isMountAtFallRisk({ hp: { current: 10, max: 10, temp: 0 }, conditions: ['Prone'] })).toBe(true);

    expect(stepBreathCounter(undefined, 2, true)).toBe(2);
    expect(stepBreathCounter(2, 2, true)).toBe(1);
    expect(stepBreathCounter(0, 2, true)).toBe(0);
    expect(stepBreathCounter(1, 2, false)).toBeUndefined();
  });

  it('recognizes Amphibious and Water Breathing traits or conditions', () => {
    const meta = (traits: string[]) => ({ ac: 10, hp: 10, dexModifier: 0, traits });
    expect(canBreatheUnderwater({ conditions: [] })).toBe(false);
    expect(canBreatheUnderwater({ conditions: [], monsterMeta: meta(['Amphibious']) })).toBe(true);
    expect(canBreatheUnderwater({ conditions: [], monsterMeta: meta(['Water Breathing']) })).toBe(true);
    expect(canBreatheUnderwater({ conditions: ['Water Breathing'] })).toBe(true);
    expect(canBreatheUnderwater({ conditions: ['Prone'], monsterMeta: meta(['Pack Tactics']) })).toBe(false);
  });

  it('computes hold-breath rounds and detects swim speed from speeds, conditions, or active effects', () => {
    expect(computeHoldBreathRounds(2)).toBe(30);
    expect(computeHoldBreathRounds(-2)).toBe(5);

    expect(
      hasCombatantSwimSpeed({ id: 'a', conditions: [], monsterMeta: { ac: 11, hp: 11, dexModifier: 1, speeds: '10 ft., swim 40 ft.' } })
    ).toBe(true);
    expect(hasCombatantSwimSpeed({ id: 'b', conditions: ['Swim Speed'] })).toBe(true);
    expect(
      hasCombatantSwimSpeed(
        { id: 'c', conditions: [] },
        [{ name: 'Water Walk', targetCombatantId: 'c' }]
      )
    ).toBe(true);
    expect(
      hasCombatantSwimSpeed(
        { id: 'd', conditions: [] },
        [{ name: 'Water Walk', targetCombatantId: 'other' }]
      )
    ).toBe(false);
    expect(hasCombatantSwimSpeed({ id: 'e', conditions: [] })).toBe(false);
  });
});
