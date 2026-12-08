import { describe, expect, it } from 'vitest';
import { aimAngleDeg } from '../vtt-aoe';

describe('aimAngleDeg: where a cone or line points', () => {
  const o = { x: 5, y: 5 };
  it('follows the target cell in 45 degree steps (y grows downward)', () => {
    expect(aimAngleDeg(o, { x: 9, y: 5 })).toBe(0); // east
    expect(aimAngleDeg(o, { x: 5, y: 9 })).toBe(90); // south
    expect(aimAngleDeg(o, { x: 1, y: 5 })).toBe(180); // west
    expect(aimAngleDeg(o, { x: 5, y: 1 })).toBe(270); // north
    expect(aimAngleDeg(o, { x: 8, y: 2 })).toBe(315); // north-east
    expect(aimAngleDeg(o, { x: 9, y: 6 })).toBe(0); // nearly east snaps to east
  });
  it('gives nothing for the origin cell itself', () => {
    expect(aimAngleDeg(o, o)).toBeUndefined();
  });
});
