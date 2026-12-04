/** Pure grid helpers for the AI seat: where a token can walk and which targets it can see and reach. */
import { sizeToGridCells } from '../../../src/engine/dm-tools';
import { measureGridDistanceFeet, parseAoeFromActivity, parseAttackRangeFeet } from '../../../src/engine/vtt-aoe';
import { computeVisionField, visionOptionsOf } from '../../../src/engine/vtt-vision';
import type { ResolvedActivity } from '../../../src/types/character';
import type { CombatEncounterState, CombatantNode } from '../../../src/types/combat';

export interface Grid {
  cols: number;
  rows: number;
  gridFeet: number;
}

export function gridOf(enc: CombatEncounterState): Grid | null {
  const m = enc.map;
  if (!m || m.cols <= 0 || m.rows <= 0) return null;
  return { cols: m.cols, rows: m.rows, gridFeet: Math.max(1, m.gridFeet || 5) };
}

export function hasPosition(c: Pick<CombatantNode, 'x' | 'y'>): boolean {
  return typeof c.x === 'number' && typeof c.y === 'number';
}

const key = (x: number, y: number) => `${x},${y}`;

/** Cells a token may walk to this turn: cost in cells, walls and closed doors block, difficult ground and water cost double. */
export function reachableCells(me: CombatantNode, enc: CombatEncounterState, speedFeet: number): Map<string, number> {
  const out = new Map<string, number>();
  const grid = gridOf(enc);
  if (!grid || !hasPosition(me)) return out;
  const budget = Math.floor(speedFeet / grid.gridFeet);
  const blocked = new Set<string>();
  const slow = new Set<string>();
  for (const t of enc.map?.terrainCells ?? []) {
    if (t.kind === 'wall' || (t.kind === 'door' && !t.doorOpen)) blocked.add(key(t.x, t.y));
    else if (t.kind === 'difficult' || t.kind === 'water') slow.add(key(t.x, t.y));
  }
  // other creatures block the way; party members can be walked through
  for (const c of enc.combatants) {
    if (c.id === me.id || !hasPosition(c) || c.kind === 'pc' || c.hp?.current === 0 || c.healthBand === 'down') continue;
    const span = sizeToGridCells(c.size);
    for (let dx = 0; dx < span; dx++) for (let dy = 0; dy < span; dy++) blocked.add(key((c.x ?? 0) + dx, (c.y ?? 0) + dy));
  }
  const start = key(me.x ?? 0, me.y ?? 0);
  out.set(start, 0);
  // small grid: relax until nothing improves
  const queue: Array<[number, number]> = [[me.x ?? 0, me.y ?? 0]];
  while (queue.length > 0) {
    const [cx, cy] = queue.shift() as [number, number];
    const base = out.get(key(cx, cy)) ?? 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (dx === 0 && dy === 0) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= grid.cols || ny >= grid.rows) continue;
        const k = key(nx, ny);
        if (blocked.has(k)) continue;
        const cost = base + (slow.has(k) ? 2 : 1);
        if (cost > budget) continue;
        const prev = out.get(k);
        if (prev !== undefined && prev <= cost) continue;
        out.set(k, cost);
        queue.push([nx, ny]);
      }
    }
  }
  return out;
}

/** Cells another creature stands on (nobody may end a move there). */
export function occupiedCells(me: CombatantNode, enc: CombatEncounterState): Set<string> {
  const out = new Set<string>();
  for (const c of enc.combatants) {
    if (c.id === me.id || !hasPosition(c)) continue;
    const span = sizeToGridCells(c.size);
    for (let dx = 0; dx < span; dx++) for (let dy = 0; dy < span; dy++) out.add(key((c.x ?? 0) + dx, (c.y ?? 0) + dy));
  }
  return out;
}

export interface MoveResult {
  /** Where the token ends up (null = stays put). */
  to: { x: number; y: number } | null;
  /** True when the wish could not be met exactly and the nearest reachable cell was used. */
  clamped: boolean;
}

