/**
 * What a hero does on its turn. Pure: randomness only through `rng`. Order: help a downed ally, patch itself up, keep a
 * concentration spell going (when the scenario asks), the strongest attack or save spell it can reach with, walk closer,
 * Dodge. It never does any hit, damage or save math: it only picks which app action to use.
 */
import { activityRangeFeet, approachesToFoes, areaCatch, distanceFeet, occupiedCells, reachableCells } from '../../table-cli/src/movement';
import { checkLineOfSightAndCover } from '../../../src/engine/vtt-aoe';
import { throughDefenses } from './checks';
import type { Rng } from '../../../src/engine/dice';
import type { ResolvedActivity, RawCharacterState } from '../../../src/types/character';
import type { CombatEncounterState, CombatantNode } from '../../../src/types/combat';

export type Cell = { x: number; y: number };

export type HeroDecision =
  | { kind: 'use'; activity: ResolvedActivity; targetIds: string[]; move?: Cell; slotLevel?: number; note: string }
  | { kind: 'move'; move: Cell; note: string }
  | { kind: 'dodge'; note: string };

export interface HeroView {
  me: CombatantNode;
  sheet: RawCharacterState;
  activities: ResolvedActivity[];
  enc: CombatEncounterState;
  speedFeet: number;
  /** Allies at 0 hp who are neither dead nor stable. */
  dying: CombatantNode[];
  concentratingOn: string | null;
  concentrationCycle?: string[];
  upcastHigh?: boolean;
  /** Any attack or save that reaches, not only the strongest: more damage types get used. */
  mixActions?: boolean;
}

/** "Cast Bless (1)" and "Bless" are the same spell. */
export function spellName(a: ResolvedActivity): string {
  return a.name.replace(/^Cast /, '').replace(/ \(\d\)$/, '');
}

/** The level of the slot to spend, or null when the activity needs one and none is left. 0 = costs no slot. */
export function slotFor(a: ResolvedActivity, sheet: RawCharacterState, high: boolean): number | null {
  if (!a.resourceCost) return 0;
  const base = /^spell_slot_(\d)$/.exec(a.resourceCost.poolId);
  if (!base) return (sheet.resources.find((r) => r.id === a.resourceCost?.poolId)?.current ?? 0) >= a.resourceCost.amount ? 0 : null;
  const levels = sheet.resources
    .map((r) => ({ level: Number(/^spell_slot_(\d)$/.exec(r.id)?.[1] ?? 0), left: r.current }))
    .filter((r) => r.level >= Number(base[1]) && r.left > 0)
    .map((r) => r.level)
    .sort((x, y) => (high ? y - x : x - y));
  return levels[0] ?? null;
}

/** Average of a dice formula like "8d6" or "1d8 + 3". */
export function average(formula: string): number {
  let total = 0;
  for (const m of formula.replace(/\s+/g, '').matchAll(/([+-]?)(\d*)d(\d+)|([+-]?\d+)/g)) {
    if (m[3]) total += (m[1] === '-' ? -1 : 1) * Number(m[2] || 1) * ((Number(m[3]) + 1) / 2);
    else total += Number(m[4]);
  }
  return total;
}

const isAttack = (a: ResolvedActivity) => a.computedAttackBonus !== null && Boolean(a.computedDamage ?? a.damageFormula);
const isSave = (a: ResolvedActivity) => a.computedAttackBonus === null && a.computedSaveDc !== null && Boolean(a.damageFormula);
const isHeal = (a: ResolvedActivity) => a.type === 'heal';
const isAutoHit = (a: ResolvedActivity) => a.autoHit === true && Boolean(a.damageFormula);

function standAt(me: CombatantNode, at: Cell): CombatantNode {
  return { ...me, x: at.x, y: at.y };
}

const clearShot = (me: CombatantNode, t: CombatantNode, enc: CombatEncounterState) =>
  !checkLineOfSightAndCover(me, t, { ...enc, map: enc.map ? { ...enc.map, fogCells: [] } : enc.map }).obscuredOrCover;

/** Where to stand to have `target` within `range` feet with nothing in the way: null = not this turn, undefined = here. */
function reachTo(view: HeroView, target: CombatantNode, range: number): Cell | null | undefined {
  const here = distanceFeet(view.me, target, view.enc);
  if (here !== null && here <= range && clearShot(view.me, target, view.enc)) return undefined;
  const plan = approachesToFoes(view.me, [target], view.enc, view.speedFeet, range).get(target.id);
  return plan?.kind === 'move' && !plan.dash && clearShot(standAt(view.me, plan.to), target, view.enc) ? plan.to : null;
}

/** Weapon attacks in one Attack action (Extra Attack). The app has no button for it: a player just clicks again. */
export function attacksPerAction(sheet: RawCharacterState): number {
  const level = (name: string) => sheet.classes.find((c) => c.className === name)?.level ?? 0;
  const fighter = level('Fighter');
  if (fighter >= 5) return fighter >= 20 ? 4 : fighter >= 11 ? 3 : 2;
  return ['Barbarian', 'Monk', 'Paladin', 'Ranger'].some((n) => level(n) >= 5) ? 2 : 1;
}

/** An attack that is not a spell. */
export const isWeaponAttack = (a: ResolvedActivity): boolean => isAttack(a) && a.spellLevel === undefined && !a.spellMeta;

