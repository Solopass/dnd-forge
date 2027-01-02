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

const KNOWN_REACTION_RULES: ReadonlyArray<{ pattern: RegExp; trigger: ReactionTrigger; hint: string; nameOnly?: boolean }> = [
  { pattern: /^shield(?:\s*\(|$)/i, trigger: 'hit_by_attack', hint: '+5 AC until start of your next turn (blocks Magic Missile).', nameOnly: true },
  { pattern: /\babsorb elements\b/i, trigger: 'takes_elemental_damage', hint: 'Resistance to the triggering damage type + bonus melee damage.' },
  { pattern: /\bcounterspell\b/i, trigger: 'creature_casts_spell', hint: 'Interrupt a spell being cast within 60 ft.' },
  { pattern: /\bfeather fall\b/i, trigger: 'falling', hint: 'Slow up to 5 falling creatures within 60 ft.' },
  { pattern: /\bhellish rebuke\b/i, trigger: 'takes_damage', hint: 'Retaliate with fire damage against the attacker.' },
  { pattern: /\bopportunity attack\b/i, trigger: 'creature_leaves_reach', hint: 'Make one melee attack as a creature leaves your reach.' },
  { pattern: /\bsilvery barbs\b/i, trigger: 'failed_check_or_save', hint: 'Force a reroll and grant advantage to an ally.' },
  { pattern: /\bdeflect (?:missiles|attacks)\b/i, trigger: 'hit_by_attack', hint: 'Reduce incoming attack damage as a reaction.' },
  { pattern: /\buncanny dodge\b/i, trigger: 'takes_damage', hint: 'Halve damage from one attack you can see.' },
  { pattern: /\bindomitable\b/i, trigger: 'failed_check_or_save', hint: 'Reroll a failed saving throw (must use the new roll).' },
  { pattern: /\bflash of genius\b/i, trigger: 'failed_check_or_save', hint: 'Add your INT modifier to an ally\'s ability check or saving throw.' },
];

export function classifyReactionTrigger(name: string, description = ''): { trigger: ReactionTrigger; hint: string } {
  const trimmedName = name.trim();
  const combined = `${trimmedName} ${description}`;
  for (const rule of KNOWN_REACTION_RULES) {
    const target = rule.nameOnly ? trimmedName : combined;
    if (rule.pattern.test(target)) {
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

export type CombatReactionEvent =
  | 'attack_hit'
  | 'damage_taken'
  | 'elemental_damage'
  | 'spell_cast'
  | 'leaves_reach'
  | 'falling'
  | 'failed_check_or_save';

const EVENT_TO_TRIGGERS: Record<CombatReactionEvent, readonly ReactionTrigger[]> = {
  attack_hit: ['hit_by_attack'],
  damage_taken: ['takes_damage'],
  elemental_damage: ['takes_elemental_damage', 'takes_damage'],
  spell_cast: ['creature_casts_spell'],
  leaves_reach: ['creature_leaves_reach'],
  falling: ['falling'],
  failed_check_or_save: ['failed_check_or_save'],
};

const REACTION_BLOCKING_CONDITIONS = /^(incapacitated|paralyzed|petrified|stunned|unconscious)$/i;

/** True when a combatant is alive, not incapacitated, and still has its reaction available. */
export function canCombatantTakeReaction(combatant: {
  hp: { current: number };
  conditions: readonly string[];
  turnEconomyUsed?: { reaction?: boolean };
}): boolean {
  if (combatant.turnEconomyUsed?.reaction) return false;
  if (combatant.hp.current <= 0) return false;
  if (combatant.conditions.some((c) => REACTION_BLOCKING_CONDITIONS.test(c))) return false;
  return true;
}

/** Evaluates which reactions on a sheet can respond to a live combat event (omits generic custom reactions). */
export function matchCombatEventReactions(
  sheet: Pick<ResolvedCharacterSheet, 'actionsByEconomy'>,
  event: CombatReactionEvent
): ReactionPrompt[] {
  const allowed = new Set(EVENT_TO_TRIGGERS[event]);
  return findReactionPrompts(sheet).filter((p) => allowed.has(p.trigger));
}

export interface HitReactionContext {
  attackTotal?: number;
  targetAc: number;
  isCrit?: boolean;
}

/**
 * Filters `attack_hit` reaction prompts to avoid noisy alerts when a reaction cannot prevent the hit.
 * Specifically omits `Shield` on a critical hit or when `attackTotal >= targetAc + 5`, and enriches
 * `Shield`'s hint with the exact AC math when +5 AC turns the hit into a miss.
 */
export function filterEffectiveHitReactions(
  prompts: readonly ReactionPrompt[],
  ctx: HitReactionContext
): ReactionPrompt[] {
  const out: ReactionPrompt[] = [];
  for (const p of prompts) {
    const trimmedName = p.activity.name.trim();
    const isShield =
      /^shield$/i.test(trimmedName) ||
      (p.activity.spellLevel !== undefined && /\bshield\b/i.test(trimmedName) && !/\bfaith\b/i.test(trimmedName));
    if (isShield) {
      if (ctx.isCrit) continue;
      if (ctx.attackTotal !== undefined) {
        const boostedAc = ctx.targetAc + 5;
        if (ctx.attackTotal >= boostedAc) continue;
        out.push({
          ...p,
          hint: `+5 AC → AC ${boostedAc} blocks ${ctx.attackTotal} (until start of your next turn).`,
        });
        continue;
      }
    }
    out.push(p);
  }
  return out;
}