/** The reachable, free cell closest to the wish (the wish itself when it is reachable). */
export function clampMove(me: CombatantNode, wish: { x: number; y: number }, enc: CombatEncounterState, speedFeet: number): MoveResult {
  const reach = reachableCells(me, enc, speedFeet);
  if (reach.size === 0) return { to: null, clamped: false };
  const taken = occupiedCells(me, enc);
  const mx = me.x ?? 0;
  const my = me.y ?? 0;
  const exact = key(wish.x, wish.y);
  if (reach.has(exact) && !taken.has(exact)) {
    return wish.x === mx && wish.y === my ? { to: null, clamped: false } : { to: { x: wish.x, y: wish.y }, clamped: false };
  }
  let best: { x: number; y: number; d: number; e: number; cost: number } | null = null;
  for (const [k, cost] of reach) {
    if (taken.has(k)) continue;
    const [sx, sy] = k.split(',').map(Number) as [number, number];
    const d = Math.max(Math.abs(sx - wish.x), Math.abs(sy - wish.y));
    const e = (sx - wish.x) ** 2 + (sy - wish.y) ** 2;
    if (!best || d < best.d || (d === best.d && (e < best.e || (e === best.e && cost < best.cost)))) best = { x: sx, y: sy, d, e, cost };
  }
  if (!best || (best.x === mx && best.y === my)) return { to: null, clamped: true };
  return { to: { x: best.x, y: best.y }, clamped: true };
}

/** Which of the other tokens can this token see from `at`? Without dynamic vision every token the DM shared is visible. */
export function canSee(me: CombatantNode, at: { x: number; y: number }, target: CombatantNode, enc: CombatEncounterState): boolean {
  if (target.hidden) return false;
  const grid = gridOf(enc);
  const map = enc.map;
  if (!grid || !map?.dynamicVision || !hasPosition(target)) return true;
  const viewer: CombatantNode = { ...me, x: at.x, y: at.y };
  const field = computeVisionField([viewer], grid.cols, grid.rows, grid.gridFeet, map.terrainCells ?? [], visionOptionsOf(map));
  const span = sizeToGridCells(target.size);
  for (let dx = 0; dx < span; dx++) for (let dy = 0; dy < span; dy++) if (field.visible.has(key((target.x ?? 0) + dx, (target.y ?? 0) + dy))) return true;
  return false;
}

export function distanceFeet(a: CombatantNode, b: CombatantNode, enc: CombatEncounterState): number | null {
  if (!hasPosition(a) || !hasPosition(b)) return null;
  return measureGridDistanceFeet(a, b, enc.map?.gridFeet ?? 5);
}

/** The longest distance an activity reaches, in feet (Infinity when it has no stated range and no position data is needed). */
export function activityRangeFeet(a: ResolvedActivity): number {
  const rangeText = a.spellMeta?.range;
  const spec = parseAttackRangeFeet({ name: a.name, description: a.description, ...(rangeText ? { range: rangeText } : {}) });
  const raw = spec.longFeet ?? spec.normalFeet;
  if (!Number.isFinite(raw)) {
    // "Self" with an area (a cone or a line from you): the area's size is the reach
    const aoe = parseAoeFromActivity({ name: a.name, description: a.description, ...(rangeText ? { range: rangeText } : {}) });
    return aoe ? aoe.radiusFeet : 5;
  }
  return raw;
}

/** "5", "30/120" or "120": the range as a player reads it. */
export function activityRangeText(a: ResolvedActivity): string {
  const rangeText = a.spellMeta?.range;
  const spec = parseAttackRangeFeet({ name: a.name, description: a.description, ...(rangeText ? { range: rangeText } : {}) });
  if (spec.longFeet !== undefined && Number.isFinite(spec.normalFeet)) return `${spec.normalFeet}/${spec.longFeet}`;
  return String(activityRangeFeet(a));
}

export interface ActivityArea {
  kind: 'sphere' | 'cone' | 'line' | 'cube';
  /** Radius (sphere), length (cone, line) or side (cube), in feet. */
  sizeFeet: number;
  /** `self`: the area starts at the caster (cones, lines, "Self" spells). `point`: the caster picks a spot within range. */
  origin: 'self' | 'point';
}

const EXPLICIT_SPHERE = /(\d+)[\s-]*(?:foot|ft\.?)[\s-]*(?:radius\s+)?(?:sphere|cylinder|emanation)|radius\s+of\s+\d+/i;

/**
 * The area an activity covers, read from its text the way the battlemap does (`parseAoeFromActivity`), or null for a
 * one-target activity. A bare "within 30 feet" is a range, not a sphere, so a sphere needs its own words ("20-foot-radius sphere").
 */
export function activityArea(a: ResolvedActivity): ActivityArea | null {
  const range = a.spellMeta?.range;
  const spec = { name: a.name, description: a.description, ...(range ? { range } : {}) };
  const aoe = parseAoeFromActivity(spec);
  if (!aoe) return null;
  if (aoe.kind === 'sphere' && !EXPLICIT_SPHERE.test(`${a.description ?? ''} ${range ?? ''}`)) return null;
  const self = /\bself\b/i.test(range ?? '') || aoe.kind === 'cone' || aoe.kind === 'line';
  return { kind: aoe.kind, sizeFeet: aoe.radiusFeet, origin: self ? 'self' : 'point' };
}