export function decideHeroTurn(view: HeroView, rng: Rng): HeroDecision {
  const { me, enc, sheet, activities } = view;
  const foes = enc.combatants.filter((c) => c.kind !== 'pc' && !c.hidden && c.hp.current > 0);
  const usable = activities.flatMap((a) => {
    const slot = slotFor(a, sheet, Boolean(view.upcastHigh));
    return slot === null || a.actionEconomy === 'reaction' ? [] : [{ a, slot }];
  });
  const use = (o: { a: ResolvedActivity; slot: number }, targetIds: string[], move: Cell | undefined, note: string): HeroDecision => ({
    kind: 'use',
    activity: o.a,
    targetIds,
    ...(move ? { move } : {}),
    ...(o.slot > 0 ? { slotLevel: o.slot } : {}),
    note,
  });

  // 1. a dying ally
  for (const ally of view.dying) {
    for (const o of usable.filter((x) => isHeal(x.a) && x.a.spellLevel !== undefined)) {
      const at = reachTo(view, ally, Math.max(5, activityRangeFeet(o.a)));
      if (at !== null) return use(o, [ally.id], at, `${spellName(o.a)} on ${ally.name}, who is down`);
    }
  }
  // 2. itself, when badly hurt (no target picked, the way the button is clicked on a sheet)
  if (me.hp.current * 3 < me.hp.max) {
    const own = usable.find((x) => isHeal(x.a) && x.a.spellLevel === undefined);
    if (own) return use(own, [], undefined, `${own.a.name} on itself`);
  }
  // 3. concentration, when the scenario asks for it
  const cycle = view.concentrationCycle ?? [];
  if (cycle.length > 0 && (!view.concentratingOn || enc.round % 2 === 0)) {
    const next = cycle.indexOf(view.concentratingOn ?? '') + 1;
    for (let i = 0; i < cycle.length; i++) {
      const wanted = cycle[(next + i) % cycle.length];
      if (wanted === view.concentratingOn) continue;
      const o = usable.find((x) => x.a.concentration && spellName(x.a) === wanted);
      if (!o) continue;
      const targets = isSave(o.a) ? foes.filter((f) => (distanceFeet(me, f, enc) ?? 999) <= 15).map((f) => f.id) : [me.id];
      if (targets.length > 0) return use(o, targets, undefined, `concentrate on ${wanted}`);
    }
  }

  // 4. the strongest thing that reaches a foe
  let best: { score: number; decision: HeroDecision }[] = [];
  const all: typeof best = [];
  for (const o of usable.filter((x) => isAttack(x.a) || isSave(x.a) || isAutoHit(x.a))) {
    // don't drop a spell that is being held for another one
    if (view.concentratingOn && o.a.concentration) continue;
    const dmg = average(o.a.computedDamage ?? o.a.damageFormula ?? '');
    const range = activityRangeFeet(o.a);
    const area = isSave(o.a) ? areaCatch(me, o.a, foes, enc) : null;
    const options: Array<{ targetIds: string[]; move?: Cell; aim: string }> = [];
    if (isAutoHit(o.a)) {
      // darts are spread over the two weakest foes in range
      const near = foes.filter((f) => (distanceFeet(me, f, enc) ?? 999) <= range && clearShot(me, f, enc)).sort((x, y) => x.hp.current - y.hp.current).slice(0, 2);
      if (near.length > 0) options.push({ targetIds: near.map((c) => c.id), aim: near.map((c) => c.name).join(', ') });
    } else if (area) options.push({ targetIds: area.caught.map((c) => c.id), aim: area.caught.map((c) => c.name).join(', ') });
    else {
      for (const f of foes) {
        const at = reachTo(view, f, range);
        if (at !== null) options.push({ targetIds: [f.id], ...(at ? { move: at } : {}), aim: f.name });
      }
    }
    for (const opt of options) {
      // a walk costs a little, so two equal choices prefer standing still
      // what gets through: a player stops throwing fire at a creature that is immune to it
      const through = opt.targetIds.reduce((n, id) => {
        const foe = foes.find((f) => f.id === id);
        // automatic hits are divided between the targets, not dealt to each
        return n + (foe ? throughDefenses(Math.floor(isAutoHit(o.a) ? dmg / opt.targetIds.length : dmg), o.a.damageType, foe) : 0);
      }, 0);
      const score = through - (opt.move ? 0.1 : 0);
      const decision = use(o, opt.targetIds, opt.move, `${spellName(o.a)} on ${opt.aim}`);
      all.push({ score, decision });
      if (!best[0] || score > best[0].score) best = [{ score, decision }];
      else if (score === best[0].score) best.push({ score, decision });
    }
  }
  if (view.mixActions) best = all;
  const pick = best[Math.min(best.length - 1, Math.floor(rng() * best.length))];
  if (pick) return pick.decision;

  // 5. walk toward the nearest foe
  const nearest = [...foes].sort((a, b) => (distanceFeet(me, a, enc) ?? 999) - (distanceFeet(me, b, enc) ?? 999))[0];
  if (nearest) {
    const taken = occupiedCells(me, enc);
    let to: Cell | null = null;
    let close = distanceFeet(me, nearest, enc) ?? 999;
    for (const k of reachableCells(me, enc, view.speedFeet).keys()) {
      if (taken.has(k)) continue;
      const [x, y] = k.split(',').map(Number) as [number, number];
      const d = distanceFeet(standAt(me, { x, y }), nearest, enc) ?? 999;
      if (d < close) {
        close = d;
        to = { x, y };
      }
    }
    if (to) return { kind: 'move', move: to, note: `walk toward ${nearest.name}` };
  }
  return { kind: 'dodge', note: nearest ? 'nothing reaches' : 'no foe to see' };
}
