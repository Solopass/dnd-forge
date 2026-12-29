import { describe, expect, it } from 'vitest';
import { cellBlocksMovement, cellBlocksSight } from '../vtt-vision';
import { measure3dDistanceFeet } from '../vtt-aoe';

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
});
