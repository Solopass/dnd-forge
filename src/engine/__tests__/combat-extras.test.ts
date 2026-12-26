import { describe, expect, it } from 'vitest';
import { drainAmountForRule, parseMaxHpReduction } from '../hp-change';
import { isHealingBlocked, parseOngoingDrainClause } from '../curses-and-diseases';
import { buildManeuverActor, computeFallDamageDice, computeGrappleDragAlong, computeShovePushDestination, effectiveSpeedFeet, formatTokenTacticalBadges, isDodgeActive, isFlanking, releaseGrapplesHeldBy, releaseOutOfReachGrapples, resolveGrappleEscape, resolveGrappleOrShove, standUpBlockedReason, type ManeuverActor } from '../combat-maneuvers';
import { advanceTurn } from '../combat-machine';
import { measureGridDistanceFeet, computeMoveCostFeet } from '../vtt-aoe';
import { applySentinelStop, detectOpportunityAttacks, detectSentinelAllyReactions, hasSentinelFeat } from '../opportunity-attack';
import { parseLiveTableMessage, RELAY_TYPES } from '../live-protocol';
import { resolveTargetSaves } from '../target-combat';
import { applyRestRecovery } from '../rules-math';
import { SEED_CHARACTER } from '../../state/seed';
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

describe('Disengage, Sentinel, Escape Grapple, and Long Rest curses', () => {
  it('suppresses OA when disengaging unless the attacker has Sentinel', () => {
    const mover = node({ id: 'pc1', name: 'Rogue', kind: 'pc', x: 2, y: 2, disengaged: true });
    const orc = node({ id: 'm1', name: 'Orc', kind: 'monster', x: 3, y: 2 });
    const sentinelGuard = node({ id: 'm2', name: 'Sentinel Guard', kind: 'monster', x: 1, y: 2, hasSentinel: true });

    const triggers = detectOpportunityAttacks(mover, { x: 2, y: 2 }, { x: 2, y: 0 }, [mover, orc, sentinelGuard]);
    expect(triggers).toEqual([{ attackerId: 'm2', attackerName: 'Sentinel Guard', reachFeet: 5 }]);
  });

  it('resolves Escape Grapple under 2024 and 2014 rules', () => {
    const escapee = baseActor({ name: 'Rogue', athleticsBonus: 0, acrobaticsBonus: 6 });
    const grappler = baseActor({ name: 'Fighter', strMod: 4, profBonus: 3, athleticsBonus: 7 }); // 2024 DC 15

    expect(resolveGrappleEscape('2024', escapee, grappler, () => 9)).toMatchObject({ escaped: true }); // 15 >= 15
    expect(resolveGrappleEscape('2024', escapee, grappler, () => 8)).toMatchObject({ escaped: false }); // 14 < 15

    const rolls = [10, 9];
    let i = 0;
    expect(resolveGrappleEscape('2014', escapee, grappler, () => rolls[i++]!)).toMatchObject({ escaped: false }); // 16 vs 16 tie
  });

  it('blocks HP recovery and maxPenalty clearing on Long Rest while Mummy Rot is active', () => {
    const cursed = {
      ...SEED_CHARACTER,
      hp: { current: 8, max: 30, temp: 0, maxPenalty: 10 },
      conditions: ['Mummy Rot'],
    };
    const afterRest = applyRestRecovery(cursed, 'long_rest');
    expect(afterRest.hp).toEqual({ current: 8, max: 30, temp: 0, maxPenalty: 10 });
  });

  it('checks Dodge eligibility and grants advantage on DEX saves while Dodging', () => {
    const dodging = node({ id: 'pc1', name: 'Hero', kind: 'pc', dodging: true });
    const grappled = node({ id: 'pc2', name: 'Hero', kind: 'pc', dodging: true, conditions: ['Grappled'] });
    const stunned = node({ id: 'pc3', name: 'Hero', kind: 'pc', dodging: true, conditions: ['Stunned'] });

    expect(isDodgeActive(dodging)).toBe(true);
    expect(isDodgeActive(grappled)).toBe(false);
    expect(isDodgeActive(stunned)).toBe(false);

    const dexSave: Activity = {
      id: 'dex1',
      name: 'Fireball',
      type: 'save',
      actionEconomy: 'action',
      saveAbility: 'dex',
      saveDcFormula: '15',
      damageFormula: '8d6',
      damageType: 'fire',
    };
    const [dexOut, grappledDexOut] = resolveTargetSaves(dexSave, [dodging, grappled], 15, () => ({ total: 10 }));
    expect(dexOut?.saveMode).toBe('advantage');
    expect(dexOut?.saveNotes).toContain('Advantage: Dodging');
    expect(grappledDexOut?.saveMode).toBeUndefined();

    const conSave: Activity = { ...dexSave, id: 'con1', name: 'Shatter', saveAbility: 'con' };
    const [conOut] = resolveTargetSaves(conSave, [dodging], 15, () => ({ total: 10 }));
    expect(conOut?.saveMode).toBeUndefined();
  });

  it('blocks Dodge when speedFeet is 0, computes Shove Push destination, and checks Flanking', () => {
    const zeroSpeed = node({ id: 'pc1', name: 'Slow', kind: 'pc', dodging: true, speedFeet: 0 });
    expect(isDodgeActive(zeroSpeed)).toBe(false);

    const attacker = node({ id: 'pc1', name: 'Fighter', kind: 'pc', x: 2, y: 2 });
    const target = node({ id: 'm1', name: 'Goblin', kind: 'monster', x: 3, y: 2 });
    expect(computeShovePushDestination(attacker, target)).toEqual({ x: 4, y: 2 });
    expect(computeShovePushDestination({ x: undefined, y: undefined }, target)).toBeNull();

    const ally = node({ id: 'pc2', name: 'Rogue', kind: 'pc', x: 4, y: 2 });
    expect(isFlanking(attacker, target, [attacker, target, ally])).toBe(true);
    const stunnedAlly = node({ id: 'pc2', name: 'Rogue', kind: 'pc', x: 4, y: 2, conditions: ['Stunned'] });
    expect(isFlanking(attacker, target, [attacker, target, stunnedAlly])).toBe(false);
  });

  it('measures 3D distance with elevationFeet and releases grapples held by a downed grappler', () => {
    const ground = node({ id: 'pc1', name: 'Fighter', kind: 'pc', x: 2, y: 2, elevationFeet: 0 });
    const flyer = node({ id: 'm1', name: 'Imp', kind: 'monster', x: 3, y: 2, elevationFeet: 20 });
    expect(measureGridDistanceFeet(ground, flyer, 5)).toBe(20);

    const grappled = node({ id: 'pc2', name: 'Wizard', kind: 'pc', conditions: ['Grappled', 'Prone'], grappledById: 'm1' });
    const rel = releaseGrapplesHeldBy([ground, flyer, grappled], 'm1');
    expect(rel.releasedNames).toEqual(['Wizard']);
    const after = rel.combatants.find((c) => c.id === 'pc2');
    expect(after?.grappledById).toBeUndefined();
    expect(after?.conditions).toEqual(['Prone']);

    const flyerMoving = node({ id: 'pc3', name: 'Aarakocra', kind: 'pc', x: 2, y: 2, elevationFeet: 20 });
    const groundOrc = node({ id: 'm2', name: 'Orc', kind: 'monster', x: 3, y: 2, elevationFeet: 0 });
    expect(detectOpportunityAttacks(flyerMoving, { x: 2, y: 2 }, { x: 0, y: 2 }, [flyerMoving, groundOrc])).toEqual([]);
  });

  it('detects Sentinel feat, stops target speed on OA hit, and validates Live Table combat_action', () => {
    expect(hasSentinelFeat([{ name: 'Tough' }, { name: 'Sentinel' }])).toBe(true);
    expect(hasSentinelFeat([{ name: 'Tough' }])).toBe(false);

    const sentinel = node({ id: 'pc1', name: 'Guard', kind: 'pc', hasSentinel: true });
    const runner = node({ id: 'm1', name: 'Bandit', kind: 'monster', speedFeet: 30 });
    const stopped = applySentinelStop(sentinel, runner);
    expect(stopped.speedFeet).toBe(0);
    expect(stopped.speedBeforeStop).toBe(30);
    expect(applySentinelStop(runner, sentinel).speedFeet).toBeUndefined();

    expect(
      computeMoveCostFeet(
        { x: 0, y: 0 },
        { x: 3, y: 0 },
        [{ x: 1, y: 0, kind: 'difficult' }, { x: 2, y: 0, kind: 'difficult' }],
        5
      )
    ).toEqual({ costFeet: 25, difficultSquares: 2 });

    // Flying tokens ignore ground-level difficult terrain
    expect(
      computeMoveCostFeet(
        { x: 0, y: 0 },
        { x: 3, y: 0 },
        [{ x: 1, y: 0, kind: 'difficult' }, { x: 2, y: 0, kind: 'difficult' }],
        5,
        10
      )
    ).toEqual({ costFeet: 15, difficultSquares: 0 });

    const badged = node({
      id: 'pc5',
      name: 'Scout',
      kind: 'pc',
      disengaged: true,
      dodging: true,
      helped: true,
      hidden: true,
      readiedAction: { trigger: 'Foe moves', description: 'Shoot' },
      speedBeforeStop: 30,
      speedFeet: 0,
      elevationFeet: 15,
      grappledById: 'm1',
    });
    const grappler = node({ id: 'm1', name: 'Troll', kind: 'monster' });
    expect(formatTokenTacticalBadges(badged, [badged, grappler])).toEqual([
      'Disengaged',
      'Dodging',
      'Helped',
      'Hidden',
      'Readied',
      'Stopped (0 ft)',
      'Elev 15 ft',
      'Held by Troll',
    ]);

    expect(RELAY_TYPES.has('combat_action')).toBe(false);
    const valid = parseLiveTableMessage({
      type: 'combat_action',
      senderId: 'p1',
      senderName: 'Rogue',
      combatantId: 'pc1',
      action: 'ready',
      trigger: 'When foe moves',
      description: 'Longbow shot',
    });
    expect(valid).toMatchObject({ type: 'combat_action', combatantId: 'pc1', action: 'ready' });
    expect(
      parseLiveTableMessage({
        type: 'combat_action',
        senderId: 'p1',
        senderName: 'Rogue',
        combatantId: 'pc1',
        action: 'invalid_action',
      })
    ).toBeNull();
  });

  it('releases grapples when pushed or moved out of reach', () => {
    const grappler = node({ id: 'g1', name: 'Ogre', kind: 'monster', x: 0, y: 0 });
    const nearby = node({
      id: 'p1',
      name: 'Fighter',
      kind: 'pc',
      x: 1,
      y: 0,
      conditions: ['Grappled'],
      grappledById: 'g1',
    });
    const far = node({
      id: 'p2',
      name: 'Wizard',
      kind: 'pc',
      x: 2,
      y: 0,
      conditions: ['Grappled'],
      grappledById: 'g1',
    });

    const res = releaseOutOfReachGrapples([grappler, nearby, far], 5, 5);
    expect(res.releasedNames).toEqual(['Wizard']);
    const nextNear = res.combatants.find((c) => c.id === 'p1')!;
    const nextFar = res.combatants.find((c) => c.id === 'p2')!;
    expect(nextNear.grappledById).toBe('g1');
    expect(nextNear.conditions).toContain('Grappled');
    expect(nextFar.grappledById).toBeUndefined();
    expect(nextFar.conditions).not.toContain('Grappled');
  });

  it('detects Sentinel ally reaction when hostile within 5 ft attacks adjacent non-Sentinel ally', () => {
    const attacker = node({ id: 'm1', name: 'Goblin', kind: 'monster', x: 1, y: 1 });
    const rangedAttacker = node({ id: 'm2', name: 'Archer', kind: 'monster', x: 6, y: 0 });
    const allyTarget = node({ id: 'p2', name: 'Cleric', kind: 'pc', x: 1, y: 0 });
    const sentinel = node({ id: 'p1', name: 'Paladin', kind: 'pc', x: 0, y: 0, hasSentinel: true });
    const sentinelTarget = node({ id: 'p3', name: 'Fighter', kind: 'pc', x: 1, y: 0, hasSentinel: true });

    const triggers = detectSentinelAllyReactions(attacker, allyTarget, [attacker, allyTarget, sentinel], 5);
    expect(triggers).toEqual([{ attackerId: 'p1', attackerName: 'Paladin', reachFeet: 5 }]);

    // Does not trigger if attacker is outside 5 ft even when ally is adjacent to Sentinel
    expect(
      detectSentinelAllyReactions(rangedAttacker, allyTarget, [rangedAttacker, allyTarget, sentinel], 5)
    ).toEqual([]);

    // Does not trigger if attacked target also has Sentinel
    expect(
      detectSentinelAllyReactions(attacker, sentinelTarget, [attacker, sentinelTarget, sentinel], 5)
    ).toEqual([]);
  });

  it('validates stand_up and resolve_oa Live Table messages and standUpBlockedReason', () => {
    expect(
      parseLiveTableMessage({
        type: 'combat_action',
        senderId: 'p1',
        senderName: 'Fighter',
        combatantId: 'pc1',
        action: 'stand_up',
      })
    ).toMatchObject({ type: 'combat_action', action: 'stand_up' });

    expect(
      parseLiveTableMessage({
        type: 'combat_action',
        senderId: 'p1',
        senderName: 'Paladin',
        combatantId: 'pc1',
        action: 'resolve_oa',
        targetId: 'm1',
        didHit: true,
      })
    ).toMatchObject({ type: 'combat_action', action: 'resolve_oa', targetId: 'm1', didHit: true });

    expect(
      parseLiveTableMessage({
        type: 'combat_action',
        senderId: 'p1',
        senderName: 'Paladin',
        combatantId: 'pc1',
        action: 'resolve_oa',
        didHit: 'yes',
      })
    ).toBeNull();

    expect(
      parseLiveTableMessage({
        type: 'combat_action',
        senderId: 's1',
        senderName: 'Hero',
        timestamp: 1,
        combatantId: 'pc1',
        action: 'dash',
      })
    ).toMatchObject({ action: 'dash', combatantId: 'pc1' });

    expect(standUpBlockedReason(node({ name: 'Hero', conditions: ['Prone'] }), 30)).toBeNull();
    expect(standUpBlockedReason(node({ name: 'Hero', conditions: ['Prone', 'Grappled'] }), 30)).toContain('Grappled');
    expect(standUpBlockedReason(node({ name: 'Hero', conditions: ['Prone'] }), 0)).toContain('speed is 0');
    expect(standUpBlockedReason(node({ name: 'Hero', conditions: ['Prone'] }), 30, 15)).toBeNull();
    expect(standUpBlockedReason(node({ name: 'Hero', conditions: ['Prone'] }), 30, 10)).toContain('needs 15 ft');
  });

  it('drags grappled captives along with the grappler unless blocked', () => {
    const grappler = node({ id: 'g1', name: 'Ogre', kind: 'monster', x: 2, y: 1 });
    const captive = node({ id: 'p1', name: 'Bard', kind: 'pc', x: 1, y: 1, conditions: ['Grappled'], grappledById: 'g1' });
    const dragged = computeGrappleDragAlong([grappler, captive], 'g1', 1, 0, { cols: 10, rows: 10 });
    expect(dragged.draggedNames).toEqual(['Bard']);
    expect(dragged.combatants.find((c) => c.id === 'p1')).toMatchObject({ x: 2, y: 1 });

    // Blocked by wall: captive stays put
    const blocked = computeGrappleDragAlong(
      [grappler, captive],
      'g1',
      1,
      0,
      { cols: 10, rows: 10, terrainCells: [{ x: 2, y: 1, kind: 'wall' }] }
    );
    expect(blocked.draggedNames).toEqual([]);
    expect(blocked.combatants.find((c) => c.id === 'p1')).toMatchObject({ x: 1, y: 1 });

    // Two captives moving in tandem: trailing captive enters leading captive's vacated square
    const captive2 = node({ id: 'p2', name: 'Cleric', kind: 'pc', x: 0, y: 1, conditions: ['Grappled'], grappledById: 'g1' });
    const tandem = computeGrappleDragAlong([grappler, captive2, captive], 'g1', 1, 0, { cols: 10, rows: 10 });
    expect(tandem.draggedNames).toEqual(['Cleric', 'Bard']);
    expect(tandem.combatants.find((c) => c.id === 'p2')).toMatchObject({ x: 1, y: 1 });
    expect(tandem.combatants.find((c) => c.id === 'p1')).toMatchObject({ x: 2, y: 1 });
  });

  it('computes effectiveSpeedFeet across Slow, Ray of Frost, Plant Growth, and zero-speed stops', () => {
    const hero = node({ id: 'h1', name: 'Wizard', speedFeet: 30 });
    expect(effectiveSpeedFeet(hero, 30, [])).toBe(30);
    expect(effectiveSpeedFeet(hero, 30, [{ name: 'Slow', targetCombatantId: 'h1' }])).toBe(15);
    expect(effectiveSpeedFeet(hero, 30, [{ name: 'Ray of Frost', targetCombatantId: 'h1' }])).toBe(20);
    expect(effectiveSpeedFeet(hero, 40, [{ name: 'Plant Growth', targetCombatantId: 'h1' }])).toBe(10);
    expect(
      effectiveSpeedFeet(hero, 30, [
        { name: 'Slow', targetCombatantId: 'h1' },
        { name: 'Ray of Frost', targetCombatantId: 'h1' },
      ])
    ).toBe(5);
    expect(effectiveSpeedFeet(node({ ...hero, speedBeforeStop: 30 }), 30, [])).toBe(0);
    expect(effectiveSpeedFeet(node({ ...hero, conditions: ['Grappled'] }), 30, [])).toBe(0);
    expect(effectiveSpeedFeet(hero, 30, [{ name: 'Slow', targetCombatantId: 'other' }])).toBe(30);
  });

  it('supports selective releaseGrapplesHeldBy when holding multiple captives', () => {
    const grappler = node({ id: 'g1', name: 'Ogre', kind: 'monster' });
    const c1 = node({ id: 'p1', name: 'Bard', kind: 'pc', conditions: ['Grappled'], grappledById: 'g1' });
    const c2 = node({ id: 'p2', name: 'Cleric', kind: 'pc', conditions: ['Grappled'], grappledById: 'g1' });
    const releasedOne = releaseGrapplesHeldBy([grappler, c1, c2], 'g1', 'p1');
    expect(releasedOne.releasedNames).toEqual(['Bard']);
    expect(releasedOne.combatants.find((c) => c.id === 'p1')?.grappledById).toBeUndefined();
    expect(releasedOne.combatants.find((c) => c.id === 'p2')?.grappledById).toBe('g1');
  });

  it('logs when an unused Readied Action expires at the start of the combatant turn', () => {
    const a = node({
      id: 'p1',
      name: 'Ranger',
      kind: 'pc',
      movementUsedFeet: 15,
      readiedAction: { trigger: 'Foe moves', description: 'Longbow shot' },
    });
    const b = node({ id: 'm1', name: 'Goblin', kind: 'monster' });
    const next = advanceTurn({
      id: 'enc-1',
      name: 'Test Encounter',
      round: 1,
      activeTurnIndex: 1,
      initiativeRolled: true,
      combatants: [a, b],
      activeEffects: [],
      log: [],
    });
    const ranger = next.combatants.find((c) => c.id === 'p1');
    expect(ranger?.readiedAction).toBeUndefined();
    expect(ranger?.movementUsedFeet).toBe(0);
    expect(next.log.some((entry) => entry.message.includes("Ranger's unused Readied Action expired."))).toBe(true);
  });

  it('computes 5e fall damage dice capped at 20d6', () => {
    expect(computeFallDamageDice(-10)).toEqual({ fallFeet: 0, diceCount: 0, formula: '0' });
    expect(computeFallDamageDice(0)).toEqual({ fallFeet: 0, diceCount: 0, formula: '0' });
    expect(computeFallDamageDice(9)).toEqual({ fallFeet: 9, diceCount: 0, formula: '0' });
    expect(computeFallDamageDice(10)).toEqual({ fallFeet: 10, diceCount: 1, formula: '1d6' });
    expect(computeFallDamageDice(35)).toEqual({ fallFeet: 35, diceCount: 3, formula: '3d6' });
    expect(computeFallDamageDice(200)).toEqual({ fallFeet: 200, diceCount: 20, formula: '20d6' });
    expect(computeFallDamageDice(300)).toEqual({ fallFeet: 300, diceCount: 20, formula: '20d6' });
  });
});
