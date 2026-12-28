import { describe, expect, it } from 'vitest';
import { checkSpellComponent, parseSpellComponents } from '../spell-components';
import { classifyReactionTrigger, findReactionPrompts } from '../reactions';
import { bastionFacilityLimit, estimateScrollScribing, estimateTravelHours, getTravelPace } from '../downtime-rules';
import { distance3dFt, resolveMountRules } from '../tactics';
import { dividePartyXp, findConcentrationCleanupEffects, splitCurrency } from '../party-tools';
import type { ResolvedActivity } from '../../types/character';

describe('spell-components', () => {
  it('parses V/S/M, gp cost, and consumed flag', () => {
    expect(parseSpellComponents('V, S, M (a diamond worth 300 gp, which the spell consumes)')).toEqual({
      hasVerbal: true,
      hasSomatic: true,
      hasMaterial: true,
      materialText: 'a diamond worth 300 gp, which the spell consumes',
      gpValue: 300,
      consumed: true,
    });
    expect(parseSpellComponents('V, S')).toEqual({
      hasVerbal: true,
      hasSomatic: true,
      hasMaterial: false,
      consumed: false,
    });
  });

  it('checks inventory for costly/consumed material components', () => {
    const missing = checkSpellComponent('V, S, M (a diamond worth 300 gp, which the spell consumes)', []);
    expect(missing.ok).toBe(false);
    expect(missing.consumed).toBe(true);
    expect(missing.warning).toContain('300 gp');

    const present = checkSpellComponent('V, S, M (a diamond worth 300 gp, which the spell consumes)', [
      { id: 'itm-diamond', name: 'Diamond (300 gp)', category: 'gear', quantity: 1 },
    ]);
    expect(present.ok).toBe(true);
    expect(present.matchingItemId).toBe('itm-diamond');
    expect(present.warning).toContain('Consumes');
  });
});

describe('reactions', () => {
  it('classifies known reaction triggers and filters sheet activities', () => {
    expect(classifyReactionTrigger('Shield').trigger).toBe('hit_by_attack');
    expect(classifyReactionTrigger('Counterspell').trigger).toBe('creature_casts_spell');
    expect(classifyReactionTrigger('Custom Parry').trigger).toBe('custom');

    const makeAct = (id: string, name: string, actionEconomy: ResolvedActivity['actionEconomy']): ResolvedActivity => ({
      id,
      name,
      parentItemId: `itm-${id}`,
      parentItemName: name,
      concentration: false,
      type: 'utility',
      actionEconomy,
      computedAttackBonus: null,
      computedSaveDc: null,
      computedDamage: null,
      breakdowns: {},
    });

    const prompts = findReactionPrompts(
      {
        actionsByEconomy: {
          action: [makeAct('a2', 'Fire Bolt', 'action')],
          bonus_action: [],
          reaction: [makeAct('a1', 'Shield', 'reaction'), makeAct('a3', 'Counterspell', 'reaction')],
          free: [],
          special: [],
        },
      },
      'hit_by_attack'
    );
    expect(prompts.map((p) => p.activity.name)).toEqual(['Shield']);
  });
});

describe('downtime-rules', () => {
  it('returns travel paces, scroll scribing estimates, and 2024 Bastion limits', () => {
    expect(getTravelPace('fast', '2024').milesPerDay).toBe(30);
    expect(getTravelPace('slow', '2014').effect).toContain('Stealth');
    expect(estimateTravelHours(12, 'normal', '2024')).toBe(4);
    expect(estimateScrollScribing(1, '2024')).toEqual({ costGp: 25, days: 1 });
    expect(estimateScrollScribing(1, '2014')).toEqual({ costGp: 50, days: 2 });
    expect(bastionFacilityLimit(4)).toBe(0);
    expect(bastionFacilityLimit(5)).toBe(2);
    expect(bastionFacilityLimit(17)).toBe(6);
  });
});

describe('tactics', () => {
  it('computes 3D elevation distances and mount rules', () => {
    expect(distance3dFt({ x: 0, y: 0, elevationFt: 0 }, { x: 2, y: 0, elevationFt: 30 })).toBe(30);
    expect(distance3dFt({ x: 0, y: 0, elevationFt: 0 }, { x: 6, y: 0, elevationFt: 40 }, 5, 'euclidean')).toBe(50);
    expect(resolveMountRules(60, 'controlled')).toMatchObject({ sharesTurn: true, effectiveSpeedFt: 60 });
    expect(resolveMountRules(60, 'independent').sharesTurn).toBe(false);
  });
});

describe('party-tools', () => {
  it('splits coins with exact remainders, divides XP, and finds concentration cleanup effects', () => {
    const split = splitCurrency({ gp: 10, sp: 1 }, 4);
    expect(split.perMember).toEqual({ pp: 0, gp: 2, ep: 0, sp: 5, cp: 2 });
    expect(split.remainderCp).toBe(2);

    expect(dividePartyXp(450, 4)).toEqual({ perMemberXp: 112, remainderXp: 2 });

    const cleanup = findConcentrationCleanupEffects('Bless', [
      { id: '1', label: 'Blessed', sourceSpell: 'Bless' },
      { id: '2', label: 'Bless' },
      { id: '3', label: 'Hasted', sourceSpell: 'Haste' },
    ]);
    expect(cleanup.map((e) => e.id)).toEqual(['1', '2']);
  });
});
