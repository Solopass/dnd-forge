// Feat and ability-point picks made while creating a character (pure; the picks UI is CreationFeatsSection).
import type { FeatChoices } from '../types/character';
import type { AbilityKey } from '../types/core';

/** How a 2024 background spends its ability points: +2 and +1 on two abilities, or +1 on all three. */
export type BackgroundPointsMode = 'two_one' | 'one_each';

/** The abilities that get points from the background, given the mode and the two picks. Abilities outside `from` are ignored. */
export function backgroundAbilityPoints(
  from: readonly AbilityKey[],
  mode: BackgroundPointsMode,
  plusTwo: AbilityKey | undefined,
  plusOne: AbilityKey | undefined
): Partial<Record<AbilityKey, number>> {
  if (mode === 'one_each') return Object.fromEntries(from.map((a) => [a, 1])) as Partial<Record<AbilityKey, number>>;
  const out: Partial<Record<AbilityKey, number>> = {};
  if (plusTwo && from.includes(plusTwo)) out[plusTwo] = 2;
  if (plusOne && from.includes(plusOne) && plusOne !== plusTwo) out[plusOne] = 1;
  return out;
}

/** One feat slot of the starting level: ability points, or a feat. */
export type CreationSlotPick =
  | { kind: 'asi'; first?: AbilityKey; second?: AbilityKey }
  | { kind: 'feat'; entityId?: string; choices: FeatChoices };

/** Levels (up to `level`) at which the class has a feat or Ability Score Improvement slot. */
export function creationSlotLevels(featLevels: readonly number[], level: number): number[] {
  return [...featLevels].filter((l) => l <= level).sort((a, b) => a - b);
}

/** The preset input fields that come from the slot picks and the origin feat. */
export function creationPicksToInput(
  originFeatId: string | undefined,
  originChoices: FeatChoices,
  slots: readonly CreationSlotPick[]
): { feats: { entityId: string; choices: FeatChoices }[]; scoreIncreases: Partial<Record<AbilityKey, number>> } {
  const feats: { entityId: string; choices: FeatChoices }[] = [];
  const scoreIncreases: Partial<Record<AbilityKey, number>> = {};
  if (originFeatId) feats.push({ entityId: originFeatId, choices: originChoices });
  for (const s of slots) {
    if (s.kind === 'feat') {
      if (s.entityId) feats.push({ entityId: s.entityId, choices: s.choices });
    } else {
      for (const a of [s.first, s.second]) if (a) scoreIncreases[a] = (scoreIncreases[a] ?? 0) + 1;
    }
  }
  return { feats, scoreIncreases };
}
