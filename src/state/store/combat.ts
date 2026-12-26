import type { Defenses } from '../../engine/target-combat';
import { isMagicMissile } from '../../engine/auto-hit';
import { endSpellEffects, shieldIsUp } from '../../engine/spell-effects';
import { RAGE_RESISTANCES } from '../../engine/class-riders';
import { resolveTargetAuto } from '../../engine/target-combat';
import type { ResolvedCharacterSheet } from '../../types/character';
import type { LogVisibility } from '../../engine/game-log';
import type { ActiveEffect, CombatantNode } from '../../types/combat';
import { useCallback, useEffect, useRef } from 'react';
import { addDeathFailures, applyHpDelta, applyMaxHpReduction, deathFailureLine, deathFailuresFrom, drainAmountForRule, effectiveMaxHp, needsDeathSave, parseMaxHpReduction, shapeLine, type HpChange } from '../../engine/hp-change';
import { isHealingBlocked } from '../../engine/curses-and-diseases';
import { buildManeuverActor, computeShovePushDestination, effectiveSpeedFeet, isDodgeActive, isFlanking, releaseGrapplesHeldBy, releaseOutOfReachGrapples, resolveGrappleEscape, resolveGrappleOrShove, standUpBlockedReason, type ManeuverKind } from '../../engine/combat-maneuvers';
import { applySentinelStop, detectSentinelAllyReactions, hasSentinelTrait } from '../../engine/opportunity-attack';
import { CombatEncounterState } from '../../types/combat';
import { adjustDamageForTargetDefenses, hasMagicResistance, resolveTargetAttack, resolveTargetSaveModifier, resolveTargetSaves, targetSaveState } from '../../engine/target-combat';
import { rollCardFromResult } from '../../engine/game-log';
import {
  checkLineOfSightAndCover,
  enemyBeside,
  ignoresEnemyBeside,
  isRangedAttack,
  measureGridDistanceFeet,
  outOfRange,
  parseAttackRangeFeet,
} from '../../engine/vtt-aoe';
import { expandMultiattackSteps, formatMultiattackSteps } from '../../engine/multiattack';
import { Activity, MultiattackStep, TurnDamage } from '../../types/compendium';
import { AbilityKey, ActionEconomy, RollMode, WeaponMastery } from '../../types/core';
import { HAND_CAUSE, attackedConditionSources, critCondition, exhaustionPenaltyNote, resolveConditionRollMode } from '../../engine/conditions';
import { causesOf, modeWithExtraCauses, rollModeNotes, type ModeCauses } from '../../engine/roll-reasons';
import { computeCharacterSheet } from '../../engine/rules-math';
import { evaluateDiceExpression, resolveRollMode } from '../../engine/dice';
import { affectsOf, unaffectedReason } from '../../engine/creature-types';
import { afterRepeatSave, inflictConditions, repeatSavesOf, settleEffectConditions, turnDamagesOf, type InflictRequest } from '../../engine/effect-conditions';
import { inflictsOf } from '../../engine/save-conditions';
import { advanceToNextTurn, dropConcentrationForCombatant, initiativeModeNotes, isDefeated, rollAllInitiativeOrder, sortInitiativeOrder } from '../../engine/combat-machine';
import type { StoreCore } from './core';
import { preserveActiveTurnIndex, targetAttackCard } from './combat-helpers';
import { useEncounterCrud } from './combat-encounters';
import { useCombatTurnMeta } from './combat-turn-meta';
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
    characterList,
    rollMode,
    houseRules,
    liveStatus,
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
    toggleOrRollRecharge,
    dismissInitiativeAlert,
    startEncounterAlert,
  } = useCombatTurnMeta(core, rollVisibility);

  const syncSavedPcFromCombatant = useCallback(
    (combatantId: string, updater: (prevChar: StoreCore['rawChar']) => StoreCore['rawChar']) => {
      const node = (core.encounterRef.current ?? encounter).combatants.find((c) => c.id === combatantId);
      const targetCharId = node?.characterId ?? combatantId;
      if (targetCharId === rawChar.id) {
        core.persistCharacter(updater);
        return;
      }
      let ownAc: number | undefined;
      core.persistSavedCharacter(targetCharId, (saved) => {
        const changed = updater(saved);
        const updated = saved.hp.current > 0 && changed.hp.current <= 0 ? { ...changed, items: endSpellEffects(changed.items, 'concentration') } : changed;
        // out of the beast form: the token gets the character's own AC back (the open sheet does this by itself)
        // or the AC without a spell that has ended
        if ((saved.wildShapeForm && !updated.wildShapeForm) || saved.items.some((i, n) => i.effectActive && updated.items[n]?.effectActive === false)) ownAc = computeCharacterSheet(updated, houseRules).ac.final;
        return updated.hp.current <= 0 ? { ...updated, conditions: updated.conditions.filter((x) => x.toLowerCase() !== 'concentrating') } : updated;
      });
      if (ownAc !== undefined) {
        const ac = ownAc;
        persistEncounter((prev) => ({ ...prev, combatants: prev.combatants.map((c) => (c.id === combatantId ? { ...c, ac } : c)) }));
      }
    },
    [core.encounterRef, encounter.combatants, rawChar.id, core, houseRules, persistEncounter]
  );

  /** The sheet behind a token while that character is in beast form. */
  const shapedSheet = useCallback(
    (t: CombatantNode) => {
      if (t.kind !== 'pc') return undefined;
      const id = t.characterId ?? t.id;
      const ch = id === rawChar.id ? rawChar : core.characterList.find((c) => c.id === id);
      return ch?.wildShapeForm ? ch : undefined;
    },
    [rawChar, core.characterList]
  );

  /** A hit on a concentrating creature whose sheet is not open (the open sheet asks in `adjustHp`). One line per hit. */
  const askConcentration = useCallback(
    (o: { targetId: string; targetName: string; concentrationDc: number | null; nextHp: number }, node: CombatantNode | undefined, vis: LogVisibility) => {
      // the open sheet asks in `adjustHp`, its player included
      if (!node || !o.concentrationDc || o.targetId === rawChar.id) return;
      if (o.nextHp <= 0) {
        core.seatChecksRef.current.delete(o.targetId);
        return;
      }
      core.promptSeatConcentration(o.targetId, o.concentrationDc);
      const concentrating =
        node.conditions.some((c) => c.toLowerCase() === 'concentrating') ||
        encounter.activeEffects.some((e) => e.sourceCombatantId === o.targetId && e.isConcentration);
      if (!concentrating) return;
      const isPc = node.kind === 'pc';
      appendLog(`Concentration Check: ${o.targetName} (DC ${o.concentrationDc} CON save).`, 'warn', isPc ? {} : { visibility: vis });
      if (isPc) setPendingConcDc(o.concentrationDc, node.characterId ?? node.id);
    },
    [encounter.activeEffects, rawChar.id, appendLog, setPendingConcDc]
  );

  /**
   * A targeted hit on a shaped character lands on the beast first. Corrects the outcome to the character's own HP
   * (what the token and the log show) and returns the sheet's change.
   */
  const throughBeast = useCallback(
    (o: { targetId: string; appliedDamage: number; nextHp: number; tempRemaining: number }, t: CombatantNode | undefined) => {
      const ch = t && shapedSheet(t);
      if (!ch || o.appliedDamage <= 0) return undefined;
      const change = applyHpDelta({ hp: { ...ch.hp, current: t.hp.current, temp: t.hp.temp }, wildShapeForm: ch.wildShapeForm, deathSaves: ch.deathSaves }, -o.appliedDamage);
      o.nextHp = change.sheet.hp.current;
      o.tempRemaining = change.sheet.hp.temp;
      return change;
    },
    [shapedSheet]
  );

  /** Damage on a character at 0 HP: the line, and the player's own count when they sit at the table. */
  const reportDeathHit = useCallback(
    (combatantId: string, name: string, failures: number) => {
      if (failures <= 0) return;
      const id = encounter.combatants.find((c) => c.id === combatantId)?.characterId ?? combatantId;
      const saves = core.characterList.find((c) => c.id === id)?.deathSaves;
      core.sendSeatDeathHit(combatantId, failures);
      if (saves && saves.failures >= 3) return;
      appendLog(deathFailureLine(name, failures, saves && addDeathFailures(saves, failures).failures), 'warn');
    },
    [encounter.combatants, core.characterList, core.sendSeatDeathHit, appendLog]
  );

  /** Writes a targeted hit to the sheet of a character who is not the open one. */
  const hitSavedSheet = useCallback(
    (o: { targetId: string; targetName: string; appliedDamage: number; nextHp: number; tempRemaining: number; isCrit?: boolean }, change: HpChange | undefined) => {
      const before = encounter.combatants.find((c) => c.id === o.targetId);
      const failures = before && !change ? deathFailuresFrom(before.hp, o.appliedDamage, o.isCrit) : 0;
      syncSavedPcFromCombatant(o.targetId, (prevChar) =>
        change ? { ...prevChar, ...change.sheet } : { ...prevChar, hp: { ...prevChar.hp, current: o.nextHp, temp: o.tempRemaining }, deathSaves: addDeathFailures(prevChar.deathSaves, failures) }
      );
      reportDeathHit(o.targetId, o.targetName, failures);
      if (change?.shape) appendLog(shapeLine(change.shape, o.targetName), change.shape.reverted ? 'warn' : 'info');
    },
    [encounter.combatants, syncSavedPcFromCombatant, reportDeathHit, appendLog]
  );

  /** Heals tokens and the saved sheets behind them together: a sheet left behind writes its old number back on the next hit. */
  const healCombatants = useCallback(
    (targetIds: string[], amount: number) => {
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
      const target = encounter.combatants.find((c) => c.id === combatantId);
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
            ...(!has && ['Incapacitated', 'Paralyzed', 'Stunned', 'Unconscious'].includes(condition) ? { items: endSpellEffects(prevChar.items, 'concentration') } : {}),
          };
        });
      }
      const adding = target ? !target.conditions.includes(condition) : false;
      const breaksConc =
        adding &&
        (condition === 'Incapacitated' ||
          condition === 'Paralyzed' ||
          condition === 'Stunned' ||
          condition === 'Unconscious');
      const hadConc = encounter.activeEffects.some(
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
        const nextCombatants = prev.combatants.filter((c) => c.id !== combatantId);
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

  /** The sheet side of lost concentration: Shield of Faith, Haste and the like stop counting. */
  const endHeldEffects = useCallback(
    (combatantId: string) => {
      const node = encounter.combatants.find((c) => c.id === combatantId);
      const id = node?.characterId ?? combatantId;
      const sheet = id === rawChar.id ? core.rawCharRef.current : core.characterList.find((c) => c.id === id);
      if (!sheet || endSpellEffects(sheet.items, 'concentration') === sheet.items) return;
      syncSavedPcFromCombatant(combatantId, (c) => ({ ...c, items: endSpellEffects(c.items, 'concentration') }));
    },
    [encounter.combatants, rawChar.id, core.rawCharRef, core.characterList, syncSavedPcFromCombatant]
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

  /** The resolved sheet behind a character's token (open or saved); undefined for monsters and tokens without one. */
  const sheetOf = useCallback(
    (t: CombatantNode): ResolvedCharacterSheet | undefined => {
      if (t.kind !== 'pc') return undefined;
      const id = t.characterId ?? t.id;
      if (id === rawChar.id) return resolvedSheet;
      const saved = characterList.find((c) => c.id === id);
      return saved ? computeCharacterSheet(saved, houseRules) : undefined;
    },
    [rawChar.id, resolvedSheet, characterList, houseRules]
  );

  const sheetItemsOf = useCallback(
    (t: CombatantNode) => {
      if (t.kind !== 'pc') return [];
      const id = t.characterId ?? t.id;
      return id === rawChar.id ? rawChar.items : characterList.find((c) => c.id === id)?.items ?? [];
    },
    [rawChar.id, rawChar.items, characterList]
  );

  /** A character's resistances, immunities and vulnerabilities, with Rage while their token is raging. */
  const defensesOf = useCallback(
    (t: CombatantNode): Defenses | undefined => {
      const sheet = sheetOf(t);
      if (!sheet) return undefined;
      // on the token, so it counts for every character whoever's sheet is open
      return t.raging ? { ...sheet.defenses, resistances: [...sheet.defenses.resistances, ...RAGE_RESISTANCES] } : sheet.defenses;
    },
    [sheetOf]
  );

  /** Every condition on a target: the token's, and the sheet's for a character (the two can differ). */
  const conditionsOf = useCallback(
    (t: CombatantNode): string[] => {
      if (t.kind !== 'pc') return t.conditions;
      return [...new Set([...t.conditions, ...(sheetOf(t)?.rollConditions ?? [])])];
    },
    [sheetOf]
  );

  const speciesOf = useCallback(
    (t: CombatantNode): string | undefined => {
      const id = t.characterId ?? t.id;
      return t.kind !== 'pc' ? undefined : id === rawChar.id ? rawChar.species : characterList.find((c) => c.id === id)?.species;
    },
    [rawChar.id, rawChar.species, characterList]
  );

  const initiativeBonusOf = useCallback((t: CombatantNode) => sheetOf(t)?.initiative.final ?? t.dexModifier, [sheetOf]);

  const rollAllInitiative = useCallback(() => {
    const { surpriseRule } = houseRules;
    const combatants = encounterRef.current.combatants;
    const notes = initiativeModeNotes(combatants, surpriseRule, undefined, conditionsOf);
    const skipping = surpriseRule === '2014' ? combatants.filter((c) => !c.hidden && c.conditions.some((cond) => cond.toLowerCase() === 'surprised')).map((c) => c.name) : [];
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

  /** "Exhaustion 2" beside a character's save under the 2024 rule: the number itself is already in the sheet's save bonus. */
  const exhaustionNote = useCallback(
    (t: CombatantNode): string[] => {
      const sheet = sheetOf(t);
      return sheet ? exhaustionPenaltyNote(sheet) : [];
    },
    [sheetOf]
  );

  /** A save rolled for someone: the sheet's bonus for a character, the stat block's for a monster. */
  const rollSaveFor = useCallback(
    (t: CombatantNode, ability: AbilityKey, dc: number, isSpell: boolean) => {
      const bonus = sheetOf(t)?.abilities[ability].save.final ?? resolveTargetSaveModifier(t, ability);
      const state = targetSaveState(conditionsOf(t), ability, isSpell && hasMagicResistance(t));
      const total = state.autoFail ? 0 : evaluateDiceExpression(`1d20${bonus >= 0 ? '+' : ''}${bonus}`, state.mode).total;
      return { total, passed: !state.autoFail && total >= dc, autoFail: state.autoFail, mode: state.mode, notes: [...state.notes, ...exhaustionNote(t)] };
    },
    [sheetOf, conditionsOf, exhaustionNote]
  );

  /** The saves against what is on a combatant at the end (or start) of their turn. A success ends it. */
  const rollRepeatSaves = useCallback(
    (state: CombatEncounterState, combatantId: string | undefined, when: 'start' | 'end'): CombatEncounterState => {
      const t = state.combatants.find((c) => c.id === combatantId);
      if (!t || isDefeated(t)) return state;
      const changed = new Map<string, ActiveEffect | null>();
      for (const eff of repeatSavesOf(state, t.id, when)) {
        const { ability, dc, spell, skipFirst, tally } = eff.repeatSave!;
        if (skipFirst) {
          // "the end of its next turn" is not this one
          changed.set(eff.id, { ...eff, repeatSave: { ability, dc, when, ...(spell ? { spell } : {}) } });
          continue;
        }
        const r = rollSaveFor(t, ability, dc, spell === true);
        const next = afterRepeatSave(state, eff, r.passed);
        changed.set(eff.id, next);
        const what = eff.conditions!.join(' and ');
        const count = next?.repeatSave?.tally;
        const result = !next
          ? `No longer ${what}`
          : next.id !== eff.id
            ? `Now ${next.conditions!.join(' and ')}`
            : `Still ${what}${count ? ` (${count.passed} passed, ${count.failed} failed of ${tally!.of})` : ''}`;
        const text = `${t.name}: ${ability.toUpperCase()} save ${r.autoFail ? 'fails' : r.total} vs DC ${dc} against ${eff.name}. ${result}.`;
        appendLog(text, r.passed ? 'info' : 'warn', {
          visibility: rollVisibility(t),
          kind: 'roll',
          card: { label: `${t.name}: ${eff.name} save`, mode: r.mode, total: r.total, notes: [...r.notes, `DC ${dc}: ${r.passed ? 'passed' : 'failed'}. ${result}`] },
        });
      }
      return changed.size > 0 ? settleEffectConditions(state, { ...state, activeEffects: state.activeEffects.flatMap((e) => (changed.has(e.id) ? (changed.get(e.id) ?? []) : e)) }) : state;
    },
    [rollSaveFor, appendLog, rollVisibility]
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
        const { appliedDamage, note } = adjustDamageForTargetDefenses(rolled, td.type, t, defensesOf(t));
        const vis: LogVisibility = t.hidden ? 'dm_hidden' : 'public';
        const noteStr = note ? ` [${note}]` : '';
        if (t.id === rawChar.id) {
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
    persistEncounter(() => next);
    core.clearPendingSentinelPrompt();
    // Shield lasts until the caster's next turn starts (a Live Table player's own browser does this for them)
    const starter = next.combatants[next.activeTurnIndex];
    const starterId = starter?.characterId ?? starter?.id;
    const sheet = starter?.kind !== 'pc' ? undefined : starterId === rawChar.id ? core.rawCharRef.current : core.characterList.find((ch) => ch.id === starterId);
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
    if (starter && sheet && starter.hp.current <= 0 && needsDeathSave(sheet.deathSaves)) {
      const text = `${starter.name} is at 0 HP: roll a death save.`;
      appendLog(text, 'warn');
      core.pushToast(text, 'warn');
    }
  }, [core.encounterRef, core.rawCharRef, core.characterList, core.pushToast, rawChar.id, encounter, applyTurnDamages, rollRepeatSaves, syncSavedPcFromCombatant, persistEncounter, appendLog]);

  /** Conditions that an effect put on a character's token, or took off it, reach the sheet behind it. */
  const seenConditionsRef = useRef<{ encounterId: string; byToken: Map<string, readonly string[]> }>({ encounterId: '', byToken: new Map() });
  useEffect(() => {
    const seen = seenConditionsRef.current;
    const pcs = encounter.combatants.filter((c) => c.kind === 'pc');
    seenConditionsRef.current = { encounterId: encounter.id, byToken: new Map(pcs.map((c) => [c.id, c.conditions])) };
    // a Live Table player takes the conditions over with the rest of the DM's state
    if (liveStatus.role === 'player' || seen.encounterId !== encounter.id) return;
    for (const c of pcs) {
      const was = seen.byToken.get(c.id);
      if (!was || was === c.conditions) continue;
      core.followTokenConditions(c.characterId ?? c.id, c.conditions.filter((x) => !was.includes(x)), was.filter((x) => !c.conditions.includes(x)));
    }
  }, [encounter, liveStatus.role, core.followTokenConditions]);

  /** Puts what a failed save or a hit does on its targets and logs it. */
  const inflictOn = useCallback(
    (req: InflictRequest, vis: LogVisibility, baseState?: CombatEncounterState): CombatEncounterState => {
      const before = baseState ?? core.encounterRef.current ?? encounter;
      const done = inflictConditions(before, req);
      for (const line of done.lines) appendLog(line.text, 'warn', { visibility: vis });
      // worked out again on the state the hit points were written to
      if (done.state !== before) {
        persistEncounter((prev) => inflictConditions(prev, req).state);
        // if an inflicted condition (e.g. Unconscious) broke concentration, clear any check queued by the hit's damage
        for (const id of req.targetIds) {
          const hadConc = before.activeEffects.some((e) => e.sourceCombatantId === id && e.isConcentration);
          const stillConc = done.state.activeEffects.some((e) => e.sourceCombatantId === id && e.isConcentration);
          if (hadConc && !stillConc) {
            const node = before.combatants.find((c) => c.id === id);
            const charId = node?.characterId ?? id;
            core.seatChecksRef.current.delete(id);
            setPendingConcDc(null, charId);
            core.settleConcentration(charId, false);
          }
        }
      }
      return done.state;
    },
    [core.encounterRef, core.seatChecksRef, core.settleConcentration, encounter, persistEncounter, appendLog, setPendingConcDc]
  );

  /** Reduces hit point maximum on targets hit by Life Drain / similar effects and syncs sheets. */
  const applyMaxHpDrain = useCallback(
    (
      curEnc: CombatEncounterState,
      activity: Activity,
      hits: Array<{ targetId: string; appliedDamage: number; damageParts?: ReadonlyArray<{ amount: number; type: string }> }>,
      vis: LogVisibility
    ): CombatEncounterState => {
      const rule = parseMaxHpReduction(activity.description);
      if (!rule) return curEnc;
      let nextEnc = curEnc;
      const updates = new Map<string, { penalty: number; current: number }>();

      for (const hit of hits) {
        const drainAmt = drainAmountForRule(rule, hit.appliedDamage, hit.damageParts);
        if (drainAmt <= 0) continue;
        const node = nextEnc.combatants.find((c) => c.id === hit.targetId);
        if (!node) continue;
        if (rule.save) {
          const r = rollSaveFor(node, rule.save.ability, rule.save.dc, false);
          const why = r.notes.length > 0 ? ` [${r.notes.join(', ')}]` : '';
          appendLog(
            `${node.name}: ${rule.save.ability.toUpperCase()} save ${r.autoFail ? 'fails' : r.total} vs DC ${rule.save.dc} against ${activity.name} max HP reduction (${r.passed ? 'PASS' : 'FAIL'}).${why}`,
            r.passed ? 'info' : 'roll',
            { visibility: vis, kind: 'roll' }
          );
          if (r.passed) continue;
        }
        const res = applyMaxHpReduction(node.hp, drainAmt, { floorAtOne: rule.floorAtOne });
        if (res.reducedBy <= 0) continue;
        updates.set(node.id, { penalty: res.hp.maxPenalty ?? 0, current: res.hp.current });
        appendLog(
          `${node.name}: Hit point maximum reduced by ${res.reducedBy} (now ${res.effectiveMax}/${node.hp.max})${res.died ? ' — target dies!' : ''}.`,
          res.died ? 'crit' : 'warn',
          { visibility: vis }
        );
        if ((node.characterId ?? node.id) === rawChar.id) {
          core.persistCharacter((prev) => ({
            ...prev,
            hp: applyMaxHpReduction(prev.hp, drainAmt, { floorAtOne: rule.floorAtOne }).hp,
          }));
        } else if (node.kind === 'pc') {
          syncSavedPcFromCombatant(node.id, (prevChar) => ({
            ...prevChar,
            hp: applyMaxHpReduction(prevChar.hp, drainAmt, { floorAtOne: rule.floorAtOne }).hp,
          }));
        }
      }

      if (updates.size === 0) return nextEnc;
      const applyTo = (prev: CombatEncounterState): CombatEncounterState => ({
        ...prev,
        combatants: prev.combatants.map((c) => {
          const u = updates.get(c.id);
          if (!u) return c;
          return { ...c, hp: { ...c.hp, current: u.current, ...(u.penalty > 0 ? { maxPenalty: u.penalty } : {}) } };
        }),
      });
      nextEnc = applyTo(nextEnc);
      persistEncounter(applyTo);
      return nextEnc;
    },
    [rollSaveFor, appendLog, rawChar.id, core.persistCharacter, syncSavedPcFromCombatant, persistEncounter]
  );

  const resolveSingleAttack = useCallback(
    (
      curEnc: CombatEncounterState,
      attackerName: string,
      targetIds: string[],
      activity: Activity,
      customBonus?: number,
      weaponMastery?: WeaponMastery,
      attackerAbilityMod = 3,
      opts?: { rollModeOverride?: RollMode; extraAttackBonusExpr?: string; critThreshold?: number; modeCauses?: ModeCauses }
    ): CombatEncounterState => {
      if (targetIds.length === 0) {
        appendLog('Select one or more targets first.', 'warn');
        return curEnc;
      }
      const targets = curEnc.combatants.filter((c) => targetIds.includes(c.id));
      if (targets.length === 0) {
        // never drop an attack without a word (a seat's target may have left the encounter)
        if (liveStatus.role !== 'player') appendLog(`${attackerName} (${activity.name}): the target is no longer in the encounter.`, 'warn');
        return curEnc;
      }

      if (liveStatus.role === 'player') {
        const session = liveSessionRef.current;
        if (session) {
          session.broadcast({
            type: 'target_attack',
            senderId: session.senderId,
            senderName: rawChar.name,
            attackerName,
            targetIds,
            activity,
            customBonus,
            weaponMastery,
            attackerAbilityMod,
            rollModeOverride: opts?.rollModeOverride,
            extraAttackBonusExpr: opts?.extraAttackBonusExpr,
            ...(opts?.critThreshold !== undefined && opts.critThreshold >= 18 && opts.critThreshold <= 20 ? { critThreshold: opts.critThreshold } : {}),
            ...(opts?.modeCauses ? { modeCauses: opts.modeCauses } : {}),
          });
        }
        return curEnc;
      }

      const effectiveRollMode = opts?.rollModeOverride ?? rollMode;
      const attackerNode = curEnc.combatants.find(
        (c) => c.name === attackerName || c.id === rawChar.id && attackerName === rawChar.name
      );
      const vis = rollVisibility(attackerNode, targets);
      /** Same line without a monster's real hit point numbers: that is what the table sees. */
      const publicOf = (text: string, targetId: string, nextHp: number) =>
        targets.find((t) => t.id === targetId)?.kind === 'pc' ? text : text.replace(` (HP -> ${nextHp})`, '');
      const rangeSpec = parseAttackRangeFeet(activity);
      const maxRangeFeet = rangeSpec.longFeet ?? rangeSpec.normalFeet;
      const gridFeet = curEnc.map?.gridFeet ?? 5;

      // shooting with an enemy beside you; a feat that says otherwise (its own words) lifts it
      const beside = attackerNode && !ignoresEnemyBeside(sheetItemsOf(attackerNode)) ? enemyBeside(attackerNode, curEnc.combatants, gridFeet) : undefined;

      const inRangeTargets: typeof targets = [];
      const targetDisadvantageReason = new Map<string, string>();
      for (const t of targets) {
        const hasCoords =
          attackerNode?.x !== undefined &&
          attackerNode?.y !== undefined &&
          t.x !== undefined &&
          t.y !== undefined;
        if (hasCoords && attackerNode) {
          const distFeet = measureGridDistanceFeet(attackerNode, t, gridFeet);
          if (distFeet > maxRangeFeet) {
            appendLog(
              `${attackerName} → ${t.name} (${activity.name}): Out of range (${distFeet} ft > ${maxRangeFeet} ft).`,
              'warn'
            );
            continue;
          }
          const los = checkLineOfSightAndCover(attackerNode, t, curEnc);
          if (los.obscuredOrCover) {
            targetDisadvantageReason.set(t.id, los.reason ?? 'Obscured / Cover');
          } else if (distFeet > rangeSpec.normalFeet) {
            targetDisadvantageReason.set(t.id, 'Long Range');
          }
        }
        inRangeTargets.push(t);
      }
      if (inRangeTargets.length === 0) return curEnc;

      const cardInfo = new Map<string, { mode: RollMode; notes: string[] }>();
      const outcomes = inRangeTargets.map((t) => {
        const disReason = targetDisadvantageReason.get(t.id);
        // no map position: a melee attack is taken to be made from within 5 feet
        const placed = attackerNode?.x !== undefined && attackerNode.y !== undefined && t.x !== undefined && t.y !== undefined;
        const within5 = placed ? measureGridDistanceFeet(attackerNode, t, gridFeet) <= 5 : maxRangeFeet <= 10 || /\b(reach|melee)\b/i.test(activity.attackRange ?? activity.description ?? '');
        const own = conditionsOf(t);
        const state = t.kind === 'pc' && t.hp.current <= 0 ? [...new Set([...own, 'Unconscious'])] : own;
        const critCause = critCondition(state, within5);
        const onTarget = causesOf(attackedConditionSources(state, within5));
        const shot = beside && placed && isRangedAttack(activity, measureGridDistanceFeet(attackerNode, t, gridFeet)) ? [`enemy within 5 ft (${beside.name})`] : [];
        const dodgeDis = isDodgeActive(t, state) ? ['Dodging'] : [];
        const helpAdv = t.helped ? ['Help'] : [];
        const flanked = Boolean(
          houseRules.flankingRule !== 'off' &&
          attackerNode &&
          isFlanking(attackerNode, t, curEnc.combatants)
        );
        const flankAdv = houseRules.flankingRule === 'advantage' && flanked ? ['Flanking'] : [];
        const flankBonusExpr = houseRules.flankingRule === 'plus2' && flanked
          ? (opts?.extraAttackBonusExpr ? `${opts.extraAttackBonusExpr}+2` : '+2')
          : (opts?.extraAttackBonusExpr ?? '');
        const extra: ModeCauses = {
          advantage: [...onTarget.advantage, ...helpAdv, ...flankAdv],
          disadvantage: [...onTarget.disadvantage, ...(disReason ? [disReason] : []), ...shot, ...dodgeDis],
        };
        // the hand switch is named only when this browser's own switch decided the mode (never for a remote player's attack)
        const base = opts?.modeCauses ?? causesOf(opts?.rollModeOverride === undefined && effectiveRollMode !== 'normal' ? [{ kind: effectiveRollMode, cause: HAND_CAUSE }] : []);
        // the target's conditions, cover and long range are further causes: any advantage plus any disadvantage is a normal roll
        const perTargetMode: RollMode = extra.advantage.length + extra.disadvantage.length > 0 ? modeWithExtraCauses(base, effectiveRollMode, extra) : effectiveRollMode;
        const outcome = resolveTargetAttack(
          activity,
          t,
          perTargetMode,
          customBonus,
          undefined,
          weaponMastery,
          attackerAbilityMod,
          houseRules.critRule,
          flankBonusExpr,
          opts?.critThreshold ?? 20,
          defensesOf(t),
          activity.hitSave ? sheetOf(t)?.abilities[activity.hitSave.ability].save.final : undefined,
          conditionsOf(t),
          critCause
        );
        if (outcome.hitSave) {
          const tired = exhaustionNote(t);
          if (tired.length > 0) outcome.hitSave.notes = [...(outcome.hitSave.notes ?? []), ...tired];
        }
        if (disReason) {
          outcome.modifierNote = [outcome.modifierNote, `${disReason} DIS`].filter(Boolean).join(' • ');
        }
        // The card names why (own conditions, hand switch, flanking, cover or range); the mode itself is unchanged.
        const causes: ModeCauses = { advantage: [...base.advantage, ...extra.advantage], disadvantage: [...base.disadvantage, ...extra.disadvantage] };
        cardInfo.set(t.id, { mode: perTargetMode, notes: [...rollModeNotes(causes, perTargetMode), ...(critCause && outcome.hit ? [`Critical: target ${critCause}, within 5 ft`] : [])] });
        return outcome;
      });
      const shapeChanges = new Map(outcomes.map((o) => [o.targetId, throughBeast(o, inRangeTargets.find((t) => t.id === o.targetId))]));
      const hpUpdates = new Map(
        outcomes
          .filter((o) => o.targetId !== rawChar.id)
          .map((o) => [o.targetId, { nextHp: o.nextHp, tempRemaining: o.tempRemaining }])
      );
      const proneTargets = new Set<string>();
      const attackerProf =
        attackerNode && attackerNode.id !== rawChar.id
          ? attackerNode.cr
            ? Math.max(2, 2 + Math.floor((Number.parseFloat(attackerNode.cr) - 1) / 4))
            : 2
          : resolvedSheet.proficiencyBonus.final;
      const toppleDc = 8 + attackerProf + attackerAbilityMod;

      for (const o of outcomes) {
        if (o.hit && weaponMastery === 'Topple') {
          const tNode = targets.find((t) => t.id === o.targetId);
          const conBonus = (tNode && (sheetOf(tNode)?.abilities.con.save.final ?? resolveTargetSaveModifier(tNode, 'con'))) ?? 0;
          const conSign = conBonus >= 0 ? '+' : '';
          const state = targetSaveState(tNode ? conditionsOf(tNode) : [], 'con');
          const reasons = [...state.notes, ...(tNode ? exhaustionNote(tNode) : [])];
          const why = reasons.length > 0 ? ` [${reasons.join(', ')}]` : '';
          // no condition fails a CON save today; the branch keeps Topple in step with the other saves
          const total = state.autoFail ? null : evaluateDiceExpression(`1d20${conSign}${conBonus}`, state.mode).total;
          if (total === null || total < toppleDc) {
            proneTargets.add(o.targetId);
            appendLog(
              `Topple: ${o.targetName} CON save ${total ?? 'fails'} vs DC ${toppleDc} — FAILED (knocked Prone).${why}`,
              'warn',
              { visibility: vis }
            );
          } else {
            appendLog(
              `Topple: ${o.targetName} CON save ${total} vs DC ${toppleDc} — resisted.${why}`,
              'info',
              { visibility: vis }
            );
          }
        }
      }

      const helpedTargetIds = new Set(inRangeTargets.filter((t) => t.helped).map((t) => t.id));
      const revealAttackerId = attackerNode?.hidden ? attackerNode.id : undefined;
      let nextEnc = curEnc;
      if (hpUpdates.size > 0 || proneTargets.size > 0 || helpedTargetIds.size > 0 || revealAttackerId) {
        const applyHpAndProne = (prev: CombatEncounterState): CombatEncounterState => ({
          ...prev,
          combatants: prev.combatants.map((c) => {
            const hpUpd = hpUpdates.get(c.id);
            const addProne = proneTargets.has(c.id) && !c.conditions.includes('Prone');
            const clearHelp = helpedTargetIds.has(c.id) && Boolean(c.helped);
            const reveal = revealAttackerId === c.id && Boolean(c.hidden);
            if (hpUpd === undefined && !addProne && !clearHelp && !reveal) return c;
            return {
              ...c,
              hp: hpUpd !== undefined ? { ...c.hp, current: hpUpd.nextHp, temp: hpUpd.tempRemaining } : c.hp,
              conditions: addProne ? [...c.conditions, 'Prone'] : c.conditions,
              ...(clearHelp ? { helped: false } : {}),
              ...(reveal ? { hidden: false } : {}),
            };
          }),
        });
        nextEnc = applyHpAndProne(curEnc);
        persistEncounter(applyHpAndProne);
      }

      if (attackerNode) {
        for (const t of inRangeTargets) {
          const sentinels = detectSentinelAllyReactions(attackerNode, t, nextEnc.combatants, gridFeet);
          if (sentinels.length > 0) {
            const names = sentinels.map((s) => s.attackerName).join(', ');
            core.setPendingSentinelPrompt({
              attackerId: attackerNode.id,
              attackerName: attackerNode.name,
              targetName: t.name,
              triggers: sentinels,
            });
            appendLog(
              `Sentinel Reaction! ${attackerNode.name} attacked ${t.name} within 5 ft of ${names}.`,
              'warn',
              { visibility: vis }
            );
            const session = core.liveSessionRef.current;
            if (session && session.getState().role === 'host') {
              for (const s of sentinels) {
                const seatId = session.holderOfToken(s.attackerId);
                if (seatId) {
                  session.sendTo(seatId, {
                    type: 'seat_notice',
                    senderId: session.senderId,
                    to: seatId,
                    code: 'reaction_prompt',
                    message: `Sentinel Reaction! ${attackerNode.name} attacked ${t.name} within 5 ft of ${s.attackerName}.`,
                  });
                }
              }
            }
          }
        }
      }

      for (const o of outcomes) {
        if (!o.hit) {
          if (o.appliedDamage > 0 && o.masteryNote) {
            const missText = `${attackerName} → ${o.targetName} (${activity.name}): Rolled ${o.attackTotal} vs AC — MISS, ${o.masteryNote} (HP -> ${o.nextHp}).`;
            appendLog(missText, 'roll', {
              visibility: vis,
              publicText: publicOf(missText, o.targetId, o.nextHp),
              card: targetAttackCard(attackerName, o, activity.name, undefined, cardInfo.get(o.targetId)?.mode, cardInfo.get(o.targetId)?.notes),
            });
            if (o.targetId === rawChar.id) {
              adjustHp(-o.appliedDamage);
            } else {
              const pcNode = inRangeTargets.find((t) => t.id === o.targetId && t.kind === 'pc');
              if (pcNode) hitSavedSheet(o, shapeChanges.get(o.targetId));
              askConcentration(o, inRangeTargets.find((t) => t.id === o.targetId), vis);
            }
          } else {
            appendLog(
              `${attackerName} → ${o.targetName} (${activity.name}): Rolled ${o.attackTotal} vs AC — MISS${o.isFumble ? ' [FUMBLE]' : ''}.`,
              'info',
              { visibility: vis, kind: 'roll', card: targetAttackCard(attackerName, o, activity.name, undefined, cardInfo.get(o.targetId)?.mode, cardInfo.get(o.targetId)?.notes) }
            );
          }
        } else {
          const noteStr = [o.modifierNote, o.masteryNote].filter(Boolean).join(' • ');
          const badge = noteStr ? ` [${noteStr}]` : '';
          const save = o.hitSave;
          const saveNote = save
            ? `, including ${save.appliedDamage} ${save.damageType} (${save.ability.toUpperCase()} save ${save.autoFail ? '' : `${save.roll} `}vs DC ${save.dc}: ${save.passed ? 'passed' : 'failed'}${save.defenseNote ? `, ${save.defenseNote}` : ''})`
            : '';
          const hitText = `${attackerName} → ${o.targetName} (${activity.name}): ${o.isCrit ? 'CRIT ' : 'HIT '} (${o.attackTotal}) for ${o.appliedDamage} dmg${badge}${saveNote}${save?.notes?.length ? ` [${save.notes.join(', ')}]` : ''} (HP -> ${o.nextHp}).`;
          appendLog(hitText, o.isCrit ? 'crit' : 'roll', {
            visibility: vis,
            publicText: publicOf(hitText, o.targetId, o.nextHp),
            card: targetAttackCard(attackerName, o, activity.name, activity.damageType, cardInfo.get(o.targetId)?.mode, cardInfo.get(o.targetId)?.notes),
          });
          if (o.targetId === rawChar.id) {
            adjustHp(-o.appliedDamage, { crit: o.isCrit });
            nextEnc = {
              ...nextEnc,
              combatants: nextEnc.combatants.map((c) =>
                c.id === o.targetId ? { ...c, hp: { ...c.hp, current: o.nextHp, temp: o.tempRemaining } } : c
              ),
            };
          } else {
            const pcNode = inRangeTargets.find((t) => t.id === o.targetId && t.kind === 'pc');
            if (pcNode && o.appliedDamage > 0) hitSavedSheet(o, shapeChanges.get(o.targetId));
            askConcentration(o, inRangeTargets.find((t) => t.id === o.targetId), vis);
          }
        }
      }

      const inflicts = inflictsOf(activity);
      if (inflicts) {
        const affects = affectsOf(activity);
        const badly: string[] = [];
        const down = outcomes.filter((o) => {
          const node = inRangeTargets.find((t) => t.id === o.targetId);
          if (!o.hit || !node || (o.nextHp <= 0 && node.kind !== 'pc')) return false;
          const spared = unaffectedReason(affects, node, speciesOf(node));
          if (spared) {
            appendLog(`${node.name} (${spared}): ${activity.name} does not make it ${inflicts.conditions.join(' or ')}.`, 'info', { visibility: vis });
            return false;
          }
          const save = inflicts.save;
          if (!save) return true;
          const failedBy5 = (roll: number, auto?: boolean) => {
            if (!auto && save.dc - roll >= 5) badly.push(o.targetId);
          };
          // one save settles both the damage and the condition
          if (o.hitSave && o.hitSave.ability === save.ability && o.hitSave.dc === save.dc) {
            failedBy5(o.hitSave.roll, o.hitSave.autoFail);
            return !o.hitSave.passed;
          }
          const r = rollSaveFor(node, save.ability, save.dc, false);
          const why = r.notes.length > 0 ? ` [${r.notes.join(', ')}]` : '';
          appendLog(`${node.name}: ${save.ability.toUpperCase()} save ${r.autoFail ? 'fails' : r.total} vs DC ${save.dc} against ${activity.name} (${r.passed ? 'PASS' : 'FAIL'}).${why}`, r.passed ? 'info' : 'roll', { visibility: vis, kind: 'roll' });
          failedBy5(r.total, r.autoFail);
          return !r.passed;
        });
        if (down.length > 0) nextEnc = inflictOn({ sourceId: attackerNode?.id ?? rawChar.id, name: activity.name, inflicts, ...(inflicts.save ? { save: inflicts.save } : {}), targetIds: down.map((o) => o.targetId), badlyIds: badly }, vis, nextEnc);
      }
      nextEnc = applyMaxHpDrain(
        nextEnc,
        activity,
        outcomes.filter((o) => o.hit && o.appliedDamage > 0).map((o) => ({ targetId: o.targetId, appliedDamage: o.appliedDamage, damageParts: o.damageParts })),
        vis
      );
      return nextEnc;
    },
    [rollMode, persistEncounter, appendLog, rollVisibility, rawChar.id, rawChar.name, liveStatus.role, liveSessionRef, houseRules.critRule, adjustHp, hitSavedSheet, throughBeast, resolvedSheet.proficiencyBonus.final, askConcentration, sheetOf, defensesOf, conditionsOf, exhaustionNote, rollSaveFor, inflictOn, sheetItemsOf, speciesOf, applyMaxHpDrain]
  );

  const targetAttackCombatants = useCallback(
    (
      attackerName: string,
      targetIds: string[],
      activity: Activity,
      customBonus?: number,
      weaponMastery?: WeaponMastery,
      attackerAbilityMod = 3,
      opts?: { rollModeOverride?: RollMode; extraAttackBonusExpr?: string; critThreshold?: number; modeCauses?: ModeCauses }
    ) => {
      resolveSingleAttack(core.encounterRef.current ?? encounter, attackerName, targetIds, activity, customBonus, weaponMastery, attackerAbilityMod, opts);
    },
    [resolveSingleAttack, core.encounterRef, encounter]
  );

  /** Runs a sequence of Multiattack attacks synchronously so HP accumulates and one Undo restores all of them. */
  const triggerMultiattack = useCallback(
    (attackerName: string, targetIds: string[], steps: readonly MultiattackStep[], actions: readonly Activity[]) => {
      if (targetIds.length === 0) {
        appendLog('Select one or more targets first.', 'warn');
        return;
      }
      const expanded = expandMultiattackSteps(steps, actions);
      if (expanded.length === 0) {
        appendLog(`${attackerName}: Multiattack has no usable attacks.`, 'warn');
        return;
      }
      let liveEnc = core.encounterRef.current ?? encounter;
      for (let i = 0; i < expanded.length; i++) {
        const aliveTargetIds = targetIds.filter((id) => {
          const t = liveEnc.combatants.find((c) => c.id === id);
          return t !== undefined && t.hp.current > 0;
        });
        if (aliveTargetIds.length === 0) {
          const remaining = expanded.length - i;
          appendLog(`${attackerName} (${formatMultiattackSteps(steps)}): target dropped — stopped with ${remaining} attack(s) remaining.`, 'info');
          break;
        }
        liveEnc = resolveSingleAttack(liveEnc, attackerName, aliveTargetIds, expanded[i]!);
      }
    },
    [resolveSingleAttack, core.encounterRef, encounter, appendLog]
  );

  const targetSaveCombatants = useCallback(
    (attackerName: string, targetIds: string[], activity: Activity, explicitDc?: number) => {
      if (targetIds.length === 0) {
        appendLog('Select one or more targets first.', 'warn');
        return;
      }
      const chosen = encounter.combatants.filter((c) => targetIds.includes(c.id));
      if (chosen.length === 0) return;

      if (liveStatus.role === 'player') {
        const session = liveSessionRef.current;
        if (session) {
          session.broadcast({
            type: 'target_save',
            senderId: session.senderId,
            senderName: rawChar.name,
            attackerName,
            targetIds,
            activity,
            explicitDc,
          });
        }
        return;
      }

      const attackerNode = encounter.combatants.find((c) => c.name === attackerName);
      const vis = rollVisibility(attackerNode, chosen);
      const affects = affectsOf(activity);
      const targets = chosen.filter((t) => {
        const spared = unaffectedReason(affects, t, speciesOf(t));
        if (spared) appendLog(`${attackerName} → ${t.name}: ${activity.name} has no effect (${spared}).`, 'info', { visibility: vis });
        return !spared;
      });
      if (targets.length === 0) return;
      const ability = activity.saveAbility;
      const outcomes = resolveTargetSaves(activity, targets, explicitDc, undefined, (t) => (ability ? sheetOf(t)?.abilities[ability].save.final : undefined), defensesOf, conditionsOf);
      const shapeChanges = new Map(outcomes.map((o) => [o.targetId, throughBeast(o, targets.find((t) => t.id === o.targetId))]));
      const hpUpdates = new Map(
        outcomes
          .filter((o) => o.targetId !== rawChar.id)
          .map((o) => [o.targetId, { nextHp: o.nextHp, tempRemaining: o.tempRemaining }])
      );

      if (hpUpdates.size > 0) {
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) => {
            const hpUpd = hpUpdates.get(c.id);
            return hpUpd !== undefined
              ? { ...c, hp: { ...c.hp, current: hpUpd.nextHp, temp: hpUpd.tempRemaining } }
              : c;
          }),
        }));
      }

      for (const o of outcomes) {
        const noteStr = o.modifierNote ? ` [${o.modifierNote}]` : '';
        const target = targets.find((t) => t.id === o.targetId);
        const reasons = [...(o.saveNotes ?? []), ...(target ? exhaustionNote(target) : [])];
        const why = reasons.length > 0 ? ` [${reasons.join(', ')}]` : '';
        const rolled = `${attackerName} → ${o.targetName} (${activity.name} DC ${o.saveDc}): ${o.autoFail ? 'Save' : `Save ${o.saveRoll}`}`;
        const saveText = activity.damageFormula
          ? `${rolled} (${o.passed ? 'PASS ½' : 'FAIL'})${why} for ${o.appliedDamage} dmg${noteStr} (HP -> ${o.nextHp}).`
          : `${rolled} (${o.passed ? 'PASS' : 'FAIL'})${why}.`;
        appendLog(saveText, o.passed ? 'info' : 'roll', {
          visibility: vis,
          kind: 'roll',
          publicText: target?.kind === 'pc' ? saveText : saveText.replace(` (HP -> ${o.nextHp})`, ''),
          // a card only when something bore on the save: it names what
          ...(reasons.length > 0
            ? {
                card: {
                  label: `${o.targetName}: ${activity.name} save`,
                  mode: o.saveMode ?? 'normal',
                  total: o.saveRoll,
                  notes: [...reasons, `DC ${o.saveDc}: ${o.passed ? 'passed' : 'failed'}`, ...(o.modifierNote ? [o.modifierNote] : [])],
                  damage: [{ formula: o.targetName, total: o.appliedDamage, ...(activity.damageType ? { type: activity.damageType } : {}) }],
                },
              }
            : {}),
        });
        if (o.targetId === rawChar.id) {
          adjustHp(-o.appliedDamage);
        } else {
          const pcNode = targets.find((t) => t.id === o.targetId && t.kind === 'pc');
          if (pcNode && o.appliedDamage > 0) hitSavedSheet(o, shapeChanges.get(o.targetId));
          askConcentration(o, targets.find((t) => t.id === o.targetId), vis);
        }
      }

      const inflicts = inflictsOf(activity);
      const failed = outcomes.filter((o) => !o.passed && (o.nextHp > 0 || targets.find((t) => t.id === o.targetId)?.kind === 'pc'));
      if (inflicts && failed.length > 0) {
        const dc = failed[0]!.saveDc;
        inflictOn({ sourceId: attackerNode?.id ?? rawChar.id, name: activity.name, inflicts, ...(ability ? { save: { ability, dc } } : {}), isSpell: activity.spellLevel !== undefined, targetIds: failed.map((o) => o.targetId), badlyIds: failed.filter((o) => !o.autoFail && o.saveDc - o.saveRoll >= 5).map((o) => o.targetId) }, vis);
      }
      if (failed.length > 0 && parseMaxHpReduction(activity.description)) {
        applyMaxHpDrain(
          core.encounterRef.current ?? encounter,
          activity,
          failed.filter((o) => o.appliedDamage > 0).map((o) => ({ targetId: o.targetId, appliedDamage: o.appliedDamage, damageParts: o.damageParts })),
          vis
        );
      }
    },
    [encounter, core.encounterRef, persistEncounter, appendLog, rollVisibility, rawChar.id, rawChar.name, liveStatus.role, liveSessionRef, adjustHp, hitSavedSheet, throughBeast, askConcentration, sheetOf, defensesOf, conditionsOf, exhaustionNote, inflictOn, speciesOf, applyMaxHpDrain]
  );

  const shieldUpOn = useCallback(
    (t: CombatantNode): boolean => {
      if (t.kind !== 'pc') return false;
      const id = t.characterId ?? t.id;
      return Boolean(t.shielded) || shieldIsUp(id === rawChar.id ? rawChar.items : characterList.find((c) => c.id === id)?.items ?? []);
    },
    [rawChar.id, rawChar.items, characterList]
  );

  /** Magic Missile and the like: no attack roll, no save, no effect left behind. */
  const targetAutoCombatants = useCallback(
    (attackerName: string, targetIds: string[], activity: Activity) => {
      // in the order chosen: that is the order the darts are dealt in
      const chosen = targetIds.flatMap((id) => encounter.combatants.find((c) => c.id === id) ?? []);
      if (chosen.length === 0) return;

      if (liveStatus.role === 'player') {
        const session = liveSessionRef.current;
        session?.broadcast({ type: 'target_auto', senderId: session.senderId, senderName: rawChar.name, attackerName, targetIds, activity });
        return;
      }

      const attackerNode = encounter.combatants.find((c) => c.name === attackerName);
      const vis = rollVisibility(attackerNode, chosen);
      // the darts go to those within range (an activity that names no range is not checked)
      const targets = chosen.filter((t) => {
        const far = activity.attackRange ? outOfRange(attackerNode, t, activity, encounter.map?.gridFeet ?? 5) : undefined;
        if (far) appendLog(`${attackerName} → ${t.name} (${activity.name}): ${far}.`, 'warn', { visibility: vis });
        return !far;
      });
      if (targets.length === 0) return;
      const stopped = new Set(isMagicMissile(activity.name) ? targets.filter(shieldUpOn).map((t) => t.id) : []);
      const outcomes = resolveTargetAuto(activity, targets, undefined, defensesOf).map((o) => {
        const node = targets.find((t) => t.id === o.targetId);
        return stopped.has(o.targetId) && node
          ? { ...o, appliedDamage: 0, modifierNote: 'stopped by Shield', nextHp: node.hp.current, tempRemaining: node.hp.temp, concentrationDc: null }
          : o;
      });
      const shapeChanges = new Map(outcomes.map((o) => [o.targetId, throughBeast(o, targets.find((t) => t.id === o.targetId))]));
      const hpUpdates = new Map(outcomes.filter((o) => o.targetId !== rawChar.id && o.appliedDamage > 0).map((o) => [o.targetId, o]));
      if (hpUpdates.size > 0) {
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) => {
            const o = hpUpdates.get(c.id);
            return o ? { ...c, hp: { ...c.hp, current: o.nextHp, temp: o.tempRemaining } } : c;
          }),
        }));
      }

      for (const o of outcomes) {
        const node = targets.find((t) => t.id === o.targetId);
        const darts = o.darts > 0 ? `${o.darts} dart${o.darts === 1 ? '' : 's'} ` : '';
        const noteStr = o.modifierNote ? ` [${o.modifierNote}]` : '';
        const text = `${attackerName} → ${o.targetName} (${activity.name}): ${darts}hit automatically for ${o.appliedDamage} dmg${noteStr} (HP -> ${o.nextHp}).`;
        appendLog(text, 'roll', {
          visibility: vis,
          publicText: node?.kind === 'pc' ? text : text.replace(` (HP -> ${o.nextHp})`, ''),
          card: {
            label: `${attackerName}: ${activity.name}`,
            mode: 'normal',
            total: o.appliedDamage,
            notes: ['Hits automatically', ...(o.modifierNote ? [o.modifierNote] : [])],
            damage: [{ formula: o.targetName, total: o.appliedDamage, ...(activity.damageType ? { type: activity.damageType } : {}) }],
          },
        });
        if (o.appliedDamage <= 0) continue;
        if (o.targetId === rawChar.id) {
          adjustHp(-o.appliedDamage);
        } else if (node?.kind === 'pc') {
          hitSavedSheet(o, shapeChanges.get(o.targetId));
        }
        askConcentration(o, node, vis);
      }
    },
    [encounter.combatants, persistEncounter, appendLog, rollVisibility, rawChar.id, rawChar.name, liveStatus.role, liveSessionRef, adjustHp, hitSavedSheet, throughBeast, askConcentration, defensesOf, encounter.map?.gridFeet, shieldUpOn]
  );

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

  const resolveCombatManeuver = useCallback(
    (kind: ManeuverKind, targetId: string, attackerId?: string) => {
      const currentEnc = encounterRef.current ?? encounter;
      const target = currentEnc.combatants.find((c) => c.id === targetId);
      if (!target) return;
      const attacker =
        (attackerId ? currentEnc.combatants.find((c) => c.id === attackerId) : undefined) ??
        currentEnc.combatants[currentEnc.activeTurnIndex] ??
        currentEnc.combatants.find((c) => (c.characterId ?? c.id) === rawChar.id);
      if (!attacker || attacker.id === target.id) {
        core.pushToast('Select a different target token to Grapple or Shove.', 'warn');
        return;
      }
      const activeSheet = { id: rawChar.id, sheet: resolvedSheet };
      const result = resolveGrappleOrShove(
        kind,
        rawChar.ruleset,
        buildManeuverActor(attacker, activeSheet),
        buildManeuverActor(target, activeSheet),
        () => Math.floor(Math.random() * 20) + 1
      );
      appendLog(result.summary, result.allowed ? (result.succeeded ? 'roll' : 'info') : 'warn');
      core.pushToast(result.summary, result.allowed ? (result.succeeded ? 'info' : 'info') : 'warn');
      if (result.allowed && result.succeeded) {
        if (result.conditionToApply && !target.conditions.includes(result.conditionToApply)) {
          toggleCombatantCondition(target.id, result.conditionToApply);
        }
        if (kind === 'grapple') {
          persistEncounter((prev) => ({
            ...prev,
            combatants: prev.combatants.map((c) =>
              c.id === target.id ? { ...c, grappledById: attacker.id } : c
            ),
          }));
        } else if (kind === 'shove_push') {
          const dest = computeShovePushDestination(attacker, target);
          if (dest) {
            const cols = currentEnc.map?.cols;
            const rows = currentEnc.map?.rows;
            const inBounds =
              dest.x >= 0 &&
              dest.y >= 0 &&
              (cols === undefined || dest.x < cols) &&
              (rows === undefined || dest.y < rows);
            const blockedByWall = (currentEnc.map?.terrainCells ?? []).some(
              (cell) => cell.x === dest.x && cell.y === dest.y && cell.kind === 'wall'
            );
            const occupied = currentEnc.combatants.some(
              (c) => c.id !== target.id && c.hp.current > 0 && c.x === dest.x && c.y === dest.y
            );
            if (inBounds && !blockedByWall && !occupied) {
              const pushedReleasedNames = releaseOutOfReachGrapples(
                currentEnc.combatants.map((c) =>
                  c.id === target.id ? { ...c, x: dest.x, y: dest.y } : c
                ),
                currentEnc.map?.gridFeet ?? 5
              ).releasedNames;
              persistEncounter((prev) => {
                const moved = prev.combatants.map((c) =>
                  c.id === target.id ? { ...c, x: dest.x, y: dest.y } : c
                );
                const { combatants: afterRelease } = releaseOutOfReachGrapples(
                  moved,
                  prev.map?.gridFeet ?? 5
                );
                return { ...prev, combatants: afterRelease };
              });
              if (pushedReleasedNames.length > 0) {
                appendLog(
                  `Grapple broken (pushed out of reach): ${pushedReleasedNames.join(', ')}.`,
                  'info'
                );
              }
            } else {
              const reason = !inBounds
                ? 'map edge'
                : blockedByWall
                  ? 'a wall'
                  : 'an occupied square';
              appendLog(`${target.name} could not be pushed (blocked by ${reason}).`, 'info');
            }
          }
        }
      }
    },
    [encounterRef, encounter, rawChar.id, rawChar.ruleset, resolvedSheet, persistEncounter, appendLog, core, toggleCombatantCondition]
  );

  const escapeCombatantGrapple = useCallback(
    (escapeeId: string, grapplerId?: string) => {
      const currentEnc = encounterRef.current ?? encounter;
      const escapee = currentEnc.combatants.find((c) => c.id === escapeeId);
      if (!escapee) return;
      if (!escapee.conditions.some((c) => c.trim().toLowerCase() === 'grappled')) {
        core.pushToast(`${escapee.name} is not Grappled.`, 'warn');
        return;
      }
      const fallbackHostiles = currentEnc.combatants.filter(
        (c) =>
          c.id !== escapee.id &&
          !c.hidden &&
          c.hp.current > 0 &&
          (escapee.kind === 'monster' ? c.kind === 'pc' : c.kind === 'monster')
      );
      if (escapee.x !== undefined && escapee.y !== undefined) {
        const gFeet = currentEnc.map?.gridFeet ?? 5;
        fallbackHostiles.sort((a, b) => {
          const da = a.x !== undefined && a.y !== undefined ? measureGridDistanceFeet(escapee, a, gFeet) : Number.POSITIVE_INFINITY;
          const db = b.x !== undefined && b.y !== undefined ? measureGridDistanceFeet(escapee, b, gFeet) : Number.POSITIVE_INFINITY;
          return da - db;
        });
      }
      const linkedGrappler = escapee.grappledById
        ? currentEnc.combatants.find((c) => c.id === escapee.grappledById)
        : undefined;
      if (linkedGrappler && linkedGrappler.hp.current <= 0) {
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) =>
            c.id === escapee.id ? { ...c, grappledById: undefined } : c
          ),
        }));
        const grappledConds = [...new Set(escapee.conditions.filter((cond) => cond.trim().toLowerCase() === 'grappled'))];
        for (const cond of grappledConds) {
          toggleCombatantCondition(escapee.id, cond);
        }
        const msg = `${escapee.name} is released from ${linkedGrappler.name}'s grapple (grappler is down).`;
        appendLog(msg, 'info');
        core.pushToast(msg, 'info');
        return;
      }
      const grappler =
        (linkedGrappler && linkedGrappler.hp.current > 0 ? linkedGrappler : undefined) ??
        (grapplerId && grapplerId !== escapee.id ? currentEnc.combatants.find((c) => c.id === grapplerId) : undefined) ??
        fallbackHostiles[0];
      if (!grappler) {
        core.pushToast('Select a grappler token to contest the escape.', 'warn');
        return;
      }
      const session = core.liveSessionRef.current;
      if (session && session.getState().role === 'player') {
        session.broadcast({
          type: 'combat_action',
          senderId: session.senderId,
          senderName: escapee.name,
          combatantId: escapee.id,
          action: 'escape_grapple',
          targetId: grappler.id,
        });
        return;
      }
      const activeSheet = { id: rawChar.id, sheet: resolvedSheet };
      const result = resolveGrappleEscape(
        rawChar.ruleset,
        buildManeuverActor(escapee, activeSheet),
        buildManeuverActor(grappler, activeSheet),
        () => Math.floor(Math.random() * 20) + 1
      );
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === escapee.id
            ? {
                ...c,
                ...(result.escaped
                  ? {
                      grappledById: undefined,
                      conditions: c.conditions.filter((cond) => cond.trim().toLowerCase() !== 'grappled'),
                    }
                  : {}),
                turnEconomyUsed: { ...c.turnEconomyUsed, action: true },
              }
            : c
        ),
      }));
      appendLog(result.summary, result.escaped ? 'roll' : 'info');
      core.pushToast(result.summary, 'info');
    },
    [encounterRef, encounter, rawChar.id, rawChar.ruleset, resolvedSheet, persistEncounter, appendLog, core]
  );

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

  const resolveOpportunityAttack = useCallback(
    (attackerId: string, targetId?: string, didHit = true) => {
      const currentEnc = encounterRef.current ?? encounter;
      const attacker = currentEnc.combatants.find((c) => c.id === attackerId);
      if (!attacker || attacker.turnEconomyUsed?.reaction) return;
      const session = core.liveSessionRef.current;
      if (session && session.getState().role === 'player') {
        session.broadcast({
          type: 'combat_action',
          senderId: session.senderId,
          senderName: attacker.name,
          combatantId: attacker.id,
          action: 'resolve_oa',
          ...(targetId ? { targetId } : {}),
          didHit,
        });
        return;
      }
      const target = targetId ? currentEnc.combatants.find((c) => c.id === targetId) : undefined;
      const sentinelHit = Boolean(didHit && target && hasSentinelTrait(attacker));
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) => {
          if (c.id === attackerId) {
            return { ...c, turnEconomyUsed: { ...c.turnEconomyUsed, reaction: true } };
          }
          if (sentinelHit && target && c.id === target.id) {
            const baseSpeed =
              (c.characterId ?? c.id) === rawChar.id ? resolvedSheet.speed.final : 30;
            return applySentinelStop(attacker, c, baseSpeed);
          }
          return c;
        }),
      }));
      const msg = sentinelHit && target
        ? `${attacker.name} hits ${target.name} with an Opportunity Attack (Sentinel: speed reduced to 0 until next turn).`
        : !didHit && target
          ? `${attacker.name} misses ${target.name} with an Opportunity Attack (Reaction spent).`
          : target
            ? `${attacker.name} uses their Reaction for an Opportunity Attack against ${target.name}.`
            : `${attacker.name} uses their Reaction for an Opportunity Attack.`;
      appendLog(msg, sentinelHit ? 'warn' : 'info');
      core.pushToast(msg, sentinelHit ? 'warn' : 'info');
    },
    [encounterRef, encounter, rawChar.id, resolvedSheet.speed.final, persistEncounter, appendLog, core]
  );

  const standUpCombatant = useCallback(
    (combatantId?: string) => {
      const currentEnc = encounterRef.current ?? encounter;
      const targetId = combatantId ?? rawChar.id;
      const target = currentEnc.combatants.find((c) => c.id === targetId);
      if (!target) return;
      const proneConds = [...new Set(target.conditions.filter((cond) => cond.trim().toLowerCase() === 'prone'))];
      if (proneConds.length === 0) return;
      const baseSpeed = target.speedFeet ?? ((target.characterId ?? target.id) === rawChar.id ? resolvedSheet.speed.final : 30);
      const speed = effectiveSpeedFeet(target, baseSpeed, currentEnc.activeEffects);
      const turnBudget = speed * (target.dashed ? 2 : 1);
      const remaining = Math.max(0, turnBudget - (target.movementUsedFeet ?? 0));
      const blocked = standUpBlockedReason(target, speed, remaining);
      if (blocked) {
        core.pushToast(blocked, 'warn');
        return;
      }
      const session = core.liveSessionRef.current;
      if (session && session.getState().role === 'player') {
        session.broadcast({
          type: 'combat_action',
          senderId: session.senderId,
          senderName: target.name,
          combatantId: target.id,
          action: 'stand_up',
        });
        return;
      }
      for (const cond of proneConds) {
        toggleCombatantCondition(target.id, cond);
      }
      const cost = Math.floor(speed / 2);
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === target.id
            ? { ...c, movementUsedFeet: (c.movementUsedFeet ?? 0) + cost }
            : c
        ),
      }));
      appendLog(`${target.name} stands up from Prone (uses ${cost} ft of movement).`, 'info');
    },
    [encounterRef, encounter, rawChar.id, resolvedSheet.speed.final, toggleCombatantCondition, persistEncounter, appendLog, core]
  );

  const releaseGrapple = useCallback(
    (grapplerId: string, captiveId?: string) => {
      const currentEnc = encounterRef.current ?? encounter;
      const grappler = currentEnc.combatants.find((c) => c.id === grapplerId);
      const rel = releaseGrapplesHeldBy(currentEnc.combatants, grapplerId, captiveId);
      if (rel.releasedNames.length === 0) return;
      persistEncounter((prev) => ({
        ...prev,
        combatants: releaseGrapplesHeldBy(prev.combatants, grapplerId, captiveId).combatants,
      }));
      appendLog(`${grappler?.name ?? 'Grappler'} released ${rel.releasedNames.join(', ')}.`, 'info');
    },
    [encounterRef, encounter, persistEncounter, appendLog]
  );

  const resetCombatantMovement = useCallback(
    (combatantId: string) => {
      const currentEnc = encounterRef.current ?? encounter;
      const target = currentEnc.combatants.find((c) => c.id === combatantId);
      if (!target || !(target.movementUsedFeet ?? 0)) return;
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === combatantId ? { ...c, movementUsedFeet: 0 } : c
        ),
      }));
      appendLog(`${target.name}'s turn movement reset to 0 ft.`, 'info');
    },
    [encounterRef, encounter, persistEncounter, appendLog]
  );

  return {
    startCombat,
    addMonsterToEncounter,
    spawnMonsterFromCompendium,
    stepCombatTurn,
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
    clearCombatantCurse,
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
    toggleOrRollRecharge,
    targetAttackCombatants,
    triggerMultiattack,
    targetSaveCombatants,
    targetAutoCombatants,
    dismissInitiativeAlert,
    startEncounterAlert,
  };
}
