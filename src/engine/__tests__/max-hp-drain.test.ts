import { describe, expect, it } from 'vitest';
import { applyHpDelta, applyMaxHpReduction, effectiveMaxHp, parseMaxHpReduction } from '../hp-change';
import { applyRestRecovery } from '../rules-math';
import { SEED_CHARACTER } from '../../state/seed';

describe('maximum HP reduction', () => {
  it('reduces effective max HP, clamps current HP, and prevents healing past the reduced max', () => {
    const base = { current: 30, max: 30, temp: 5 };
    const drained = applyMaxHpReduction(base, 12);
    expect(drained.reducedBy).toBe(12);
    expect(drained.effectiveMax).toBe(18);
    expect(drained.died).toBe(false);
    expect(drained.hp).toEqual({ current: 18, max: 30, temp: 5, maxPenalty: 12 });
    expect(effectiveMaxHp(drained.hp)).toBe(18);

    const healed = applyHpDelta({ hp: drained.hp, deathSaves: { successes: 0, failures: 0 } }, 20);
    expect(healed.sheet.hp.current).toBe(18);
  });

  it('reports died when effective max HP hits 0', () => {
    const res = applyMaxHpReduction({ current: 10, max: 10, temp: 0 }, 15);
    expect(res.effectiveMax).toBe(0);
    expect(res.hp.current).toBe(0);
    expect(res.hp.maxPenalty).toBe(10);
    expect(res.died).toBe(true);
  });

  it('respects floorAtOne (e.g. Harm)', () => {
    const res = applyMaxHpReduction({ current: 10, max: 10, temp: 0 }, 15, { floorAtOne: true });
    expect(res.effectiveMax).toBe(1);
    expect(res.hp.current).toBe(1);
    expect(res.hp.maxPenalty).toBe(9);
    expect(res.died).toBe(false);
  });

  it('clears maxPenalty on Long Rest but keeps it on Short Rest', () => {
    const drainedChar = {
      ...SEED_CHARACTER,
      hp: { current: 10, max: 30, temp: 0, maxPenalty: 10 },
    };

    const afterShort = applyRestRecovery(drainedChar, 'short_rest');
    expect(afterShort.hp.maxPenalty).toBe(10);
    expect(effectiveMaxHp(afterShort.hp)).toBe(20);

    const afterLong = applyRestRecovery(drainedChar, 'long_rest');
    expect(afterLong.hp.maxPenalty).toBeUndefined();
    expect(afterLong.hp.current).toBe(30);
    expect(effectiveMaxHp(afterLong.hp)).toBe(30);
  });

  it('parses 2014 and 2024 SRD Life Drain / max HP reduction wording', () => {
    expect(
      parseMaxHpReduction(
        'Melee Weapon Attack: +4 to hit, reach 5 ft., one creature. Hit: 5 (1d6 + 2) necrotic damage. The target must succeed on a DC 13 Constitution saving throw or its hit point maximum is reduced by an amount equal to the damage taken.'
      )
    ).toEqual({ save: { ability: 'con', dc: 13 } });

    expect(
      parseMaxHpReduction(
        'Melee Attack Roll: +6, reach 5 ft. Hit: 21 (4d8 + 3) Necrotic damage. If the target is a creature, its Hit Point maximum decreases by an amount equal to the damage taken.'
      )
    ).toEqual({});

    expect(
      parseMaxHpReduction(
        'Hit: 7 (1d6 + 4) piercing damage plus 10 (3d6) necrotic damage. The target’s hit point maximum is reduced by an amount equal to the necrotic damage taken.'
      )
    ).toEqual({ damageType: 'necrotic' });

    expect(
      parseMaxHpReduction(
        'Failure: 14d6 Necrotic damage, and its Hit Point maximum decreases by an amount equal to the damage taken. This spell can’t reduce a target’s Hit Point maximum below 1.'
      )
    ).toEqual({ floorAtOne: true });

    expect(
      parseMaxHpReduction(
        'Melee Weapon Attack: +8 to hit, reach 5 ft., one target. Hit: 16 (2d10 + 5) bludgeoning damage. If the target is a creature, it must succeed on a DC 15 Constitution saving throw or have its hit point maximum reduced by an amount equal to the damage taken.'
      )
    ).toEqual({ save: { ability: 'con', dc: 15 } });

    expect(
      parseMaxHpReduction(
        "You unleash a virulent disease on a creature that you can see within range. The target must make a constitution saving throw. On a failed save, it takes 14d6 necrotic damage, or half as much damage on a successful save. The damage can't reduce the target's hit points below 1. If the target fails the saving throw, its hit point maximum is reduced for 1 hour by an amount equal to the necrotic damage it took."
      )
    ).toEqual({ damageType: 'necrotic', floorAtOne: true });

    expect(
      parseMaxHpReduction(
        "On a failed save, it takes 14d6 Necrotic damage, and its Hit Point maximum is reduced by an amount equal to the Necrotic damage it took. On a successful save, it takes half as much damage only. This spell can't reduce a target's Hit Point maximum below 1."
      )
    ).toEqual({ damageType: 'necrotic', floorAtOne: true });

    expect(parseMaxHpReduction('Hit: 5 (1d6 + 2) slashing damage.')).toBeNull();
  });
});
