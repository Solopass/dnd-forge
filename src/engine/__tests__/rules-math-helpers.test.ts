import { describe, expect, it } from 'vitest';
import {
  carriedCurrent,
  computeEffectiveCasterLevel,
  createBlankCharacter,
  explainCasterLevel,
  isPactMagicPoolId,
  resolveResourcePoolForCost,
  syncSpellSlotPools,
} from '../rules-math-helpers';

describe('rules-math-helpers', () => {
  it('creates a valid blank level 1 Fighter character', () => {
    const c = createBlankCharacter('c1', 'Aria');
    expect(c.id).toBe('c1');
    expect(c.name).toBe('Aria');
    expect(c.classes[0]?.className).toBe('Fighter');
    expect(c.hp).toEqual({ current: 12, max: 12, temp: 0 });
    expect(c.resources[0]?.id).toBe('auto_class_second_wind');
  });

  describe('caster level calculations', () => {
    it('computes 2014 vs 2024 half-caster progression properly', () => {
      const paladin1 = [{ className: 'Paladin', level: 1, hitDie: 10 as const, casterProgression: 'half' as const }];
      expect(computeEffectiveCasterLevel(paladin1, '2014')).toBe(0);
      expect(computeEffectiveCasterLevel(paladin1, '2024')).toBe(1);

      const multi = [
        { className: 'Wizard', level: 3, hitDie: 6 as const, casterProgression: 'full' as const },
        { className: 'Paladin', level: 3, hitDie: 10 as const, casterProgression: 'half' as const },
      ];
      expect(computeEffectiveCasterLevel(multi, '2014')).toBe(4);
      expect(computeEffectiveCasterLevel(multi, '2024')).toBe(5);
      expect(explainCasterLevel(multi, '2024')).toHaveLength(2);
    });

    it('caps effective caster level at 20 and handles third casters', () => {
      const ek3 = [{ className: 'Fighter', level: 3, hitDie: 10 as const, casterProgression: 'third' as const }];
      expect(computeEffectiveCasterLevel(ek3)).toBe(1);
      const ek2 = [{ className: 'Fighter', level: 2, hitDie: 10 as const, casterProgression: 'third' as const }];
      expect(computeEffectiveCasterLevel(ek2)).toBe(0);
      const huge = [{ className: 'Wizard', level: 25, hitDie: 6 as const, casterProgression: 'full' as const }];
      expect(computeEffectiveCasterLevel(huge)).toBe(20);
    });
  });

  describe('carriedCurrent and syncSpellSlotPools', () => {
    it('preserves spent uses and grants newly gained uses', () => {
      expect(carriedCurrent({ current: 1, max: 2 }, 4)).toBe(3);
      expect(carriedCurrent({ current: 4, max: 4 }, 2)).toBe(2);
      expect(carriedCurrent({ current: 0, max: 2 }, 2)).toBe(0);
    });

    it('generates spell slots and pact slots while preserving custom pools', () => {
      const custom = { id: 'ki', name: 'Ki', current: 2, max: 3, recovery: 'short_rest' as const };
      const pools = syncSpellSlotPools(
        [
          { className: 'Wizard', level: 3, hitDie: 6, casterProgression: 'full' },
          { className: 'Warlock', level: 3, hitDie: 8, casterProgression: 'pact' },
        ],
        [custom]
      );
      expect(pools.find((p) => p.id === 'spell_slot_1')?.max).toBe(4);
      expect(pools.find((p) => p.id === 'spell_slot_2')?.max).toBe(2);
      expect(pools.find((p) => p.id === 'pact_slot')?.max).toBe(2);
      expect(pools.find((p) => p.id === 'ki')).toEqual(custom);
    });
  });

  it('recognizes pact magic pool ids', () => {
    expect(isPactMagicPoolId('pact_slot')).toBe(true);
    expect(isPactMagicPoolId('pact_magic')).toBe(true);
    expect(isPactMagicPoolId('auto_class_pact_magic')).toBe(true);
    expect(isPactMagicPoolId('spell_slot_1')).toBe(false);
  });

  describe('resolveResourcePoolForCost', () => {
    it('uses exact slot, falls back to pact slot, then upcast, else returns error', () => {
      const warlockWiz = [
        { className: 'Wizard', level: 3, hitDie: 6 as const, casterProgression: 'full' as const },
        { className: 'Warlock', level: 3, hitDie: 8 as const, casterProgression: 'pact' as const },
      ];
      expect(
        resolveResourcePoolForCost(
          [{ id: 'spell_slot_1', name: '1st', current: 1, max: 2, recovery: 'long_rest' }],
          warlockWiz,
          'spell_slot_1',
          1
        )
      ).toEqual({ poolId: 'spell_slot_1' });

      expect(
        resolveResourcePoolForCost(
          [
            { id: 'spell_slot_1', name: '1st', current: 0, max: 2, recovery: 'long_rest' },
            { id: 'pact_slot', name: 'Pact', current: 1, max: 2, recovery: 'short_rest' },
          ],
          warlockWiz,
          'spell_slot_1',
          1
        )
      ).toEqual({ poolId: 'pact_slot', note: 'via Pact Slot Lvl 2' });

      expect(
        resolveResourcePoolForCost(
          [
            { id: 'spell_slot_1', name: '1st', current: 0, max: 2, recovery: 'long_rest' },
            { id: 'spell_slot_2', name: '2nd', current: 1, max: 2, recovery: 'long_rest' },
          ],
          warlockWiz,
          'spell_slot_1',
          1
        )
      ).toEqual({ poolId: 'spell_slot_2', note: 'upcast with Level 2 slot' });

      expect(
        resolveResourcePoolForCost(
          [{ id: 'spell_slot_1', name: '1st', current: 0, max: 2, recovery: 'long_rest' }],
          warlockWiz,
          'spell_slot_1',
          1
        )
      ).toEqual({ error: 'No Level 1+ spell slot or Pact Slot remaining.' });
    });
  });
});
