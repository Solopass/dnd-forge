import { describe, expect, it } from 'vitest';
import { computeVisibleCells, computeVisionField, parseDarkvisionFeet } from '../vtt-vision';
import { lightFromEquipment } from '../light-sources';
import { clampGroupMove, membersInBox } from '../group-move';
import type { CombatantNode, TerrainCell } from '../../types/combat';

function token(id: string, x: number, y: number, extra: Partial<CombatantNode> = {}): CombatantNode {
  return {
    id,
    name: id,
    kind: 'pc',
    x,
    y,
    visionFeet: 60,
    initiative: 10,
    dexModifier: 0,
    ac: 10,
    hp: { current: 10, max: 10, temp: 0 },
    conditions: [],
    turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    ...extra,
  };
}

describe('computeVisionField', () => {
  it('ambient bright matches plain line-of-sight vision', () => {
    const pc = token('pc', 2, 2, { visionFeet: 30 });
    const walls: TerrainCell[] = [{ x: 4, y: 2, kind: 'wall' }];
    const field = computeVisionField([pc], 12, 12, 5, walls);
    expect(field.visible).toEqual(computeVisibleCells([pc], 12, 12, 5, walls));
    expect(field.dim.size).toBe(0);
    expect(field.visible.has('4,2')).toBe(true);
    expect(field.visible.has('5,2')).toBe(false);
  });

  it('ambient dark: a viewer without light or darkvision sees nothing', () => {
    const pc = token('pc', 5, 5);
    const field = computeVisionField([pc], 12, 12, 5, [], { ambient: 'dark' });
    expect(field.visible.size).toBe(0);
  });

  it('a map light lights cells in line of sight, bright near it and dim further out', () => {
    const pc = token('pc', 1, 5);
    const lights = [{ id: 'l1', x: 4, y: 5, brightFeet: 5, dimFeet: 15 }];
    const field = computeVisionField([pc], 14, 12, 5, [], { ambient: 'dark', lights });
    expect(field.visible.has('4,5')).toBe(true);
    expect(field.dim.has('4,5')).toBe(false); // bright at the source
    expect(field.visible.has('7,5')).toBe(true); // 3 cells out: dim ring
    expect(field.dim.has('7,5')).toBe(true);
    expect(field.visible.has('9,5')).toBe(false); // beyond the dim radius
  });

  it('walls block map light', () => {
    const pc = token('pc', 1, 5);
    const walls: TerrainCell[] = [{ x: 6, y: 5, kind: 'wall' }];
    const lights = [{ id: 'l1', x: 4, y: 5, brightFeet: 20, dimFeet: 0 }];
    const field = computeVisionField([pc], 14, 12, 5, walls, { ambient: 'dark', lights });
    expect(field.visible.has('6,5')).toBe(true); // the wall face
    expect(field.visible.has('7,5')).toBe(false); // behind the wall (also out of the light's sight)
  });

  it('a closed door stops light, an open one lets it through', () => {
    const pc = token('pc', 1, 5);
    const lights = [{ id: 'l1', x: 8, y: 5, brightFeet: 40, dimFeet: 0 }];
    const closed: TerrainCell[] = [{ x: 5, y: 5, kind: 'door', doorOpen: false }];
    const open: TerrainCell[] = [{ x: 5, y: 5, kind: 'door', doorOpen: true }];
    expect(computeVisionField([pc], 14, 12, 5, closed, { ambient: 'dark', lights }).visible.has('7,5')).toBe(false);
    expect(computeVisionField([pc], 14, 12, 5, open, { ambient: 'dark', lights }).visible.has('7,5')).toBe(true);
  });

  it('a token light lights the map, a hidden token light does not', () => {
    const pc = token('pc', 2, 2);
    const lit = token('torch', 3, 2, { kind: 'npc', lightBrightFeet: 20, lightDimFeet: 20 });
    expect(computeVisionField([pc, lit], 12, 12, 5, [], { ambient: 'dark' }).visible.has('4,2')).toBe(true);
    const hidden = { ...lit, hidden: true };
    expect(computeVisionField([pc, hidden], 12, 12, 5, [], { ambient: 'dark' }).visible.size).toBe(0);
  });

  it('darkvision reads darkness as dim and dim light as bright', () => {
    const pc = token('pc', 5, 5, { darkvisionFeet: 30 });
    const dark = computeVisionField([pc], 14, 12, 5, [], { ambient: 'dark' });
    expect(dark.visible.has('8,5')).toBe(true); // 3 cells = 15 ft
    expect(dark.dim.has('8,5')).toBe(true);
    expect(dark.visible.has('12,5')).toBe(false); // beyond 30 ft
    const dimmed = computeVisionField([pc], 14, 12, 5, [], { ambient: 'dim' });
    expect(dimmed.dim.has('8,5')).toBe(false); // bright to darkvision
    expect(dimmed.dim.has('12,5')).toBe(true); // out of darkvision: plain dim
  });

  it('reads darkvision from monster senses text', () => {
    expect(parseDarkvisionFeet('darkvision 60 ft., passive Perception 14')).toBe(60);
    expect(parseDarkvisionFeet('Superior Darkvision 120 ft.')).toBe(120);
    expect(parseDarkvisionFeet('passive Perception 10')).toBe(0);
    const summon = token('wolf', 5, 5, { kind: 'summon', monsterMeta: { ac: 11, hp: 10, dexModifier: 0, senses: 'darkvision 30 ft.' } });
    expect(computeVisionField([summon], 14, 12, 5, [], { ambient: 'dark' }).visible.has('7,5')).toBe(true);
  });

  it('computes a 40x40 map with 10 lights and several viewers', () => {
    const viewers = Array.from({ length: 5 }, (_, i) =>
      token(`pc${i}`, 5 + i * 6, 20, { darkvisionFeet: 60, visionFeet: 120 })
    );
    const lights = Array.from({ length: 10 }, (_, i) => ({
      id: `l${i}`,
      x: 3 + i * 4,
      y: 10 + (i % 3) * 8,
      brightFeet: 40,
      dimFeet: 40,
    }));
    const walls: TerrainCell[] = Array.from({ length: 30 }, (_, i) => ({ x: 20, y: i, kind: 'wall' as const }));
    const field = computeVisionField(viewers, 40, 40, 5, walls, { ambient: 'dark', lights });
    expect(field.visible.size).toBeGreaterThan(100);
    // the same inputs hit the cache (cloned so callers cannot mutate cached sets)
    expect(computeVisionField(viewers, 40, 40, 5, walls, { ambient: 'dark', lights })).toStrictEqual(field);
  });
});

