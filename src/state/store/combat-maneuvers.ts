import { useCallback } from 'react';
import {
  buildManeuverActor,
  computeShovePushDestination,
  effectiveSpeedFeet,
  releaseGrapplesHeldBy,
  releaseOutOfReachGrapples,
  resolveGrappleEscape,
  resolveGrappleOrShove,
  standUpBlockedReason,
  type ManeuverKind,
} from '../../engine/combat-maneuvers';
import { applySentinelStop, hasSentinelTrait } from '../../engine/opportunity-attack';
import { computeMoveWithRiders } from '../../engine/environment-rules';
import { measureGridDistanceFeet } from '../../engine/vtt-aoe';
import type { StoreCore } from './core';

/**
 * Grapple/Shove maneuvers, escape attempts, Opportunity Attacks (with Sentinel),
 * standing up from Prone, releasing grapples, and resetting turn movement.
 */
export function useCombatManeuvers(
  core: StoreCore,
  toggleCombatantCondition: (combatantId: string, condition: string) => void
) {
  const { persistEncounter, appendLog, encounterRef, encounter, rawChar, resolvedSheet } = core;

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
              (c) =>
                c.id !== target.id &&
                c.mountedOnId !== target.id &&
                c.hp.current > 0 &&
                c.x === dest.x &&
                c.y === dest.y &&
                Math.abs((c.elevationFeet ?? 0) - (target.elevationFeet ?? 0)) < 5
            );
            if (inBounds && !blockedByWall && !occupied) {
              const pushedPreview = computeMoveWithRiders(
                currentEnc.combatants,
                target.id,
                dest.x,
                dest.y
              );
              const pushedReleasedNames = releaseOutOfReachGrapples(
                pushedPreview,
                currentEnc.map?.gridFeet ?? 5
              ).releasedNames;
              persistEncounter((prev) => {
                const moved = computeMoveWithRiders(prev.combatants, target.id, dest.x, dest.y);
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
      if (escapee.grappledById && (!linkedGrappler || linkedGrappler.hp.current <= 0)) {
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) =>
            c.id === escapee.id
              ? {
                  ...c,
                  grappledById: undefined,
                  conditions: c.conditions.filter((cond) => cond.trim().toLowerCase() !== 'grappled'),
                }
              : c
          ),
        }));
        const msg = linkedGrappler
          ? `${escapee.name} is released from ${linkedGrappler.name}'s grapple (grappler is down).`
          : `${escapee.name} is released from the grapple (grappler is gone).`;
        appendLog(msg, 'info');
        core.pushToast(msg, 'info');
        return;
      }
      const grappler =
        (linkedGrappler && linkedGrappler.hp.current > 0 ? linkedGrappler : undefined) ??
        (grapplerId && grapplerId !== escapee.id ? currentEnc.combatants.find((c) => c.id === grapplerId) : undefined) ??
        fallbackHostiles[0];
      if (!grappler || grappler.hp.current <= 0) {
        core.pushToast('Select a living grappler token to contest the escape.', 'warn');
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

  const resolveOpportunityAttack = useCallback(
    (attackerId: string, targetId?: string, didHit = true) => {
      const currentEnc = encounterRef.current ?? encounter;
      const attacker = currentEnc.combatants.find((c) => c.id === attackerId);
      if (!attacker || attacker.hp.current <= 0 || attacker.turnEconomyUsed?.reaction) return;
      const target = targetId ? currentEnc.combatants.find((c) => c.id === targetId) : undefined;
      if (targetId && (!target || target.id === attacker.id || target.hp.current <= 0)) return;
      const session = core.liveSessionRef.current;
      if (session && session.getState().role === 'player') {
        session.broadcast({
          type: 'combat_action',
          senderId: session.senderId,
          senderName: attacker.name,
          combatantId: attacker.id,
          action: 'resolve_oa',
          ...(target ? { targetId: target.id } : {}),
          didHit,
        });
        return;
      }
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
    resolveCombatManeuver,
    resolveOpportunityAttack,
    escapeCombatantGrapple,
    releaseGrapple,
    standUpCombatant,
    resetCombatantMovement,
  };
}
