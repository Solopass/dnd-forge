import { describe, expect, it } from 'vitest';
import { advanceTurn } from '../combat-machine';
import { effectiveSpeedFeet } from '../combat-maneuvers';
import { collectTriggeredHazards, measureHexDistanceFeet } from '../vtt-aoe';
import { canPushSize, computePushDestination, findCleaveCandidates, shouldTriggerLairAction } from '../weapon-mastery';
import type { BattlemapTemplate, CombatantNode, CombatEncounterState } from '../../types/combat';

function makeNode(overrides: Partial<CombatantNode> = {}): CombatantNode {
  return {
    id: overrides.id ?? 'c1',
    name: overrides.name ?? 'Fighter',
    kind: overrides.kind ?? 'pc',
    x: overrides.x ?? 2,
    y: overrides.y ?? 2,
    initiative: overrides.initiative ?? 15,
    dexModifier: 2,
    ac: 16,
    hp: { current: 30, max: 30, temp: 0 },
    conditions: [],
    turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    ...overrides,
  };
}

describe('2024 Weapon Mastery helpers', () => {
  it('Push moves Large or smaller targets away up to 10 ft and stops at walls or Huge targets', () => {
    const attacker = makeNode({ id: 'pc1', x: 2, y: 2 });
    const goblin = makeNode({ id: 'm1', name: 'Goblin', kind: 'monster', size: 'small', x: 3, y: 2 });
    const pushed = computePushDestination(attacker, goblin, 2, 10, 10, [], [attacker, goblin]);
    expect(pushed).toEqual({ x: 5, y: 2, cellsMoved: 2 });

    // Wall at (4, 2) stops push after 0 cells
    const blocked = computePushDestination(attacker, goblin, 2, 10, 10, [{ x: 4, y: 2, kind: 'wall' }], [attacker, goblin]);
    expect(blocked).toBeNull();

    // Huge creatures cannot be pushed by 2024 Push mastery
    expect(canPushSize('huge')).toBe(false);
    const giant = makeNode({ id: 'm2', name: 'Giant', kind: 'monster', size: 'huge', x: 3, y: 2 });
    expect(computePushDestination(attacker, giant, 2, 10, 10, [], [attacker, giant])).toBeNull();
  });

  it('Cleave finds adjacent living enemies within 5 ft of target and within reach', () => {
    const pc = makeNode({ id: 'pc1', x: 2, y: 2, kind: 'pc' });
    const g1 = makeNode({ id: 'g1', name: 'Goblin A', kind: 'monster', x: 3, y: 2 });
    const g2 = makeNode({ id: 'g2', name: 'Goblin B', kind: 'monster', x: 3, y: 3 });
    const far = makeNode({ id: 'g3', name: 'Goblin Far', kind: 'monster', x: 7, y: 7 });
    const ally = makeNode({ id: 'pc2', name: 'Cleric', kind: 'pc', x: 2, y: 3 });
    const candidates = findCleaveCandidates(pc, g1, [pc, g1, g2, far, ally], 5, 5);
    expect(candidates.map((c) => c.id)).toEqual(['g2']);
  });

  it('Slow and Sap stay active during the victim turn and clear when the victim turn ends', () => {
    const slowed = makeNode({ id: 'm1', speedFeet: 30, slowPenaltyFeet: 10, sapped: true, cleaveUsedThisTurn: true, nickUsedThisTurn: true });
    expect(effectiveSpeedFeet(slowed)).toBe(20);

    const enc: CombatEncounterState = {
      id: 'enc1',
      name: 'Test',
      round: 1,
      activeTurnIndex: 0,
      initiativeRolled: true,
      combatants: [makeNode({ id: 'pc1', initiative: 18 }), slowed],
      activeEffects: [],
      log: [],
    };
    // Stepping from pc1 -> m1 starts m1's turn: Slow & Sap remain active so they affect m1's turn,
    // while per-turn attack flags (Cleave / Nick) reset at turn start.
    const onVictimTurn = advanceTurn(enc);
    const active = onVictimTurn.combatants[1]!;
    expect(active.slowPenaltyFeet).toBe(10);
    expect(active.sapped).toBe(true);
    expect(active.cleaveUsedThisTurn).toBeUndefined();
    expect(active.nickUsedThisTurn).toBeUndefined();

    // Stepping off m1's turn clears Slow & Sap cleanly.
    const afterVictimTurn = advanceTurn(onVictimTurn);
    const ended = afterVictimTurn.combatants[1]!;
    expect(ended.slowPenaltyFeet).toBeUndefined();
    expect(ended.sapped).toBeUndefined();
  });
});

describe('Boss Lair Action Initiative-20 trigger', () => {
  it('fires when stepping from >20 down to <=20 or wrapping a round into <=20', () => {
    expect(shouldTriggerLairAction(22, 18, false)).toBe(true);
    expect(shouldTriggerLairAction(20, 15, false)).toBe(false);
    expect(shouldTriggerLairAction(15, 10, false)).toBe(false);
    expect(shouldTriggerLairAction(10, 18, true)).toBe(true);
    expect(shouldTriggerLairAction(10, 23, true)).toBe(false);
  });
});

describe('Persistent AoE Hazard Zones & Hex Distance', () => {
  it('detects entering a hazard zone without double-firing when already inside', () => {
    const tpl: BattlemapTemplate = {
      id: 't1',
      kind: 'sphere',
      x: 5,
      y: 5,
      radiusFeet: 10,
      color: '#f59e0b',
      hazard: {
        label: 'Spirit Guardians',
        saveAbility: 'wis',
        saveDc: 15,
        damageFormula: '3d8',
        damageType: 'radiant',
        halfOnSave: true,
        triggerOn: 'enter_or_start',
      },
    };
    const insideNode = makeNode({ id: 'm1', x: 5, y: 5 });
    // Moved from outside (1,1) into (5,5) -> triggers
    expect(collectTriggeredHazards(insideNode, { x: 1, y: 1 }, [tpl], 5, 'move')).toHaveLength(1);
    // Moved from inside (5,4) to inside (5,5) -> does NOT double-fire
    expect(collectTriggeredHazards(insideNode, { x: 5, y: 4 }, [tpl], 5, 'move')).toHaveLength(0);
    // Turn start inside -> triggers; turn end -> does not
    expect(collectTriggeredHazards(insideNode, undefined, [tpl], 5, 'start_turn')).toHaveLength(1);
    expect(collectTriggeredHazards(insideNode, undefined, [tpl], 5, 'end_turn')).toHaveLength(0);
  });

  it('computes odd-r offset hex grid distances accurately', () => {
    expect(measureHexDistanceFeet({ x: 2, y: 2 }, { x: 2, y: 2 }, 5)).toBe(0);
    expect(measureHexDistanceFeet({ x: 2, y: 2 }, { x: 3, y: 2 }, 5)).toBe(5);
    expect(measureHexDistanceFeet({ x: 2, y: 2 }, { x: 4, y: 4 }, 5)).toBe(15);
  });
});
