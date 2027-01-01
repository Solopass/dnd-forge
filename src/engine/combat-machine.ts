import { initiativeRollMode } from './conditions';
import { explainRollMode } from './roll-reasons';
import {
  ActiveEffect,
  CombatantNode,
  CombatEncounterState,
  CombatLogEntry,
} from '../types/combat';

function makeLog(
  round: number,
  message: string,
  severity: CombatLogEntry['severity'] = 'info'
): CombatLogEntry {
  return {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    round,
    timestamp: Date.now(),
    message,
    severity,
  };
}

export function sortInitiativeOrder(combatants: CombatantNode[]): CombatantNode[] {
  const primaries = combatants
    .filter((c) => !c.ownerId)
    .sort((a, b) => {
      if (b.initiative !== a.initiative) return b.initiative - a.initiative;
      return b.dexModifier - a.dexModifier;
    });

  const summonsByOwner = new Map<string, CombatantNode[]>();
  for (const c of combatants) {
    if (!c.ownerId) continue;
    const list = summonsByOwner.get(c.ownerId) ?? [];
    list.push(c);
    summonsByOwner.set(c.ownerId, list);
  }

  const ordered: CombatantNode[] = [];
  for (const primary of primaries) {
    ordered.push(primary);
    const owned = summonsByOwner.get(primary.id);
    if (owned) {
      ordered.push(...owned);
      summonsByOwner.delete(primary.id);
    }
  }

  for (const leftovers of summonsByOwner.values()) {
    ordered.push(...leftovers);
  }

  return ordered;
}

export function spawnLinkedSummon(
  state: CombatEncounterState,
  summon: Omit<CombatantNode, 'kind' | 'turnEconomyUsed'>,
  concentrationEffectId?: string
): CombatEncounterState {
  const node: CombatantNode = {
    ...summon,
    kind: 'summon',
    turnEconomyUsed: {
      action: false,
      bonus_action: false,
      reaction: false,
      free: false,
      special: false,
    },
  };

  const activeId = state.combatants[state.activeTurnIndex]?.id;
  const nextCombatants = sortInitiativeOrder([...state.combatants, node]);
  const pinnedIndex = activeId ? nextCombatants.findIndex((c) => c.id === activeId) : -1;
  const nextEffects = state.activeEffects.map((eff) =>
    eff.id === concentrationEffectId
      ? { ...eff, linkedSummonIds: [...(eff.linkedSummonIds ?? []), node.id] }
      : eff
  );

  return {
    ...state,
    activeTurnIndex: pinnedIndex >= 0 ? pinnedIndex : state.activeTurnIndex,
    combatants: nextCombatants,
    activeEffects: nextEffects,
    log: [
      ...state.log,
      makeLog(state.round, `Summoned ${node.name} (HP ${node.hp.max}, AC ${node.ac})`),
    ],
  };
}

/**
 * What a combatant is concentrating on: the spell (the name of its concentration effects) and who it is on.
 * A sheet that only has the "concentrating" condition set by hand gets `spellName: null`. Null = not concentrating.
 */
export function concentrationOf(
  state: CombatEncounterState,
  combatantId: string,
  conditions: readonly string[] = []
): { spellName: string | null; targetNames: string[] } | null {
  const held = state.activeEffects.filter((e) => e.sourceCombatantId === combatantId && e.isConcentration);
  if (held.length === 0) {
    return conditions.some((c) => c.toLowerCase() === 'concentrating') ? { spellName: null, targetNames: [] } : null;
  }
  const names = [...new Set(held.map((e) => e.name))];
  const targetNames = [
    ...new Set(
      held
        .filter((e) => e.targetCombatantId !== combatantId)
        .map((e) => state.combatants.find((c) => c.id === e.targetCombatantId)?.name)
        .filter((n): n is string => Boolean(n))
    ),
  ];
  return { spellName: names.join(', '), targetNames };
}

