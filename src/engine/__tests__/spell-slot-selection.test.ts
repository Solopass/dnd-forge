import { describe, expect, it } from 'vitest';
import { resolveSpellSlotSelection } from '../spell-slot-selection';
import type { ResourcePool } from '../../types/character';

function slot(lvl: number, current: number, max: number): ResourcePool {
  return {
    id: `spell_slot_${lvl}`,
    name: `Level ${lvl} Spell Slots`,
    current,
    max,
    recovery: 'long_rest',
  };
}

describe('resolveSpellSlotSelection', () => {
  it('returns base level and sorted upcast options for standard casters', () => {
    const res = resolveSpellSlotSelection(
      {
        resourceCost: { poolId: 'spell_slot_1', amount: 1 },
        upcastDicePerLevel: '1d8',
      },
      [slot(3, 2, 2), slot(1, 3, 4), slot(2, 2, 3)]
    );
    expect(res.baseSlotLvl).toBe(1);
    expect(res.higherSlots.map((s) => s.lvl)).toEqual([1, 2, 3]);
    expect(res.fallbackSlotLvl).toBe(1);
    expect(res.chosenSlot).toBe(1);
    expect(res.extraLevels).toBe(0);
  });

  it('falls back to Pact Magic slot level when caster has no base-level slots', () => {
    const res = resolveSpellSlotSelection(
      {
        resourceCost: { poolId: 'spell_slot_1', amount: 1 },
        upcastDicePerLevel: '1d6',
      },
      [slot(3, 2, 2)]
    );
    expect(res.baseSlotLvl).toBe(1);
    expect(res.fallbackSlotLvl).toBe(3);
    expect(res.chosenSlot).toBe(3);
    expect(res.extraLevels).toBe(2);
  });

  it('respects explicit overrideLevel and returns zero for non-slot activities', () => {
    const upcast = resolveSpellSlotSelection(
      {
        resourceCost: { poolId: 'spell_slot_1', amount: 1 },
        upcastDicePerLevel: '1d8',
      },
      [slot(1, 4, 4), slot(2, 3, 3), slot(3, 2, 2)],
      3
    );
    expect(upcast.chosenSlot).toBe(3);
    expect(upcast.extraLevels).toBe(2);

    const cantrip = resolveSpellSlotSelection({}, [slot(1, 4, 4)]);
    expect(cantrip.baseSlotLvl).toBe(0);
    expect(cantrip.higherSlots).toEqual([]);
    expect(cantrip.chosenSlot).toBe(0);
    expect(cantrip.extraLevels).toBe(0);
  });
});
