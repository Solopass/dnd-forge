/**
 * Conditions that belong to an effect. The effect owns them: however it ends (a passed save, lost concentration, its
 * timer, a hand click on the condition, a source that left), the condition goes with it, and the other way round.
 * `settleEffectConditions` keeps the two in step after every change to the encounter. Pure.
 */
import type { AbilityKey } from '../types/core';
import type { Inflicts } from '../types/compendium';
import type { ActiveEffect, CombatantNode, CombatEncounterState } from '../types/combat';
import { dropConcentrationForCombatant } from './combat-machine';
import { fitsSize } from './save-conditions';

const INCAPACITATING = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];

/** Conditions that end concentration the moment they arrive. */
export const isIncapacitating = (condition: string): boolean => INCAPACITATING.includes(condition.toLowerCase());

const nodeOf = (s: CombatEncounterState, id: string): CombatantNode | undefined => s.combatants.find((c) => c.id === id);
const hpOf = (c: CombatantNode): number => c.hp.current + c.hp.temp;

/** A stat block's condition immunities (some importers list them with the damage immunities). */
export function isImmuneTo(target: CombatantNode, condition: string): boolean {
  const name = condition.toLowerCase();
  return [...(target.monsterMeta?.conditionImmunities ?? []), ...(target.monsterMeta?.immunities ?? [])].some((x) => x.toLowerCase().trim() === name);
}

/** Brings tokens and their condition effects back in step after a change. The same state comes back when nothing had to move. */
export function settleEffectConditions(prev: CombatEncounterState, next: CombatEncounterState): CombatEncounterState {
  if (prev === next || prev.id !== next.id) return next;
  const before = new Map(prev.activeEffects.filter((e) => e.conditions?.length).map((e) => [e.id, e]));
  if (before.size === 0 && !next.activeEffects.some((e) => e.conditions?.length)) return next;

  let effects = next.activeEffects.flatMap((e): ActiveEffect[] => {
    if (!e.conditions?.length) return [e];
    const now = nodeOf(next, e.targetCombatantId);
    if (!now) return [];
    const was = nodeOf(prev, e.targetCombatantId);
    if (!before.has(e.id) || !was) return [e];
    if (e.isConcentration && nodeOf(prev, e.sourceCombatantId) && !nodeOf(next, e.sourceCombatantId)) return [];
    if (e.endsOnDamage && hpOf(now) < hpOf(was)) return [];
    // taken off by hand: the effect is over for that condition
    const left = e.conditions.filter((c) => now.conditions.includes(c) || !was.conditions.includes(c));
    if (left.length === e.conditions.length) return [e];
    return left.length > 0 ? [{ ...e, conditions: left }] : [];
  });

  // "unconscious while poisoned": goes with the poison
  const ids = new Set(effects.map((e) => e.id));
  effects = effects.filter((e) => !e.linkedTo || ids.has(e.linkedTo));

  const newlyDown: string[] = [];
  const combatants = next.combatants.map((c) => {
    const held = new Set(effects.filter((e) => e.targetCombatantId === c.id).flatMap((e) => e.conditions ?? []));
    const gone = [...before.values()].filter((e) => e.targetCombatantId === c.id).flatMap((e) => e.conditions ?? []).filter((x) => !held.has(x));
    const arriving = effects.filter((e) => e.targetCombatantId === c.id && !before.has(e.id)).flatMap((e) => e.conditions ?? []).filter((x, i, all) => !c.conditions.includes(x) && all.indexOf(x) === i);
    if (arriving.some(isIncapacitating)) newlyDown.push(c.id);
    if (arriving.length === 0 && !gone.some((x) => c.conditions.includes(x))) return c;
    return { ...c, conditions: [...c.conditions.filter((x) => !gone.includes(x)), ...arriving] };
  });
  let state: CombatEncounterState = { ...next, activeEffects: effects, combatants };
  for (const id of newlyDown) {
    const c = nodeOf(state, id)!;
    const dropped = dropConcentrationForCombatant(state, id, `${c.name} is incapacitated`);
    if (dropped !== state) state = settleEffectConditions(state, dropped);
    if (c.conditions.some((x) => x.toLowerCase() === 'concentrating')) {
      state = { ...state, combatants: state.combatants.map((x) => (x.id === id ? { ...x, conditions: x.conditions.filter((y) => y.toLowerCase() !== 'concentrating') } : x)) };
    }
  }
  return state;
}

export interface InflictRequest {
  sourceId: string;
  /** The spell or attack. */
  name: string;
  inflicts: Inflicts;
  save?: { ability: AbilityKey; dc: number };
  isSpell?: boolean;
  targetIds: readonly string[];
  /** Those who failed by 5 or more. */
  badlyIds?: readonly string[];
}

const LASTS: Record<NonNullable<Inflicts['until']>, string> = {
  end_of_target_turn: 'until the end of their next turn',
  start_of_target_turn: 'until the start of their next turn',
  end_of_source_turn: "until the end of the attacker's next turn",
  start_of_source_turn: "until the start of the attacker's next turn",
};