describe('lightFromEquipment', () => {
  it('returns the widest SRD light the character carries', () => {
    expect(lightFromEquipment([{ name: 'Rope' }])).toBeNull();
    expect(lightFromEquipment([{ name: 'Candle' }])).toMatchObject({ brightFeet: 5, dimFeet: 5 });
    expect(lightFromEquipment([{ name: 'Candle' }, { name: 'Torch' }])).toMatchObject({
      label: 'Torch',
      brightFeet: 20,
      dimFeet: 20,
    });
    expect(lightFromEquipment([{ name: 'Torch' }, { name: 'Lantern, Hooded' }])).toMatchObject({
      brightFeet: 30,
      dimFeet: 30,
    });
    expect(lightFromEquipment([{ name: 'Lamp' }])).toMatchObject({ brightFeet: 15, dimFeet: 30 });
  });
});

describe('group move', () => {
  const members = [
    { id: 'a', x: 1, y: 1, span: 1 },
    { id: 'b', x: 4, y: 2, span: 2 },
  ];
  it('keeps the group on the grid', () => {
    expect(clampGroupMove(members, -5, -5, 10, 8)).toEqual({ dx: -1, dy: -1 });
    expect(clampGroupMove(members, 20, 20, 10, 8)).toEqual({ dx: 4, dy: 4 });
    expect(clampGroupMove(members, 2, 1, 10, 8)).toEqual({ dx: 2, dy: 1 });
    expect(clampGroupMove([], 3, 3, 10, 8)).toEqual({ dx: 0, dy: 0 });
  });
  it('selects tokens inside a drag box, large tokens by any cell', () => {
    expect(membersInBox(members, { x0: 0, y0: 0, x1: 2, y1: 2 })).toEqual(['a']);
    expect(membersInBox(members, { x0: 5, y0: 3, x1: 9, y1: 6 })).toEqual(['b']);
    expect(membersInBox(members, { x0: 0, y0: 0, x1: 9, y1: 9 })).toEqual(['a', 'b']);
  });
});
