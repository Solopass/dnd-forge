import { CompendiumEntity } from '../types/compendium';

/**
 * Carrying weight and the optional encumbrance rules.
 *
 * - `off`: nothing is tracked.
 * - `standard`: carrying capacity is 15 lb x STR; going over it is flagged, with no other penalty.
 * - `variant`: SRD 5.1 variant encumbrance. Over 5 x STR lb you are Encumbered (speed -10 ft); over
 *   10 x STR lb you are Heavily Encumbered (speed -20 ft, disadvantage on ability checks, attack
 *   rolls and STR, DEX and CON saves); the limit is still 15 x STR lb.
 *
 * Size changes capacity: Tiny counts as half, Large x2, Huge x4, Gargantuan x8. Coins weigh 1 lb per
 * 50. Items stored in a magic extradimensional container (Bag of Holding, Handy Haversack, Portable
 * Hole) do not add to the load; the container itself weighs what its entry says.
 */
export type EncumbranceRule = 'off' | 'standard' | 'variant';
export type CarryLevel = 'none' | 'light' | 'encumbered' | 'heavy' | 'over';

export interface CarryLoad {
  rule: EncumbranceRule;
  /** Pounds carried, counting coins, excluding extradimensional contents. */
  total: number;
  itemsWeight: number;
  coinsWeight: number;
  /** Weight inside extradimensional containers (not counted). */
  storedWeight: number;
  /** 15 x STR (x size multiplier). */
  capacity: number;
  encumberedAt: number;
  heavyAt: number;
  level: CarryLevel;
  speedPenalty: number;
  disadvantage: boolean;
}

const SIZE_MULTIPLIER: Record<string, number> = {
  tiny: 0.5,
  small: 1,
  medium: 1,
  large: 2,
  huge: 4,
  gargantuan: 8,
};

const EXTRADIMENSIONAL = /bag of holding|handy haversack|portable hole/i;

export function sizeCapacityMultiplier(size: string | undefined): number {
  return SIZE_MULTIPLIER[(size ?? 'medium').trim().toLowerCase()] ?? 1;
}

export function computeCarryLoad(
  items: CompendiumEntity[],
  currency: { cp: number; sp: number; ep: number; gp: number; pp: number } | undefined,
  strScore: number,
  size: string | undefined,
  rule: EncumbranceRule
): CarryLoad {
  const mult = sizeCapacityMultiplier(size);
  const str = Math.max(0, strScore);
  const capacity = str * 15 * mult;
  const encumberedAt = str * 5 * mult;
  const heavyAt = str * 10 * mult;

  let itemsWeight = 0;
  let storedWeight = 0;
  for (const it of items) {
    if (it.weight === undefined || !(it.weight > 0)) continue;
    const w = it.weight * Math.max(0, it.quantity ?? 1);
    if (it.container && EXTRADIMENSIONAL.test(it.container)) storedWeight += w;
    else itemsWeight += w;
  }
  const c = currency ?? { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
  const coinsWeight = (c.cp + c.sp + c.ep + c.gp + c.pp) / 50;
  const total = itemsWeight + coinsWeight;

  let level: CarryLevel = 'none';
  let speedPenalty = 0;
  let disadvantage = false;
  if (rule === 'standard') {
    level = total > capacity ? 'over' : 'light';
  } else if (rule === 'variant') {
    if (total > capacity) {
      level = 'over';
      speedPenalty = 20;
      disadvantage = true;
    } else if (total > heavyAt) {
      level = 'heavy';
      speedPenalty = 20;
      disadvantage = true;
    } else if (total > encumberedAt) {
      level = 'encumbered';
      speedPenalty = 10;
    } else {
      level = 'light';
    }
  }
  return { rule, total, itemsWeight, coinsWeight, storedWeight, capacity, encumberedAt, heavyAt, level, speedPenalty, disadvantage };
}

export function carryLevelLabel(level: CarryLevel): string {
  switch (level) {
    case 'encumbered':
      return 'Encumbered';
    case 'heavy':
      return 'Heavily encumbered';
    case 'over':
      return 'Over carrying capacity';
    default:
      return 'Carrying';
  }
}