export function dropConcentrationForCombatant(
  state: CombatEncounterState,
  combatantId: string,
  reason = 'Concentration ended'
): CombatEncounterState {
  const activeConc = state.activeEffects.filter(
    (e) => e.sourceCombatantId === combatantId && e.isConcentration
  );
  const droppedTemplates = (state.map?.templates ?? []).filter(
    (t) => t.sourceCombatantId === combatantId && t.isConcentration
  );
  if (activeConc.length === 0 && droppedTemplates.length === 0) return state;

  const dropSummonIds = new Set<string>();
  const nextLog = [...state.log];

  for (const eff of activeConc) {
    nextLog.push(makeLog(state.round, `${reason}: ${eff.name}`, 'warning'));
    eff.linkedSummonIds?.forEach((id) => dropSummonIds.add(id));
  }

  const activeId = state.combatants[state.activeTurnIndex]?.id;
  const removedBefore = state.combatants
    .slice(0, state.activeTurnIndex)
    .filter((c) => dropSummonIds.has(c.id)).length;
  const nextCombatants = state.combatants.filter((c) => !dropSummonIds.has(c.id));
  const pinnedIndex = activeId ? nextCombatants.findIndex((c) => c.id === activeId) : -1;
  const nextActiveTurnIndex =
    pinnedIndex >= 0
      ? pinnedIndex
      : Math.max(0, Math.min(nextCombatants.length - 1, state.activeTurnIndex - removedBefore));
  if (dropSummonIds.size > 0) {
    nextLog.push(makeLog(state.round, `Dismissed ${dropSummonIds.size} linked summon(s)`, 'warning'));
  }
  if (droppedTemplates.length > 0) {
    const names = droppedTemplates.map((t) => t.label || t.kind).join(', ');
    nextLog.push(makeLog(state.round, `${reason}: removed ${droppedTemplates.length} zone(s) (${names})`, 'warning'));
  }

  return {
    ...state,
    activeTurnIndex: nextActiveTurnIndex,
    combatants: nextCombatants,
    activeEffects: state.activeEffects.filter(
      (e) => !(e.sourceCombatantId === combatantId && e.isConcentration)
    ),
    ...(state.map && droppedTemplates.length > 0
      ? {
          map: {
            ...state.map,
            templates: state.map.templates.filter(
              (t) => !(t.sourceCombatantId === combatantId && t.isConcentration)
            ),
          },
        }
      : {}),
    log: nextLog,
  };
}

/**
 * Ends the concentration of every combatant that this change took to 0 hit points, whatever did it (and of the
 * `sheets` that fell without having a token). One line per caster for the console. Pure.
 */
export function endConcentrationOfFallen(
  prev: CombatEncounterState,
  next: CombatEncounterState,
  sheets: ReadonlyArray<{ id: string; name: string }> = []
): { state: CombatEncounterState; lines: string[]; ids: string[] } {
  const fallen = new Map<string, string>(sheets.map((s) => [s.id, s.name]));
  for (const c of next.combatants) {
    const before = prev.combatants.find((p) => p.id === c.id);
    if (before && before.hp.current > 0 && c.hp.current <= 0) fallen.set(c.id, c.name);
  }
  let state = next;
  const lines: string[] = [];
  const ids: string[] = [];
  for (const [id, name] of fallen) {
    const marked = state.combatants.find((c) => c.id === id)?.conditions.some((x) => x.toLowerCase() === 'concentrating') ?? false;
    const spells = [...new Set(state.activeEffects.filter((e) => e.sourceCombatantId === id && e.isConcentration).map((e) => e.name))];
    if (spells.length === 0 && !marked) continue;
    state = dropConcentrationForCombatant(state, id, `${name} fell to 0 HP`);
    if (marked) state = { ...state, combatants: state.combatants.map((c) => (c.id === id ? { ...c, conditions: c.conditions.filter((x) => x.toLowerCase() !== 'concentrating') } : c)) };
    lines.push(`${name} fell to 0 HP: concentration${spells.length > 0 ? ` on ${spells.join(', ')}` : ''} ended.`);
    // the pending check is kept per character, and a token can have an id of its own
    ids.push(state.combatants.find((c) => c.id === id)?.characterId ?? id);
  }
  return { state, lines, ids };
}

