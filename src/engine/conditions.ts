import { AbilityKey, RollMode } from '../types/core';
import { resolveRollMode } from './dice';
import { getEditionRule } from './edition-rules';

export const CONDITION_RULES: Record<string, string> = {
  Blinded: "Can't see; auto-fails sight checks. Attacks against you have Advantage; your attacks have Disadvantage.",
  Charmed: "Can't attack the charmer or target them with harmful effects. Charmer has Advantage on social checks.",
  Deafened: "Can't hear and auto-fails any ability check requiring hearing.",
  Exhaustion: 'Cumulative penalty levels (-2 per level in 2024; escalating penalties/halved speed in 2014).',
  Frightened: 'Disadvantage on ability checks and attacks while source of fear is in sight; cannot willingly move closer.',
  Grappled: 'Speed becomes 0 and cannot benefit from any bonus to speed.',
  Incapacitated: "Cannot take actions, bonus actions, or reactions (breaks Concentration).",
  Invisible: 'Impossible to see without special sense; your attacks have Advantage and attacks against you have Disadvantage.',
  Paralyzed: "Incapacitated, can't move or speak; auto-fails STR/DEX saves; melee hits within 5 ft are critical hits.",
  Petrified: 'Turned to stone, incapacitated, resistant to all damage, immune to poison and disease.',
  Poisoned: 'Disadvantage on attack rolls and ability checks.',
  Prone: 'Only crawl unless standing up (half speed); Disadvantage on attacks; melee attacks within 5 ft have Advantage.',
  Restrained: 'Speed 0; Disadvantage on DEX saves and attacks; attacks against you have Advantage.',
  Stunned: "Incapacitated, can't move, speak falteringly; auto-fails STR/DEX saves; attacks against you have Advantage.",
  Unconscious: "Incapacitated, drops held items, falls Prone; auto-fails STR/DEX saves; melee hits within 5 ft are crits.",
};

/** One thing that gave a roll advantage or disadvantage ("Poisoned", "Flanking", or the hand switch). */
export interface ModeSource {
  kind: 'advantage' | 'disadvantage';
  cause: string;
}

/** The cause named for a roll mode the player set by hand with the sheet's switch. */
export const HAND_CAUSE = 'chosen by hand';

/**
 * The conditions that bear on a character's d20 rolls: their own plus, under the 2014 rule, the exhaustion level
 * ("Exhaustion 3"), which gives disadvantage. The 2024 rule is a number and is already in the sheet's modifiers.
 */
export function rollConditionsOf(conditions: readonly string[], exhaustion: number, rule: string): string[] {
  return getEditionRule('exhaustionMode', rule) === 'disadvantage_levels' && exhaustion > 0
    ? [...conditions, `Exhaustion ${exhaustion}`]
    : [...conditions];
}

/** "Exhaustion 2" for a card when the level is a penalty inside the modifier (2024); the 2014 level names itself as a cause. */
export function exhaustionPenaltyNote(sheet: { exhaustion: number; rollConditions: readonly string[] }): string[] {
  const note = `Exhaustion ${sheet.exhaustion}`;
  return sheet.exhaustion > 0 && !sheet.rollConditions.includes(note) ? [note] : [];
}

