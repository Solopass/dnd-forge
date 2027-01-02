import { describe, expect, it } from 'vitest';
import { resolveWeaponMasteryEffects } from '../weapon-mastery';
import type { CombatantNode } from '../../types/combat';

function makeNode(partial: Partial<CombatantNode> & { id: string }): CombatantNode {
  return {
    name: partial.id,
    kind: 'monster',
    initiative: 10,
    ac: 14,
    hp: { current: 20, max: 20, temp: 0 },
    conditions: [],
    ...partial,
  } as CombatantNode;
}

describe('resolveWeaponMasteryEffects', () => {
  it('requires Vex hits to deal > 0 damage and clears consumed Vex on non-damaging attacks', () => {
    const attacker = makeNode({ id: 'pc-1', name: 'Aria', kind: 'pc', x: 2, y: 2 });
    const target = makeNode({
      id: 'm-1',
      name: 'Golem',
      x: 3,
      y: 2,
      vexedBy: { attackerId: 'pc-1', expiresRound: 3 },
    });

    // Hit with 0 applied damage (e.g., immune) must NOT apply Vex, and consumes existing Vex.
    const zeroDmg = resolveWeaponMasteryEffects({
      weaponMastery: 'Vex',
      attacker,
      attackerName: 'Aria',
      targets: [target],
      outcomes: [{ targetId: 'm-1', targetName: 'Golem', hit: true, appliedDamage: 0, nextHp: 20 }],
      combatants: [attacker, target],
      mapCols: 20,
      mapRows: 12,
      gridFeet: 5,
      maxRangeFeet: 5,
      terrainCells: [],
      toppleDc: 13,
    });
    expect(zeroDmg.vexTargetIds.has('m-1')).toBe(false);
    expect(zeroDmg.consumedVexTargetIds.has('m-1')).toBe(true);

    // Hit with > 0 damage applies Vex and does NOT clear it.
    const hitDmg = resolveWeaponMasteryEffects({
      weaponMastery: 'Vex',
      attacker,
      attackerName: 'Aria',
      targets: [target],
      outcomes: [{ targetId: 'm-1', targetName: 'Golem', hit: true, appliedDamage: 7, nextHp: 13 }],
      combatants: [attacker, target],
      mapCols: 20,
      mapRows: 12,
      gridFeet: 5,
      maxRangeFeet: 5,
      terrainCells: [],
      toppleDc: 13,
    });
    expect(hitDmg.vexTargetIds.has('m-1')).toBe(true);
    expect(hitDmg.consumedVexTargetIds.has('m-1')).toBe(false);
  });

  it('applies Sap on hit and clears attacker sapped flag after attacking', () => {
    const attacker = makeNode({ id: 'pc-1', name: 'Aria', kind: 'pc', sapped: true, x: 2, y: 2 });
    const target = makeNode({ id: 'm-1', name: 'Goblin', x: 3, y: 2 });

    const res = resolveWeaponMasteryEffects({
      weaponMastery: 'Sap',
      attacker,
      attackerName: 'Aria',
      targets: [target],
      outcomes: [{ targetId: 'm-1', targetName: 'Goblin', hit: true, appliedDamage: 5, nextHp: 2 }],
      combatants: [attacker, target],
      mapCols: 20,
      mapRows: 12,
      gridFeet: 5,
      maxRangeFeet: 5,
      terrainCells: [],
      toppleDc: 13,
    });
    expect(res.sapTargetIds.has('m-1')).toBe(true);
    expect(res.clearAttackerSapId).toBe('pc-1');
  });

  it('queues Topple prompt only for living monsters or PCs, and skips defeated monsters', () => {
    const attacker = makeNode({ id: 'pc-1', name: 'Aria', kind: 'pc', x: 2, y: 2 });
    const aliveMob = makeNode({ id: 'm-1', name: 'Orc', kind: 'monster', x: 3, y: 2 });
    const deadMob = makeNode({ id: 'm-2', name: 'Goblin', kind: 'monster', x: 3, y: 3 });

    const res = resolveWeaponMasteryEffects({
      weaponMastery: 'Topple',
      attacker,
      attackerName: 'Aria',
      targets: [aliveMob, deadMob],
      outcomes: [
        { targetId: 'm-1', targetName: 'Orc', hit: true, appliedDamage: 6, nextHp: 9 },
        { targetId: 'm-2', targetName: 'Goblin', hit: true, appliedDamage: 12, nextHp: 0 },
      ],
      combatants: [attacker, aliveMob, deadMob],
      mapCols: 20,
      mapRows: 12,
      gridFeet: 5,
      maxRangeFeet: 5,
      terrainCells: [],
      toppleDc: 14,
    });
    expect(res.topplePrompts).toHaveLength(1);
    expect(res.topplePrompts[0]!.targetId).toBe('m-1');
    expect(res.topplePrompts[0]!.saveDc).toBe(14);
  });
});
