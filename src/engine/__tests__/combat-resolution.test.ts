import { describe, expect, it } from 'vitest';
import { computePerTargetAttackModifiers, filterAttackTargets } from '../combat-resolution';
import { filterEffectiveHitReactions, type ReactionPrompt } from '../reactions';
import type { CombatEncounterState, CombatantNode } from '../../types/combat';
import type { Activity } from '../../types/compendium';

function makeNode(overrides: Partial<CombatantNode> = {}): CombatantNode {
  return {
    id: overrides.id ?? 'c1',
    name: overrides.name ?? 'Fighter',
    kind: overrides.kind ?? 'pc',
    ac: overrides.ac ?? 16,
    hp: overrides.hp ?? { current: 30, max: 30, temp: 0 },
    initiative: overrides.initiative ?? 12,
    dexModifier: overrides.dexModifier ?? 2,
    conditions: overrides.conditions ?? [],
    turnEconomyUsed: overrides.turnEconomyUsed ?? {
      action: false,
      bonus_action: false,
      reaction: false,
      free: false,
      special: false,
    },
    x: overrides.x ?? 0,
    y: overrides.y ?? 0,
    ...overrides,
  };
}

function makeEncounter(
  combatants: CombatantNode[],
  terrainCells: NonNullable<CombatEncounterState['map']>['terrainCells'] = []
): CombatEncounterState {
  return {
    id: 'enc-1',
    name: 'Test Encounter',
    round: 1,
    activeTurnIndex: 0,
    combatants,
    activeEffects: [],
    log: [],
    map: {
      cols: 20,
      rows: 12,
      gridFeet: 5,
      templates: [],
      terrainCells,
    },
  };
}

const longsword: Activity = {
  id: 'act-sword',
  name: 'Longsword',
  type: 'attack',
  actionEconomy: 'action',
  attackBonusFormula: '+5',
  damageFormula: '1d8+3',
  damageType: 'slashing',
  attackRange: '5 ft.',
};

const shortbow: Activity = {
  id: 'act-bow',
  name: 'Shortbow',
  type: 'attack',
  actionEconomy: 'action',
  attackBonusFormula: '+5',
  damageFormula: '1d6+3',
  damageType: 'piercing',
  attackRange: '80/320 ft.',
};

describe('combat-resolution', () => {
  it('skips targets beyond max range and flags long-range disadvantage', () => {
    const attacker = makeNode({ id: 'a1', name: 'Archer', x: 0, y: 0 });
    const closeTarget = makeNode({ id: 't1', name: 'Goblin Close', kind: 'monster', x: 10, y: 0 }); // 50 ft
    const longTarget = makeNode({ id: 't2', name: 'Goblin Long', kind: 'monster', x: 20, y: 0 }); // 100 ft (>80, <=320)
    const farTarget = makeNode({ id: 't3', name: 'Goblin Far', kind: 'monster', x: 80, y: 0 }); // 400 ft (>320)
    const enc = makeEncounter([attacker, closeTarget, longTarget, farTarget]);

    const res = filterAttackTargets({
      attacker,
      attackerName: attacker.name,
      targets: [closeTarget, longTarget, farTarget],
      activity: shortbow,
      encounter: enc,
    });

    expect(res.inRangeTargets.map((t) => t.id)).toEqual(['t1', 't2']);
    expect(res.skippedLogs).toHaveLength(1);
    expect(res.skippedLogs[0]).toContain('Goblin Far');
    expect(res.skippedLogs[0]).toContain('Out of range');
    expect(res.disadvantageReasonByTarget.get('t1')).toBeUndefined();
    expect(res.disadvantageReasonByTarget.get('t2')).toBe('Long Range');
  });

  it('enforces underwater auto-miss for ranged attacks beyond normal range and disadvantage for non-piercing melee', () => {
    const attacker = makeNode({ id: 'a1', name: 'Swimmer', x: 1, y: 1 });
    const closeTarget = makeNode({ id: 't1', name: 'Sahuagin', kind: 'monster', x: 2, y: 1 });
    const farTarget = makeNode({ id: 't2', name: 'Distant Sahuagin', kind: 'monster', x: 20, y: 1 });
    const waterCells = [
      { x: 1, y: 1, kind: 'water' as const },
      { x: 2, y: 1, kind: 'water' as const },
    ];
    const enc = makeEncounter([attacker, closeTarget, farTarget], waterCells);

    const meleeRes = filterAttackTargets({
      attacker,
      attackerName: attacker.name,
      targets: [closeTarget],
      activity: longsword,
      encounter: enc,
    });
    expect(meleeRes.inRangeTargets).toHaveLength(1);
    expect(meleeRes.underwaterDisReasonsByTarget.get('t1')?.length).toBeGreaterThan(0);

    const rangedRes = filterAttackTargets({
      attacker,
      attackerName: attacker.name,
      targets: [farTarget],
      activity: shortbow,
      encounter: enc,
    });
    expect(rangedRes.inRangeTargets).toHaveLength(0);
    expect(rangedRes.skippedLogs[0]).toContain('Automatic miss');
  });

  it('resolves Vex advantage, Sap disadvantage, Dodge, Help, and cancels advantage + disadvantage to normal', () => {
    const attacker = makeNode({ id: 'a1', name: 'Fighter', x: 1, y: 1, sapped: false });
    const target = makeNode({
      id: 't1',
      name: 'Orc',
      kind: 'monster',
      x: 2,
      y: 1,
      vexedBy: { attackerId: 'a1', expiresRound: 2 },
    });

    const vexOnly = computePerTargetAttackModifiers({
      attacker,
      target,
      targetConditions: [],
      activity: longsword,
      combatants: [attacker, target],
      gridFeet: 5,
      maxRangeFeet: 5,
      flankingRule: 'off',
      effectiveRollMode: 'normal',
    });
    expect(vexOnly.perTargetMode).toBe('advantage');
    expect(vexOnly.causes.advantage).toContain('Vex');

    const sappedAttacker = { ...attacker, sapped: true };
    const cancelled = computePerTargetAttackModifiers({
      attacker: sappedAttacker,
      target,
      targetConditions: [],
      activity: longsword,
      combatants: [sappedAttacker, target],
      gridFeet: 5,
      maxRangeFeet: 5,
      flankingRule: 'off',
      effectiveRollMode: 'normal',
    });
    expect(cancelled.perTargetMode).toBe('normal');
    expect(cancelled.causes.advantage).toContain('Vex');
    expect(cancelled.causes.disadvantage).toContain('Sap');
  });

  it('applies +2 flanking bonus expression when flankingRule is plus2', () => {
    const ally = makeNode({ id: 'a2', name: 'Rogue', kind: 'pc', x: 3, y: 1 });
    const attacker = makeNode({ id: 'a1', name: 'Fighter', kind: 'pc', x: 1, y: 1 });
    const target = makeNode({ id: 't1', name: 'Ogre', kind: 'monster', x: 2, y: 1 });

    const res = computePerTargetAttackModifiers({
      attacker,
      target,
      targetConditions: [],
      activity: longsword,
      combatants: [attacker, ally, target],
      gridFeet: 5,
      maxRangeFeet: 5,
      flankingRule: 'plus2',
      effectiveRollMode: 'normal',
      extraAttackBonusExpr: '1d4',
    });
    expect(res.flankBonusExpr).toBe('1d4+2');
  });
});

