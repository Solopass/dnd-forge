import { useCallback } from 'react';
import { endSpellEffects } from '../../engine/spell-effects';
import type { LogVisibility } from '../../engine/game-log';
import type { ActiveEffect } from '../../types/combat';
import {
  applyHpDelta,
  deathFailuresFrom,
  effectiveMaxHp,
  needsDeathSave,
  shapeLine,
} from '../../engine/hp-change';
import { getEditionRule } from '../../engine/edition-rules';
import { isHealingBlocked } from '../../engine/curses-and-diseases';
import { computeFallDamageDice, releaseGrapplesHeldBy } from '../../engine/combat-maneuvers';
import { computeCharacterSheet } from '../../engine/rules-math';
import { collectTriggeredHazards, measureGridDistanceFeet } from '../../engine/vtt-aoe';
import { canCombatantTakeReaction, matchCombatEventReactions } from '../../engine/reactions';
import { shouldTriggerLairAction } from '../../engine/weapon-mastery';
import { notifyReactionSeatNotice } from './reaction-notify';
import { CombatEncounterState } from '../../types/combat';
import { adjustDamageForTargetDefenses } from '../../engine/target-combat';
import {
  canBreatheUnderwater,
  computeDismountCostFeet,
  computeHoldBreathRounds,
  computeMountFallSaveDc,
  evaluateSqueezing,
  isTokenInWater,
  stepBreathCounter,
} from '../../engine/environment-rules';
import { rollCardFromResult } from '../../engine/game-log';
import { TurnDamage } from '../../types/compendium';
import { AbilityKey, ActionEconomy, RollMode } from '../../types/core';
import { exhaustionPenaltyNote, resolveConditionRollMode } from '../../engine/conditions';
import { causesOf, rollModeNotes } from '../../engine/roll-reasons';
import { evaluateDiceExpression, resolveRollMode } from '../../engine/dice';
import { afterRepeatSave, repeatSavesOf, settleEffectConditions, turnDamagesOf } from '../../engine/effect-conditions';
import { collectTurnReminders, formatTurnRemindersSummary } from '../../engine/turn-reminders';
import {
  advanceToNextTurn,
  dropConcentrationForCombatant,
  initiativeModeNotes,
  isDefeated,
  rollAllInitiativeOrder,
  sortInitiativeOrder,
} from '../../engine/combat-machine';
import type { StoreCore } from './core';
import { preserveActiveTurnIndex } from './combat-helpers';
import { useEncounterCrud } from './combat-encounters';
import { useCombatTurnMeta } from './combat-turn-meta';
import { useCombatSheetSync } from './combat-sync';
import { useCombatTargeting } from './combat-targeting';
import { useCombatManeuvers } from './combat-maneuvers';
import type { useCharacterActions } from './character';

export type CombatDeps = Pick<ReturnType<typeof useCharacterActions>, 'adjustHp' | 'toggleCondition'>;

