import { useCallback, useEffect, useRef } from 'react';
import type { Defenses } from '../../engine/target-combat';
import { hasMagicResistance, resolveTargetSaveModifier, targetSaveState } from '../../engine/target-combat';
import { endSpellEffects, shieldIsUp } from '../../engine/spell-effects';
import { RAGE_RESISTANCES } from '../../engine/class-riders';
import type { ResolvedCharacterSheet } from '../../types/character';
import type { LogVisibility } from '../../engine/game-log';
import type { CombatEncounterState, CombatantNode } from '../../types/combat';
import {
  addDeathFailures,
  applyHpDelta,
  applyMaxHpReduction,
  deathFailureLine,
  deathFailuresFrom,
  drainAmountForRule,
  parseMaxHpReduction,
  shapeLine,
  type HpChange,
} from '../../engine/hp-change';
import { Activity } from '../../types/compendium';
import { AbilityKey } from '../../types/core';
import { exhaustionPenaltyNote } from '../../engine/conditions';
import { computeCharacterSheet } from '../../engine/rules-math';
import { evaluateDiceExpression } from '../../engine/dice';
import { inflictConditions, type InflictRequest } from '../../engine/effect-conditions';
import type { StoreCore } from './core';

/**
 * Token-to-sheet synchronization, derived combatant queries (defenses, conditions, species,
 * initiative bonus, exhaustion note), concentration prompts, condition infliction, and max HP drain.
 */
export function useCombatSheetSync(core: StoreCore) {
  const {
    persistEncounter,
    appendLog,
    encounter,
    rawChar,
    setPendingConcDc,
    resolvedSheet,
    characterList,
    houseRules,
    liveStatus,
  } = core;

  const syncSavedPcFromCombatant = useCallback(
    (combatantId: string, updater: (prevChar: StoreCore['rawChar']) => StoreCore['rawChar']) => {
      const node = (core.encounterRef.current ?? encounter).combatants.find((c) => c.id === combatantId);
      const targetCharId = node?.characterId ?? combatantId;
      if (targetCharId === rawChar.id) {
        core.persistCharacter(updater);
        return;
      }
      const applySavedUpdate = (saved: StoreCore['rawChar']) => {
        const changed = updater(saved);
        const updated = saved.hp.current > 0 && changed.hp.current <= 0 ? { ...changed, items: endSpellEffects(changed.items, 'concentration') } : changed;
        const acChanged = (saved.wildShapeForm && !updated.wildShapeForm) || saved.items.some((i, n) => i.effectActive && updated.items[n]?.effectActive === false);
        const nextAc = acChanged ? computeCharacterSheet(updated, houseRules).ac.final : undefined;
        return {
          nextChar: updated.hp.current <= 0 ? { ...updated, conditions: updated.conditions.filter((x) => x.toLowerCase() !== 'concentrating') } : updated,
          nextAc,
        };
      };
      const snapshotSaved = core.characterList.find((c) => c.id === targetCharId);
      const fallbackAc = snapshotSaved ? applySavedUpdate(snapshotSaved).nextAc : undefined;
      let ownAc: number | undefined;
      core.persistSavedCharacter(targetCharId, (saved) => {
        const res = applySavedUpdate(saved);
        if (res.nextAc !== undefined) ownAc = res.nextAc;
        return res.nextChar;
      });
      const resolvedAc = ownAc ?? fallbackAc;
      if (resolvedAc !== undefined) {
        const ac = resolvedAc;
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
      if (!node || !o.concentrationDc || (node.characterId ?? node.id) === rawChar.id) return;
      if (o.nextHp <= 0) {
        core.seatChecksRef.current.delete(o.targetId);
        return;
      }
      const curEnc = core.encounterRef.current ?? encounter;
      const concentrating =
        node.conditions.some((c) => c.toLowerCase() === 'concentrating') ||
        curEnc.activeEffects.some((e) => e.sourceCombatantId === o.targetId && e.isConcentration);
      if (!concentrating) return;
      core.promptSeatConcentration(o.targetId, o.concentrationDc);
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
      const curEnc = core.encounterRef.current ?? encounter;
      const id = curEnc.combatants.find((c) => c.id === combatantId)?.characterId ?? combatantId;
      const saves = core.characterList.find((c) => c.id === id)?.deathSaves;
      if (saves && saves.failures >= 3) return;
      core.sendSeatDeathHit(combatantId, failures);
      appendLog(deathFailureLine(name, failures, saves && addDeathFailures(saves, failures).failures), 'warn');
    },
    [core.encounterRef, encounter.combatants, core.characterList, core.sendSeatDeathHit, appendLog]
  );

  /** Writes a targeted hit to the sheet of a character who is not the open one. */
  const hitSavedSheet = useCallback(
    (o: { targetId: string; targetName: string; appliedDamage: number; nextHp: number; tempRemaining: number; isCrit?: boolean }, change: HpChange | undefined) => {
      const curEnc = core.encounterRef.current ?? encounter;
      const before = curEnc.combatants.find((c) => c.id === o.targetId);
      const failures = before && !change ? deathFailuresFrom(before.hp, o.appliedDamage, o.isCrit) : 0;
      syncSavedPcFromCombatant(o.targetId, (prevChar) =>
        change ? { ...prevChar, ...change.sheet } : { ...prevChar, hp: { ...prevChar.hp, current: o.nextHp, temp: o.tempRemaining }, deathSaves: addDeathFailures(prevChar.deathSaves, failures) }
      );
      reportDeathHit(o.targetId, o.targetName, failures);
      if (change?.shape) appendLog(shapeLine(change.shape, o.targetName), change.shape.reverted ? 'warn' : 'info');
    },
    [encounter.combatants, syncSavedPcFromCombatant, reportDeathHit, appendLog]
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

  const shieldUpOn = useCallback(
    (t: CombatantNode): boolean => {
      if (t.kind !== 'pc') return false;
      const id = t.characterId ?? t.id;
      return Boolean(t.shielded) || shieldIsUp(id === rawChar.id ? rawChar.items : characterList.find((c) => c.id === id)?.items ?? []);
    },
    [rawChar.id, rawChar.items, characterList]
  );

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
        const prevUpdate = updates.get(node.id);
        const workingHp = prevUpdate
          ? { ...node.hp, current: prevUpdate.current, ...(prevUpdate.penalty > 0 ? { maxPenalty: prevUpdate.penalty } : {}) }
          : node.hp;
        const res = applyMaxHpReduction(workingHp, drainAmt, { floorAtOne: rule.floorAtOne });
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

  return {
    syncSavedPcFromCombatant,
    shapedSheet,
    askConcentration,
    throughBeast,
    reportDeathHit,
    hitSavedSheet,
    endHeldEffects,
    sheetOf,
    sheetItemsOf,
    defensesOf,
    conditionsOf,
    speciesOf,
    initiativeBonusOf,
    exhaustionNote,
    rollSaveFor,
    shieldUpOn,
    inflictOn,
    applyMaxHpDrain,
  };
}

export type CombatSheetSync = ReturnType<typeof useCombatSheetSync>;