/** Puts the conditions on everyone who failed (or was hit), and says so in one line each. */
export function inflictConditions(state: CombatEncounterState, req: InflictRequest): { state: CombatEncounterState; lines: Array<{ targetId: string; text: string }> } {
  const { inflicts, sourceId, name } = req;
  const lines: Array<{ targetId: string; text: string }> = [];
  const effects: ActiveEffect[] = [];
  const prone = new Set<string>();
  const activeId = state.combatants[state.activeTurnIndex]?.id;
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  for (const id of req.targetIds) {
    const target = nodeOf(state, id);
    if (!target || (target.hp.current <= 0 && target.kind !== 'pc')) continue;
    if (!fitsSize(target.size ?? target.monsterMeta?.size, inflicts.maxSize)) {
      lines.push({ targetId: id, text: `${target.name} is too large for ${name}: not ${inflicts.conditions.join(' or ')}.` });
      continue;
    }
    const immune = inflicts.conditions.filter((c) => isImmuneTo(target, c));
    const put = inflicts.conditions.filter((c) => !immune.includes(c));
    if (immune.length > 0) lines.push({ targetId: id, text: `${target.name} is immune to ${immune.join(' and ')}.` });
    if (put.length === 0) continue;
    // Prone ends by standing up, not with the effect
    if (put.includes('Prone')) prone.add(id);
    const lasting = put.filter((c) => c !== 'Prone');
    let how = '';
    if (lasting.length > 0 || inflicts.turnDamage) {
      const badly = req.badlyIds?.includes(id) ? inflicts.by5 : undefined;
      const rounds = badly?.rounds ?? inflicts.rounds;
      const until = badly?.rounds ? undefined : inflicts.until;
      const ends = until?.startsWith('end_of') ? until : undefined;
      const owner = ends === 'end_of_source_turn' ? sourceId : id;
      const effectId = `cond-${stamp}-${effects.length}`;
      effects.push({
        id: effectId,
        name,
        sourceCombatantId: sourceId,
        targetCombatantId: id,
        isConcentration: inflicts.concentration === true,
        expiration: until ?? (inflicts.concentration ? 'concentration' : rounds ? 'rounds_remaining' : 'indefinite'),
        ...(rounds && !until ? { roundsRemaining: rounds } : {}),
        conditions: lasting,
        ...(inflicts.repeat && req.save ? { repeatSave: { ...req.save, when: inflicts.repeat, ...(req.isSpell ? { spell: true } : {}), ...(inflicts.then && !inflicts.tally && id === activeId ? { skipFirst: true } : {}), ...(inflicts.tally ? { tally: { of: inflicts.tally, passed: 0, failed: 0 } } : {}) } } : {}),
        ...(inflicts.then && req.save ? { then: inflicts.then } : {}),
        ...(inflicts.endsOnDamage ? { endsOnDamage: true } : {}),
        // "the end of its next turn" is not the end of the turn going on now
        ...(ends && owner === activeId ? { skipNext: true } : {}),
        ...(inflicts.concentration ? { justCast: true } : {}),
        ...(inflicts.turnDamage ? { turnDamage: inflicts.turnDamage } : {}),
      });
      how = inflicts.then && !inflicts.tally && req.save ? ', saves again at the end of their next turn' : inflicts.repeat && req.save ? `, saves again at the ${inflicts.repeat} of each turn` : until ? `, ${LASTS[until]}` : '';
      const worse = badly?.conditions.filter((c) => !put.includes(c) && !isImmuneTo(target, c)) ?? [];
      if (worse.length > 0) {
        const first = effects[effects.length - 1]!;
        effects.push({ ...first, id: `${effectId}-5`, conditions: worse, linkedTo: effectId, ...(badly!.endsOnDamage ? { endsOnDamage: true } : {}) });
        put.push(...worse);
        how = `, failed by 5 or more${how}`;
      }
    }
    lines.push({
      targetId: id,
      text: put.length > 0
        ? `${target.name} is ${put.join(' and ')} (${name}${how}).`
        : `${target.name} is affected by ${name} (${inflicts.turnDamage!.dice} ${inflicts.turnDamage!.type} at ${inflicts.turnDamage!.when} of turn).`,
    });
  }
  if (effects.length === 0 && prone.size === 0) return { state, lines };
  const taken = new Set(effects.map((e) => e.targetCombatantId));
  // the same spell from the same caster again: the new one counts. A new concentration spell ends the one before.
  const base = inflicts.concentration && effects.length > 0 ? settleEffectConditions(state, dropConcentrationForCombatant(state, sourceId, `Concentration moved to ${name}`)) : state;
  const added: CombatEncounterState = {
    ...base,
    combatants: base.combatants.map((c) => (prone.has(c.id) && !c.conditions.includes('Prone') ? { ...c, conditions: [...c.conditions, 'Prone'] } : c)),
    activeEffects: [...base.activeEffects.filter((e) => !(e.conditions && e.name === name && e.sourceCombatantId === sourceId && taken.has(e.targetCombatantId))), ...effects],
  };
  return { state: settleEffectConditions(base, added), lines };
}