export function useCombatActions(core: StoreCore, deps: CombatDeps) {
  const {
    resetEncounter,
    switchEncounter,
    createEncounter,
    duplicateEncounter,
    deleteEncounter,
    addPartyToEncounter,
  } = useEncounterCrud(core);
  const {
    persistEncounter,
    appendLog,
    pushUndoToast,
    encounterRef,
    encounter,
    rawChar,
    setPendingConcDc,
    pendingConcDc,
    resolvedSheet,
    houseRules,
    liveSessionRef,
    rollVisibility,
  } = core;
  const { adjustHp, toggleCondition } = deps;
  const {
    addMonsterToEncounter,
    spawnMonsterFromCompendium,
    moveCombatantOrder,
    toggleCombatantHidden,
    setCombatantSize,
    adjustLegendaryActions,
    adjustLegendaryResistances,
    useLegendaryResistance,
    setEncounterLairAction,
    toggleOrRollRecharge,
    dismissInitiativeAlert,
    startEncounterAlert,
  } = useCombatTurnMeta(core, rollVisibility);

  const sync = useCombatSheetSync(core);
  const {
    syncSavedPcFromCombatant,
    shapedSheet,
    askConcentration,
    reportDeathHit,
    hitSavedSheet,
    endHeldEffects,
    defensesOf,
    conditionsOf,
    initiativeBonusOf,
    rollSaveFor,
  } = sync;

  const {
    targetAttackCombatants,
    triggerMultiattack,
    targetSaveCombatants,
    targetAutoCombatants,
    applyPendingMastery,
    dismissMasteryPrompt,
  } = useCombatTargeting(core, adjustHp, sync);

  /** Heals tokens and the saved sheets behind them together: a sheet left behind writes its old number back on the next hit. */
  const healCombatants = useCallback(
    (targetIds: string[], amount: number) => {
      if (!Number.isFinite(amount) || amount <= 0) return;
      const current = core.encounterRef.current ?? encounter;
      const allowedIds = targetIds.filter((id) => {
        const node = current.combatants.find((c) => c.id === id);
        if (!node) return false;
        const activeNames = current.activeEffects.filter((e) => e.targetCombatantId === id).map((e) => e.name);
        if (isHealingBlocked(node.conditions, activeNames)) {
          appendLog(`${node.name} can't regain hit points right now (healing blocked).`, 'warn');
          return false;
        }
        return true;
      });
      if (allowedIds.length === 0) return;
      const shaped = new Set<string>();
      for (const id of allowedIds) {
        const node = current.combatants.find((c) => c.id === id);
        if (node && shapedSheet(node)) shaped.add(id);
      }
      if (current.combatants.some((c) => allowedIds.includes(c.id) && !shaped.has(c.id))) {
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) =>
            allowedIds.includes(c.id) && !shaped.has(c.id) ? { ...c, hp: { ...c.hp, current: Math.min(effectiveMaxHp(c.hp), c.hp.current + amount) } } : c
          ),
        }));
      }
      for (const id of allowedIds) {
        const node = current.combatants.find((c) => c.id === id);
        const beast = node && shapedSheet(node);
        const shape = beast ? applyHpDelta(beast, amount).shape : undefined;
        if (beast && shape) appendLog(shapeLine(shape, beast.name), 'info');
        syncSavedPcFromCombatant(id, (prevChar) => ({ ...prevChar, ...applyHpDelta(prevChar, amount).sheet }));
      }
    },
    [core.encounterRef, encounter, persistEncounter, syncSavedPcFromCombatant, shapedSheet, appendLog]
  );

  const adjustCombatantHp = useCallback(
    (combatantId: string, delta: number) => {
      const current = core.encounterRef.current ?? encounter;
      const node = current.combatants.find((c) => c.id === combatantId);
      const targetCharId = node?.characterId ?? combatantId;
      if (node && delta > 0) {
        const activeNames = current.activeEffects
          .filter((e) => e.targetCombatantId === combatantId)
          .map((e) => e.name);
        if (isHealingBlocked(node.conditions, activeNames)) {
          appendLog(`${node.name} can't regain hit points right now (healing blocked).`, 'warn');
          return;
        }
      }
      if (targetCharId === rawChar.id) {
        adjustHp(delta);
        return;
      }
      if (!node) return;
      // the same rule as the open sheet; the token shows the character's own HP, also while in beast form
      const sheet = shapedSheet(node) ?? (node.kind === 'pc' ? core.characterList.find((c) => c.id === targetCharId) : undefined);
      const after = applyHpDelta({ hp: { ...(sheet?.hp ?? node.hp), current: node.hp.current, temp: node.hp.temp, max: node.hp.max }, wildShapeForm: sheet?.wildShapeForm, deathSaves: sheet?.deathSaves ?? { successes: 0, failures: 0 } }, delta);
      if (node.kind === 'pc') {
        if (after.shape) appendLog(shapeLine(after.shape, node.name), after.shape.reverted ? 'warn' : 'info');
        else if (delta < 0) reportDeathHit(combatantId, node.name, deathFailuresFrom(node.hp, -delta));
        syncSavedPcFromCombatant(combatantId, (prevChar) => ({ ...prevChar, ...applyHpDelta(prevChar, delta).sheet }));
      }
      if (after.sheet.hp.current !== node.hp.current || after.sheet.hp.temp !== node.hp.temp) {
        persistEncounter((prev) => {
          let nextCombatants = prev.combatants.map((c) =>
            c.id === combatantId
              ? { ...c, hp: { ...c.hp, current: after.sheet.hp.current, temp: after.sheet.hp.temp } }
              : c
          );
          if (after.sheet.hp.current <= 0) {
            const rel = releaseGrapplesHeldBy(nextCombatants, combatantId);
            nextCombatants = rel.combatants;
          }
          return { ...prev, combatants: nextCombatants };
        });
      }
      if (delta < 0 && node.kind === 'pc') {
        askConcentration({ targetId: combatantId, targetName: node.name, concentrationDc: Math.max(10, Math.floor(-delta / 2)), nextHp: after.sheet.hp.current }, node, 'public');
      }
    },
    [rawChar.id, encounter.combatants, adjustHp, persistEncounter, syncSavedPcFromCombatant, shapedSheet, askConcentration, reportDeathHit, core.characterList, appendLog]
  );

  const setCombatantInitiative = useCallback(
    (combatantId: string, initiative: number) => {
      persistEncounter((prev) => {
        const nextCombatants = sortInitiativeOrder(
          prev.combatants.map((c) => (c.id === combatantId ? { ...c, initiative } : c))
        );
        return {
          ...prev,
          activeTurnIndex: preserveActiveTurnIndex(prev.combatants, prev.activeTurnIndex, nextCombatants),
          combatants: nextCombatants,
        };
      });
    },
    [persistEncounter]
  );

  const toggleCombatantCondition = useCallback(
    (combatantId: string, condition: string) => {
      const current = core.encounterRef.current ?? encounter;
      const target = current.combatants.find((c) => c.id === combatantId);
      const targetCharId = target?.characterId ?? combatantId;
      if (targetCharId === rawChar.id) {
        toggleCondition(condition);
        return;
      }
      if (target?.kind === 'pc') {
        syncSavedPcFromCombatant(combatantId, (prevChar) => {
          const has = prevChar.conditions.includes(condition);
          return {
            ...prevChar,
            conditions: has
              ? prevChar.conditions.filter((x) => x !== condition)
              : [...prevChar.conditions, condition],
            ...(!has && ['Incapacitated', 'Paralyzed', 'Petrified', 'Stunned', 'Unconscious'].includes(condition) ? { items: endSpellEffects(prevChar.items, 'concentration') } : {}),
          };
        });
      }
      const adding = target ? !target.conditions.includes(condition) : false;
      const breaksConc =
        adding &&
        /^(incapacitated|paralyzed|petrified|stunned|unconscious)$/i.test(condition.trim());
      const hadConc = current.activeEffects.some(
        (e) => e.sourceCombatantId === combatantId && e.isConcentration
      );

      persistEncounter((prev) => {
        let updated: CombatEncounterState = {
          ...prev,
          combatants: prev.combatants.map((c) => {
            if (c.id !== combatantId) return c;
            const has = c.conditions.includes(condition);
            return {
              ...c,
              conditions: has ? c.conditions.filter((x) => x !== condition) : [...c.conditions, condition],
            };
          }),
        };
        if (breaksConc) {
          const rel = releaseGrapplesHeldBy(updated.combatants, combatantId);
          if (rel.releasedNames.length > 0) {
            updated = { ...updated, combatants: rel.combatants };
          }
        }
        if (
          breaksConc &&
          updated.activeEffects.some((e) => e.sourceCombatantId === combatantId && e.isConcentration)
        ) {
          updated = dropConcentrationForCombatant(
            updated,
            combatantId,
            `${condition} broke Concentration`
          );
        }
        return updated;
      });
      if (breaksConc && hadConc) {
        appendLog(`${condition} automatically ended ${target?.name ?? 'Combatant'}'s Concentration.`, 'warn');
      }
      if (target && condition.trim().toLowerCase() === 'prone' && !target.conditions.includes(condition)) {
        const riders = current.combatants.filter((c) => c.mountedOnId === combatantId);
        if (riders.length > 0) {
          const dc = computeMountFallSaveDc();
          appendLog(
            `${target.name} fell Prone — riders (${riders.map((r) => r.name).join(', ')}) must make a DC ${dc} DEX save or fall Prone!`,
            'warn'
          );
        }
      }
    },
    [rawChar.id, encounter.combatants, encounter.activeEffects, toggleCondition, syncSavedPcFromCombatant, persistEncounter, appendLog]
  );

  const toggleCombatantEconomy = useCallback(
    (combatantId: string, economy: ActionEconomy) => {
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === combatantId
            ? {
                ...c,
                turnEconomyUsed: {
                  ...c.turnEconomyUsed,
                  [economy]: !c.turnEconomyUsed[economy],
                },
              }
            : c
        ),
      }));
    },
    [persistEncounter]
  );

  const removeCombatant = useCallback(
    (combatantId: string) => {
      const gone = encounterRef.current.combatants.find((c) => c.id === combatantId);
      // the flag lives on the token: without one the character keeps it until they join a fight again
      if (gone?.raging) core.setRagingSheets((prev) => ({ ...prev, [gone.characterId ?? gone.id]: true }));
      persistEncounter((prev) => {
        const nextCombatants = prev.combatants
          .filter((c) => c.id !== combatantId)
          .map((c) => {
            if (c.mountedOnId !== combatantId) return c;
            const { mountedOnId: _old, mountControl: _oldCtrl, ...rest } = c;
            void _old;
            void _oldCtrl;
            return rest;
          });
        return {
          ...prev,
          activeTurnIndex: preserveActiveTurnIndex(prev.combatants, prev.activeTurnIndex, nextCombatants),
          combatants: nextCombatants,
        };
      });
      appendLog('Removed combatant from encounter.', 'info');
      if (gone) pushUndoToast(`Removed ${gone.name} from the encounter.`);
    },
    [persistEncounter, appendLog, pushUndoToast, encounterRef, core.setRagingSheets]
  );

  const dropConcentration = useCallback(
    (sourceId: string) => {
      const held = encounterRef.current.activeEffects.find((e) => e.sourceCombatantId === sourceId && e.isConcentration);
      persistEncounter((prev) => dropConcentrationForCombatant(prev, sourceId, 'Dropped concentration'));
      endHeldEffects(sourceId);
      const characterId = encounterRef.current.combatants.find((c) => c.id === sourceId)?.characterId ?? sourceId;
      setPendingConcDc(null, characterId);
      core.settleConcentration(characterId, false);
      appendLog('Concentration dropped and linked summons dismissed.', 'warn');
      if (held) pushUndoToast(`Dropped concentration on ${held.name}.`);
    },
    [persistEncounter, appendLog, pushUndoToast, encounterRef, endHeldEffects]
  );

  const rollConcentrationSave = useCallback(
    (dc?: number) => {
      const targetDc = dc ?? pendingConcDc ?? 10;
      const conSaveMod = resolvedSheet.abilities.con.save.final;
      const sign = conSaveMod >= 0 ? '+' : '';
      const hasWarCaster = rawChar.items.some((i) => i.name.toLowerCase().includes('war caster'));
      // War Caster is one advantage beside what the conditions give: any advantage plus any disadvantage is a normal roll
      const sources = [...(hasWarCaster ? [{ kind: 'advantage' as const, cause: 'War Caster' }] : []), ...resolveConditionRollMode(resolvedSheet.rollConditions, 'save', 'con').sources];
      const saveCauses = causesOf(sources);
      const saveRollMode: RollMode = resolveRollMode(saveCauses.advantage.length, saveCauses.disadvantage.length);
      const res = evaluateDiceExpression(`1d20${sign}${conSaveMod}`, saveRollMode);
      const modeNotes = [...rollModeNotes(saveCauses, saveRollMode), ...exhaustionPenaltyNote(resolvedSheet)];
      const passed = res.total >= targetDc;
      appendLog(
        `Concentration Save vs DC ${targetDc} (${saveRollMode}): ${res.total} -> ${passed ? 'MAINTAINED' : 'FAILED'}`,
        passed ? 'crit' : 'warn',
        { kind: 'roll', card: rollCardFromResult('Concentration Save', res, [...modeNotes, `DC ${targetDc}`, passed ? 'Maintained' : 'Failed']) }
      );
      if (!passed) {
        persistEncounter((prev) =>
          dropConcentrationForCombatant(prev, rawChar.id, 'Failed concentration save')
        );
        endHeldEffects(rawChar.id);
      }
      setPendingConcDc(null);
      core.settleConcentration(rawChar.id, passed);
    },
    [endHeldEffects, core.settleConcentration, pendingConcDc, resolvedSheet, rawChar.items, rawChar.id, persistEncounter, appendLog]
  );

  const addTimedCombatEffect = useCallback(
    (name: string, rounds: number, sourceCombatantId?: string, turnDamage?: TurnDamage) => {
      const clean = name.trim();
      const safeRounds = Math.max(1, Math.round(rounds));
      if (!clean) return;
      const sourceId =
        sourceCombatantId ??
        encounter.combatants[encounter.activeTurnIndex]?.id ??
        rawChar.id;
      persistEncounter((prev) => ({
        ...prev,
        activeEffects: [
          ...prev.activeEffects,
          {
            id: `eff-${Date.now().toString(36)}`,
            name: clean,
            sourceCombatantId: sourceId,
            targetCombatantId: sourceId,
            isConcentration: false,
            expiration: 'rounds_remaining',
            roundsRemaining: safeRounds,
            ...(turnDamage ? { turnDamage } : {}),
          },
        ],
      }));
      appendLog(`Started timed effect "${clean}" (${safeRounds} rounds)${turnDamage ? ` [${turnDamage.dice} ${turnDamage.type} at ${turnDamage.when} of turn]` : ''}.`, 'info');
    },
    [encounter.combatants, encounter.activeTurnIndex, rawChar.id, persistEncounter, appendLog]
  );

  const rollAllInitiative = useCallback(() => {
    const { surpriseRule } = houseRules;
    const combatants = encounterRef.current.combatants;
    const notes = initiativeModeNotes(combatants, surpriseRule, undefined, conditionsOf);
    const skipping = getEditionRule('surpriseMode', surpriseRule) === 'skip_turn' ? combatants.filter((c) => !c.hidden && c.conditions.some((cond) => cond.toLowerCase() === 'surprised')).map((c) => c.name) : [];
    persistEncounter((prev) => ({
      ...prev,
      round: 1,
      activeTurnIndex: 0,
      initiativeRolled: true,
      combatants: rollAllInitiativeOrder(prev.combatants, undefined, surpriseRule, undefined, conditionsOf, initiativeBonusOf),
    }));
    const why = `${notes.length > 0 ? ` ${notes.join(', ')}.` : ''}${skipping.length > 0 ? ` (2014 Surprised — skips Turn 1: ${skipping.join(', ')})` : ''}`;
    appendLog(`Rolled Initiative for all combatants (Reset to Round 1).${why}`, 'roll');
  }, [encounterRef, houseRules, conditionsOf, initiativeBonusOf, persistEncounter, appendLog]);

  /** The saves against what is on a combatant at the end (or start) of their turn. A success ends it. */
  const rollRepeatSaves = useCallback(
    (state: CombatEncounterState, combatantId: string | undefined, when: 'start' | 'end'): CombatEncounterState => {
      const t = state.combatants.find((c) => c.id === combatantId);
      if (!t || isDefeated(t)) return state;
      const shouldPrompt =
        houseRules.repeatSavePrompts === 'prompt_all' ||
        (houseRules.repeatSavePrompts === 'prompt_pcs' && t.kind === 'pc');
      const changed = new Map<string, ActiveEffect | null>();
      const toPrompt: Array<{
        id: string;
        combatantId: string;
        combatantName: string;
        effectId: string;
        effectName: string;
        conditions: string[];
        ability: AbilityKey;
        dc: number;
        when: 'start' | 'end';
        spell?: boolean;
      }> = [];
      for (const eff of repeatSavesOf(state, t.id, when)) {
        const { ability, dc, spell, skipFirst, tally } = eff.repeatSave!;
        if (skipFirst) {
          // "the end of its next turn" is not this one
          changed.set(eff.id, { ...eff, repeatSave: { ability, dc, when, ...(spell ? { spell } : {}) } });
          continue;
        }
        if (shouldPrompt) {
          toPrompt.push({
            id: `${t.id}:${eff.id}:${when}`,
            combatantId: t.id,
            combatantName: t.name,
            effectId: eff.id,
            effectName: eff.name,
            conditions: eff.conditions ?? [],
            ability,
            dc,
            when,
            ...(spell ? { spell: true } : {}),
          });
          continue;
        }
        const r = rollSaveFor(t, ability, dc, spell === true);
        const next = afterRepeatSave(state, eff, r.passed);
        changed.set(eff.id, next);
        const what = (eff.conditions ?? []).join(' and ') || eff.name;
        const count = next?.repeatSave?.tally;
        const result = !next
          ? `No longer ${what}`
          : next.id !== eff.id
            ? `Now ${(next.conditions ?? []).join(' and ') || next.name}`
            : `Still ${what}${count ? ` (${count.passed} passed, ${count.failed} failed of ${tally!.of})` : ''}`;
        const text = `${t.name}: ${ability.toUpperCase()} save ${r.autoFail ? 'fails' : r.total} vs DC ${dc} against ${eff.name}. ${result}.`;
        appendLog(text, r.passed ? 'info' : 'warn', {
          visibility: rollVisibility(t),
          kind: 'roll',
          card: { label: `${t.name}: ${eff.name} save`, mode: r.mode, total: r.total, notes: [...r.notes, `DC ${dc}: ${r.passed ? 'passed' : 'failed'}. ${result}`] },
        });
      }
      if (toPrompt.length > 0) {
        core.setPendingRepeatSavePrompts((prev) => {
          const existing = new Set(prev.map((p) => p.id));
          return [...prev, ...toPrompt.filter((p) => !existing.has(p.id))];
        });
        appendLog(
          `${t.name}: ${toPrompt.length} repeating save${toPrompt.length === 1 ? '' : 's'} awaiting prompt (${toPrompt.map((p) => `${p.effectName} DC ${p.dc} ${p.ability.toUpperCase()}`).join(', ')}).`,
          'info',
          { visibility: rollVisibility(t) }
        );
      }
      return changed.size > 0 ? settleEffectConditions(state, { ...state, activeEffects: state.activeEffects.flatMap((e) => (changed.has(e.id) ? (changed.get(e.id) ?? []) : e)) }) : state;
    },
    [rollSaveFor, appendLog, rollVisibility, houseRules.repeatSavePrompts, core.setPendingRepeatSavePrompts]
  );

  const resolveRepeatSavePrompt = useCallback(
    (promptId: string, outcome: 'roll' | 'pass' | 'fail' = 'roll') => {
      const prompt = core.pendingRepeatSavePrompts.find((p) => p.id === promptId);
      core.clearPendingRepeatSavePrompt(promptId);
      if (!prompt) return;
      const current = core.encounterRef.current ?? encounter;
      const t = current.combatants.find((c) => c.id === prompt.combatantId);
      const eff = current.activeEffects.find(
        (e) => e.id === prompt.effectId && e.targetCombatantId === prompt.combatantId
      );
      if (!t || !eff || !eff.repeatSave) return;
      const { ability, dc, spell, tally } = eff.repeatSave;
      const r =
        outcome === 'roll'
          ? rollSaveFor(t, ability, dc, spell === true)
          : { passed: outcome === 'pass', autoFail: false, mode: 'normal' as const, total: outcome === 'pass' ? dc : dc - 1, notes: [`Manually marked ${outcome === 'pass' ? 'passed' : 'failed'}`] };
      const next = afterRepeatSave(current, eff, r.passed);
      const what = (eff.conditions ?? []).join(' and ') || eff.name;
      const count = next?.repeatSave?.tally;
      const result = !next
        ? `No longer ${what}`
        : next.id !== eff.id
          ? `Now ${(next.conditions ?? []).join(' and ') || next.name}`
          : `Still ${what}${count ? ` (${count.passed} passed, ${count.failed} failed of ${tally!.of})` : ''}`;
      const text =
        outcome === 'roll'
          ? `${t.name}: ${ability.toUpperCase()} save ${r.autoFail ? 'fails' : r.total} vs DC ${dc} against ${eff.name}. ${result}.`
          : `${t.name}: ${ability.toUpperCase()} save vs DC ${dc} against ${eff.name} manually ${r.passed ? 'passed' : 'failed'}. ${result}.`;
      persistEncounter((prev) =>
        settleEffectConditions(prev, {
          ...prev,
          activeEffects: prev.activeEffects.flatMap((e) => (e.id === eff.id ? (next ?? []) : e)),
        })
      );
      appendLog(text, r.passed ? 'info' : 'warn', {
        visibility: rollVisibility(t),
        ...(outcome === 'roll'
          ? {
              kind: 'roll' as const,
              card: { label: `${t.name}: ${eff.name} save`, mode: r.mode, total: r.total, notes: [...r.notes, `DC ${dc}: ${r.passed ? 'passed' : 'failed'}. ${result}`] },
            }
          : {}),
      });
    },
    [core.pendingRepeatSavePrompts, core.clearPendingRepeatSavePrompt, core.encounterRef, encounter, rollSaveFor, persistEncounter, appendLog, rollVisibility]
  );

  /** Applies repeating damage from active effects at the start or end of a combatant's turn. */
  const applyTurnDamages = useCallback(
    (state: CombatEncounterState, combatantId: string | undefined, when: 'start' | 'end'): CombatEncounterState => {
      if (!combatantId) return state;
      const effects = turnDamagesOf(state, combatantId, when);
      if (effects.length === 0) return state;
      let nextState = state;
      for (const eff of effects) {
        const td = eff.turnDamage!;
        const t = nextState.combatants.find((c) => c.id === combatantId);
        if (!t || (t.kind !== 'pc' && t.hp.current <= 0)) continue;
        const rolled = Math.max(0, evaluateDiceExpression(td.dice, 'normal').total);
        const { appliedDamage, note } = adjustDamageForTargetDefenses(
          rolled,
          td.type,
          t,
          defensesOf(t),
          undefined,
          isTokenInWater(t, nextState.map?.terrainCells)
        );
        const vis: LogVisibility = t.hidden ? 'dm_hidden' : 'public';
        const noteStr = note ? ` [${note}]` : '';
        if ((t.characterId ?? t.id) === rawChar.id) {
          adjustHp(-appliedDamage);
          const freshHp = core.rawCharRef.current.hp;
          const line = `${t.name}: ${appliedDamage} ${td.type} damage from ${eff.name} (${when} of turn, rolled ${rolled})${noteStr} (HP -> ${freshHp.current}).`;
          appendLog(line, 'roll', { visibility: vis });
          nextState = {
            ...nextState,
            combatants: nextState.combatants.map((c) =>
              c.id === t.id ? { ...c, hp: { ...c.hp, current: freshHp.current, temp: freshHp.temp } } : c
            ),
          };
        } else {
          const tempAbsorbed = Math.min(t.hp.temp, appliedDamage);
          const tempRemaining = t.hp.temp - tempAbsorbed;
          const hpLoss = appliedDamage - tempAbsorbed;
          const nextHp = Math.max(0, t.hp.current - hpLoss);
          const concDc = appliedDamage > 0 && nextHp > 0 && nextState.activeEffects.some((e) => e.sourceCombatantId === t.id && e.isConcentration)
            ? Math.max(10, Math.floor(appliedDamage / 2))
            : null;
          const line = `${t.name}: ${appliedDamage} ${td.type} damage from ${eff.name} (${when} of turn, rolled ${rolled})${noteStr} (HP -> ${nextHp}).`;
          appendLog(line, 'roll', {
            visibility: vis,
            publicText: t.kind === 'pc' ? line : line.replace(` (HP -> ${nextHp})`, ''),
          });
          nextState = {
            ...nextState,
            combatants: nextState.combatants.map((c) =>
              c.id === t.id ? { ...c, hp: { ...c.hp, current: nextHp, temp: tempRemaining } } : c
            ),
          };
          const out = { targetId: t.id, targetName: t.name, appliedDamage, nextHp, tempRemaining, concentrationDc: concDc, isCrit: false };
          if (t.kind === 'pc' && appliedDamage > 0) hitSavedSheet(out, undefined);
          askConcentration(out, t, vis);
        }
      }
      return nextState;
    },
    [defensesOf, rawChar.id, adjustHp, core.rawCharRef, appendLog, hitSavedSheet, askConcentration]
  );

  const stepCombatTurn = useCallback(() => {
    const current = core.encounterRef.current ?? encounter;
    const before = new Set(current.log);
    const endingId = current.combatants[current.activeTurnIndex]?.id;
    const damagedEnd = current.initiativeRolled ? applyTurnDamages(current, endingId, 'end') : current;
    const ended = damagedEnd.initiativeRolled ? rollRepeatSaves(damagedEnd, endingId, 'end') : damagedEnd;
    const moved = settleEffectConditions(ended, advanceToNextTurn(ended));
    const startingId = moved.combatants[moved.activeTurnIndex]?.id;
    const damagedStart = applyTurnDamages(moved, startingId, 'start');
    const next = rollRepeatSaves(damagedStart, startingId, 'start');
    const starter = next.combatants[next.activeTurnIndex];
    const starterId = starter?.characterId ?? starter?.id;
    const sheet = starter?.kind !== 'pc' ? undefined : starterId === rawChar.id ? core.rawCharRef.current : core.characterList.find((ch) => ch.id === starterId);
    const starterInWater = starter ? isTokenInWater(starter, next.map?.terrainCells) : false;
    const starterNeedsBreath = Boolean(starter && !canBreatheUnderwater(starter) && (starterInWater || starter.holdingBreath));
    const starterConScore = sheet?.baseAbilities?.con !== undefined
      ? sheet.baseAbilities.con + (sheet.bonusAbilities?.con ?? 0)
      : starter?.monsterMeta?.abilities?.con;
    const starterConMod = starterConScore !== undefined ? Math.floor((starterConScore - 10) / 2) : 0;
    const nextBreath =
      starter && next.initiativeRolled
        ? !starterNeedsBreath
          ? undefined
          : starter.breathRoundsRemaining === undefined && starter.chokeRoundsRemaining === undefined
            ? Math.max(0, computeHoldBreathRounds(starterConMod) - 1)
            : starter.breathRoundsRemaining !== undefined && starter.breathRoundsRemaining > 0
              ? starter.breathRoundsRemaining - 1
              : starter.breathRoundsRemaining
        : starter?.breathRoundsRemaining;
    const nextChoke =
      starter && next.initiativeRolled
        ? nextBreath !== undefined && nextBreath > 0
          ? starter.chokeRoundsRemaining
          : stepBreathCounter(starter.chokeRoundsRemaining, starterConMod, starterNeedsBreath)
        : starter?.chokeRoundsRemaining;
    const finalNext =
      starter && (nextChoke !== starter.chokeRoundsRemaining || nextBreath !== starter.breathRoundsRemaining)
        ? {
            ...next,
            combatants: next.combatants.map((c) => {
              if (c.id !== starter.id) return c;
              const { holdingBreath: _oldHold, chokeRoundsRemaining: _oldChoke, breathRoundsRemaining: _oldBreath, ...rest } = c;
              void _oldHold;
              void _oldChoke;
              void _oldBreath;
              return {
                ...rest,
                ...(starterNeedsBreath && c.holdingBreath ? { holdingBreath: true } : {}),
                ...(nextBreath !== undefined ? { breathRoundsRemaining: nextBreath } : {}),
                ...(nextChoke !== undefined ? { chokeRoundsRemaining: nextChoke } : {}),
              };
            }),
          }
        : next;
    persistEncounter(() => finalNext);
    core.clearPendingSentinelPrompt();
    core.clearPendingOaPrompt();
    core.clearPendingReactionPrompt();
    core.clearMasteryPrompts();
    // Shield lasts until the caster's next turn starts (a Live Table player's own browser does this for them)
    if (starter && sheet && endSpellEffects(sheet.items, 'turn') !== sheet.items) {
      syncSavedPcFromCombatant(starter.id, (ch) => ({ ...ch, items: endSpellEffects(ch.items, 'turn') }));
    }
    const added = next.log.filter((l) => !before.has(l));
    for (const entry of added) {
      appendLog(
        `[Round ${next.round}] ${entry.message}`,
        entry.severity === 'warning' ? 'warn' : entry.severity === 'crit' ? 'crit' : 'info'
      );
    }
    if (starter && next.initiativeRolled) {
      const reminders = collectTurnReminders(next, starter.id, 'start');
      const summary = formatTurnRemindersSummary(starter.name, reminders);
      if (summary) appendLog(summary, 'info');
    }
    if (starter && starterNeedsBreath && next.initiativeRolled) {
      if (nextBreath === 0 && (starter.breathRoundsRemaining ?? 0) > 0) {
        const text = `${starter.name} ran out of breath and is now choking (${nextChoke} round${nextChoke === 1 ? '' : 's'} left).`;
        appendLog(text, 'warn');
        core.pushToast(text, 'warn');
      } else if (nextChoke !== starter.chokeRoundsRemaining) {
        if (nextChoke === 0) {
          const text = `${starter.name} is suffocating (0 choking rounds left — drops to 0 HP).`;
          appendLog(text, 'warn');
          core.pushToast(text, 'warn');
        } else if (nextChoke !== undefined && starter.chokeRoundsRemaining === undefined) {
          appendLog(`${starter.name} is submerged (${nextChoke} choking round${nextChoke === 1 ? '' : 's'} remaining).`, 'info');
        }
      }
    }
    if (starter && sheet && starter.hp.current <= 0 && needsDeathSave(sheet.deathSaves)) {
      const text = `${starter.name} is at 0 HP: roll a death save.`;
      appendLog(text, 'warn');
      core.pushToast(text, 'warn');
    }
    const endingNode = current.combatants[current.activeTurnIndex];
    const wrappedNewRound = finalNext.round > current.round;
    if (
      finalNext.lairAction?.enabled &&
      finalNext.initiativeRolled &&
      shouldTriggerLairAction(endingNode?.initiative, starter?.initiative, wrappedNewRound)
    ) {
      const lairText = `Lair Action (Initiative 20): ${finalNext.lairAction.name}${finalNext.lairAction.description ? ` — ${finalNext.lairAction.description}` : ''}`;
      appendLog(lairText, 'warn');
      core.pushToast(lairText, 'warn');
    }
    const mapTemplates = finalNext.map?.templates ?? [];
    const mapGridFeet = finalNext.map?.gridFeet ?? 5;
    if (endingNode && current.initiativeRolled && mapTemplates.length > 0) {
      for (const tpl of collectTriggeredHazards(endingNode, undefined, mapTemplates, mapGridFeet, 'end_turn')) {
        const h = tpl.hazard!;
        const msg = `Hazard (${h.label}): ${endingNode.name} ended turn in zone — DC ${h.saveDc} ${h.saveAbility.toUpperCase()} save (${h.damageFormula}${h.damageType ? ` ${h.damageType}` : ''}${h.halfOnSave ? ', half on save' : ''}).`;
        appendLog(msg, 'warn');
        core.pushToast(msg, 'warn');
      }
    }
    if (starter && finalNext.initiativeRolled && mapTemplates.length > 0) {
      for (const tpl of collectTriggeredHazards(starter, undefined, mapTemplates, mapGridFeet, 'start_turn')) {
        const h = tpl.hazard!;
        const msg = `Hazard (${h.label}): ${starter.name} started turn in zone — DC ${h.saveDc} ${h.saveAbility.toUpperCase()} save (${h.damageFormula}${h.damageType ? ` ${h.damageType}` : ''}${h.halfOnSave ? ', half on save' : ''}).`;
        appendLog(msg, 'warn');
        core.pushToast(msg, 'warn');
      }
    }
  }, [core.encounterRef, core.rawCharRef, core.characterList, core.pushToast, rawChar.id, encounter, applyTurnDamages, rollRepeatSaves, syncSavedPcFromCombatant, persistEncounter, appendLog]);

  /** One button: alert the players, roll monsters/NPCs and PCs with no connected seat; seated players roll their own. */
  const startCombat = useCallback(() => {
    const seatedIds = new Set(
      (liveSessionRef.current?.getState().peers ?? [])
        .filter((p) => p.status !== 'lost' && p.claimedTokenId)
        .map((p) => p.claimedTokenId as string)
    );
    const notes = initiativeModeNotes(encounterRef.current.combatants, houseRules.surpriseRule, seatedIds, conditionsOf);
    persistEncounter((prev) => ({
      ...prev,
      round: 1,
      activeTurnIndex: 0,
      initiativeRolled: true,
      combatants: rollAllInitiativeOrder(prev.combatants, undefined, houseRules.surpriseRule, seatedIds, conditionsOf, initiativeBonusOf),
    }));
    appendLog(
      (seatedIds.size > 0
        ? 'Combat started: monsters and PCs without a seat rolled; seated players roll their own.'
        : 'Combat started: initiative rolled for everyone.') + (notes.length > 0 ? ` ${notes.join(', ')}.` : ''),
      'roll'
    );
    startEncounterAlert();
  }, [houseRules.surpriseRule, encounterRef, conditionsOf, initiativeBonusOf, persistEncounter, appendLog, liveSessionRef, startEncounterAlert]);

  const {
    resolveCombatManeuver,
    resolveOpportunityAttack,
    escapeCombatantGrapple,
    releaseGrapple,
    standUpCombatant,
    resetCombatantMovement,
  } = useCombatManeuvers(core, toggleCombatantCondition);

  const setCombatantElevation = useCallback(
    (combatantId: string, feet: number) => {
      if (!Number.isFinite(feet)) return;
      const clamped = Math.max(0, Math.min(1000, Math.round(feet)));
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === combatantId ? { ...c, elevationFeet: clamped } : c
        ),
      }));
    },
    [persistEncounter]
  );

  const setCombatantMount = useCallback(
    (combatantId: string, mountId: string | undefined) => {
      if (mountId === combatantId) return;
      const currentEnc = encounterRef.current ?? encounter;
      const rider = currentEnc.combatants.find((c) => c.id === combatantId);
      if (!rider) return;
      const costFeet = computeDismountCostFeet(rider.speedFeet ?? 30);
      if (!mountId) {
        if (!rider.mountedOnId) return;
        const oldMount = currentEnc.combatants.find((c) => c.id === rider.mountedOnId);
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) => {
            if (c.id !== combatantId) return c;
            const { mountedOnId: _old, mountControl: _oldCtrl, ...rest } = c;
            void _old;
            void _oldCtrl;
            return { ...rest, movementUsedFeet: (c.movementUsedFeet ?? 0) + costFeet };
          }),
        }));
        appendLog(
          `${rider.name} dismounted${oldMount ? ` from ${oldMount.name}` : ''} (spent ${costFeet} ft movement).`,
          'info'
        );
        const session = liveSessionRef.current;
        const secret = session?.getState().role === 'host' && rider.hidden;
        if (session && session.getState().role !== 'idle' && !secret) {
          session.broadcast({
            type: 'token_mount',
            senderId: session.senderId,
            senderName: rawChar.name,
            combatantId,
          });
        }
        return;
      }
      const mount = currentEnc.combatants.find((c) => c.id === mountId);
      if (!mount) return;
      const visited = new Set<string>([combatantId]);
      let curId: string | undefined = mount.id;
      while (curId) {
        if (visited.has(curId)) return;
        visited.add(curId);
        curId = currentEnc.combatants.find((c) => c.id === curId)?.mountedOnId;
      }
      const warnings: string[] = [];
      const sizeOrder: Record<string, number> = {
        tiny: 0,
        small: 1,
        medium: 2,
        large: 3,
        huge: 4,
        gargantuan: 5,
      };
      const riderSize = (rider.size ?? rider.monsterMeta?.size ?? 'medium').toLowerCase();
      const mountSize = (mount.size ?? mount.monsterMeta?.size ?? 'medium').toLowerCase();
      if ((sizeOrder[mountSize] ?? 2) <= (sizeOrder[riderSize] ?? 2)) {
        warnings.push(`${mount.name} (${mountSize}) is not at least one size larger than ${rider.name} (${riderSize})`);
      }
      if (
        rider.x !== undefined &&
        rider.y !== undefined &&
        mount.x !== undefined &&
        mount.y !== undefined
      ) {
        const gridFeet = currentEnc.map?.gridFeet ?? 5;
        const distFeet = Math.max(Math.abs(rider.x - mount.x), Math.abs(rider.y - mount.y)) * gridFeet;
        if (distFeet > 5) {
          warnings.push(`${mount.name} is ${distFeet} ft away (must be within 5 ft)`);
        }
      }
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === combatantId
            ? {
                ...c,
                mountedOnId: mountId,
                x: mount.x,
                y: mount.y,
                movementUsedFeet: (c.movementUsedFeet ?? 0) + costFeet,
              }
            : c
        ),
      }));
      appendLog(
        `${rider.name} mounted ${mount.name} (spent ${costFeet} ft movement).`,
        'info'
      );
      if (warnings.length > 0) {
        const warnText = `Mount warning for ${rider.name}: ${warnings.join('; ')}.`;
        appendLog(warnText, 'warn');
        core.pushToast(warnText, 'warn');
      }
      const session = liveSessionRef.current;
      const secret = session?.getState().role === 'host' && (rider.hidden || mount.hidden);
      if (session && session.getState().role !== 'idle' && !secret) {
        session.broadcast({
          type: 'token_mount',
          senderId: session.senderId,
          senderName: rawChar.name,
          combatantId,
          mountId,
        });
      }
    },
    [encounterRef, encounter, persistEncounter, appendLog, liveSessionRef, rawChar.name, core.pushToast]
  );

  const resolveForcedDismountSave = useCallback(
    (combatantId: string) => {
      const currentEnc = encounterRef.current ?? encounter;
      const rider = currentEnc.combatants.find((c) => c.id === combatantId);
      if (!rider || !rider.mountedOnId) return;
      const mount = currentEnc.combatants.find((c) => c.id === rider.mountedOnId);
      const dc = computeMountFallSaveDc();
      const squeezeDis = evaluateSqueezing(rider).dexSaveDisadvantage;
      const r1 = Math.floor(Math.random() * 20) + 1;
      const r2 = squeezeDis ? Math.floor(Math.random() * 20) + 1 : r1;
      const d20 = squeezeDis ? Math.min(r1, r2) : r1;
      const total = d20 + rider.dexModifier;
      const passed = total >= dc;
      const rollLabel = squeezeDis
        ? `min(${r1}, ${r2}) = ${d20}${rider.dexModifier >= 0 ? `+${rider.dexModifier}` : rider.dexModifier}`
        : `${d20}${rider.dexModifier >= 0 ? `+${rider.dexModifier}` : rider.dexModifier}`;
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) => {
          if (c.id !== combatantId) return c;
          const { mountedOnId: _old, mountControl: _oldCtrl, ...rest } = c;
          void _old;
          void _oldCtrl;
          const nextConditions =
            passed || c.conditions.includes('Prone')
              ? c.conditions
              : [...c.conditions, 'Prone'];
          return { ...rest, conditions: nextConditions };
        }),
      }));
      const fromText = mount ? ` from ${mount.name}` : '';
      appendLog(
        `${rider.name} forced dismount${fromText}: DEX save ${rollLabel} = ${total} vs DC ${dc} — ${passed ? 'landed safely on their feet' : 'fell Prone'}.`,
        passed ? 'info' : 'warn'
      );
      const session = liveSessionRef.current;
      const secret = session?.getState().role === 'host' && rider.hidden;
      if (session && session.getState().role !== 'idle' && !secret) {
        session.broadcast({
          type: 'token_mount',
          senderId: session.senderId,
          senderName: rawChar.name,
          combatantId,
        });
      }
    },
    [encounterRef, encounter, persistEncounter, appendLog, liveSessionRef, rawChar.name]
  );

  const setCombatantMountControl = useCallback(
    (combatantId: string, control: 'controlled' | 'independent') => {
      const currentEnc = encounterRef.current ?? encounter;
      const rider = currentEnc.combatants.find((c) => c.id === combatantId);
      if (!rider || !rider.mountedOnId) return;
      const mount = currentEnc.combatants.find((c) => c.id === rider.mountedOnId);
      if (!mount) return;
      persistEncounter((prev) => {
        const latestRider = prev.combatants.find((c) => c.id === combatantId);
        const latestMountId = latestRider?.mountedOnId;
        if (!latestRider || !latestMountId) return prev;
        const updated = prev.combatants.map((c) => {
          if (c.id === combatantId) return { ...c, mountControl: control };
          if (control === 'controlled' && c.id === latestMountId) {
            return { ...c, initiative: latestRider.initiative };
          }
          return c;
        });
        if (control !== 'controlled') {
          return { ...prev, combatants: updated };
        }
        const nextCombatants = sortInitiativeOrder(updated);
        return {
          ...prev,
          activeTurnIndex: preserveActiveTurnIndex(prev.combatants, prev.activeTurnIndex, nextCombatants),
          combatants: nextCombatants,
        };
      });
      const session = liveSessionRef.current;
      const secret = session?.getState().role === 'host' && (rider.hidden || mount.hidden);
      if (session && session.getState().role !== 'idle' && !secret) {
        session.broadcast({
          type: 'token_mount',
          senderId: session.senderId,
          senderName: rawChar.name,
          combatantId,
          mountId: mount.id,
          mountControl: control,
        });
      }
      appendLog(
        control === 'controlled'
          ? `${mount.name} set as controlled mount for ${rider.name} (shares initiative ${rider.initiative}; Dash/Disengage/Dodge only).`
          : `${mount.name} set as independent mount for ${rider.name}.`,
        'info'
      );
    },
    [encounterRef, encounter, persistEncounter, appendLog, liveSessionRef, rawChar.name]
  );

  const clearCombatantCurse = useCallback(
    (combatantId: string) => {
      const currentEnc = encounterRef.current ?? encounter;
      const target = currentEnc.combatants.find((c) => c.id === combatantId);
      if (!target) return;
      const blockedConds = target.conditions.filter((cond) => isHealingBlocked([cond]));
      if (blockedConds.length === 0) return;
      for (const cond of blockedConds) {
        toggleCombatantCondition(combatantId, cond);
      }
      appendLog(`Removed curse/healing block from ${target.name} (${blockedConds.join(', ')}).`, 'info');
    },
    [encounterRef, encounter, toggleCombatantCondition, appendLog]
  );

  const startCombatantHoldBreath = useCallback(
    (combatantId: string) => {
      const currentEnc = encounterRef.current ?? encounter;
      const target = currentEnc.combatants.find((c) => c.id === combatantId);
      if (!target) return;
      if (canBreatheUnderwater(target)) return;
      if (target.breathRoundsRemaining !== undefined || target.chokeRoundsRemaining !== undefined) return;
      const targetId = target.characterId ?? target.id;
      const sheet =
        target.kind !== 'pc'
          ? undefined
          : targetId === rawChar.id
            ? core.rawCharRef.current
            : core.characterList.find((ch) => ch.id === targetId);
      const conScore =
        sheet?.baseAbilities?.con !== undefined
          ? sheet.baseAbilities.con + (sheet.bonusAbilities?.con ?? 0)
          : target.monsterMeta?.abilities?.con;
      const conMod = conScore !== undefined ? Math.floor((conScore - 10) / 2) : 0;
      const rounds = computeHoldBreathRounds(conMod);
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === combatantId ? { ...c, holdingBreath: true, breathRoundsRemaining: rounds } : c
        ),
      }));
      appendLog(`${target.name} begins holding their breath (${rounds} rounds).`, 'info');
    },
    [encounterRef, encounter, rawChar.id, core.rawCharRef, core.characterList, persistEncounter, appendLog]
  );

  const clearCombatantBreath = useCallback(
    (combatantId: string) => {
      const currentEnc = encounterRef.current ?? encounter;
      const target = currentEnc.combatants.find((c) => c.id === combatantId);
      if (!target) return;
      if (!target.holdingBreath && target.breathRoundsRemaining === undefined && target.chokeRoundsRemaining === undefined) return;
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) => {
          if (c.id !== combatantId) return c;
          const { holdingBreath: _oldHold, breathRoundsRemaining: _oldBreath, chokeRoundsRemaining: _oldChoke, ...rest } = c;
          void _oldHold;
          void _oldBreath;
          void _oldChoke;
          return rest;
        }),
      }));
      appendLog(`${target.name} surfaces and catches their breath.`, 'info');
    },
    [encounterRef, encounter, persistEncounter, appendLog]
  );

  const resolveCombatantFall = useCallback(
    (combatantId: string) => {
      const currentEnc = encounterRef.current ?? encounter;
      const target = currentEnc.combatants.find((c) => c.id === combatantId);
      if (!target) return;
      const elev = target.elevationFeet ?? 0;
      if (elev <= 0) return;

      const { fallFeet, diceCount, formula } = computeFallDamageDice(elev);
      const vis = rollVisibility(target);
      if (diceCount === 0) {
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) =>
            c.id === combatantId ? { ...c, elevationFeet: 0 } : c
          ),
        }));
        appendLog(`${target.name} drops ${fallFeet} ft safely (no fall damage).`, 'info', { visibility: vis });
        return;
      }

      const gridFeet = currentEnc.map?.gridFeet ?? 5;
      for (const other of currentEnc.combatants) {
        if ((other.hidden && other.id !== target.id) || !canCombatantTakeReaction(other)) continue;
        if (other.id !== target.id && measureGridDistanceFeet(target, other, gridFeet) > 60) continue;
        const otherChar = other.characterId
          ? core.characterList.find((c) => c.id === other.characterId)
          : core.characterList.find((c) => c.id === other.id);
        if (!otherChar) continue;
        const fallPrompts = matchCombatEventReactions(computeCharacterSheet(otherChar), 'falling');
        if (fallPrompts.length > 0) {
          core.setPendingReactionPrompt({
            combatantId: other.id,
            combatantName: other.name,
            event: 'falling',
            prompts: fallPrompts,
          });
          notifyReactionSeatNotice(core.liveSessionRef.current, other.id, 'falling', fallPrompts);
          break;
        }
      }

      const roll = evaluateDiceExpression(formula, 'normal');
      const adjusted = adjustDamageForTargetDefenses(roll.total, 'bludgeoning', target, defensesOf(target));
      const dmg = adjusted.appliedDamage;
      const targetCharId = target.characterId ?? target.id;
      const isSavedPc = target.kind === 'pc' && targetCharId !== rawChar.id;
      const pcSheet = isSavedPc
        ? shapedSheet(target) ?? core.characterList.find((c) => c.id === targetCharId)
        : undefined;
      const fallAfter = isSavedPc && dmg > 0
        ? applyHpDelta(
            {
              hp: { ...(pcSheet?.hp ?? target.hp), current: target.hp.current, temp: target.hp.temp, max: target.hp.max },
              wildShapeForm: pcSheet?.wildShapeForm,
              deathSaves: pcSheet?.deathSaves ?? { successes: 0, failures: 0 },
            },
            -dmg
          )
        : null;
      const tempAbsorbed = Math.min(target.hp.temp, dmg);
      const nextTemp = fallAfter ? fallAfter.sheet.hp.temp : target.hp.temp - tempAbsorbed;
      const nextHp = fallAfter ? fallAfter.sheet.hp.current : Math.max(0, target.hp.current - (dmg - tempAbsorbed));
      const landProne = dmg > 0 && !target.conditions.includes('Prone');
      const note = adjusted.note ? ` [${adjusted.note}]` : '';

      persistEncounter((prev) => {
        let nextCombatants = prev.combatants.map((c) => {
          if (c.mountedOnId === combatantId) {
            return { ...c, elevationFeet: 0 };
          }
          if (c.id !== combatantId) return c;
          return {
            ...c,
            elevationFeet: 0,
            ...(targetCharId !== rawChar.id ? { hp: { ...c.hp, current: nextHp, temp: nextTemp } } : {}),
            conditions: landProne ? [...c.conditions, 'Prone'] : c.conditions,
          };
        });
        if (nextHp <= 0) {
          nextCombatants = releaseGrapplesHeldBy(nextCombatants, combatantId).combatants;
        }
        return { ...prev, combatants: nextCombatants };
      });

      if (targetCharId === rawChar.id && dmg > 0) {
        adjustHp(-dmg);
      } else if (isSavedPc && dmg > 0) {
        if (fallAfter?.shape) {
          appendLog(shapeLine(fallAfter.shape, target.name), fallAfter.shape.reverted ? 'warn' : 'info');
        } else {
          reportDeathHit(combatantId, target.name, deathFailuresFrom(target.hp, dmg));
        }
        syncSavedPcFromCombatant(combatantId, (prevChar) => ({ ...prevChar, ...applyHpDelta(prevChar, -dmg).sheet }));
      }

      const fallMsg = `${target.name} falls ${fallFeet} ft (${formula} = ${roll.total}${note}) for ${dmg} bludgeoning dmg${landProne ? ', lands Prone' : ''} (HP -> ${nextHp}).`;
      appendLog(fallMsg, 'roll', {
        visibility: vis,
        kind: 'roll',
        card: rollCardFromResult(
          `${target.name}: Fall (${fallFeet} ft)`,
          roll,
          [`bludgeoning • ${dmg} dmg`, ...(adjusted.note ? [adjusted.note] : [])]
        ),
      });
      if (dmg > 0) {
        askConcentration(
          { targetId: target.id, targetName: target.name, nextHp, concentrationDc: Math.max(10, Math.floor(dmg / 2)) },
          target,
          vis
        );
      }
    },
    [encounterRef, encounter, rollVisibility, persistEncounter, appendLog, defensesOf, rawChar.id, adjustHp, syncSavedPcFromCombatant, shapedSheet, reportDeathHit, core.characterList, core.setPendingReactionPrompt, core.liveSessionRef, askConcentration]
  );

  return {
    startCombat,
    addMonsterToEncounter,
    spawnMonsterFromCompendium,
    stepCombatTurn,
    resolveRepeatSavePrompt,
    healCombatants,
    adjustCombatantHp,
    setCombatantInitiative,
    toggleCombatantCondition,
    toggleCombatantEconomy,
    resolveCombatManeuver,
    resolveOpportunityAttack,
    escapeCombatantGrapple,
    releaseGrapple,
    standUpCombatant,
    resetCombatantMovement,
    setCombatantElevation,
    setCombatantMount,
    setCombatantMountControl,
    resolveForcedDismountSave,
    resolveCombatantFall,
    clearCombatantCurse,
    startCombatantHoldBreath,
    clearCombatantBreath,
    removeCombatant,
    dropConcentration,
    rollConcentrationSave,
    resetEncounter,
    switchEncounter,
    createEncounter,
    duplicateEncounter,
    deleteEncounter,
    addPartyToEncounter,
    addTimedCombatEffect,
    rollAllInitiative,
    moveCombatantOrder,
    toggleCombatantHidden,
    setCombatantSize,
    adjustLegendaryActions,
    adjustLegendaryResistances,
    useLegendaryResistance,
    setEncounterLairAction,
    toggleOrRollRecharge,
    targetAttackCombatants,
    triggerMultiattack,
    targetSaveCombatants,
    targetAutoCombatants,
    applyPendingMastery,
    dismissMasteryPrompt,
    dismissInitiativeAlert,
    startEncounterAlert,
  };
}