/** Rage ends at 0 hit points, whatever did the damage. */
export function endRageOfFallen(state: CombatEncounterState): CombatEncounterState {
  if (!state.combatants.some((c) => c.raging && c.hp.current <= 0)) return state;
  return { ...state, combatants: state.combatants.map((c) => (c.raging && c.hp.current <= 0 ? { ...c, raging: false } : c)) };
}

export function applyEffectWithConcentrationCheck(
  state: CombatEncounterState,
  newEffect: ActiveEffect
): CombatEncounterState {
  let working = state;
  if (newEffect.isConcentration) {
    working = dropConcentrationForCombatant(
      working,
      newEffect.sourceCombatantId,
      `Concentration replaced by ${newEffect.name}`
    );
  }

  return {
    ...working,
    activeEffects: [...working.activeEffects, newEffect],
    log: [...working.log, makeLog(working.round, `Applied effect: ${newEffect.name}`)],
  };
}

export function advanceTurn(
  state: CombatEncounterState,
  rollD6: () => number = () => Math.floor(Math.random() * 6) + 1
): CombatEncounterState {
  if (state.combatants.length === 0) return state;

  const endingCombatant = state.combatants[state.activeTurnIndex];
  let nextEffects = [...state.activeEffects];
  let nextCombatants = [...state.combatants];
  const nextLog = [...state.log];
  const expiredSummons = new Set<string>();

  if (endingCombatant) {
    nextEffects = nextEffects.flatMap((eff) => {
      const expiresNow =
        (eff.expiration === 'end_of_source_turn' && eff.sourceCombatantId === endingCombatant.id) ||
        (eff.expiration === 'end_of_target_turn' && eff.targetCombatantId === endingCombatant.id);

      if (expiresNow && eff.skipNext) {
        const { skipNext: _passed, ...rest } = eff;
        return [rest];
      }
      if (expiresNow) {
        nextLog.push(makeLog(state.round, `Effect expired: ${eff.name}`));
        eff.linkedSummonIds?.forEach((id) => expiredSummons.add(id));
        return [];
      }
      return [eff];
    });
  }

  let nextIndex = state.activeTurnIndex + 1;
  if (expiredSummons.size > 0) {
    const removedBeforeOrAt = nextCombatants.filter(
      (c, idx) => idx <= state.activeTurnIndex && expiredSummons.has(c.id)
    ).length;
    nextCombatants = nextCombatants.filter((c) => !expiredSummons.has(c.id));
    expiredSummons.clear();
    if (nextCombatants.length === 0) {
      return {
        ...state,
        activeTurnIndex: 0,
        combatants: [],
        activeEffects: nextEffects,
        log: nextLog,
      };
    }
    nextIndex = Math.max(0, state.activeTurnIndex - removedBeforeOrAt + 1);
  }

  let nextRound = state.round;
  if (nextIndex >= nextCombatants.length) {
    nextIndex = 0;
    nextRound += 1;
  }

  let startingCombatant = nextCombatants[nextIndex];

  if (startingCombatant) {
    const updatedEffects: ActiveEffect[] = [];
    for (const eff of nextEffects) {
      let currentEff = eff;
      if (eff.sourceCombatantId === startingCombatant.id && eff.roundsRemaining !== undefined) {
        const nextRemaining = eff.roundsRemaining - 1;
        if (nextRemaining <= 0) {
          if (eff.permanentOnExpire) {
            const { roundsRemaining: _r, permanentOnExpire: _p, ...rest } = eff;
            nextLog.push(makeLog(nextRound, `${eff.name} lasted the full duration and is now permanent.`));
            updatedEffects.push({ ...rest, isConcentration: false, expiration: 'indefinite' });
            continue;
          }
          nextLog.push(makeLog(nextRound, `Effect expired (${eff.name} timer reached 0 rounds)`));
          eff.linkedSummonIds?.forEach((id) => expiredSummons.add(id));
          continue;
        }
        currentEff = { ...eff, roundsRemaining: nextRemaining };
      }

      const startsExpire =
        (currentEff.expiration === 'start_of_source_turn' &&
          currentEff.sourceCombatantId === startingCombatant.id) ||
        (currentEff.expiration === 'start_of_target_turn' &&
          currentEff.targetCombatantId === startingCombatant.id);

      if (startsExpire) {
        nextLog.push(makeLog(nextRound, `Effect expired: ${currentEff.name}`));
        currentEff.linkedSummonIds?.forEach((id) => expiredSummons.add(id));
        continue;
      }

      updatedEffects.push(currentEff);
    }
    nextEffects = updatedEffects;

    const removedBeforeStart = nextCombatants.filter(
      (c, idx) => idx < nextIndex && expiredSummons.has(c.id)
    ).length;
    nextCombatants = nextCombatants.filter((c) => !expiredSummons.has(c.id));
    if (expiredSummons.has(startingCombatant.id)) {
      const fallbackIdx = Math.min(Math.max(0, nextIndex - removedBeforeStart), Math.max(0, nextCombatants.length - 1));
      startingCombatant = nextCombatants[fallbackIdx];
    }

    if (startingCombatant) {
      const starterId = startingCombatant.id;
      nextCombatants = nextCombatants.map((c) => {
        if (c.id !== starterId) return c;

        const restoredLa = c.legendaryActions
          ? { current: c.legendaryActions.max, max: c.legendaryActions.max }
          : undefined;
        if (c.legendaryActions && c.legendaryActions.current < c.legendaryActions.max) {
          nextLog.push(
            makeLog(nextRound, `${c.name}: Legendary Actions restored (${c.legendaryActions.max}/${c.legendaryActions.max})`)
          );
        }

        const nextRecharges = c.rechargeStates?.map((r) => {
          if (r.available) return r;
          const rolled = rollD6();
          const refreshed = rolled >= r.minRoll;
          nextLog.push(
            makeLog(
              nextRound,
              refreshed
                ? `${c.name}: ${r.name} recharged! (rolled ${rolled})`
                : `${c.name}: ${r.name} still recharging (rolled ${rolled}, need ${r.minRoll}+)`,
              refreshed ? 'crit' : 'info'
            )
          );
          return refreshed ? { ...r, available: true } : r;
        });

        if (c.readiedAction) {
          nextLog.push(makeLog(nextRound, `${c.name}'s unused Readied Action expired.`));
        }

        return {
          ...c,
          legendaryActions: restoredLa,
          rechargeStates: nextRecharges,
          dashed: false,
          movementUsedFeet: 0,
          disengaged: false,
          dodging: false,
          cleaveUsedThisTurn: undefined,
          nickUsedThisTurn: undefined,
          readiedAction: undefined,
          ...(c.speedBeforeStop !== undefined
            ? { speedFeet: c.speedBeforeStop, speedBeforeStop: undefined }
            : {}),
          turnEconomyUsed: {
            action: false,
            bonus_action: false,
            reaction: false,
            free: false,
            special: false,
          },
        };
      });

      if (endingCombatant) {
        nextCombatants = nextCombatants.map((c) => {
          let next = c;
          if (c.id === endingCombatant.id && (c.sapped || c.slowPenaltyFeet)) {
            next = { ...next, sapped: undefined, slowPenaltyFeet: undefined };
          }
          if (next.vexedBy && next.vexedBy.attackerId === endingCombatant.id && next.vexedBy.expiresRound <= state.round) {
            next = { ...next, vexedBy: undefined };
          }
          return next;
        });
      }

      nextLog.push(makeLog(nextRound, `Turn started: ${startingCombatant.name}`));
    }
  }

  const pinnedIndex = startingCombatant
    ? nextCombatants.findIndex((c) => c.id === startingCombatant.id)
    : -1;

  return {
    ...state,
    initiativeRolled: true,
    round: nextRound,
    activeTurnIndex:
      pinnedIndex >= 0
        ? pinnedIndex
        : Math.min(nextIndex, Math.max(0, nextCombatants.length - 1)),
    combatants: nextCombatants,
    activeEffects: nextEffects,
    log: nextLog,
  };
}