/** "15 ft cone from you" / "20 ft sphere" as the prompt and the rejection messages say it. */
export function areaText(area: ActivityArea): string {
  return `${area.sizeFeet} ft ${area.kind}${area.origin === 'self' ? ' from you' : ''}`;
}

/** What an area activity would catch if it were aimed now: the creature to name first, where the area starts, and every foe inside it. */
export interface AreaCatch {
  main: CombatantNode;
  centre: CombatantNode;
  caught: CombatantNode[];
}

/**
 * Which of these (visible, standing) foes an area activity would catch if cast from where `me` stands, using the same distance
 * approximation as the rules check: a cone, line or "Self" area covers every foe within its size of the caster (the nearest is the
 * main target); a sphere or cube is aimed at a foe in range and covers every foe within its size of that one (the aim that catches
 * most, then the nearest). Null when no foe would be caught.
 */
export function areaCatch(me: CombatantNode, activity: ResolvedActivity, foes: CombatantNode[], enc: CombatEncounterState): AreaCatch | null {
  const area = activityArea(activity);
  if (!area || !hasPosition(me)) return null;
  const within = (from: CombatantNode, c: CombatantNode, feet: number) => {
    const d = distanceFeet(from, c, enc);
    return d !== null && d <= feet;
  };
  const byDistance = (a: CombatantNode, b: CombatantNode) => (distanceFeet(me, a, enc) ?? 9999) - (distanceFeet(me, b, enc) ?? 9999);
  if (area.origin === 'self') {
    const caught = foes.filter((c) => within(me, c, area.sizeFeet)).sort(byDistance);
    const main = caught[0];
    return main ? { main, centre: me, caught } : null;
  }
  const range = activityRangeFeet(activity);
  let best: AreaCatch | null = null;
  for (const aim of [...foes].sort(byDistance)) {
    if (!within(me, aim, range)) continue;
    const caught = [aim, ...foes.filter((c) => c.id !== aim.id && within(aim, c, area.sizeFeet)).sort(byDistance)];
    if (!best || caught.length > best.caught.length) best = { main: aim, centre: aim, caught };
  }
  return best;
}

/** How a foe can be reached with a short-range attack this turn. */
export type Approach = { kind: 'now' } | { kind: 'move'; to: { x: number; y: number }; feet: number; dash: boolean } | { kind: 'none' };

/**
 * For each foe: is it in reach of an attack with this reach from where the token stands, or after the cheapest walk
 * (the walk that costs the fewest feet to a free cell within reach of it), or only after a Dash (double speed), or not this turn.
 */
export function approachesToFoes(me: CombatantNode, foes: CombatantNode[], enc: CombatEncounterState, speedFeet: number, reachFeet: number): Map<string, Approach> {
  const out = new Map<string, Approach>();
  const grid = gridOf(enc);
  if (!grid || !hasPosition(me)) return out;
  const taken = occupiedCells(me, enc);
  const plans = [
    { cells: reachableCells(me, enc, speedFeet), dash: false },
    { cells: reachableCells(me, enc, speedFeet * 2), dash: true },
  ];
  for (const foe of foes) {
    const now = distanceFeet(me, foe, enc);
    if (now !== null && now <= reachFeet) {
      out.set(foe.id, { kind: 'now' });
      continue;
    }
    let found: Approach = { kind: 'none' };
    for (const plan of plans) {
      let best: { x: number; y: number; cost: number; d: number; e: number } | null = null;
      for (const [k, cost] of plan.cells) {
        if (taken.has(k) || cost === 0) continue;
        const [x, y] = k.split(',').map(Number) as [number, number];
        const d = distanceFeet({ ...me, x, y }, foe, enc);
        if (d === null || d > reachFeet) continue;
        // fewest feet walked, then closest to the foe, then the straightest line from where the token stands, then the lowest cell
        const e = (x - (me.x ?? 0)) ** 2 + (y - (me.y ?? 0)) ** 2;
        const better = !best || cost !== best.cost ? !best || cost < best.cost : d !== best.d ? d < best.d : e !== best.e ? e < best.e : x !== best.x ? x < best.x : y < best.y;
        if (better) best = { x, y, cost, d, e };
      }
      if (best) {
        found = { kind: 'move', to: { x: best.x, y: best.y }, feet: best.cost * grid.gridFeet, dash: plan.dash };
        break;
      }
    }
    out.set(foe.id, found);
  }
  return out;
}
