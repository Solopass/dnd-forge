import { describe, expect, it } from 'vitest';
import { applyHpDelta, shapeLine, type HpSheet } from '../hp-change';

const own: HpSheet = { hp: { current: 30, max: 40, temp: 3 }, deathSaves: { successes: 1, failures: 2 } };
const wolf = { id: 'wolf', name: 'Wolf', ac: 13, speed: 40, hp: { current: 11, max: 11, temp: 0 }, attacks: [] };
const shaped: HpSheet = { ...own, wildShapeForm: wolf as unknown as HpSheet['wildShapeForm'] };

describe('one rule for damage and healing', () => {
  it('takes temporary hit points first and caps healing', () => {
    expect(applyHpDelta(own, -5).sheet.hp).toEqual({ current: 28, max: 40, temp: 0 });
    expect(applyHpDelta(own, 50).sheet.hp.current).toBe(40);
    expect(applyHpDelta(own, -50).sheet).toMatchObject({ hp: { current: 0 }, deathSaves: { successes: 1, failures: 2 } });
    // what is left over at 0 is at least the maximum: dead at once
    expect(applyHpDelta(own, -100).sheet).toMatchObject({ hp: { current: 0 }, deathSaves: { failures: 3 } });
  });

  it('gives a beast form the damage and the healing, and leaves the own HP alone', () => {
    const hit = applyHpDelta(shaped, -5);
    expect(hit.sheet.hp).toEqual(own.hp);
    expect(hit.sheet.wildShapeForm!.hp.current).toBe(6);
    expect(shapeLine(hit.shape!)).toBe('Wild Shape (Wolf) took 5 damage (6/11 HP).');
    const healed = applyHpDelta(hit.sheet, 20);
    expect(healed.sheet.wildShapeForm!.hp.current).toBe(11);
    expect(healed.sheet.hp).toEqual(own.hp);
  });

  it('reverts at 0 and carries the rest over', () => {
    const exact = applyHpDelta(shaped, -11);
    expect(exact.sheet.wildShapeForm).toBeNull();
    expect(exact.sheet.hp).toEqual(own.hp);
    const over = applyHpDelta(shaped, -20);
    expect(over.sheet.wildShapeForm).toBeNull();
    // 9 left over: 3 from temporary HP, 6 from the character
    expect(over.sheet.hp).toEqual({ current: 24, max: 40, temp: 0 });
    expect(shapeLine(over.shape!, 'Rowan')).toBe('Rowan: Wolf dropped to 0 HP — reverted! Carry-over damage: 9.');
  });
});
