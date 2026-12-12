/**
 * Rules that must hold after every action. Pure: snapshots in, failures out. A failure is either `broken` (fails the run)
 * or a `gap`: a rule the app is known not to apply, reported with its seed but not failing (see README).
 */
import { checkInvariants } from '../../../src/engine/auto-dm';
import { resolveConditionRollMode } from '../../../src/engine/conditions';
import type { ConsoleLine } from '../../../src/state/useSheetStore';
import type { RawCharacterState } from '../../../src/types/character';
import type { CombatEncounterState, CombatantNode } from '../../../src/types/combat';
import type { Activity } from '../../../src/types/compendium';

export interface Snapshot {
  encounter: CombatEncounterState;
  sheets: Record<string, RawCharacterState>;
}

export interface Failure {
  rule: string;
  message: string;
}

export interface ActionInfo {
  kind: 'attack' | 'save' | 'heal' | 'cast' | 'move' | 'advance' | 'beat' | 'death_save' | 'concentration';
  actorId?: string;
  targetIds?: string[];
  /** Console lines this action produced, oldest first. */
  lines: ConsoleLine[];
  /** The one resource the actor's sheet must lose (nothing else may change on any sheet). */
  spend?: { poolId: string; amount: number } | null;
  /** The activity used against targets (for damage bounds). `damageFormula` is what the app was told to roll. */
  activity?: Activity;
  /** Concentration spell this action cast. */
  concentration?: string;
}

const DAMAGE_LINE = /^(.+?) → (.+?) \(.+?\)[^\n]*? for (\d+) dmg/;

/** What the log says each target took. */
export function damageByTarget(lines: ConsoleLine[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of lines) {
    const m = DAMAGE_LINE.exec(l.text);
    if (m?.[2]) out.set(m[2], (out.get(m[2]) ?? 0) + Number(m[3]));
  }
  return out;
}

export const totalHp = (c: CombatantNode): number => c.hp.current + c.hp.temp;

export function concentrationNames(enc: CombatEncounterState, id: string): string[] {
  return [...new Set(enc.activeEffects.filter((e) => e.isConcentration && e.sourceCombatantId === id).map((e) => e.name))];
}

/** Lowest and highest total a dice formula can roll. */
export function diceBounds(formula: string, crit = false): { min: number; max: number } {
  let min = 0;
  let max = 0;
  for (const m of formula.replace(/\s+/g, '').matchAll(/([+-]?)(\d*)d(\d+)|([+-]?\d+)/g)) {
    if (m[3]) {
      const n = Number(m[2] || 1) * (crit ? 2 : 1);
      const sign = m[1] === '-' ? -1 : 1;
      min += sign > 0 ? n : -n * Number(m[3]);
      max += sign > 0 ? n * Number(m[3]) : -n;
    } else {
      min += Number(m[4]);
      max += Number(m[4]);
    }
  }
  return { min: Math.max(0, min), max: Math.max(0, max) };
}

/** Immunity, resistance and vulnerability as the rules say it, from the target's statblock. */
export function throughDefenses(raw: number, type: string | undefined, target: CombatantNode): number {
  const t = (type ?? '').toLowerCase().trim();
  const has = (list: string[] | undefined) => t !== '' && (list ?? []).some((x) => x.toLowerCase().includes(t));
  if (has(target.monsterMeta?.immunities)) return 0;
  if (has(target.monsterMeta?.resistances)) return Math.floor(raw / 2);
  if (has(target.monsterMeta?.vulnerabilities)) return raw * 2;
  return raw;
}

/** Holds at any moment. */
export function checkState(s: Snapshot): Failure[] {
  const out: Failure[] = [];
  const bad = (rule: string, message: string) => out.push({ rule, message });
  for (const c of s.encounter.combatants) {
    if (c.hp.current < 0 || c.hp.current > c.hp.max || c.hp.temp < 0 || !Number.isInteger(c.hp.current)) bad('hp_bounds', `${c.name}: hp ${c.hp.current}/${c.hp.max}, temp ${c.hp.temp}`);
    const sheet = c.kind === 'pc' ? s.sheets[c.id] : undefined;
    if (sheet && (sheet.hp.current !== c.hp.current || sheet.hp.temp !== c.hp.temp)) bad('sheet_matches_token', `${c.name}: the sheet says ${sheet.hp.current} hp (temp ${sheet.hp.temp}), the token says ${c.hp.current} (temp ${c.hp.temp})`);
    const held = concentrationNames(s.encounter, c.id);
    if (held.length > 1) bad('one_concentration', `${c.name} concentrates on ${held.join(' and ')}`);
  }
  for (const sheet of Object.values(s.sheets)) {
    if (sheet.hp.current < 0 || sheet.hp.current > sheet.hp.max) bad('hp_bounds', `${sheet.name} (sheet): hp ${sheet.hp.current}/${sheet.hp.max}`);
    for (const r of sheet.resources) if (r.current < 0 || r.current > r.max) bad('resource_bounds', `${sheet.name}: ${r.id} ${r.current}/${r.max}`);
  }
  const n = s.encounter.combatants.length;
  if (n > 0 && (s.encounter.activeTurnIndex < 0 || s.encounter.activeTurnIndex >= n)) bad('turn_index', `turn index ${s.encounter.activeTurnIndex} of ${n}`);
  return out;
}

