import { describe, expect, it } from 'vitest';
import {
  abilityMod,
  averageFormula,
  clamp,
  crToNumber,
  proficiencyBonusForCr,
  suggestCr,
} from '../entity-builder-drafts';

describe('entity-builder-drafts', () => {
  it('computes ability modifiers and clamps numbers', () => {
    expect(abilityMod(10)).toBe(0);
    expect(abilityMod(18)).toBe(4);
    expect(abilityMod(7)).toBe(-2);
    expect(clamp(15, 1, 10)).toBe(10);
    expect(clamp(-3, 0, 5)).toBe(0);
    expect(clamp(4, 0, 5)).toBe(4);
  });

  it('converts CR strings to numbers and proficiency bonuses', () => {
    expect(crToNumber('0')).toBe(0);
    expect(crToNumber('1/8')).toBe(0.125);
    expect(crToNumber('1/4')).toBe(0.25);
    expect(crToNumber('1/2')).toBe(0.5);
    expect(crToNumber('12')).toBe(12);
    expect(crToNumber('bogus')).toBe(0);

    expect(proficiencyBonusForCr('0')).toBe(2);
    expect(proficiencyBonusForCr('4')).toBe(2);
    expect(proficiencyBonusForCr('5')).toBe(3);
    expect(proficiencyBonusForCr('9')).toBe(4);
    expect(proficiencyBonusForCr(17)).toBe(6);
    expect(proficiencyBonusForCr(30)).toBe(9);
  });

  it('computes averageFormula for valid dice expressions and rejects invalid text', () => {
    expect(averageFormula('8d8+16')).toBe(52);
    expect(averageFormula('2d6 + 4')).toBe(11);
    expect(averageFormula('7')).toBe(7);
    expect(averageFormula('d6')).toBe(3);
    expect(averageFormula('2d6 - 1')).toBe(6);
    expect(averageFormula('')).toBeNull();
    expect(averageFormula('invalid')).toBeNull();
  });

  it('suggests rough CRs anchored near SRD creatures', () => {
    const goblinLike = suggestCr({ ac: 14, hp: 9, attackBonus: 4, dpr: 6 });
    expect(goblinLike.roughEstimate).toBe(true);
    expect(goblinLike.cr).toBe('1/4');
    expect(goblinLike.proficiencyBonus).toBe(2);

    const dragonLike = suggestCr({ ac: 19, hp: 256, attackBonus: 14, dpr: 60 });
    expect(dragonLike.roughEstimate).toBe(true);
    expect(Number(dragonLike.cr)).toBeGreaterThanOrEqual(14);
    expect(Number(dragonLike.cr)).toBeLessThanOrEqual(20);
  });
});
