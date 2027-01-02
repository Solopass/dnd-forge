import { useCallback } from 'react';
import type { CombatEncounterState } from '../../types/combat';
import { initiativeRollMode } from '../../engine/conditions';
import { computeCharacterSheet } from '../../engine/rules-math';
import { evaluateDiceExpression } from '../../engine/dice';
import { sortInitiativeOrder } from '../../engine/combat-machine';
import { hasSentinelFeat } from '../../engine/opportunity-attack';
import { saveEncounter } from '../../storage/db';
import { noteDataChanged } from '../../storage/change-tracker';
import type { StoreCore } from './core';

/** Encounter lifecycle CRUD and adding party members. */
export function useEncounterCrud(core: StoreCore) {
  const {
    persistEncounter,
    encounter,
    encounterList,
    setEncounter,
    setEncounterList,
    clearConcChecks,
    characterList,
    houseRules,
    rollMode,
    appendLog,
    pushUndoToast,
    db,
  } = core;

  const resetEncounter = useCallback(() => {
    persistEncounter((prev) => {
      const { initiativeRolled: _started, ...rest } = prev;
      void _started;
      return {
        ...rest,
        round: 1,
        activeTurnIndex: 0,
        activeEffects: [],
        combatants: prev.combatants.filter((c) => c.kind === 'pc').map((c) => (c.raging ? { ...c, raging: false } : c)),
        log: [],
      };
    });
    core.setRagingSheets({});
    clearConcChecks();
    core.clearPendingSentinelPrompt();
    core.clearPendingOaPrompt();
    core.clearPendingReactionPrompt();
    appendLog('Reset encounter to Round 1 (kept PCs).', 'info');
    pushUndoToast('Encounter reset to Round 1 (monsters and effects cleared).');
  }, [
    persistEncounter,
    core.setRagingSheets,
    clearConcChecks,
    core.clearPendingSentinelPrompt,
    core.clearPendingOaPrompt,
    core.clearPendingReactionPrompt,
    appendLog,
    pushUndoToast,
  ]);

  const switchEncounter = useCallback(
    (encounterId: string) => {
      const found = encounterList.find((e) => e.id === encounterId);
      if (found) {
        setEncounter(found);
        clearConcChecks();
        core.clearPendingSentinelPrompt();
        core.clearPendingOaPrompt();
        core.clearPendingReactionPrompt();
        appendLog(`Switched encounter to "${found.name}".`, 'info');
      }
    },
    [
      encounterList,
      setEncounter,
      clearConcChecks,
      core.clearPendingSentinelPrompt,
      core.clearPendingOaPrompt,
      core.clearPendingReactionPrompt,
      appendLog,
    ]
  );

  const createEncounter = useCallback(
    async (name: string) => {
      const cleanName = name.trim() || `Encounter ${encounterList.length + 1}`;
      const fresh: CombatEncounterState = {
        id: `enc-${Date.now().toString(36)}`,
        name: cleanName,
        round: 1,
        activeTurnIndex: 0,
        combatants: [],
        activeEffects: [],
        log: [],
        map: { cols: 20, rows: 12, gridFeet: 5, templates: [] },
      };
      await saveEncounter(fresh, db);
      setEncounterList((prev) => [...prev, fresh]);
      setEncounter(fresh);
      clearConcChecks();
      appendLog(`Created encounter "${fresh.name}".`, 'info');
    },
    [encounterList.length, setEncounterList, setEncounter, clearConcChecks, appendLog]
  );

  const duplicateEncounter = useCallback(async () => {
    const copy: CombatEncounterState = {
      ...structuredClone(encounter),
      id: `enc-${Date.now().toString(36)}`,
      name: `${encounter.name} (Copy)`,
    };
    await saveEncounter(copy, db);
    setEncounterList((prev) => [...prev, copy]);
    setEncounter(copy);
    clearConcChecks();
    appendLog(`Duplicated encounter as "${copy.name}".`, 'info');
  }, [encounter, setEncounterList, setEncounter, clearConcChecks, appendLog]);

  const deleteEncounter = useCallback(
    async (encounterId: string) => {
      if (encounterList.length <= 1) {
        appendLog('Cannot delete the only remaining encounter.', 'warn');
        return;
      }
      await db.encounters.delete(encounterId);
      noteDataChanged();
      const remaining = encounterList.filter((e) => e.id !== encounterId);
      setEncounterList(remaining);
      if (encounter.id === encounterId && remaining[0]) {
        setEncounter(remaining[0]);
        clearConcChecks();
      }
      appendLog('Deleted encounter from local storage.', 'warn');
    },
    [encounterList, encounter.id, setEncounterList, setEncounter, clearConcChecks, appendLog]
  );

  const addPartyToEncounter = useCallback(
    (onlyIds?: string[]) => {
      const current = core.encounterRef.current ?? encounter;
      const existingIds = new Set(current.combatants.map((c) => c.id));
      // an event object from a click handler is not a list: add everyone
      const only = Array.isArray(onlyIds) ? new Set(onlyIds) : null;
      const newNodes = characterList
        .filter((pc) => !existingIds.has(pc.id) && (!only || only.has(pc.id)))
        .map((pc, idx) => {
          const sheet = computeCharacterSheet(pc, houseRules);
          const initMod = sheet.initiative.final;
          const sign = initMod >= 0 ? '+' : '';
          const roll = evaluateDiceExpression(
            `1d20${sign}${initMod}`,
            initiativeRollMode(sheet.rollConditions, houseRules.surpriseRule, rollMode).mode
          );
          return {
            id: pc.id,
            name: pc.name,
            kind: 'pc' as const,
            characterId: pc.id,
            x: 1,
            y: 1 + idx * 2,
            tokenColor: '#58a6ff',
            portraitUrl: pc.avatarUrl,
            initiative: roll.total,
            dexModifier: sheet.abilities.dex.modifier,
            darkvisionFeet: sheet.senses.darkvision > 0 ? sheet.senses.darkvision : undefined,
            ac: sheet.ac.final,
            hp: { ...pc.hp },
            conditions: [...pc.conditions],
            ...(hasSentinelFeat(pc.items) ? { hasSentinel: true } : {}),
            ...(core.ragingSheetsRef.current[pc.id] && pc.hp.current > 0 ? { raging: true } : {}),
            turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
          };
        });
      if (newNodes.length > 0) {
        persistEncounter((prev) => {
          const prevIds = new Set(prev.combatants.map((c) => c.id));
          const uniqueNew = newNodes.filter((n) => !prevIds.has(n.id));
          if (uniqueNew.length === 0) return prev;
          return { ...prev, combatants: sortInitiativeOrder([...prev.combatants, ...uniqueNew]) };
        });
      }
      appendLog(
        newNodes.length > 0
          ? `Added ${newNodes.length} party member(s) to encounter.`
          : 'All saved PCs are already in this encounter.',
        'info'
      );
    },
    [core.encounterRef, core.ragingSheetsRef, encounter, characterList, rollMode, houseRules, persistEncounter, appendLog]
  );

  return {
    resetEncounter,
    switchEncounter,
    createEncounter,
    duplicateEncounter,
    deleteEncounter,
    addPartyToEncounter,
  };
}
