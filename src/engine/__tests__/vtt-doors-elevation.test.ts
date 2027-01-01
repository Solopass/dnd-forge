import { describe, expect, it } from 'vitest';
import { cellBlocksMovement, cellBlocksSight } from '../vtt-vision';
import {
  checkLineOfSightAndCover,
  computeRangeAndCover,
  getCombatantsInAoe,
  measure3dDistanceFeet,
  outOfRange,
} from '../vtt-aoe';
import { dropConcentrationForCombatant } from '../combat-machine';
import type { CombatEncounterState, CombatantNode } from '../../types/combat';

describe('vtt doors, windows, secret passages, and 3D elevation distance', () => {
  it('handles sight and movement blocking across wall, door, window, and secret cells', () => {
    expect(cellBlocksSight({ x: 0, y: 0, kind: 'wall' })).toBe(true);
    expect(cellBlocksMovement({ x: 0, y: 0, kind: 'wall' })).toBe(true);

    expect(cellBlocksSight({ x: 0, y: 0, kind: 'door', doorOpen: false })).toBe(true);
    expect(cellBlocksMovement({ x: 0, y: 0, kind: 'door', doorOpen: false })).toBe(true);
    expect(cellBlocksSight({ x: 0, y: 0, kind: 'door', doorOpen: true })).toBe(false);
    expect(cellBlocksMovement({ x: 0, y: 0, kind: 'door', doorOpen: true })).toBe(false);

    // Windows let sight pass but still block movement
    expect(cellBlocksSight({ x: 0, y: 0, kind: 'window' })).toBe(false);
    expect(cellBlocksMovement({ x: 0, y: 0, kind: 'window' })).toBe(true);

    // Secret doors behave like walls until revealed AND opened
    expect(cellBlocksSight({ x: 0, y: 0, kind: 'secret' })).toBe(true);
    expect(cellBlocksSight({ x: 0, y: 0, kind: 'secret', doorOpen: true, revealed: false })).toBe(true);
    expect(cellBlocksSight({ x: 0, y: 0, kind: 'secret', doorOpen: false, revealed: true })).toBe(true);
    expect(cellBlocksSight({ x: 0, y: 0, kind: 'secret', doorOpen: true, revealed: true })).toBe(false);
    expect(cellBlocksMovement({ x: 0, y: 0, kind: 'secret', doorOpen: true, revealed: true })).toBe(false);
  });

  it('computes 3D distance accounting for vertical elevation deltas (5e grid rule)', () => {
    const ground = { x: 0, y: 0, elevationFeet: 0 };
    const lowHover = { x: 3, y: 0, elevationFeet: 10 };
    const highHover = { x: 3, y: 0, elevationFeet: 30 };

    // 15 ft horizontal, 10 ft vertical -> 15 ft
    expect(measure3dDistanceFeet(ground, lowHover, 5)).toBe(15);
    // 15 ft horizontal, 30 ft vertical -> 30 ft
    expect(measure3dDistanceFeet(ground, highHover, 5)).toBe(30);
    // Same cell, 20 ft up -> 20 ft
    expect(measure3dDistanceFeet(ground, { x: 0, y: 0, elevationFeet: 20 }, 5)).toBe(20);
  });

  it('respects 3D elevation in cube AoE, range/cover, outOfRange, and line of sight', () => {
    const baseNode: CombatantNode = {
      id: 'pc-1',
      name: 'Wizard',
      kind: 'pc',
      hp: { current: 20, max: 20, temp: 0 },
      ac: 14,
      initiative: 12,
      dexModifier: 2,
      conditions: [],
      turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
      x: 0,
      y: 0,
      elevationFeet: 0,
    };
    const flyerLow: CombatantNode = { ...baseNode, id: 'fly-low', x: 1, y: 1, elevationFeet: 15 };
    const flyerHigh: CombatantNode = { ...baseNode, id: 'fly-high', x: 1, y: 1, elevationFeet: 40 };

    const hits = getCombatantsInAoe(
      { kind: 'cube', x: 0, y: 0, radiusFeet: 20 },
      [baseNode, flyerLow, flyerHigh],
      5
    );
    expect(hits.map((h) => h.id)).toEqual(['pc-1', 'fly-low']);

    const enc: CombatEncounterState = {
      id: 'enc-1',
      name: 'Test',
      round: 1,
      activeTurnIndex: 0,
      combatants: [baseNode, flyerHigh],
      activeEffects: [],
      log: [],
      map: {
        cols: 12,
        rows: 12,
        gridFeet: 5,
        terrainCells: [{ x: 1, y: 0, kind: 'wall' }],
        fogCells: ['2,0'],
        templates: [],
      },
    };

    // Grounded tokens are blocked by ground wall; vertical range counts for outOfRange
    expect(checkLineOfSightAndCover({ x: 0, y: 0, elevationFeet: 0 }, { x: 3, y: 0, elevationFeet: 0 }, enc).obscuredOrCover).toBe(true);
    expect(checkLineOfSightAndCover({ x: 0, y: 0, elevationFeet: 20 }, { x: 3, y: 0, elevationFeet: 20 }, enc).obscuredOrCover).toBe(false);
    // Fog still obscures elevated target directly inside fog cell
    expect(checkLineOfSightAndCover({ x: 0, y: 0, elevationFeet: 20 }, { x: 2, y: 0, elevationFeet: 20 }, enc).reason).toBe('Obscured');

    const groundRange = computeRangeAndCover(
      { x: 0, y: 0, elevationFeet: 0 },
      { x: 3, y: 0, elevationFeet: 0 },
      enc,
      { attackRange: '30 ft.' }
    );
    expect(groundRange.cover).toBe('half');
    expect(groundRange.distanceFeet).toBe(15);

    const airRange = computeRangeAndCover(
      { x: 0, y: 0, elevationFeet: 20 },
      { x: 3, y: 0, elevationFeet: 20 },
      enc,
      { attackRange: '30 ft.' }
    );
    expect(airRange.cover).toBe('none');
    expect(airRange.acBonus).toBe(0);

    const highTargetRange = computeRangeAndCover(
      { x: 0, y: 0, elevationFeet: 0 },
      { x: 0, y: 0, elevationFeet: 40 },
      enc,
      { attackRange: '30 ft.' }
    );
    expect(highTargetRange.distanceFeet).toBe(40);
    expect(highTargetRange.rangeStatus).toBe('out_of_range');
    expect(outOfRange(baseNode, { ...baseNode, id: 'up', elevationFeet: 40 }, { attackRange: '30 ft.' })).toBe('Out of range (40 ft > 30 ft)');
  });

  it('clears concentration-linked battlemap templates when a caster drops concentration', () => {
    const caster: CombatantNode = {
      id: 'pc-1',
      name: 'Druid',
      kind: 'pc',
      hp: { current: 24, max: 24, temp: 0 },
      ac: 14,
      initiative: 10,
      dexModifier: 2,
      conditions: [],
      turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    };
    const enc: CombatEncounterState = {
      id: 'enc-conc',
      name: 'Conc Test',
      round: 2,
      activeTurnIndex: 0,
      combatants: [caster],
      activeEffects: [],
      log: [],
      map: {
        cols: 12,
        rows: 12,
        gridFeet: 5,
        terrainCells: [],
        fogCells: [],
        templates: [
          { id: 't-conc', kind: 'sphere', x: 3, y: 3, radiusFeet: 20, color: '#88f', label: 'Fog Cloud', sourceCombatantId: 'pc-1', isConcentration: true },
          { id: 't-perm', kind: 'cube', x: 5, y: 5, radiusFeet: 10, color: '#f88', label: 'Fire Pit', sourceCombatantId: 'pc-1', isConcentration: false },
          { id: 't-other', kind: 'sphere', x: 7, y: 7, radiusFeet: 15, color: '#8f8', label: 'Web', sourceCombatantId: 'npc-2', isConcentration: true },
        ],
      },
    };

    const next = dropConcentrationForCombatant(enc, 'pc-1', 'Dropped concentration');
    expect(next.map?.templates.map((t) => t.id)).toEqual(['t-perm', 't-other']);
    expect(next.log.some((l) => l.message.includes('Fog Cloud'))).toBe(true);
  });

  it('handles 3D elevation on sphere AoE and non-5-ft grids consistently', () => {
    const baseNode: CombatantNode = {
      id: 'c-ground',
      name: 'Fighter',
      kind: 'pc',
      hp: { current: 20, max: 20, temp: 0 },
      ac: 16,
      initiative: 10,
      dexModifier: 1,
      conditions: [],
      turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
      x: 2,
      y: 2,
      elevationFeet: 0,
    };
    const flyerIn: CombatantNode = { ...baseNode, id: 'fly-in', x: 2, y: 2, elevationFeet: 20 };
    const flyerOut: CombatantNode = { ...baseNode, id: 'fly-out', x: 2, y: 2, elevationFeet: 25 };

    // 20-ft sphere matches Chebyshev 3D metric: 20 ft up is inside, 25 ft up is outside
    const sphereHits = getCombatantsInAoe(
      { kind: 'sphere', x: 2, y: 2, radiusFeet: 20 },
      [baseNode, flyerIn, flyerOut],
      5
    );
    expect(sphereHits.map((h) => h.id)).toEqual(['c-ground', 'fly-in']);

    // Cube on a 10-ft grid converts elevation to cells consistently
    const cubeHits10 = getCombatantsInAoe(
      { kind: 'cube', x: 2, y: 2, radiusFeet: 20 },
      [baseNode, flyerIn, flyerOut],
      10
    );
    expect(cubeHits10.map((h) => h.id)).toEqual(['c-ground', 'fly-in']);
  });
});
