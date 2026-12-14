/**
 * Rules that must hold after every action. Pure: snapshots in, failures out. A failure is either `broken` (fails the run)
 * or a `gap`: a rule the app is known not to apply, reported with its seed but not failing (see README).
 */
import { isRangedAttack, measureGridDistanceFeet } from '../../../src/engine/vtt-aoe';
import { checkInvariants } from '../../../src/engine/auto-dm';
import { resolveConditionRollMode } from '../../../src/engine/conditions';
import type { ConsoleLine } from '../../../src/state/useSheetStore';
import type { RawCharacterState } from '../../../src/types/character';
import type { CombatEncounterState, CombatantNode } from '../../../src/types/combat';
import type { Activity } from '../../../src/types/compendium';
import type { DiceRollResult } from '../../../src/engine/dice';
import type { Defenses } from '../../../src/engine/target-combat';

export interface Snapshot {
  encounter: CombatEncounterState;
  sheets: Record<string, RawCharacterState>;
}

export interface Failure {
  rule: string;
  message: string;
}

export interface ActionInfo {
  kind: 'attack' | 'save' | 'auto' | 'heal' | 'cast' | 'move' | 'advance' | 'beat' | 'death_save' | 'concentration';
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
  /** What each character target should defend with (their sheet, and Rage). */
  defenses?: Record<string, Defenses>;
  /** The save bonus on each character target's sheet. */
  saveBonus?: Record<string, number>;
  /** Every roll the app made during the action (empty without the dice tap). */
  rolls?: DiceRollResult[];
}