/** The effect that a spell just cast replaces: every older one the caster concentrated on, not what this cast put on its targets. */
export function replaceConcentration(state: CombatEncounterState, sourceId: string, reason: string): CombatEncounterState {
  const fresh = state.activeEffects.filter((e) => e.justCast && e.sourceCombatantId === sourceId);
  const dropped = dropConcentrationForCombatant({ ...state, activeEffects: state.activeEffects.filter((e) => !fresh.includes(e)) }, sourceId, reason);
  return { ...dropped, activeEffects: [...dropped.activeEffects, ...fresh.map(({ justCast: _done, ...e }) => e)] };
}

/**
 * A player's conditions on the DM's token. Only what the player changed since the DM's last word counts: their answer to
 * the damage of a hit may be on its way while the hit's own condition lands here.
 */
export function mergePlayerConditions(token: readonly string[], sent: readonly string[], known: readonly string[] | undefined): string[] {
  if (!known) return [...sent];
  const kept = token.filter((c) => sent.includes(c) || !known.includes(c));
  return [...kept, ...sent.filter((c) => !known.includes(c) && !kept.includes(c))];
}

/** What one repeat save does to its effect: `null` = it is over. */
export function afterRepeatSave(state: CombatEncounterState, effect: ActiveEffect, passed: boolean): ActiveEffect | null {
  const save = effect.repeatSave;
  if (!save) return effect;
  if (save.tally) {
    const tally = { ...save.tally, passed: save.tally.passed + (passed ? 1 : 0), failed: save.tally.failed + (passed ? 0 : 1) };
    if (tally.passed >= tally.of) return null;
    if (tally.failed < tally.of) return { ...effect, repeatSave: { ...save, tally } };
  } else if (passed) return null;
  const then = effect.then;
  if (!then) return effect;
  const target = nodeOf(state, effect.targetCombatantId);
  const conditions = then.conditions.filter((c) => !target || !isImmuneTo(target, c));
  if (conditions.length === 0) return null;
  const { then: _done, repeatSave: _asked, skipNext: _skip, ...rest } = effect;
  const open = !then.rounds && !effect.isConcentration && effect.roundsRemaining === undefined;
  return {
    ...rest,
    // a new effect: what it was goes, what it is now arrives
    id: `${effect.id}-2`,
    conditions,
    expiration: effect.isConcentration ? 'concentration' : open ? 'indefinite' : 'rounds_remaining',
    ...(then.rounds ? { roundsRemaining: then.rounds } : {}),
    ...(then.repeat ? { repeatSave: { ability: save.ability, dc: save.dc, when: then.repeat, ...(save.spell ? { spell: true } : {}) } } : {}),
    ...(then.endsOnDamage ? { endsOnDamage: true } : {}),
    ...(then.permanentOnExpire ? { permanentOnExpire: true } : {}),
  };
}

/** The saves a combatant makes against what is on them when their turn ends (or starts). */
export function repeatSavesOf(state: CombatEncounterState, combatantId: string, when: 'start' | 'end'): ActiveEffect[] {
  return state.activeEffects.filter((e) => e.targetCombatantId === combatantId && e.repeatSave?.when === when && e.conditions?.length);
}

/** Effects that deal repeating damage when `combatantId`'s turn starts (or ends). */
export function turnDamagesOf(state: CombatEncounterState, combatantId: string, when: 'start' | 'end'): ActiveEffect[] {
  return state.activeEffects.filter((e) => e.targetCombatantId === combatantId && e.turnDamage?.when === when);
}

/** Log lines for effects with `endsOnDamage` that just ended because the target took damage. */
export function damageEndedLines(prev: CombatEncounterState, next: CombatEncounterState): string[] {
  if (prev === next || prev.id !== next.id) return [];
  const remaining = new Set(next.activeEffects.map((e) => e.id));
  const out: string[] = [];
  for (const e of prev.activeEffects) {
    if (!e.endsOnDamage || !e.conditions?.length || remaining.has(e.id)) continue;
    const was = nodeOf(prev, e.targetCombatantId);
    const now = nodeOf(next, e.targetCombatantId);
    if (!was || !now || hpOf(now) >= hpOf(was)) continue;
    const woke = e.conditions.some((c) => c.toLowerCase() === 'unconscious');
    out.push(
      woke
        ? `${now.name} takes damage and wakes up (no longer ${e.conditions.join(' or ')} from ${e.name}).`
        : `${now.name} takes damage: ${e.name} ends (no longer ${e.conditions.join(' or ')}).`
    );
  }
  return out;
}
