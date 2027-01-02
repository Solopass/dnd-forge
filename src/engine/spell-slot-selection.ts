import type { ResolvedActivity, ResourcePool } from '../types/character';

export interface SpellSlotOption {
  lvl: number;
  pool: ResourcePool;
}

export interface SpellSlotSelection {
  baseSlotLvl: number;
  higherSlots: SpellSlotOption[];
  fallbackSlotLvl: number;
  chosenSlot: number;
  extraLevels: number;
}

/**
 * Shared spell-slot selection helper for Action List and Item Inspector.
 * Resolves base slot level, upcast options, and Pact Magic fallback when
 * the caster only has slots above the spell's base level.
 */
export function resolveSpellSlotSelection(
  act: Pick<ResolvedActivity, 'resourceCost' | 'upcastDicePerLevel'>,
  resources: readonly ResourcePool[],
  overrideLevel?: number
): SpellSlotSelection {
  const slotMatch = act.resourceCost?.poolId.match(/^spell_slot_(\d+)$/);
  const baseSlotLvl = slotMatch?.[1] ? Number.parseInt(slotMatch[1], 10) : 0;
  const usableSlots: SpellSlotOption[] =
    baseSlotLvl > 0
      ? resources
          .map((r) => {
            const m = r.id.match(/^spell_slot_(\d+)$/);
            const lvl = m?.[1] ? Number.parseInt(m[1], 10) : 0;
            return { lvl, pool: r };
          })
          .filter((x) => x.lvl >= baseSlotLvl && x.pool.max > 0)
          .sort((a, b) => a.lvl - b.lvl)
      : [];
  const higherSlots = act.upcastDicePerLevel ? usableSlots : [];
  const fallbackSlotLvl =
    usableSlots.length > 0 && !usableSlots.some((x) => x.lvl === baseSlotLvl)
      ? usableSlots[0]!.lvl
      : baseSlotLvl;
  const chosenSlot = overrideLevel ?? fallbackSlotLvl;
  const extraLevels = baseSlotLvl > 0 ? Math.max(0, chosenSlot - baseSlotLvl) : 0;
  return { baseSlotLvl, higherSlots, fallbackSlotLvl, chosenSlot, extraLevels };
}