/** The rule written out here on its own: the attacker's conditions, and what the target's do for an attack from near or far. */
function expectedAttackMode(actor: CombatantNode, target: CombatantNode | undefined, gridFeet: number, all: readonly CombatantNode[], activity?: { name?: string; description?: string; attackRange?: string }): 'advantage' | 'disadvantage' | 'normal' {
  const kinds = new Set(resolveConditionRollMode(actor.conditions, 'attack', undefined, 'normal').sources.map((s) => s.kind));
  if (target) {
    const near = measureGridDistanceFeet(actor, target, gridFeet) <= 5;
    const down = target.kind === 'pc' && target.hp.current <= 0;
    if (down || target.conditions.some((c) => /^(blinded|paralyzed|petrified|restrained|stunned|unconscious)$/i.test(c))) kinds.add('advantage');
    if (target.conditions.some((c) => /^invisible$/i.test(c))) kinds.add('disadvantage');
    if (target.conditions.some((c) => /^prone$/i.test(c))) kinds.add(near ? 'advantage' : 'disadvantage');
    // a shot with an enemy beside the shooter who can act
    const foe = (c: CombatantNode) => (c.kind === 'monster') !== (actor.kind === 'monster') && c.hp.current > 0 && !c.hidden && !c.conditions.some((x) => /^(blinded|incapacitated|paralyzed|petrified|stunned|unconscious)$/i.test(x));
    const crowded = all.some((c) => c.id !== actor.id && foe(c) && measureGridDistanceFeet(actor, c, gridFeet) <= 5);
    if (crowded && activity && isRangedAttack(activity, measureGridDistanceFeet(actor, target, gridFeet))) kinds.add('disadvantage');
    if (!near && (down || target.conditions.some((c) => /^unconscious$/i.test(c)))) kinds.add('disadvantage');
  }
  return kinds.size === 1 ? [...kinds][0]! : 'normal';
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

const listed = (list: string[] | undefined, type: string) => type !== '' && (list ?? []).some((x) => x.toLowerCase().includes(type));

/** Immunity, resistance and vulnerability as the rules say it, from the target's statblock or sheet. */
export function throughDefenses(raw: number, type: string | undefined, target: CombatantNode, defenses: Defenses | undefined = target.monsterMeta): number {
  const t = (type ?? '').toLowerCase().trim();
  if (listed(defenses?.immunities, t)) return 0;
  if (listed(defenses?.resistances, t)) return Math.floor(raw / 2);
  if (listed(defenses?.vulnerabilities, t)) return raw * 2;
  return raw;
}

const typesIn = (type: string | undefined) => (type ?? '').toLowerCase().split(/\s*(?:\+|,|\band\b)\s*/).filter(Boolean);

/**
 * What a hit must deal, worked out from the dice: one raw number per part for a mix written part by part, else one total
 * (then a defence against a mix counts only when it covers every type in it).
 */
export function expectedDamage(raws: number[], type: string | undefined, target: CombatantNode, defenses: Defenses | undefined): number {
  const types = typesIn(type);
  const total = raws.reduce((n, x) => n + x, 0);
  if (types.length <= 1) return throughDefenses(total, type, target, defenses);
  if (raws.length === types.length) return raws.reduce((n, x, i) => n + throughDefenses(x, types[i], target, defenses), 0);
  const all = (list: (d: Defenses) => string[] | undefined, more?: (d: Defenses) => string[] | undefined) =>
    types.every((t) => defenses !== undefined && (listed(list(defenses), t) || (more !== undefined && listed(more(defenses), t))));
  if (all((d) => d.immunities)) return 0;
  if (all((d) => d.resistances, (d) => d.immunities)) return Math.floor(total / 2);
  if (all((d) => d.vulnerabilities)) return total * 2;
  return total;
}

/** The totals the app may report for one target of this action, or null when the dice were not recorded. */
function exactDamage(a: ActionInfo, target: CombatantNode): number[] | null {
  const dice = (a.rolls ?? []).filter((r) => !/^\s*1d20/.test(r.expression)).map((r) => r.total);
  if (dice.length === 0) return null;
  const type = a.activity?.damageType;
  const defenses = a.defenses?.[target.id] ?? target.monsterMeta;
  const line = a.lines.find((l) => l.text.includes(`→ ${target.name} (`) && / for \d+ dmg/.test(l.text));
  if (!line) return null;
  const save = a.activity?.hitSave;
  if (a.kind === 'attack' && save) {
    // the save's damage is rolled last, after the attack's own dice, and a critical hit does not double it
    const passed = / save -?\d+ vs DC \d+: passed/.test(line.text);
    const rolled = dice.at(-1) ?? 0;
    const forced = passed ? (save.onSuccess === 'half' ? Math.floor(rolled / 2) : 0) : rolled;
    const own = dice.slice(0, -1);
    return [(own.length > 0 ? expectedDamage(own, type, target, defenses) : 0) + throughDefenses(forced, save.damageType, target, defenses)];
  }
  if (a.kind === 'auto') {
    // the darts are dealt to the targets in turn, in the order chosen
    const at = (a.targetIds ?? []).indexOf(target.id);
    const mine = dice.filter((_, i) => i % (a.targetIds?.length ?? 1) === at);
    return [mine.length === 0 ? 0 : expectedDamage([mine.reduce((n, x) => n + x, 0)], type, target, defenses)];
  }
  if (a.kind === 'save' && line.text.includes('PASS')) {
    const half = Math.floor(dice.reduce((n, x) => n + x, 0) / 2);
    const parts = dice.map((x) => Math.floor(x / 2));
    parts[0] = (parts[0] ?? 0) + half - parts.reduce((n, x) => n + x, 0);
    // a cantrip deals nothing on a passed save
    return [expectedDamage(parts, type, target, defenses), 0];
  }
  return [expectedDamage(dice, type, target, defenses)];
}

/** Holds at any moment. */
export function checkState(s: Snapshot): Failure[] {
  const out: Failure[] = [];
  const bad = (rule: string, message: string) => out.push({ rule, message });
  for (const c of s.encounter.combatants) {
    if (c.hp.current < 0 || c.hp.current > c.hp.max || c.hp.temp < 0 || !Number.isInteger(c.hp.current)) bad('hp_bounds', `${c.name}: hp ${c.hp.current}/${c.hp.max}, temp ${c.hp.temp}`);
    if (c.raging && c.hp.current <= 0) bad('rage_at_0_hp', `${c.name} is at 0 hp and still raging`);
    const sheet = c.kind === 'pc' ? s.sheets[c.id] : undefined;
    if (sheet && (sheet.hp.current !== c.hp.current || sheet.hp.temp !== c.hp.temp)) bad('sheet_matches_token', `${c.name}: the sheet says ${sheet.hp.current} hp (temp ${sheet.hp.temp}), the token says ${c.hp.current} (temp ${c.hp.temp})`);
    const held = concentrationNames(s.encounter, c.id);
    if (held.length > 1) bad('one_concentration', `${c.name} concentrates on ${held.join(' and ')}`);
    if (held.length > 0 && c.hp.current <= 0) bad('concentration_at_0_hp', `${c.name} is at 0 hp and still concentrates on ${held.join(', ')}`);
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
  const harmful = a.kind === 'attack' || a.kind === 'save' || a.kind === 'auto';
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
      const exact = exactDamage(a, b);
      if (exact && !exact.includes(said)) {
        bad('damage_after_defenses', `${b.name} took ${said} ${a.activity?.damageType ?? ''} from ${a.activity?.name}; the dice and their defences make ${exact.join(' or ')}`);
      } else if (!exact && said > 0 && formula && !a.activity?.hitSave) {
        const crit = a.lines.some((l) => l.text.includes(`→ ${b.name} (`) && l.tone === 'crit');
        const { min, max } = diceBounds(formula, crit);
        const defenses = a.defenses?.[b.id] ?? b.monsterMeta;
        const mixed = typesIn(a.activity?.damageType).length > 1;
        // a passed save halves (or cancels) before the defences, and darts are divided between the targets
        const low = a.kind === 'save' || a.kind === 'auto' || mixed ? 0 : throughDefenses(min, a.activity?.damageType, b, defenses);
        const high = mixed ? max * 2 : throughDefenses(max, a.activity?.damageType, b, defenses);
        if (said < low || said > high) bad('damage_after_defenses', `${b.name} took ${said} ${a.activity?.damageType ?? ''} from ${a.activity?.name} (${formula}${crit ? ', crit' : ''}); possible after defences: ${low}-${high}`);
      }
      const ability = a.activity?.saveAbility;
      if (a.kind === 'save' && ability && resolveConditionRollMode(b.conditions, 'save', ability).autoFail && a.lines.some((l) => l.text.includes(`→ ${b.name} (`) && l.text.includes('PASS'))) {
        bad('save_auto_fail', `${b.name} [${b.conditions.join(', ')}] passed a ${ability.toUpperCase()} save they fail automatically`);
      }
      const bonus = a.saveBonus?.[b.id];
      if (a.kind === 'save' && bonus !== undefined && a.rolls && a.rolls.length > 0) {
        const total = a.lines.map((l) => (l.text.includes(`→ ${b.name} (`) ? /Save (-?\d+) \(/.exec(l.text)?.[1] : undefined)).find((x) => x !== undefined);
        const rolled = a.rolls.some((r) => r.expression === `1d20${bonus >= 0 ? '+' : ''}${bonus}` && String(r.total) === total);
        if (total !== undefined && !rolled) bad('save_bonus', `${b.name} saved with ${total}, not rolled with the sheet's bonus of ${bonus}`);
      }
    }
    if (a.kind === 'heal' && delta > 0) bad('heal_lowered_hp', `${b.name} lost ${delta} hp to a heal`);
  }

  // an attack or save left a line, and the attacker's own conditions set the roll mode
  if (harmful && actor) {
    const mine = a.lines.filter((l) => l.text.startsWith(`${actor.name} → `));
    if (mine.length === 0 && !a.lines.some((l) => l.tone === 'warn')) bad('attack_has_card', `${actor.name}'s ${a.activity?.name} produced no line in the log`);
    if (a.kind === 'attack') {
      for (const l of mine) {
        const target = enc0.combatants.find((c) => l.text.startsWith(`${actor.name} → ${c.name} (`));
        const want = expectedAttackMode(actor, target, enc0.map?.gridFeet ?? 5, enc0.combatants, a.activity);
        const cover = l.card?.notes?.some((n) => /cover|obscured|long range|wall|door/i.test(n));
        if (l.card && !cover && l.card.mode !== want) bad('condition_roll_mode', `${actor.name} [${actor.conditions.join(', ')}] on ${target?.name} [${target?.conditions.join(', ')}] rolled ${l.card.mode}, expected ${want}`);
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

  if (a.kind === 'auto' && a.actorId) {
    const mine = (enc: CombatEncounterState) => enc.activeEffects.filter((e) => e.sourceCombatantId === a.actorId).length;
    if (mine(enc1) > mine(enc0)) bad('auto_hit_left_effect', `${a.activity?.name} left an active effect behind`);
  }

  if (a.concentration && a.actorId) {
    const held = concentrationNames(enc1, a.actorId);
    if (held.length !== 1 || held[0] !== a.concentration) bad('concentration_replaced', `after casting ${a.concentration}, ${actor?.name} holds [${held.join(', ')}]`);
  }
  return out;
}