/** A monster or summon at 0 HP has no turn any more (one that regenerates still does). Characters and NPCs may be saved. */
export function isDefeated(c: CombatantNode): boolean {
  return (c.kind === 'monster' || c.kind === 'summon') && c.hp.current <= 0 && !(c.actions ?? []).some((a) => /regenerat/i.test(`${a.name} ${a.description ?? ''}`));
}

/** The next turn of someone who is still in the fight. The turns passed over still end and start effects. */
export function advanceToNextTurn(state: CombatEncounterState): CombatEncounterState {
  let next = advanceTurn(state);
  if (next.combatants.every(isDefeated)) return next;
  const silent = new Set<CombatEncounterState['log'][number]>();
  for (let i = next.combatants.length; i > 0; i--) {
    const active = next.combatants[next.activeTurnIndex];
    if (!active || !isDefeated(active)) break;
    const started = next.log[next.log.length - 1];
    if (started) silent.add(started);
    next = advanceTurn(next);
  }
  return silent.size > 0 ? { ...next, log: next.log.filter((l) => !silent.has(l)) } : next;
}

/** "Goblin (Disadvantage: Poisoned)" for each combatant `rollAllInitiativeOrder` rolls with a cause; hidden ones are left out, since players read this line. */
export function initiativeModeNotes(
  combatants: readonly CombatantNode[],
  surpriseRule: '2014' | '2024',
  seatedIds?: ReadonlySet<string>,
  conditionsOf: (c: CombatantNode) => readonly string[] = (c) => c.conditions
): string[] {
  return combatants.flatMap((c) => {
    if (c.ownerId || c.hidden || seatedIds?.has(c.id)) return [];
    const { mode, sources } = initiativeRollMode(conditionsOf(c), surpriseRule);
    const notes = explainRollMode(sources, mode);
    return notes.length > 0 ? [`${c.name} (${notes.join('; ')})`] : [];
  });
}