export function resolveConditionRollMode(
  conditions: string[],
  kind: 'attack' | 'check' | 'save',
  saveAbility?: AbilityKey,
  baseMode: RollMode = 'normal'
): { mode: RollMode; reasons: string[]; autoFail: boolean; sources: ModeSource[] } {
  let adv = baseMode === 'advantage' ? 1 : 0;
  let dis = baseMode === 'disadvantage' ? 1 : 0;
  let autoFail = false;
  const reasons: string[] = [];
  // Why each count went up: read only by the roll card (roll-reasons.ts), never by the math.
  const sources: ModeSource[] = [];
  if (baseMode !== 'normal') sources.push({ kind: baseMode, cause: HAND_CAUSE });

  for (const raw of conditions) {
    const c = raw.toLowerCase();
    // 2014: disadvantage on ability checks from level 1, on attacks and saves from level 3
    const exhaustion = Number(/^exhaustion (\d+)$/.exec(c)?.[1] ?? 0);
    if (exhaustion >= (kind === 'check' ? 1 : 3)) {
      dis += 1;
      reasons.push(`DIS: ${raw}`);
      sources.push({ kind: 'disadvantage', cause: raw });
    }
    if (kind === 'attack') {
      if (c === 'invisible') {
        adv += 1;
        reasons.push('ADV: Invisible');
        sources.push({ kind: 'advantage', cause: raw });
      }
      if (c === 'blinded' || c === 'frightened' || c === 'poisoned' || c === 'prone' || c === 'restrained') {
        dis += 1;
        reasons.push(`DIS: ${raw}`);
        sources.push({ kind: 'disadvantage', cause: raw });
      }
    } else if (kind === 'check') {
      if (c === 'frightened' || c === 'poisoned') {
        dis += 1;
        reasons.push(`DIS: ${raw}`);
        sources.push({ kind: 'disadvantage', cause: raw });
      }
    } else if (kind === 'save') {
      if (saveAbility === 'dex' && c === 'restrained') {
        dis += 1;
        reasons.push(`DIS: ${raw}`);
        sources.push({ kind: 'disadvantage', cause: raw });
      }
      if (
        (saveAbility === 'str' || saveAbility === 'dex') &&
        (c === 'paralyzed' || c === 'petrified' || c === 'stunned' || c === 'unconscious')
      ) {
        autoFail = true;
        reasons.push(`AUTO-FAIL: ${raw}`);
      }
    }
  }

  return {
    mode: resolveRollMode(adv, dis),
    reasons,
    autoFail,
    sources,
  };
}

/**
 * Initiative is a Dexterity check, so whatever bears on checks counts (Poisoned, Frightened, 2014 exhaustion). Under the
 * 2024 surprise rule being Surprised or Incapacitated gives disadvantage as well, and being Invisible advantage.
 */
export function initiativeRollMode(
  conditions: readonly string[],
  surpriseRule: '2014' | '2024',
  baseMode: RollMode = 'normal'
): { mode: RollMode; sources: ModeSource[] } {
  const sources = [...resolveConditionRollMode([...conditions], 'check', 'dex', baseMode).sources];
  if (getEditionRule('surpriseMode', surpriseRule) === 'initiative_disadvantage') {
    for (const cause of conditions) {
      const c = cause.toLowerCase();
      // the last four include being Incapacitated
      if (['surprised', 'incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'].includes(c)) sources.push({ kind: 'disadvantage', cause });
      if (c === 'invisible') sources.push({ kind: 'advantage', cause });
    }
  }
  const count = (kind: ModeSource['kind']) => sources.filter((x) => x.kind === kind).length;
  return { mode: resolveRollMode(count('advantage'), count('disadvantage')), sources };
}

/**
 * What the target's own conditions do to an attack against it. Prone helps an attacker within 5 feet and hinders one
 * further away; an unconscious creature lies prone too.
 */
export function attackedConditionSources(conditions: readonly string[], within5: boolean): ModeSource[] {
  const has = new Set(conditions.map((c) => c.toLowerCase()));
  const sources: ModeSource[] = [];
  for (const c of ['Blinded', 'Paralyzed', 'Petrified', 'Restrained', 'Stunned', 'Unconscious']) {
    if (has.has(c.toLowerCase())) sources.push({ kind: 'advantage', cause: `target ${c}` });
  }
  if (has.has('invisible')) sources.push({ kind: 'disadvantage', cause: 'target Invisible' });
  if (has.has('prone') || (has.has('unconscious') && !within5)) sources.push({ kind: within5 ? 'advantage' : 'disadvantage', cause: 'target Prone' });
  return sources;
}

/** The condition that turns any hit from within 5 feet into a critical hit, if the target has one. */
export function critCondition(conditions: readonly string[], within5: boolean): string | undefined {
  return within5 ? conditions.find((c) => ['paralyzed', 'unconscious'].includes(c.toLowerCase())) : undefined;
}
