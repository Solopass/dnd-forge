import { describe, expect, it } from 'vitest';
import { drainAmountForRule, parseMaxHpReduction } from '../hp-change';
import { isHealingBlocked, parseOngoingDrainClause } from '../curses-and-diseases';
import { buildManeuverActor, resolveGrappleOrShove, type ManeuverActor } from '../combat-maneuvers';
import { detectOpportunityAttacks } from '../opportunity-attack';
import { resolveTargetSaves } from '../target-combat';
import type { Activity } from '../../types/compendium';
import type { CombatantNode } from '../../types/combat';

const baseActor = (overrides: Partial<ManeuverActor>): ManeuverActor => ({
  name: 'Actor',
  size: 'medium',
  strMod: 3,
  profBonus: 2,
  athleticsBonus: 5,
  acrobaticsBonus: 1,
  strSaveBonus: 5,
  dexSaveBonus: 1,
  ...overrides,
});

const node = (overrides: Partial<CombatantNode>): CombatantNode => ({
  id: 'c1',
  name: 'Combatant',
  kind: 'monster',
  initiative: 10,
  dexModifier: 0,
  ac: 12,
  hp: { current: 20, max: 20, temp: 0 },
  conditions: [],
  turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
  ...overrides,
});

describe('mixed Life Drain damage split', () => {
  it('drains only the matching damage type when damageParts are provided', () => {
    const rule = parseMaxHpReduction(
      'Hit: 7 (1d6 + 4) piercing damage plus 10 (3d6) necrotic damage. The target’s hit point maximum is reduced by an amount equal to the necrotic damage taken.'
    )!;
    expect(rule.damageType).toBe('necrotic');
    expect(
      drainAmountForRule(rule, 17, [
        { amount: 7, type: 'piercing' },
        { amount: 10, type: 'necrotic' },
      ])
    ).toBe(10);
    // Falls back to total when split is unavailable
    expect(drainAmountForRule(rule, 17)).toBe(17);
  });
});

describe('curses and diseases', () => {
  it('detects healing-blocking conditions and effect names', () => {
    expect(isHealingBlocked(['Mummy Rot'])).toBe(true);
    expect(isHealingBlocked([], ['Chill Touch'])).toBe(true);
    expect(isHealingBlocked(['Poisoned'], ['Bless'])).toBe(false);
  });

  it('parses Mummy Rot and Long Rest disease drain clauses', () => {
    expect(
      parseOngoingDrainClause(
        'The cursed target can’t regain hit points, and its hit point maximum decreases by 10 (3d6) for every 24 hours that elapse.'
      )
    ).toEqual({
      maxHpDrainDice: '3d6',
      automaticEvery24h: true,
      blocksMaxHpRecovery: true,
    });

    expect(
      parseOngoingDrainClause(
        'Constitution Saving Throw: DC 15. Failure: The target’s hit point maximum decreases by 5 (1d10).'
      )
    ).toEqual({
      save: { ability: 'con', dc: 15 },
      maxHpDrainDice: '1d10',
    });
  });
});