export function rollAllInitiativeOrder(
  combatants: CombatantNode[],
  rollD20: () => number = () => Math.floor(Math.random() * 20) + 1,
  surpriseRule: '2014' | '2024' = '2024',
  /** Ids of combatants whose player rolls their own initiative (a connected seat): left unrolled at 0. */
  seatedIds?: ReadonlySet<string>,
  /** What bears on a combatant's rolls: their token's conditions, for a character also their sheet's and 2014 exhaustion. */
  conditionsOf: (c: CombatantNode) => readonly string[] = (c) => c.conditions,
  /** What is added to the d20: for a character the initiative bonus on their sheet (Alert, items), else the Dexterity modifier. */
  bonusOf: (c: CombatantNode) => number = (c) => c.dexModifier
): CombatantNode[] {
  const updated = combatants.map((c) => {
    if (c.ownerId) return c;
    if (seatedIds?.has(c.id)) return { ...c, initiative: 0 };
    const { mode } = initiativeRollMode(conditionsOf(c), surpriseRule);
    const die = mode === 'normal' ? rollD20() : mode === 'advantage' ? Math.max(rollD20(), rollD20()) : Math.min(rollD20(), rollD20());
    return {
      ...c,
      initiative: die + bonusOf(c),
    };
  });
  return sortInitiativeOrder(updated);
}
