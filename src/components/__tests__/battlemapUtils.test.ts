import { describe, expect, it } from 'vitest';
import type { CombatantNode } from '../../types/combat';
import {
  CELL_PX,
  LIGHT_BRUSHES,
  MIN_ZOOM,
  getInitials,
  getTokenColor,
} from '../battlemap/battlemapUtils';

function makeNode(overrides: Partial<CombatantNode>): CombatantNode {
  return {
    id: 'n1',
    name: 'Test',
    kind: 'monster',
    initiative: 10,
    dexModifier: 0,
    hp: { current: 10, max: 10, temp: 0 },
    ac: 10,
    conditions: [],
    turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    ...overrides,
  };
}

describe('battlemapUtils', () => {
  it('returns explicit tokenColor first, then defaults by kind', () => {
    expect(getTokenColor(makeNode({ tokenColor: '#ff0000', kind: 'pc' }))).toBe('#ff0000');
    expect(getTokenColor(makeNode({ kind: 'pc' }))).toBe('var(--accent-blue-dark)');
    expect(getTokenColor(makeNode({ kind: 'summon' }))).toBe('var(--accent-purple-dark)');
    expect(getTokenColor(makeNode({ kind: 'npc' }))).toBe('var(--accent-amber-dark)');
    expect(getTokenColor(makeNode({ kind: 'monster' }))).toBe('var(--accent-red-dark)');
  });

  it('extracts initials for single-word and multi-word names', () => {
    expect(getInitials('Goblin')).toBe('GO');
    expect(getInitials('Red Dragon')).toBe('RD');
    expect(getInitials('  Aria   Storm  ')).toBe('AS');
    expect(getInitials('X')).toBe('X');
  });

  it('exposes valid layout and light brush constants', () => {
    expect(CELL_PX).toBe(50);
    expect(MIN_ZOOM).toBe(0.25);
    expect(LIGHT_BRUSHES.length).toBeGreaterThanOrEqual(4);
    expect(LIGHT_BRUSHES.every((b) => b.bright > 0 && b.dim > 0)).toBe(true);
  });
});