describe('grapple and shove', () => {
  it('blocks targets more than one size larger', () => {
    const res = resolveGrappleOrShove(
      'grapple',
      '2024',
      baseActor({ name: 'Hero', size: 'medium' }),
      baseActor({ name: 'Dragon', size: 'huge' }),
      () => 10
    );
    expect(res.allowed).toBe(false);
    expect(res.succeeded).toBe(false);
  });

  it('uses save DC 8 + STR + prof under 2024 rules', () => {
    const res = resolveGrappleOrShove(
      'grapple',
      '2024',
      baseActor({ name: 'Fighter', strMod: 4, profBonus: 3 }), // DC 15
      baseActor({ name: 'Goblin', strSaveBonus: -1, dexSaveBonus: 2 }),
      () => 10 // total 12 < 15 -> success
    );
    expect(res.allowed).toBe(true);
    expect(res.succeeded).toBe(true);
    expect(res.conditionToApply).toBe('Grappled');
  });

  it('uses contested Athletics vs Athletics/Acrobatics under 2014 rules', () => {
    const rolls = [14, 10];
    let i = 0;
    const res = resolveGrappleOrShove(
      'shove_prone',
      '2014',
      baseActor({ name: 'Fighter', athleticsBonus: 6 }),
      baseActor({ name: 'Rogue', athleticsBonus: 0, acrobaticsBonus: 5 }),
      () => rolls[i++]!
    );
    expect(res.succeeded).toBe(true);
    expect(res.conditionToApply).toBe('Prone');
  });

  it('builds a maneuver actor from monster metadata', () => {
    const ogre = node({
      id: 'm1',
      name: 'Ogre',
      size: 'large',
      dexModifier: -1,
      monsterMeta: {
        cr: '2',
        ac: 11,
        hp: 59,
        dexModifier: -1,
        abilities: { str: 19, dex: 8, con: 16, int: 5, wis: 7, cha: 7 },
      },
    });
    expect(buildManeuverActor(ogre)).toEqual({
      name: 'Ogre',
      size: 'large',
      strMod: 4,
      profBonus: 0,
      athleticsBonus: 4,
      acrobaticsBonus: -1,
      strSaveBonus: 4,
      dexSaveBonus: -1,
    });
  });
});

describe('opportunity attack detection', () => {
  it('detects enemies whose melee reach is left while able to react', () => {
    const mover = node({ id: 'pc1', name: 'Hero', kind: 'pc', x: 2, y: 2 });
    const orc = node({ id: 'm1', name: 'Orc', kind: 'monster', x: 3, y: 2 });
    const spent = node({
      id: 'm2',
      name: 'Spent Orc',
      kind: 'monster',
      x: 2,
      y: 3,
      turnEconomyUsed: { action: false, bonus_action: false, reaction: true, free: false, special: false },
    });
    const paralyzed = node({ id: 'm3', name: 'Stunned Orc', kind: 'monster', x: 1, y: 2, conditions: ['Paralyzed'] });

    const triggers = detectOpportunityAttacks(mover, { x: 2, y: 2 }, { x: 0, y: 2 }, [mover, orc, spent, paralyzed]);
    expect(triggers).toEqual([{ attackerId: 'm1', attackerName: 'Orc', reachFeet: 5 }]);
  });

  it('accounts for Large token footprints when detecting opportunity attacks', () => {
    const mover = node({ id: 'pc1', name: 'Hero', kind: 'pc', size: 'medium', x: 5, y: 3 });
    const ogre = node({ id: 'm1', name: 'Ogre', kind: 'monster', size: 'large', x: 3, y: 2 });
    const triggers = detectOpportunityAttacks(mover, { x: 5, y: 3 }, { x: 6, y: 3 }, [mover, ogre]);
    expect(triggers).toEqual([{ attackerId: 'm1', attackerName: 'Ogre', reachFeet: 5 }]);
  });
});

describe('resolveTargetSaves damageParts', () => {
  it('returns per-type damageParts for mixed-damage saves', () => {
    const activity: Activity = {
      id: 'a1',
      name: 'Blight Blast',
      type: 'save',
      actionEconomy: 'action',
      saveAbility: 'con',
      saveDcFormula: '15',
      damageFormula: '2d6+3+1d8',
      damageType: 'piercing + necrotic',
    };
    const target = node({ id: 'pc1', name: 'Hero', kind: 'pc' });
    const outcomes = resolveTargetSaves(activity, [target], 15, (expr) => {
      if (expr.startsWith('1d20')) return { total: 5 };
      if (expr === '2d6+3') return { total: 10 };
      if (expr === '1d8') return { total: 4 };
      return { total: 14 };
    });
    expect(outcomes[0]?.damageParts).toEqual([
      { amount: 10, type: 'piercing' },
      { amount: 4, type: 'necrotic' },
    ]);
  });
});
