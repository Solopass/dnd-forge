import { describe, expect, it } from 'vitest';
import { computeVisibleCells } from '../vtt-vision';
import { adjustDamageForTargetDefenses, resolveTargetAttack, resolveTargetAuto, resolveTargetSaves } from '../target-combat';
import { isPactMagicPoolId, resolveResourcePoolForCost } from '../rules-math';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';
import {
  aimAngleDeg,
  checkLineOfSightAndCover,
  computeDragMovementAndOa,
  computeMoveCostFeet,
  computePathMovementAndOa,
  computeRangeAndCover,
  enemyBeside,
  getCombatantsInAoe,
  isRangedAttack,
  measureGridDistanceFeet,
  outOfRange,
  parseAoeFromActivity,
  parseAttackRangeFeet,
  resolveMovePath,
} from '../vtt-aoe';
import { generateRandomEncounter, generateRandomNpc, generateRandomTavern } from '../improv';
import { tabletopSoundboard } from '../soundboard';
import { CombatantNode, CombatEncounterState } from '../../types/combat';
import { Activity } from '../../types/compendium';

describe('Tactical VTT Line-of-Sight & Target-Aware Combat', () => {
  it('computes PC vision radius and blocks line-of-sight behind wall cells', () => {
    const pc: CombatantNode = {
      id: 'pc-1',
      name: 'Ranger',
      kind: 'pc',
      x: 2,
      y: 2,
      visionFeet: 30, // 6 cells at 5ft/cell
      initiative: 15,
      dexModifier: 3,
      ac: 16,
      hp: { current: 30, max: 30, temp: 0 },
      conditions: [],
      turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    };

    const visible = computeVisibleCells(pc ? [pc] : [], 12, 12, 5, [{ x: 4, y: 2, kind: 'wall' }]);
    // Origin and wall face are visible
    expect(visible.has('2,2')).toBe(true);
    expect(visible.has('3,2')).toBe(true);
    expect(visible.has('4,2')).toBe(true);
    // Behind the wall is occluded
    expect(visible.has('5,2')).toBe(false);
    expect(visible.has('6,2')).toBe(false);
    // Out of 30ft radius is occluded
    expect(visible.has('2,10')).toBe(false);
  });

  it('resolves targeted attacks with crit doubling, resistance halving, and immunity nullification', () => {
    const sword: Activity = {
      id: 'atk-1',
      name: 'Flame Tongue',
      type: 'attack',
      actionEconomy: 'action',
      attackBonusFormula: '+7',
      damageFormula: '2d6+4',
      damageType: 'fire',
    };

    const resistantTarget: CombatantNode = {
      id: 'mob-res',
      name: 'Fire Elemental',
      kind: 'monster',
      initiative: 10,
      dexModifier: 3,
      ac: 13,
      hp: { current: 50, max: 50, temp: 0 },
      conditions: [],
      monsterMeta: { ac: 13, hp: 50, dexModifier: 3, resistances: ['fire'] },
      turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    };

    const hitRes = resolveTargetAttack(sword, resistantTarget, 'normal', 7, (expr) =>
      expr.startsWith('1d20')
        ? { total: 18, isCrit: false, isFumble: false }
        : { total: 15, isCrit: false, isFumble: false }
    );
    expect(hitRes.hit).toBe(true);
    expect(hitRes.appliedDamage).toBe(7); // floor(15 / 2)
    expect(hitRes.nextHp).toBe(43);

    const critRes = resolveTargetAttack(sword, resistantTarget, 'normal', 7, (expr) => {
      if (expr.startsWith('1d20')) return { total: 27, isCrit: true, isFumble: false };
      expect(expr).toBe('4d6+4'); // doubled dice on crit
      return { total: 20, isCrit: false, isFumble: false };
    });
    expect(critRes.isCrit).toBe(true);
    expect(critRes.appliedDamage).toBe(10);

    const immuneTarget: CombatantNode = {
      ...resistantTarget,
      id: 'mob-imm',
      monsterMeta: { ac: 13, hp: 50, dexModifier: 3, immunities: ['fire'] },
    };
    const immRes = resolveTargetAttack(sword, immuneTarget, 'normal', 7, () => ({
      total: 20,
      isCrit: false,
      isFumble: false,
    }));
    expect(immRes.hit).toBe(true);
    expect(immRes.appliedDamage).toBe(0);
    expect(immRes.nextHp).toBe(50);
  });

  it('resolves group AoE saves with half damage on pass and full damage on fail', () => {
    const fireball: Activity = {
      id: 'spell-fb',
      name: 'Fireball',
      type: 'save',
      actionEconomy: 'action',
      saveAbility: 'dex',
      saveDcFormula: '15',
      damageFormula: '8d6',
      damageType: 'fire',
    };

    const goblin: CombatantNode = {
      id: 'g1',
      name: 'Goblin',
      kind: 'monster',
      initiative: 12,
      dexModifier: 2,
      ac: 15,
      hp: { current: 30, max: 30, temp: 0 },
      conditions: [],
      turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    };
    const ogre: CombatantNode = {
      ...goblin,
      id: 'o1',
      name: 'Ogre',
      dexModifier: -1,
      hp: { current: 59, max: 59, temp: 0 },
    };

    const outcomes = resolveTargetSaves(fireball, [goblin, ogre], 15, (expr) => {
      if (expr === '8d6') return { total: 28 };
      if (expr.includes('+2')) return { total: 16 }; // Goblin passes DC 15
      return { total: 8 }; // Ogre fails DC 15
    });

    expect(outcomes[0]?.passed).toBe(true);
    expect(outcomes[0]?.appliedDamage).toBe(14);
    expect(outcomes[0]?.nextHp).toBe(16);
    expect(outcomes[1]?.passed).toBe(false);
    expect(outcomes[1]?.appliedDamage).toBe(28);
    expect(outcomes[1]?.nextHp).toBe(31);

    const resolvedLike = {
      ...fireball,
      saveDcFormula: '8+@prof+@spell',
      computedSaveDc: 18,
    };
    const resolvedOutcomes = resolveTargetSaves(resolvedLike, [goblin], undefined, () => ({ total: 17 }));
    expect(resolvedOutcomes[0]?.saveDc).toBe(18);
    expect(resolvedOutcomes[0]?.passed).toBe(false);
  });

  it('generates improv NPCs, taverns, scaled encounters, and clamps soundboard volume', () => {
    const npc = generateRandomNpc(() => 0.25);
    expect(npc.category).toBe('npc');
    expect(npc.title.length).toBeGreaterThan(3);

    const tavern = generateRandomTavern(() => 0.5);
    expect(tavern.category).toBe('location');
    expect(tavern.summary).toContain('Barkeep:');

    const enc = generateRandomEncounter([5, 5, 5, 5], 'Forest', () => 0.3);
    expect(enc.environment).toBe('Forest');
    expect(enc.monsters.length).toBeGreaterThan(0);
    expect(enc.adjustedXp).toBeGreaterThan(0);

    tabletopSoundboard.setVolume(1.5);
    expect(tabletopSoundboard.getVolume()).toBe(1);
    tabletopSoundboard.setVolume(-0.2);
    expect(tabletopSoundboard.getVolume()).toBe(0);
  });

  it('parses AoE shapes from spell text and finds overlapping tokens on the grid', () => {
    expect(parseAoeFromActivity({ name: 'Fireball', description: 'Each creature in a 20-foot-radius sphere.' })).toEqual({
      kind: 'sphere',
      radiusFeet: 20,
    });
    expect(parseAoeFromActivity({ name: 'Burning Hands', description: 'Each creature in a 15-foot cone.' })).toEqual({
      kind: 'cone',
      radiusFeet: 15,
    });
    expect(parseAoeFromActivity({ name: 'Lightning Bolt', description: 'A stroke of lightning forming a 100-foot line.' })).toEqual({
      kind: 'line',
      radiusFeet: 100,
    });

    const tokens = [
      { id: 'g1', name: 'Goblin 1', kind: 'monster' as const, x: 5, y: 5, ac: 15, hp: { current: 7, max: 7, temp: 0 }, initiative: 10, dexModifier: 2, conditions: [], turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false } },
      { id: 'g2', name: 'Goblin Far', kind: 'monster' as const, x: 18, y: 18, ac: 15, hp: { current: 7, max: 7, temp: 0 }, initiative: 10, dexModifier: 2, conditions: [], turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false } },
    ];
    const hit = getCombatantsInAoe({ kind: 'sphere', x: 6, y: 5, radiusFeet: 20 }, tokens, 5);
    expect(hit.map((c) => c.id)).toEqual(['g1']);
  });

  it('a cone or line skips the creature on its starting cell; a sphere does not', () => {
    const at = (id: string, x: number, y: number, size?: 'large') => ({ id, name: id, kind: 'monster' as const, x, y, size, ac: 10, hp: { current: 7, max: 7, temp: 0 }, initiative: 10, dexModifier: 2, conditions: [], turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false } });
    const tokens = [at('caster', 5, 5), at('foe', 6, 5)];
    const ids = (kind: 'cone' | 'line' | 'sphere') => getCombatantsInAoe({ kind, x: 5, y: 5, radiusFeet: 15, angleDeg: 0 }, tokens, 5).map((c) => c.id);
    expect(ids('cone')).toEqual(['foe']);
    expect(ids('line')).toEqual(['foe']);
    expect(ids('sphere')).toEqual(['caster', 'foe']);
    // a Large caster covers the cells next to its starting corner
    expect(getCombatantsInAoe({ kind: 'cone', x: 5, y: 5, radiusFeet: 15, angleDeg: 0 }, [at('ogre', 5, 5, 'large'), at('foe', 7, 5)], 5).map((c) => c.id)).toEqual(['foe']);
  });

  it('parses weapon/spell ranges, measures grid distance, and detects wall cover or fog obscuration', () => {
    expect(parseAttackRangeFeet({ range: '30/120 ft.' })).toEqual({ normalFeet: 30, longFeet: 120 });
    expect(parseAttackRangeFeet({ description: 'Reach 10 ft.' })).toEqual({ normalFeet: 10 });
    expect(parseAttackRangeFeet({ name: 'Longsword' })).toEqual({ normalFeet: 5 });
    expect(parseAttackRangeFeet({ description: 'Ammunition (80/320), Loading, Two-Handed.' })).toEqual({ normalFeet: 80, longFeet: 320 });
    expect(parseAttackRangeFeet({ description: 'Thrown (30/120).' })).toEqual({ normalFeet: 30, longFeet: 120 });
    expect(parseAttackRangeFeet({ description: 'Takes 1/2 damage on a save.' })).toEqual({ normalFeet: 5 });

    const attacker = { x: 2, y: 2, size: 'medium' as const };
    const near = { x: 3, y: 2, size: 'medium' as const };
    const far = { x: 10, y: 2, size: 'medium' as const };
    expect(measureGridDistanceFeet(attacker, near, 5)).toBe(5);
    expect(measureGridDistanceFeet(attacker, far, 5)).toBe(40);

    const encWithWall = {
      id: 'enc-1',
      name: 'Test',
      round: 1,
      activeTurnIndex: 0,
      combatants: [],
      activeEffects: [],
      log: [],
      map: {
        cols: 20,
        rows: 12,
        gridFeet: 5,
        templates: [],
        terrainCells: [{ x: 6, y: 2, kind: 'wall' as const }],
        fogCells: ['10,2'],
      },
    };
    expect(checkLineOfSightAndCover(attacker, far, encWithWall).obscuredOrCover).toBe(true);
    expect(checkLineOfSightAndCover(attacker, near, encWithWall).obscuredOrCover).toBe(false);
  });

  it('ensures all SRD 2014/2024 monster attack activities with Hit damage text have a non-empty damageFormula', () => {
    const monsters = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).filter(
      (e) => e.category === 'monster'
    );
    const missing: string[] = [];
    for (const m of monsters) {
      for (const act of m.activities) {
        if (act.type === 'attack' && /Hit:\s*\d+/i.test(act.description ?? '') && !act.damageFormula) {
          missing.push(`${m.name}:${act.name}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('tracks tempRemaining on target attacks/saves and ignores un-evaluated formula strings like 8+@prof+@spell', () => {
    const target: CombatantNode = {
      id: 'pc-temp',
      name: 'Shielded Fighter',
      kind: 'pc',
      x: 1,
      y: 1,
      ac: 14,
      hp: { current: 20, max: 20, temp: 6 },
      initiative: 10,
      dexModifier: 0,
      conditions: [],
      turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    };
    const saveSpell: Activity = {
      id: 'spell-save',
      name: 'Burning Hands',
      type: 'save',
      actionEconomy: 'action',
      saveAbility: 'dex',
      saveDcFormula: '8+@prof+@spell',
      damageFormula: '10',
      damageType: 'fire',
    };
    const saveOutcomes = resolveTargetSaves(saveSpell, [target], undefined, (expr) => {
      if (expr.startsWith('1d20')) return { total: 5 };
      return { total: 10 };
    });
    expect(saveOutcomes[0]?.saveDc).toBe(13);
    expect(saveOutcomes[0]?.nextHp).toBe(16);
    expect(saveOutcomes[0]?.tempRemaining).toBe(0);

    const atkWeapon: Activity = {
      id: 'atk-1',
      name: 'Bolt',
      type: 'attack',
      actionEconomy: 'action',
      attackBonusFormula: '@prof+@mod',
      damageFormula: '4',
    };
    const atkOutcome = resolveTargetAttack(atkWeapon, { ...target, hp: { current: 20, max: 20, temp: 6 } }, 'normal', undefined, (expr) => {
      if (expr.startsWith('1d20')) return { total: 15, isCrit: false, isFumble: false };
      return { total: 4, isCrit: false, isFumble: false };
    });
    expect(atkOutcome.hit).toBe(true);
    expect(atkOutcome.nextHp).toBe(20);
    expect(atkOutcome.tempRemaining).toBe(2);
  });

  it('matches all Warlock Pact Magic pool IDs (pact_slot, pact_magic, auto_class_pact_magic)', () => {
    expect(isPactMagicPoolId('pact_slot')).toBe(true);
    expect(isPactMagicPoolId('pact_magic')).toBe(true);
    expect(isPactMagicPoolId('auto_class_pact_magic')).toBe(true);
    expect(isPactMagicPoolId('spell_slot_1')).toBe(false);

    const res = resolveResourcePoolForCost(
      [{ id: 'pact_magic', name: 'Pact Slots (Lvl 2)', current: 1, max: 2, recovery: 'short_rest' }],
      [{ className: 'Warlock', level: 3, casterProgression: 'pact', hitDie: 8 }],
      'spell_slot_1',
      1
    );
    expect(res).toEqual({ poolId: 'pact_magic', note: 'via Pact Slot Lvl 2' });
  });

  it('blocks LOS through closed doors, opens LOS through open doors, expands light emitters, and computes range & cover', () => {
    const pc: CombatantNode = {
      id: 'pc-1',
      name: 'Scout',
      kind: 'pc',
      x: 2,
      y: 2,
      visionFeet: 20,
      lightBrightFeet: 20,
      lightDimFeet: 20,
      ac: 15,
      hp: { current: 20, max: 20, temp: 0 },
      initiative: 10,
      dexModifier: 2,
      conditions: [],
      turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    };
    const enemy: CombatantNode = {
      id: 'gob-1',
      name: 'Goblin',
      kind: 'monster',
      x: 8,
      y: 2,
      ac: 15,
      hp: { current: 7, max: 7, temp: 0 },
      initiative: 10,
      dexModifier: 2,
      conditions: [],
      turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    };

    const closedDoor = { x: 5, y: 2, kind: 'door' as const, doorOpen: false };
    const visClosed = computeVisibleCells([pc], 15, 10, 5, [closedDoor]);
    expect(visClosed.has('7,2')).toBe(false);

    const openDoor = { x: 5, y: 2, kind: 'door' as const, doorOpen: true };
    const visOpen = computeVisibleCells([pc], 15, 10, 5, [openDoor]);
    // Light emitter (20+20=40ft -> 8 cells) reaches (8,2) once door is open
    expect(visOpen.has('8,2')).toBe(true);

    const encCover = {
      id: 'enc-cov',
      name: 'Cover Test',
      round: 1,
      activeTurnIndex: 0,
      combatants: [pc, enemy],
      activeEffects: [],
      log: [],
      map: {
        cols: 15,
        rows: 10,
        gridFeet: 5,
        templates: [],
        terrainCells: [closedDoor],
      },
    };
    expect(computeRangeAndCover(pc, enemy, encCover, { range: '20/60 ft.' })).toEqual({
      distanceFeet: 30,
      rangeStatus: 'long_range',
      cover: 'half',
      acBonus: 2,
    });
    expect(
      computeRangeAndCover(
        pc,
        enemy,
        { ...encCover, map: { ...encCover.map, terrainCells: [openDoor] } },
        { range: '30 ft.' }
      )
    ).toEqual({
      distanceFeet: 30,
      rangeStatus: 'in_range',
      cover: 'none',
      acBonus: 0,
    });
    expect(
      computeRangeAndCover(
        pc,
        enemy,
        {
          ...encCover,
          map: {
            ...encCover.map,
            terrainCells: [
              { x: 4, y: 2, kind: 'wall' as const },
              { x: 5, y: 2, kind: 'wall' as const },
              { x: 6, y: 2, kind: 'wall' as const },
            ],
          },
        },
        { range: '30 ft.' }
      )
    ).toEqual({
      distanceFeet: 30,
      rangeStatus: 'in_range',
      cover: 'total',
      acBonus: 0,
    });
  });

  it('computes drag movement cost with difficult terrain, dash speed, and opportunity attack threats', () => {
    const pc: CombatantNode = {
      id: 'pc-move',
      name: 'Rogue',
      kind: 'pc',
      x: 2,
      y: 2,
      speedFeet: 30,
      ac: 15,
      hp: { current: 20, max: 20, temp: 0 },
      initiative: 10,
      dexModifier: 3,
      conditions: [],
      turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    };
    const enemyActive: CombatantNode = {
      id: 'orc-1',
      name: 'Orc',
      kind: 'monster',
      x: 3,
      y: 2,
      ac: 13,
      hp: { current: 15, max: 15, temp: 0 },
      initiative: 8,
      dexModifier: 1,
      conditions: [],
      turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    };
    const enemyStunned: CombatantNode = {
      ...enemyActive,
      id: 'orc-2',
      name: 'Stunned Orc',
      x: 2,
      y: 3,
      conditions: ['Stunned'],
    };

    const enc = {
      id: 'enc-move',
      name: 'Move Test',
      round: 1,
      activeTurnIndex: 0,
      combatants: [pc, enemyActive, enemyStunned],
      activeEffects: [],
      log: [],
      map: {
        cols: 15,
        rows: 10,
        gridFeet: 5,
        templates: [],
        terrainCells: [
          { x: 4, y: 2, kind: 'difficult' as const },
          { x: 5, y: 2, kind: 'difficult' as const },
        ],
      },
    };

    // Moving 5 cells right: (3,2)=5ft, (4,2)=10ft, (5,2)=10ft, (6,2)=5ft, (7,2)=5ft => 35ft (over 30ft budget)
    const normalRes = computeDragMovementAndOa(pc, 2, 2, 7, 2, enc);
    expect(normalRes).toEqual({
      moveCostFeet: 35,
      usedMovementFeet: 0,
      totalMoveFeet: 35,
      maxSpeedFeet: 30,
      overBudget: true,
      oaThreats: ['Orc'],
    });

    // With dashed=true, maxSpeedFeet is 60ft so 35ft is within budget
    const dashRes = computeDragMovementAndOa({ ...pc, dashed: true }, 2, 2, 7, 2, enc);
    expect(dashRes.overBudget).toBe(false);
    expect(dashRes.maxSpeedFeet).toBe(60);

    // Prior movementUsedFeet counts toward the speed budget: (3,2)=5ft, (4,2)=10ft, (5,2)=10ft => 25ft + 20ft used = 45ft
    const partialRes = computeDragMovementAndOa({ ...pc, movementUsedFeet: 20 }, 2, 2, 5, 2, enc);
    expect(partialRes.moveCostFeet).toBe(25);
    expect(partialRes.usedMovementFeet).toBe(20);
    expect(partialRes.totalMoveFeet).toBe(45);
    expect(partialRes.overBudget).toBe(true);

    // Flying tokens ignore difficult terrain cost
    const flyRes = computeDragMovementAndOa({ ...pc, elevationFeet: 10 }, 2, 2, 7, 2, enc);
    expect(flyRes.moveCostFeet).toBe(25);
    expect(flyRes.overBudget).toBe(false);

    // Multi-leg waypoint path sums difficult terrain across legs and unions OA threats
    const pathRes = computePathMovementAndOa(
      pc,
      [
        { x: 2, y: 2 },
        { x: 4, y: 2 },
        { x: 4, y: 4 },
      ],
      enc
    );
    expect(pathRes.moveCostFeet).toBe(25); // (3,2)=5 + (4,2)=10 + (4,3)=5 + (4,4)=5
    expect(pathRes.oaThreats).toEqual(['Orc']);
    expect(pathRes.overBudget).toBe(false);

    // Water cells count as difficult terrain in computeMoveCostFeet (matching computePathMovementAndOa & auto-dm)
    expect(
      computeMoveCostFeet(
        { x: 2, y: 2 },
        { x: 5, y: 2 },
        [
          { x: 3, y: 2, kind: 'water' },
          { x: 4, y: 2, kind: 'difficult' },
        ],
        5,
        0
      )
    ).toEqual({ costFeet: 25, difficultSquares: 2 });
  });

  it('deals 0 on save cantrip pass, ignores empty defense strings, and avoids fraction-in-description range bugs', () => {
    const target: CombatantNode = {
      id: 'g-def',
      name: 'Goblin',
      kind: 'monster',
      x: 3,
      y: 2,
      ac: 15,
      hp: { current: 20, max: 20, temp: 0 },
      initiative: 10,
      dexModifier: 2,
      conditions: [],
      monsterMeta: { cr: '1/4', ac: 15, hp: 20, dexModifier: 2, immunities: ['  ', ''] },
      turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    };
    const cantrip: Activity = {
      id: 'sacred-flame',
      name: 'Sacred Flame',
      type: 'save',
      actionEconomy: 'action',
      spellLevel: 0,
      saveAbility: 'dex',
      saveDcFormula: '13',
      damageFormula: '8',
      damageType: 'radiant',
    };
    const passRes = resolveTargetSaves(cantrip, [target], 13, (expr) =>
      expr.startsWith('1d20') ? { total: 15 } : { total: 8 }
    );
    expect(passRes[0]?.passed).toBe(true);
    expect(passRes[0]?.appliedDamage).toBe(0);

    const failRes = resolveTargetSaves(cantrip, [target], 13, (expr) =>
      expr.startsWith('1d20') ? { total: 5 } : { total: 8 }
    );
    expect(failRes[0]?.appliedDamage).toBe(8);

    expect(
      parseAttackRangeFeet({
        name: 'Fireball',
        range: '150 ft.',
        description: 'Takes 1/2 damage on a successful save.',
      })
    ).toEqual({ normalFeet: 150 });
  });

  it('catches mid-leg OA, dedupes by id, handles AoE wording/precedence, statedRange, resistance+vulnerability, and Graze 0', () => {
    const pc: CombatantNode = {
      id: 'pc-1',
      name: 'Fighter',
      kind: 'pc',
      x: 0,
      y: 0,
      speedFeet: 30,
      ac: 16,
      hp: { current: 30, max: 30, temp: 0 },
      initiative: 12,
      dexModifier: 1,
      conditions: [],
      turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    };
    const gobA: CombatantNode = {
      id: 'gob-a',
      name: 'Goblin',
      kind: 'monster',
      x: 3,
      y: 1,
      ac: 15,
      hp: { current: 7, max: 7, temp: 0 },
      initiative: 10,
      dexModifier: 2,
      conditions: [],
      turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    };
    const gobB: CombatantNode = { ...gobA, id: 'gob-b', x: 3, y: 0 };
    const gobSpent: CombatantNode = {
      ...gobA,
      id: 'gob-c',
      x: 4,
      y: 1,
      turnEconomyUsed: { action: false, bonus_action: false, reaction: true, free: false, special: false },
    };
    const enc: CombatEncounterState = {
      id: 'enc-oa',
      name: 'OA Regression',
      round: 1,
      activeTurnIndex: 0,
      combatants: [pc, gobA, gobB, gobSpent],
      activeEffects: [],
      log: [],
      map: { cols: 10, rows: 10, gridFeet: 5, templates: [], terrainCells: [] },
    };
    const oaRes = computePathMovementAndOa(pc, [{ x: 0, y: 0 }, { x: 6, y: 0 }], enc);
    expect(oaRes.oaThreats).toEqual(['Goblin', 'Goblin']);

    // Squeezing doubles movement cost
    const squeezingRes = computePathMovementAndOa(
      { ...pc, conditions: ['Squeezing'] },
      [{ x: 0, y: 0 }, { x: 2, y: 0 }],
      enc
    );
    expect(squeezingRes.moveCostFeet).toBe(20);
    // Squeezing + difficult terrain is additive (1 extra ft each => 3x, not 4x)
    const squeezingDifficultEnc = {
      ...enc,
      map: { ...(enc.map ?? { cols: 10, rows: 10, gridFeet: 5, templates: [] }), terrainCells: [{ x: 1, y: 0, kind: 'difficult' as const }, { x: 2, y: 0, kind: 'difficult' as const }] },
    };
    const squeezingDiffRes = computePathMovementAndOa(
      { ...pc, conditions: ['Squeezing'] },
      [{ x: 0, y: 0 }, { x: 2, y: 0 }],
      squeezingDifficultEnc
    );
    expect(squeezingDiffRes.moveCostFeet).toBe(30);

    // AoE shape precedence and common wording
    expect(parseAoeFromActivity({ description: 'A 15-foot cone affecting creatures within 5 ft.' })).toEqual({
      kind: 'cone',
      radiusFeet: 15,
    });
    expect(parseAoeFromActivity({ description: 'A sphere with a 20-foot radius.' })).toEqual({
      kind: 'sphere',
      radiusFeet: 20,
    });
    expect(parseAoeFromActivity({ description: 'A 100-foot-long, 5-foot-wide Line.' })).toEqual({
      kind: 'line',
      radiusFeet: 100,
    });
    expect(parseAoeFromActivity({ description: 'A 20-foot-radius, 40-foot-high cylinder.' })).toEqual({
      kind: 'sphere',
      radiusFeet: 20,
    });

    // statedRange applied to `range`
    expect(parseAttackRangeFeet({ range: '1 mile', description: 'See within 5 ft.' })).toEqual({
      normalFeet: 5280,
    });
    expect(parseAttackRangeFeet({ range: 'Touch', description: 'Glows within 10 feet.' })).toEqual({
      normalFeet: 5,
    });

    // Resistance + Vulnerability both apply (resistance first)
    const dualTarget: CombatantNode = {
      ...gobA,
      monsterMeta: { cr: '1/4', ac: 15, hp: 7, dexModifier: 2, resistances: ['fire'], vulnerabilities: ['fire'] },
    };
    expect(adjustDamageForTargetDefenses(11, 'fire', dualTarget)).toEqual({
      appliedDamage: 10,
      note: 'Resistant ½ + Vulnerable ×2 (fire)',
    });

    // Graze with modifier <= 0 deals 0 damage
    const grazeRes = resolveTargetAttack(
      { id: 'atk-1', name: 'Greatsword', type: 'attack', actionEconomy: 'action', damageFormula: '2d6', damageType: 'slashing' },
      gobA,
      'normal',
      0,
      () => ({ total: 2, isCrit: false, isFumble: false }),
      'Graze',
      0
    );
    expect(grazeRes.hit).toBe(false);
    expect(grazeRes.appliedDamage).toBe(0);
  });

  it('covers aimAngleDeg, resolveMovePath, isRangedAttack, enemyBeside, outOfRange, resolveTargetAuto, swimmer water cost, and concentration DC 30 cap', () => {
    expect(aimAngleDeg({ x: 2, y: 2 }, { x: 2, y: 2 })).toBeUndefined();
    expect(aimAngleDeg({ x: 2, y: 2 }, { x: 4, y: 2 })).toBe(0);
    expect(aimAngleDeg({ x: 2, y: 2 }, { x: 2, y: 4 })).toBe(90);

    expect(resolveMovePath({ x: 1, y: 1 }, { x: 1, y: 1 })).toEqual([]);
    expect(resolveMovePath({ x: 1, y: 1 }, { x: 4, y: 1 })).toEqual([{ x: 1, y: 1 }, { x: 4, y: 1 }]);
    expect(resolveMovePath({ x: 0, y: 0 }, { x: 4, y: 0 }, [{ x: 2, y: 1 }, { x: 3, y: 1 }])).toEqual([
      { x: 0, y: 0 },
      { x: 2, y: 1 },
      { x: 3, y: 1 },
      { x: 4, y: 0 },
    ]);

    expect(isRangedAttack({ attackRange: 'reach 5 ft. or range 20/60 ft.' }, 5)).toBe(false);
    expect(isRangedAttack({ attackRange: 'reach 5 ft. or range 20/60 ft.' }, 15)).toBe(true);

    const pc: CombatantNode = {
      id: 'pc-r',
      name: 'Archer',
      kind: 'pc',
      x: 2,
      y: 2,
      ac: 15,
      hp: { current: 20, max: 20, temp: 0 },
      initiative: 12,
      dexModifier: 3,
      conditions: [],
      turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    };
    const foe: CombatantNode = {
      ...pc,
      id: 'gob-adj',
      name: 'Goblin',
      kind: 'monster',
      x: 3,
      y: 2,
    };
    expect(enemyBeside(pc, [pc, foe])?.id).toBe('gob-adj');
    expect(enemyBeside(pc, [pc, { ...foe, conditions: ['Blinded'] }])).toBeUndefined();
    expect(enemyBeside(pc, [pc, foe], 10)).toBeUndefined();

    expect(outOfRange(pc, { ...foe, x: 16, y: 2 }, { attackRange: '60 ft.' })).toBeDefined();
    expect(outOfRange(pc, { ...foe, x: 5, y: 2 }, { attackRange: '60 ft.' })).toBeUndefined();

    // Water is normal cost for swimmers; squeezing adds +gridFeet per step (additive with difficult terrain)
    expect(computeMoveCostFeet({ x: 0, y: 0 }, { x: 2, y: 0 }, [{ x: 1, y: 0, kind: 'water' }], 5, 0, false).costFeet).toBe(15);
    expect(computeMoveCostFeet({ x: 0, y: 0 }, { x: 2, y: 0 }, [{ x: 1, y: 0, kind: 'water' }], 5, 0, true).costFeet).toBe(10);
    expect(computeMoveCostFeet({ x: 0, y: 0 }, { x: 2, y: 0 }, [], 5, 0, false, true).costFeet).toBe(20);
    expect(computeMoveCostFeet({ x: 0, y: 0 }, { x: 2, y: 0 }, [{ x: 1, y: 0, kind: 'difficult' }], 5, 0, false, true).costFeet).toBe(25);

    // Concentration DC capped at 30 (2024 rules) and resolveTargetAuto wires submerged
    const autoRes = resolveTargetAuto(
      { id: 'mm', name: 'Fire Dart', type: 'save', actionEconomy: 'action', damageFormula: '1d4+80', damageType: 'fire' },
      [foe],
      () => ({ total: 80 }),
      undefined,
      () => true
    );
    expect(autoRes[0]?.appliedDamage).toBe(40);
    expect(autoRes[0]?.concentrationDc).toBe(20);
    const hugeAuto = resolveTargetAuto(
      { id: 'mm2', name: 'Force Burst', type: 'save', actionEconomy: 'action', damageFormula: '1d4+80', damageType: 'force' },
      [foe],
      () => ({ total: 80 })
    );
    expect(hugeAuto[0]?.concentrationDc).toBe(30);
  });
});