describe('filterEffectiveHitReactions (smart Shield filtering)', () => {
  const shieldPrompt: ReactionPrompt = {
    activity: {
      id: 'sp-shield',
      name: 'Shield',
      type: 'utility',
      actionEconomy: 'reaction',
      spellLevel: 1,
      parentItemId: 'item-shield',
      parentItemName: 'Shield',
      concentration: false,
      computedAttackBonus: 0,
      computedSaveDc: 0,
      computedDamage: '',
    },
    trigger: 'hit_by_attack',
    hint: '+5 AC until your next turn.',
  };
  const uncannyPrompt: ReactionPrompt = {
    activity: {
      id: 'ft-uncanny',
      name: 'Uncanny Dodge',
      type: 'utility',
      actionEconomy: 'reaction',
      parentItemId: 'item-uncanny',
      parentItemName: 'Uncanny Dodge',
      concentration: false,
      computedAttackBonus: 0,
      computedSaveDc: 0,
      computedDamage: '',
    },
    trigger: 'hit_by_attack',
    hint: 'Halve the attack damage.',
  };

  it('keeps Shield and enriches hint when +5 AC blocks the attack', () => {
    const out = filterEffectiveHitReactions([shieldPrompt, uncannyPrompt], {
      attackTotal: 19,
      targetAc: 15,
      isCrit: false,
    });
    expect(out.map((p) => p.activity.name)).toEqual(['Shield', 'Uncanny Dodge']);
    expect(out[0]!.hint).toContain('AC 20 blocks 19');
  });

  it('suppresses Shield on a critical hit or when attack total still hits AC + 5, while preserving other reactions', () => {
    const critOut = filterEffectiveHitReactions([shieldPrompt, uncannyPrompt], {
      attackTotal: 17,
      targetAc: 15,
      isCrit: true,
    });
    expect(critOut.map((p) => p.activity.name)).toEqual(['Uncanny Dodge']);

    const tooHighOut = filterEffectiveHitReactions([shieldPrompt, uncannyPrompt], {
      attackTotal: 20,
      targetAc: 15,
      isCrit: false,
    });
    expect(tooHighOut.map((p) => p.activity.name)).toEqual(['Uncanny Dodge']);

    const shieldBashPrompt: ReactionPrompt = {
      activity: {
        id: 'ft-shield-bash',
        name: 'Shield Bash',
        type: 'utility',
        actionEconomy: 'reaction',
        parentItemId: 'item-shield-bash',
        parentItemName: 'Shield Bash',
        concentration: false,
        computedAttackBonus: 0,
        computedSaveDc: 0,
        computedDamage: '',
      },
      trigger: 'hit_by_attack',
      hint: 'Shove the attacker back.',
    };
    const bashOut = filterEffectiveHitReactions([shieldBashPrompt], {
      attackTotal: 25,
      targetAc: 15,
      isCrit: true,
    });
    expect(bashOut.map((p) => p.activity.name)).toEqual(['Shield Bash']);
    expect(bashOut[0]!.hint).toBe('Shove the attacker back.');
  });
});