export function checkAction(before: Snapshot, after: Snapshot, a: ActionInfo): Failure[] {
  const out: Failure[] = [...checkState(after)];
  const bad = (rule: string, message: string) => out.push({ rule, message });
  const enc0 = before.encounter;
  const enc1 = after.encounter;
  const node = (enc: CombatEncounterState, id: string) => enc.combatants.find((c) => c.id === id);
  const actor = a.actorId ? node(enc0, a.actorId) : undefined;
  const acting = a.kind === 'attack' || a.kind === 'save' || a.kind === 'cast' || a.kind === 'heal' || a.kind === 'move';
  if (actor && acting && actor.hp.current <= 0) bad('down_creature_acted', `${actor.name} used ${a.activity?.name ?? a.kind} at 0 hp`);
  out.push(...checkInvariants(enc0, enc1, { type: 'tick' }).map((f) => ({ rule: f.invariant, message: f.message })));
  if (a.kind === 'advance') {
    out.push(...checkInvariants(enc0, enc1, { type: 'advance' }).map((f) => ({ rule: f.invariant, message: f.message })));
    const next = enc1.combatants[enc1.activeTurnIndex];
    if (next && Object.values(next.turnEconomyUsed).some(Boolean)) bad('economy_reset', `${next.name} starts the turn with an action already used`);
  }

  // hit points: only targets change, and by exactly what the log says
  const reported = damageByTarget(a.lines);
  const targets = new Set(a.targetIds ?? []);
  const harmful = a.kind === 'attack' || a.kind === 'save';
  for (const b of enc0.combatants) {
    const c = node(enc1, b.id);
    if (!c) continue;
    const delta = totalHp(b) - totalHp(c);
    // a heal with no target picked lands on the actor
    const mayChange = targets.has(b.id) || (a.kind === 'heal' && targets.size === 0 && b.id === a.actorId) || a.kind === 'death_save' || a.kind === 'beat';
    if (delta !== 0 && !mayChange) bad('untargeted_hp_changed', `${b.name}'s hp changed by ${-delta} and they were not a target`);
    if (harmful && targets.has(b.id)) {
      const said = reported.get(b.name) ?? 0;
      out.push(...checkInvariants(enc0, enc1, { type: 'damage', targetId: b.id, reportedByCard: null, reportedByText: said }).map((f) => ({ rule: f.invariant, message: f.message })));
      const formula = a.activity?.damageFormula;
      if (said > 0 && formula) {
        const crit = a.lines.some((l) => l.text.includes(`→ ${b.name} (`) && l.tone === 'crit');
        const { min, max } = diceBounds(formula, crit);
        // a passed save halves (or cancels) before the defences
        const low = a.kind === 'save' ? 0 : throughDefenses(min, a.activity?.damageType, b);
        const high = throughDefenses(max, a.activity?.damageType, b);
        if (said < low || said > high) bad('damage_after_defenses', `${b.name} took ${said} ${a.activity?.damageType ?? ''} from ${a.activity?.name} (${formula}${crit ? ', crit' : ''}); possible after defences: ${low}-${high}`);
      }
    }
    if (a.kind === 'heal' && delta > 0) bad('heal_lowered_hp', `${b.name} lost ${delta} hp to a heal`);
  }

  // an attack or save left a line, and the attacker's own conditions set the roll mode
  if (harmful && actor) {
    const mine = a.lines.filter((l) => l.text.startsWith(`${actor.name} → `));
    if (mine.length === 0 && !a.lines.some((l) => l.tone === 'warn')) bad('attack_has_card', `${actor.name}'s ${a.activity?.name} produced no line in the log`);
    if (a.kind === 'attack') {
      const want = resolveConditionRollMode(actor.conditions, 'attack', undefined, 'normal').mode;
      for (const l of mine) {
        const cover = l.card?.notes?.some((n) => /cover|obscured|long range|wall|door/i.test(n));
        if (l.card && !cover && l.card.mode !== want) bad('condition_roll_mode', `${actor.name} [${actor.conditions.join(', ')}] rolled ${l.card.mode}, expected ${want}`);
      }
    }
  }

  // slots and uses: exactly the expected one goes, once
  for (const [id, s0] of Object.entries(before.sheets)) {
    const s1 = after.sheets[id];
    if (!s1) continue;
    for (const r of s0.resources) {
      const now = s1.resources.find((x) => x.id === r.id)?.current ?? 0;
      const want = id === a.actorId && a.spend?.poolId === r.id ? a.spend.amount : 0;
      if (r.current - now !== want) bad('resource_spend', `${s0.name}: ${r.id} went ${r.current} -> ${now}, expected to spend ${want}`);
    }
  }

  if (a.concentration && a.actorId) {
    const held = concentrationNames(enc1, a.actorId);
    if (held.length !== 1 || held[0] !== a.concentration) bad('concentration_replaced', `after casting ${a.concentration}, ${actor?.name} holds [${held.join(', ')}]`);
  }
  return out;
}
