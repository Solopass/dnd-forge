import { describe, expect, it } from 'vitest';
import {
  canCombatantTakeReaction,
  classifyReactionTrigger,
  filterEffectiveHitReactions,
  type ReactionPrompt,
} from '../reactions';
import type { ResolvedActivity } from '../../types/character';

function makeReaction(name: string, opts?: Partial<ResolvedActivity>): ReactionPrompt {
  const activity: ResolvedActivity = {
    id: opts?.id ?? name.toLowerCase().replace(/\s+/g, '-'),
    name,
    type: opts?.type ?? 'utility',
    parentItemId: opts?.parentItemId ?? 'parent-1',
    parentItemName: opts?.parentItemName ?? name,
    concentration: opts?.concentration ?? false,
    actionEconomy: 'reaction',
    description: opts?.description ?? '',
    spellLevel: opts?.spellLevel,
    computedAttackBonus: 0,
    computedDamage: '',
    computedSaveDc: 0,
    ...opts,
  };
  const { trigger, hint } = classifyReactionTrigger(activity.name, activity.description ?? '');
  return { activity, trigger, hint };
}

describe('reactions', () => {
  it('filters Shield on crits and unhittable totals, and enriches hint when +5 AC blocks the hit', () => {
    const shield = makeReaction('Shield', { spellLevel: 1 });
    const deflect = makeReaction('Deflect Attacks');
    const prompts = [shield, deflect];

    // Critical hit: Shield cannot stop a nat 20.
    const onCrit = filterEffectiveHitReactions(prompts, { attackTotal: 28, targetAc: 15, isCrit: true });
    expect(onCrit.map((p) => p.activity.name)).toEqual(['Deflect Attacks']);

    // Attack >= targetAc + 5: Shield still hits.
    const tooHigh = filterEffectiveHitReactions(prompts, { attackTotal: 20, targetAc: 15, isCrit: false });
    expect(tooHigh.map((p) => p.activity.name)).toEqual(['Deflect Attacks']);

    // Attack < targetAc + 5: Shield turns hit into miss and enriches hint with math.
    const blocked = filterEffectiveHitReactions(prompts, { attackTotal: 19, targetAc: 15, isCrit: false });
    expect(blocked.map((p) => p.activity.name)).toEqual(['Shield', 'Deflect Attacks']);
    expect(blocked[0]?.hint).toContain('AC 20 blocks 19');
  });

  it('does not misclassify Shield of Faith or description mentions as the Shield spell', () => {
    expect(classifyReactionTrigger('Shield').trigger).toBe('hit_by_attack');
    expect(classifyReactionTrigger('Shield (2024)').trigger).toBe('hit_by_attack');
    expect(classifyReactionTrigger('Shield of Faith').trigger).toBe('custom');
    expect(classifyReactionTrigger('Interception', 'Use your shield to reduce damage.').trigger).toBe('custom');
  });

  it('respects spent reaction, 0 HP, and incapacitating conditions', () => {
    expect(canCombatantTakeReaction({ hp: { current: 10 }, conditions: [] })).toBe(true);
    expect(canCombatantTakeReaction({ hp: { current: 10 }, conditions: [], turnEconomyUsed: { reaction: true } })).toBe(false);
    expect(canCombatantTakeReaction({ hp: { current: 0 }, conditions: [] })).toBe(false);
    expect(canCombatantTakeReaction({ hp: { current: 10 }, conditions: ['Stunned'] })).toBe(false);
  });
});
