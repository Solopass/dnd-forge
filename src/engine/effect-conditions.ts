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

  const effects = next.activeEffects.flatMap((e): ActiveEffect[] => {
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
    if (lasting.length > 0) {
      const ends = inflicts.until?.startsWith('end_of') ? inflicts.until : undefined;
      const owner = ends === 'end_of_source_turn' ? sourceId : id;
      effects.push({
        id: `cond-${stamp}-${effects.length}`,
        name,
        sourceCombatantId: sourceId,
        targetCombatantId: id,
        isConcentration: inflicts.concentration === true,
        expiration: inflicts.until ?? (inflicts.concentration ? 'concentration' : inflicts.rounds ? 'rounds_remaining' : 'indefinite'),
        ...(inflicts.rounds && !inflicts.until ? { roundsRemaining: inflicts.rounds } : {}),
        conditions: lasting,
        ...(inflicts.repeat && req.save ? { repeatSave: { ...req.save, when: inflicts.repeat, ...(req.isSpell ? { spell: true } : {}) } } : {}),
        ...(inflicts.endsOnDamage ? { endsOnDamage: true } : {}),
        // "the end of its next turn" is not the end of the turn going on now
        ...(ends && owner === activeId ? { skipNext: true } : {}),
        ...(inflicts.concentration ? { justCast: true } : {}),
      });
      how = inflicts.repeat && req.save ? `, saves again at the ${inflicts.repeat} of each turn` : inflicts.until ? `, ${LASTS[inflicts.until]}` : '';
    }
    lines.push({ targetId: id, text: `${target.name} is ${put.join(' and ')} (${name}${how}).` });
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

/** The saves a combatant makes against what is on them when their turn ends (or starts). */
export function repeatSavesOf(state: CombatEncounterState, combatantId: string, when: 'start' | 'end'): ActiveEffect[] {
  return state.activeEffects.filter((e) => e.targetCombatantId === combatantId && e.repeatSave?.when === when && e.conditions?.length);
}
