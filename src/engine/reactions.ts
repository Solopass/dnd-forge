import type { ResolvedActivity, ResolvedCharacterSheet } from '../types/character';

export type ReactionTrigger =
  | 'hit_by_attack'
  | 'takes_damage'
  | 'takes_elemental_damage'
  | 'creature_casts_spell'
  | 'creature_leaves_reach'
  | 'falling'
  | 'failed_check_or_save'
  | 'custom';

export interface ReactionPrompt {
  activity: ResolvedActivity;
  trigger: ReactionTrigger;
  hint: string;
}

const KNOWN_REACTION_RULES: ReadonlyArray<{ pattern: RegExp; trigger: ReactionTrigger; hint: string }> = [
  { pattern: /\bshield\b/i, trigger: 'hit_by_attack', hint: '+5 AC until start of your next turn (blocks Magic Missile).' },
  { pattern: /\babsorb elements\b/i, trigger: 'takes_elemental_damage', hint: 'Resistance to the triggering damage type + bonus melee damage.' },
  { pattern: /\bcounterspell\b/i, trigger: 'creature_casts_spell', hint: 'Interrupt a spell being cast within 60 ft.' },
  { pattern: /\bfeather fall\b/i, trigger: 'falling', hint: 'Slow up to 5 falling creatures within 60 ft.' },
  { pattern: /\bhellish rebuke\b/i, trigger: 'takes_damage', hint: 'Retaliate with fire damage against the attacker.' },
  { pattern: /\bopportunity attack\b/i, trigger: 'creature_leaves_reach', hint: 'Make one melee attack as a creature leaves your reach.' },
  { pattern: /\bsilvery barbs\b/i, trigger: 'failed_check_or_save', hint: 'Force a reroll and grant advantage to an ally.' },
  { pattern: /\bdeflect (?:missiles|attacks)\b/i, trigger: 'hit_by_attack', hint: 'Reduce incoming attack damage as a reaction.' },
  { pattern: /\buncanny dodge\b/i, trigger: 'takes_damage', hint: 'Halve damage from one attack you can see.' },
];

export function classifyReactionTrigger(name: string, description = ''): { trigger: ReactionTrigger; hint: string } {
  const combined = `${name} ${description}`;
  for (const rule of KNOWN_REACTION_RULES) {
    if (rule.pattern.test(combined)) {
      return { trigger: rule.trigger, hint: rule.hint };
    }
  }
  return { trigger: 'custom', hint: 'Reaction available when its trigger occurs.' };
}

/** Returns reaction activities on the character sheet that match a given off-turn trigger (or all reactions if omitted). */
export function findReactionPrompts(
  sheet: Pick<ResolvedCharacterSheet, 'actionsByEconomy'>,
  trigger?: ReactionTrigger
): ReactionPrompt[] {
  const prompts: ReactionPrompt[] = [];
  for (const activity of sheet.actionsByEconomy.reaction ?? []) {
    const classified = classifyReactionTrigger(activity.name, activity.description ?? '');
    if (trigger && classified.trigger !== trigger && classified.trigger !== 'custom') continue;
    prompts.push({ activity, trigger: classified.trigger, hint: classified.hint });
  }
  return prompts;
}
