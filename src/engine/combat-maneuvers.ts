import type { CreatureSize } from '../types/compendium';
import type { Ruleset } from '../types/core';

const SIZE_RANK: Record<CreatureSize, number> = {
  tiny: 0,
  small: 1,
  medium: 2,
  large: 3,
  huge: 4,
  gargantuan: 5,
};

export type ManeuverKind = 'grapple' | 'shove_prone' | 'shove_push';

export interface ManeuverActor {
  name: string;
  size: CreatureSize;
  strMod: number;
  profBonus: number;
  /** Athletics bonus (used in 2014 contested checks). */
  athleticsBonus: number;
  /** Defender's Acrobatics bonus (used in 2014 contested checks). */
  acrobaticsBonus: number;
  /** Defender's STR / DEX save bonuses (used in 2024 saves). */
  strSaveBonus: number;
  dexSaveBonus: number;
}

export interface ManeuverResult {
  kind: ManeuverKind;
  ruleset: Ruleset;
  allowed: boolean;
  reason?: string;
  succeeded: boolean;
  /** Summary text for the roll log. */
  summary: string;
  /** Condition to apply on success (`Grappled` or `Prone`). */
  conditionToApply?: 'Grappled' | 'Prone';
  /** Distance to push the target in feet (for `shove_push`). */
  pushFeet?: number;
}

/** True when `targetSize` is no more than one size category larger than `attackerSize`. */
export function canGrappleOrShoveSize(attackerSize: CreatureSize, targetSize: CreatureSize): boolean {
  return SIZE_RANK[targetSize] <= SIZE_RANK[attackerSize] + 1;
}

/**
 * Resolves a Grapple or Shove using either:
 * - **2014 rules:** contested Athletics vs. the defender's better of Athletics or Acrobatics (ties go to the defender).
 * - **2024 rules:** the defender makes a STR or DEX saving throw (whichever is better) vs. DC `8 + STR mod + prof bonus`.
 */
export function resolveGrappleOrShove(
  kind: ManeuverKind,
  ruleset: Ruleset,
  attacker: ManeuverActor,
  target: ManeuverActor,
  rollD20: () => number
): ManeuverResult {
  const label = kind === 'grapple' ? 'Grapple' : kind === 'shove_prone' ? 'Shove (Prone)' : 'Shove (Push 5 ft)';
  if (!canGrappleOrShoveSize(attacker.size, target.size)) {
    return {
      kind,
      ruleset,
      allowed: false,
      reason: `${target.name} (${target.size}) is more than one size larger than ${attacker.name} (${attacker.size}).`,
      succeeded: false,
      summary: `${attacker.name} cannot ${label} ${target.name}: target is too large.`,
    };
  }

  const outcomeFields =
    kind === 'grapple'
      ? { conditionToApply: 'Grappled' as const }
      : kind === 'shove_prone'
        ? { conditionToApply: 'Prone' as const }
        : { pushFeet: 5 };

  if (ruleset === '2024') {
    const dc = 8 + attacker.strMod + attacker.profBonus;
    const useDex = target.dexSaveBonus > target.strSaveBonus;
    const bonus = useDex ? target.dexSaveBonus : target.strSaveBonus;
    const ability = useDex ? 'DEX' : 'STR';
    const d20 = rollD20();
    const total = d20 + bonus;
    const succeeded = total < dc;
    return {
      kind,
      ruleset,
      allowed: true,
      succeeded,
      ...(succeeded ? outcomeFields : {}),
      summary: `${attacker.name} ${label} → ${target.name}: ${ability} save ${total} (${d20}${bonus >= 0 ? `+${bonus}` : bonus}) vs DC ${dc} — ${succeeded ? 'SUCCESS' : 'RESISTED'}.`,
    };
  }

  // 2014 contested check: attacker Athletics vs defender max(Athletics, Acrobatics)
  const atkDie = rollD20();
  const atkTotal = atkDie + attacker.athleticsBonus;
  const useAcro = target.acrobaticsBonus > target.athleticsBonus;
  const defSkill = useAcro ? 'Acrobatics' : 'Athletics';
  const defBonus = useAcro ? target.acrobaticsBonus : target.athleticsBonus;
  const defDie = rollD20();
  const defTotal = defDie + defBonus;
  const succeeded = atkTotal > defTotal;

  return {
    kind,
    ruleset,
    allowed: true,
    succeeded,
    ...(succeeded ? outcomeFields : {}),
    summary: `${attacker.name} ${label} → ${target.name}: Athletics ${atkTotal} vs ${defSkill} ${defTotal} — ${succeeded ? 'SUCCESS' : 'RESISTED'}.`,
  };
}
