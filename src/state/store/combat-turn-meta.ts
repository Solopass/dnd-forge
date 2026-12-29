import { useCallback } from 'react';
import type { Activity, CreatureSize, MonsterStatMeta } from '../../types/compendium';
import { evaluateDiceExpression } from '../../engine/dice';
import { normalizeCr } from '../../engine/encounter-math';
import { sortInitiativeOrder } from '../../engine/combat-machine';
import { dedupeCompendium } from '../../engine/compendium-dedupe';
import { BUILTIN_CONTENT_PACKS } from '../../engine/srd-packs';
import { readStoredSourcePriority } from '../../storage/source-priority';
import { getCustomInitiativeSoundUrl, tabletopSoundboard } from '../../engine/soundboard';
import type { StoreCore } from './core';
import { preserveActiveTurnIndex } from './combat-helpers';

/**
 * Monster spawning, combatant metadata toggles (order, hidden, size, legendary actions, recharge),
 * and encounter initiative alerts.
 */
export function useCombatTurnMeta(
  core: StoreCore,
  rollVisibility: StoreCore['rollVisibility']
) {
  const { persistEncounter, encounter, rawChar, liveSessionRef, appendLog, setInitiativeAlert } = core;

  const addMonsterToEncounter = useCallback(
    (
      name: string,
      ac: number,
      maxHp: number,
      dexMod = 0,
      actions?: Activity[],
      cr?: string,
      extraMeta?: MonsterStatMeta,
      notes?: string,
      portraitUrl?: string,
      at?: { x: number; y: number }
    ): string => {
      const newId = `mob-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const initRoll = evaluateDiceExpression(`1d20${dexMod >= 0 ? `+${dexMod}` : dexMod}`, 'normal');
      persistEncounter((prev) => {
        const mobCount = prev.combatants.filter((c) => c.kind === 'monster').length;
        const nextCombatants = sortInitiativeOrder([
          ...prev.combatants,
          {
            id: newId,
            name,
            kind: 'monster',
            cr: cr ? normalizeCr(cr) : cr,
            size: extraMeta?.size ?? 'medium',
            portraitUrl,
            x: at?.x ?? 12 + (mobCount % 6),
            y: at?.y ?? 2 + Math.floor(mobCount / 6) * 2,
            tokenColor: '#f85149',
            initiative: initRoll.total,
            dexModifier: dexMod,
            ac,
            hp: { current: maxHp, max: maxHp, temp: 0 },
            conditions: [],
            actions,
            legendaryActions: extraMeta?.legendaryActionsMax
              ? { current: extraMeta.legendaryActionsMax, max: extraMeta.legendaryActionsMax }
              : undefined,
            legendaryResistances: (() => {
              const m = notes ? /Legendary Resistance\s*\((\d+)\s*\/\s*Day/i.exec(notes) : null;
              const n = m?.[1] ? Math.max(1, Math.min(10, Number.parseInt(m[1], 10))) : 0;
              return n > 0 ? { current: n, max: n } : undefined;
            })(),
            rechargeStates: extraMeta?.rechargeAbility
              ? [{ ...extraMeta.rechargeAbility, available: true }]
              : undefined,
            monsterMeta: extraMeta,
            notes,
            turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
          },
        ]);
        return {
          ...prev,
          activeTurnIndex: preserveActiveTurnIndex(prev.combatants, prev.activeTurnIndex, nextCombatants),
          combatants: nextCombatants,
        };
      });
      appendLog(`Added ${name} to encounter (Init ${initRoll.total}, AC ${ac}, HP ${maxHp}).`, 'info');
      return newId;
    },
    [persistEncounter, appendLog]
  );

  /**
   * Adds `count` copies of a compendium monster (statblock, actions and meta from the entry; the Quick Demo button and the Auto-DM use it).
   * With more than one of a name in the encounter the copies are numbered ("Goblin 1", "Goblin 2") so attacks can tell them apart.
   * `at` is the first cell; further copies go on the next cells to the right. Returns the new combatant ids (empty when the monster is not found).
   */
  const spawnMonsterFromCompendium = useCallback(
    (name: string, count: number, at?: { x: number; y: number }): string[] => {
      const pool = core.effectiveCompendium.filter((e) => e.category === 'monster' && Boolean(e.monsterMeta));
      const monsters = dedupeCompendium(
        pool.length > 0 ? pool : BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).filter((e) => e.category === 'monster' && e.monsterMeta),
        readStoredSourcePriority()
      );
      const chosen = monsters.find((m) => m.name === name);
      if (!chosen?.monsterMeta) {
        appendLog(`Monster "${name}" is not in the compendium.`, 'warn');
        return [];
      }
      const n = Math.max(0, Math.min(20, Math.floor(count)));
      const current = core.encounterRef.current ?? encounter;
      const already = current.combatants.filter((c) => c.name === name || c.name.startsWith(`${name} `)).length;
      const numbered = n > 1 || already > 0;
      const ids: string[] = [];
      for (let i = 0; i < n; i++) {
        ids.push(
          addMonsterToEncounter(
            numbered ? `${name} ${already + i + 1}` : name,
            chosen.monsterMeta.ac,
            chosen.monsterMeta.hp,
            chosen.monsterMeta.dexModifier,
            chosen.activities,
            chosen.monsterMeta.cr,
            chosen.monsterMeta,
            chosen.entries.join(' '),
            undefined,
            at ? { x: at.x + i, y: at.y } : undefined
          )
        );
      }
      return ids;
    },
    [core.effectiveCompendium, core.encounterRef, encounter, addMonsterToEncounter, appendLog]
  );

  const moveCombatantOrder = useCallback(
    (combatantId: string, delta: -1 | 1) => {
      persistEncounter((prev) => {
        const idx = prev.combatants.findIndex((c) => c.id === combatantId);
        const targetIdx = idx + delta;
        if (idx < 0 || targetIdx < 0 || targetIdx >= prev.combatants.length) return prev;
        const next = [...prev.combatants];
        const [moved] = next.splice(idx, 1);
        if (!moved) return prev;
        next.splice(targetIdx, 0, moved);
        const activeId = prev.combatants[prev.activeTurnIndex]?.id;
        const nextActive = activeId ? Math.max(0, next.findIndex((c) => c.id === activeId)) : prev.activeTurnIndex;
        return { ...prev, combatants: next, activeTurnIndex: nextActive };
      });
    },
    [persistEncounter]
  );

  const toggleCombatantHidden = useCallback(
    (combatantId: string) => {
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === combatantId ? { ...c, hidden: !c.hidden } : c
        ),
      }));
    },
    [persistEncounter]
  );

  const setCombatantSize = useCallback(
    (combatantId: string, size: CreatureSize) => {
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) => (c.id === combatantId ? { ...c, size } : c)),
      }));
    },
    [persistEncounter]
  );

  const adjustLegendaryActions = useCallback(
    (combatantId: string, delta: number) => {
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) => {
          if (c.id !== combatantId || !c.legendaryActions) return c;
          return {
            ...c,
            legendaryActions: {
              ...c.legendaryActions,
              current: Math.max(0, Math.min(c.legendaryActions.max, c.legendaryActions.current + delta)),
            },
          };
        }),
      }));
    },
    [persistEncounter]
  );

  const adjustLegendaryResistances = useCallback(
    (combatantId: string, delta: number) => {
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) => {
          if (c.id !== combatantId) return c;
          const base = c.legendaryResistances ?? { current: 3, max: 3 };
          return {
            ...c,
            legendaryResistances: {
              ...base,
              current: Math.max(0, Math.min(base.max, base.current + delta)),
            },
          };
        }),
      }));
    },
    [persistEncounter]
  );

  const useLegendaryResistance = useCallback(
    (combatantId: string, saveLabel?: string): boolean => {
      const target = (core.encounterRef.current ?? encounter).combatants.find((c) => c.id === combatantId);
      if (!target?.legendaryResistances || target.legendaryResistances.current <= 0) return false;
      const nextCount = target.legendaryResistances.current - 1;
      const maxCount = target.legendaryResistances.max;
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === combatantId && c.legendaryResistances
            ? { ...c, legendaryResistances: { ...c.legendaryResistances, current: Math.max(0, c.legendaryResistances.current - 1) } }
            : c
        ),
      }));
      const detail = saveLabel ? ` on ${saveLabel}` : '';
      appendLog(
        `${target.name} used Legendary Resistance${detail} — chooses to SUCCEED (${nextCount}/${maxCount} left).`,
        'warn',
        { visibility: rollVisibility(target) }
      );
      return true;
    },
    [core.encounterRef, encounter.combatants, persistEncounter, appendLog, rollVisibility]
  );

  const setEncounterLairAction = useCallback(
    (lairAction: { enabled: boolean; name: string; description?: string } | undefined) => {
      persistEncounter((prev) => ({
        ...prev,
        lairAction,
      }));
    },
    [persistEncounter]
  );

  const toggleOrRollRecharge = useCallback(
    (combatantId: string, abilityName: string, forceSpend = false) => {
      const target = (core.encounterRef.current ?? encounter).combatants.find((c) => c.id === combatantId);
      const entry = target?.rechargeStates?.find((r) => r.name === abilityName);
      if (!target || !entry) return;

      if (entry.available || forceSpend) {
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) =>
            c.id === combatantId
              ? {
                  ...c,
                  rechargeStates: c.rechargeStates?.map((r) =>
                    r.name === abilityName ? { ...r, available: false } : r
                  ),
                }
              : c
          ),
        }));
        appendLog(`${target.name} spent ${abilityName}.`, 'info');
        return;
      }

      const roll = evaluateDiceExpression('1d6', 'normal').total;
      const recharged = roll >= entry.minRoll;
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === combatantId
            ? {
                ...c,
                rechargeStates: c.rechargeStates?.map((r) =>
                  r.name === abilityName ? { ...r, available: recharged } : r
                ),
              }
            : c
        ),
      }));
      appendLog(
        `${target.name} Recharge roll for ${abilityName}: ${roll} (${recharged ? 'RECHARGED!' : `need ${entry.minRoll}+`}).`,
        recharged ? 'crit' : 'roll',
        { visibility: rollVisibility(target) }
      );
    },
    [core.encounterRef, encounter.combatants, persistEncounter, appendLog, rollVisibility]
  );

  const dismissInitiativeAlert = useCallback(() => {
    setInitiativeAlert(null);
  }, [setInitiativeAlert]);

  const startEncounterAlert = useCallback(() => {
    const customUrl = getCustomInitiativeSoundUrl();
    tabletopSoundboard.playInitiativeAlertSound(customUrl || undefined);
    const alertPayload = {
      senderName: rawChar.name || 'DM',
      encounterName: encounter.name,
      timestamp: Date.now(),
    };
    setInitiativeAlert(alertPayload);
    appendLog(`Encounter started — ROLL INITIATIVE for "${encounter.name}"!`, 'warn');
    const session = liveSessionRef.current;
    if (session && session.getState().role === 'host') {
      session.broadcast({
        type: 'initiative_alert',
        senderId: session.senderId,
        senderName: alertPayload.senderName,
        encounterName: alertPayload.encounterName,
        soundUrl: customUrl || undefined,
        timestamp: alertPayload.timestamp,
      });
    }
  }, [rawChar.name, encounter.name, appendLog, liveSessionRef, setInitiativeAlert]);

  return {
    addMonsterToEncounter,
    spawnMonsterFromCompendium,
    adjustLegendaryResistances,
    useLegendaryResistance,
    setEncounterLairAction,
    moveCombatantOrder,
    toggleCombatantHidden,
    setCombatantSize,
    adjustLegendaryActions,
    toggleOrRollRecharge,
    dismissInitiativeAlert,
    startEncounterAlert,
  };
}
