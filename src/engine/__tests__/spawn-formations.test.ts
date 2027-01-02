import { describe, expect, it } from 'vitest';
import { computeSpawnFormation, type SpawnFormation } from '../spawn-formations';

describe('spawn-formations', () => {
  const formations: SpawnFormation[] = ['cluster', 'line', 'ambush', 'flank'];

  it('returns empty array for count <= 0', () => {
    expect(computeSpawnFormation({ count: 0, formation: 'cluster' })).toEqual([]);
    expect(computeSpawnFormation({ count: -3, formation: 'line' })).toEqual([]);
  });

  it.each(formations)('returns unique, in-bounds, collision-free coordinates for %s', (formation) => {
    const occupied = [
      { x: 4, y: 6 },
      { x: 14, y: 6 },
      { x: 14, y: 5 },
      { x: 14, y: 7 },
    ];
    const pts = computeSpawnFormation({
      count: 6,
      formation,
      cols: 20,
      rows: 12,
      occupied,
      partyAnchor: { x: 4, y: 6 },
    });

    expect(pts).toHaveLength(6);
    const keys = new Set(pts.map((p) => `${p.x},${p.y}`));
    expect(keys.size).toBe(6);

    const occupiedKeys = new Set(occupied.map((p) => `${p.x},${p.y}`));
    for (const p of pts) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThan(20);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThan(12);
      expect(occupiedKeys.has(`${p.x},${p.y}`)).toBe(false);
    }
  });

  it('places line formation in a vertical column when space is open', () => {
    const pts = computeSpawnFormation({
      count: 4,
      formation: 'line',
      cols: 20,
      rows: 12,
      partyAnchor: { x: 3, y: 6 },
    });
    const xs = new Set(pts.map((p) => p.x));
    expect(xs.size).toBe(1);
    expect(pts[0]!.x).toBeGreaterThan(10);
  });

  it('places ambush formation surrounding the party anchor on multiple sides', () => {
    const anchor = { x: 10, y: 6 };
    const pts = computeSpawnFormation({
      count: 4,
      formation: 'ambush',
      cols: 20,
      rows: 12,
      partyAnchor: anchor,
      occupied: [anchor],
    });
    expect(pts.some((p) => p.x > anchor.x)).toBe(true);
    expect(pts.some((p) => p.x < anchor.x)).toBe(true);
    expect(pts.some((p) => p.y > anchor.y)).toBe(true);
    expect(pts.some((p) => p.y < anchor.y)).toBe(true);
  });

  it('splits flank formation into top and bottom squads', () => {
    const pts = computeSpawnFormation({
      count: 4,
      formation: 'flank',
      cols: 20,
      rows: 12,
      partyAnchor: { x: 4, y: 6 },
    });
    const topSquad = pts.filter((p) => p.y <= 3);
    const botSquad = pts.filter((p) => p.y >= 8);
    expect(topSquad.length).toBe(2);
    expect(botSquad.length).toBe(2);
  });
});
