import { useCallback } from 'react';
import { isMagicMissile } from '../../engine/auto-hit';
import { resolveTargetAuto, resolveTargetAttack, resolveTargetSaves } from '../../engine/target-combat';
import { isDodgeActive, isFlanking } from '../../engine/combat-maneuvers';
import {
  evaluateSqueezing,
  evaluateUnderwaterAttack,
  hasCombatantSwimSpeed,
  isExemptUnderwaterRangedWeapon,
  isTokenInWater,
} from '../../engine/environment-rules';
import { detectSentinelAllyReactions } from '../../engine/opportunity-attack';
import { canCombatantTakeReaction, matchCombatEventReactions } from '../../engine/reactions';
import { computePushDestination, findCleaveCandidates, formatMasteryApplyPrompt } from '../../engine/weapon-mastery';
import { notifyReactionSeatNotice } from './reaction-notify';
import { CombatEncounterState } from '../../types/combat';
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
import { Activity, MultiattackStep } from '../../types/compendium';
import { RollMode, WeaponMastery } from '../../types/core';
import { HAND_CAUSE, attackedConditionSources, critCondition } from '../../engine/conditions';
import { causesOf, modeWithExtraCauses, rollModeNotes, type ModeCauses } from '../../engine/roll-reasons';
import { affectsOf, unaffectedReason } from '../../engine/creature-types';
import { inflictsOf } from '../../engine/save-conditions';
import { parseMaxHpReduction } from '../../engine/hp-change';
import { proficiencyBonusForCr } from '../../engine/entity-builder-drafts';
import type { StoreCore } from './core';
import { targetAttackCard } from './combat-helpers';
import type { CombatSheetSync } from './combat-sync';
import type { useCharacterActions } from './character';

type AdjustHpFn = ReturnType<typeof useCharacterActions>['adjustHp'];

const ELEMENTAL_DAMAGE_RE = /^(acid|cold|fire|lightning|thunder)$/;

/**
 * Targeted attack, Multiattack, saving throw, and auto-hit (e.g. Magic Missile) resolution.
 */
export function useCombatTargeting(
  core: StoreCore,
  adjustHp: AdjustHpFn,
  sync: CombatSheetSync
) {
  const {
    persistEncounter,
    appendLog,
    encounter,
    rawChar,
    resolvedSheet,
    rollMode,
    houseRules,
    liveStatus,
    liveSessionRef,
    rollVisibility,
  } = core;

  const {
    askConcentration,
    throughBeast,
    hitSavedSheet,
    sheetOf,
    sheetItemsOf,
    defensesOf,
    conditionsOf,
    speciesOf,
    exhaustionNote,
    rollSaveFor,
    shieldUpOn,
    inflictOn,
    applyMaxHpDrain,
  } = sync;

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
      const beside = attackerNode && !ignoresEnemyBeside(sheetItemsOf(attackerNode)) ? enemyBeside(attackerNode, curEnc.combatants, gridFeet, curEnc) : undefined;

      const inRangeTargets: typeof targets = [];
      const targetDisadvantageReason = new Map<string, string>();
      const targetUnderwaterDisReasons = new Map<string, string[]>();
      const attackerInWater = Boolean(attackerNode && isTokenInWater(attackerNode, curEnc.map?.terrainCells));
      const attackerHasSwim = Boolean(attackerNode && hasCombatantSwimSpeed(attackerNode, curEnc.activeEffects));
      const exemptUnderwaterRanged = isExemptUnderwaterRangedWeapon(activity.name, activity.description);
      for (const t of targets) {
        const hasCoords =
          attackerNode?.x !== undefined &&
          attackerNode?.y !== undefined &&
          t.x !== undefined &&
          t.y !== undefined;
        let distFeet = 5;
        if (hasCoords && attackerNode) {
          distFeet = measureGridDistanceFeet(attackerNode, t, gridFeet);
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
        if (attackerInWater && activity.spellLevel === undefined) {
          const attackKind = isRangedAttack(activity, distFeet) ? 'ranged' : 'melee';
          const uw = evaluateUnderwaterAttack({
            attackKind,
            damageType: activity.damageType,
            hasSwimSpeed: attackerHasSwim,
            isExemptRangedWeapon: exemptUnderwaterRanged,
            beyondNormalRange: hasCoords && distFeet > rangeSpec.normalFeet,
            targetSubmerged: isTokenInWater(t, curEnc.map?.terrainCells),
          });
          if (uw.autoMiss) {
            appendLog(
              `${attackerName} → ${t.name} (${activity.name}): Automatic miss (${uw.reasons.join(', ')}).`,
              'warn'
            );
            continue;
          }
          if (uw.disadvantage) {
            targetUnderwaterDisReasons.set(
              t.id,
              uw.reasons.filter((r) => !r.includes('submerged target resists fire'))
            );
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
        const vexAdv = attackerNode && t.vexedBy?.attackerId === attackerNode.id ? ['Vex'] : [];
        const sapDis = attackerNode?.sapped ? ['Sap'] : [];
        const attackerSqueezingDis = attackerNode && evaluateSqueezing(attackerNode).attackDisadvantage ? ['Squeezing'] : [];
        const targetSqueezingAdv = evaluateSqueezing({ conditions: state }).attackersHaveAdvantage ? ['Squeezing'] : [];
        const uwDis = targetUnderwaterDisReasons.get(t.id) ?? [];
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
          advantage: [...onTarget.advantage, ...helpAdv, ...vexAdv, ...flankAdv, ...targetSqueezingAdv],
          disadvantage: [...onTarget.disadvantage, ...sapDis, ...(disReason ? [disReason] : []), ...shot, ...dodgeDis, ...attackerSqueezingDis, ...uwDis],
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
          critCause,
          isTokenInWater(t, curEnc.map?.terrainCells)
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
      const attackerProf =
        (attackerNode ? sheetOf(attackerNode)?.proficiencyBonus.final : undefined) ??
        (attackerNode?.cr
          ? proficiencyBonusForCr(attackerNode.cr)
          : attackerNode?.id === rawChar.id
            ? resolvedSheet.proficiencyBonus.final
            : 2);
      const toppleDc = 8 + attackerProf + attackerAbilityMod;
      const topplePrompts: Parameters<typeof core.enqueueMasteryPrompts>[0] = [];

      const vexTargets = new Set<string>();
      const sapTargets = new Set<string>();
      const slowTargets = new Set<string>();
      const pushMoves = new Map<string, { x: number; y: number }>();
      let markCleaveUsed = false;
      let markNickUsed = false;
      const mapCols = curEnc.map?.cols ?? 20;
      const mapRows = curEnc.map?.rows ?? 12;
      const terrainCells = curEnc.map?.terrainCells ?? [];
      for (const o of outcomes) {
        if (!o.hit || !weaponMastery) continue;
        const tNode = inRangeTargets.find((t) => t.id === o.targetId);
        if (!tNode) continue;
        if (weaponMastery === 'Vex' && attackerNode) {
          vexTargets.add(o.targetId);
        } else if (weaponMastery === 'Sap') {
          sapTargets.add(o.targetId);
        } else if (weaponMastery === 'Slow' && o.appliedDamage > 0) {
          slowTargets.add(o.targetId);
        } else if (weaponMastery === 'Push' && attackerNode) {
          const dest = computePushDestination(attackerNode, tNode, 2, mapCols, mapRows, terrainCells, curEnc.combatants);
          if (dest) {
            pushMoves.set(o.targetId, { x: dest.x, y: dest.y });
            appendLog(
              `Push: ${o.targetName} pushed ${dest.cellsMoved * gridFeet} ft to (${dest.x + 1}, ${dest.y + 1}).`,
              'info',
              { visibility: vis }
            );
          }
        } else if (weaponMastery === 'Cleave' && attackerNode && !attackerNode.cleaveUsedThisTurn && !markCleaveUsed) {
          const candidates = findCleaveCandidates(attackerNode, tNode, curEnc.combatants, gridFeet, maxRangeFeet);
          if (candidates.length > 0) {
            markCleaveUsed = true;
            const names = candidates.map((c) => c.name).join(', ');
            appendLog(
              `Cleave: ${attackerName} may make a free weapon attack against an adjacent foe (${names}) without adding ability mod to damage.`,
              'info',
              { visibility: vis }
            );
          }
        } else if (weaponMastery === 'Nick' && attackerNode && !attackerNode.nickUsedThisTurn && !markNickUsed) {
          markNickUsed = true;
          appendLog(
            `Nick: ${attackerName}'s extra Light weapon attack is part of the Attack action (Bonus Action remains free).`,
            'info',
            { visibility: vis }
          );
        }
      }

      const helpedTargetIds = new Set(inRangeTargets.filter((t) => t.helped).map((t) => t.id));
      const consumedVexTargetIds = new Set(
        inRangeTargets
          .filter((t) => attackerNode && t.vexedBy?.attackerId === attackerNode.id && !vexTargets.has(t.id))
          .map((t) => t.id)
      );
      const clearAttackerSapId = attackerNode?.sapped ? attackerNode.id : undefined;
      const revealAttackerId = attackerNode?.hidden ? attackerNode.id : undefined;
      let nextEnc = curEnc;
      const hasCombatantMutation =
        hpUpdates.size > 0 ||
        helpedTargetIds.size > 0 ||
        revealAttackerId !== undefined ||
        vexTargets.size > 0 ||
        consumedVexTargetIds.size > 0 ||
        sapTargets.size > 0 ||
        clearAttackerSapId !== undefined ||
        slowTargets.size > 0 ||
        pushMoves.size > 0 ||
        markCleaveUsed ||
        markNickUsed;
      if (hasCombatantMutation) {
        const applyHpAndProne = (prev: CombatEncounterState): CombatEncounterState => ({
          ...prev,
          combatants: prev.combatants.map((c) => {
            const hpUpd = hpUpdates.get(c.id);
            const clearHelp = helpedTargetIds.has(c.id) && Boolean(c.helped);
            const reveal = revealAttackerId === c.id && Boolean(c.hidden);
            const applyVex = vexTargets.has(c.id) && attackerNode ? { attackerId: attackerNode.id, expiresRound: prev.round + 1 } : undefined;
            const clearVex = consumedVexTargetIds.has(c.id) && Boolean(c.vexedBy);
            const applySap = sapTargets.has(c.id);
            const clearSap = clearAttackerSapId === c.id && Boolean(c.sapped);
            const applySlow = slowTargets.has(c.id);
            const pushDest = pushMoves.get(c.id);
            const setCleave = markCleaveUsed && attackerNode?.id === c.id;
            const setNick = markNickUsed && attackerNode?.id === c.id;
            if (
              hpUpd === undefined &&
              !clearHelp &&
              !reveal &&
              !applyVex &&
              !clearVex &&
              !applySap &&
              !clearSap &&
              !applySlow &&
              !pushDest &&
              !setCleave &&
              !setNick
            ) {
              return c;
            }
            return {
              ...c,
              hp: hpUpd !== undefined ? { ...c.hp, current: hpUpd.nextHp, temp: hpUpd.tempRemaining } : c.hp,
              ...(clearHelp ? { helped: false } : {}),
              ...(reveal ? { hidden: false } : {}),
              ...(applyVex ? { vexedBy: applyVex } : clearVex ? { vexedBy: undefined } : {}),
              ...(applySap ? { sapped: true } : clearSap ? { sapped: undefined } : {}),
              ...(applySlow ? { slowPenaltyFeet: Math.max(c.slowPenaltyFeet ?? 0, 10) } : {}),
              ...(pushDest ? { x: pushDest.x, y: pushDest.y } : {}),
              ...(setCleave ? { cleaveUsedThisTurn: true } : {}),
              ...(setNick ? { nickUsedThisTurn: true } : {}),
            };
          }),
        });
        nextEnc = applyHpAndProne(curEnc);
        persistEncounter(applyHpAndProne);
      }

      const dmgType = activity.damageType?.toLowerCase() ?? '';
      const isElementalHit = ELEMENTAL_DAMAGE_RE.test(dmgType);
      for (const o of outcomes) {
        if (!o.hit) continue;
        const targetNode = nextEnc.combatants.find((c) => c.id === o.targetId);
        if (!targetNode || !canCombatantTakeReaction(targetNode)) continue;
        const targetSheet = sheetOf(targetNode);
        if (!targetSheet) continue;
        const hitPrompts = matchCombatEventReactions(targetSheet, 'attack_hit');
        const elemPrompts = isElementalHit && o.appliedDamage > 0 ? matchCombatEventReactions(targetSheet, 'elemental_damage') : [];
        const dmgPrompts = o.appliedDamage > 0 ? matchCombatEventReactions(targetSheet, 'damage_taken') : [];
        const seenIds = new Set<string>();
        const reactionPrompts = [...hitPrompts, ...elemPrompts, ...dmgPrompts].filter((p) => {
          if (seenIds.has(p.activity.id)) return false;
          seenIds.add(p.activity.id);
          return true;
        });
        if (reactionPrompts.length > 0) {
          const event = hitPrompts.length > 0 ? 'attack_hit' : elemPrompts.length > 0 ? 'elemental_damage' : 'damage_taken';
          core.setPendingReactionPrompt({
            combatantId: targetNode.id,
            combatantName: targetNode.name,
            event,
            prompts: reactionPrompts,
          });
          notifyReactionSeatNotice(core.liveSessionRef.current, targetNode.id, event, reactionPrompts);
          break;
        }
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
          // Push, Sap, Slow, Vex, Cleave, Nick, and Graze are already auto-resolved above;
          // Topple needs a one-click CON save prompt so the player/DM can trigger it.
          const toppleTarget = inRangeTargets.find((t) => t.id === o.targetId);
          if (weaponMastery === 'Topple' && (o.nextHp > 0 || toppleTarget?.kind === 'pc')) {
            topplePrompts.push({
              id: `mastery-${Date.now()}-${o.targetId}`,
              mastery: weaponMastery,
              attackerId: attackerNode?.id,
              attackerName,
              targetId: o.targetId,
              targetName: o.targetName,
              prompt: formatMasteryApplyPrompt(weaponMastery, o.targetName, toppleDc),
              saveDc: toppleDc,
            });
          }
        }
      }
      if (topplePrompts.length > 0) {
        core.enqueueMasteryPrompts(topplePrompts);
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
    [rollMode, persistEncounter, appendLog, rollVisibility, rawChar.id, rawChar.name, liveStatus.role, liveSessionRef, houseRules.critRule, houseRules.flankingRule, adjustHp, hitSavedSheet, throughBeast, resolvedSheet.proficiencyBonus.final, askConcentration, sheetOf, defensesOf, conditionsOf, exhaustionNote, rollSaveFor, inflictOn, sheetItemsOf, speciesOf, applyMaxHpDrain, core]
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
      const curEnc = core.encounterRef.current ?? encounter;
      const chosen = curEnc.combatants.filter((c) => targetIds.includes(c.id));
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

      const activeTurnNode = curEnc.combatants[curEnc.activeTurnIndex];
      const attackerNode =
        (attackerName === rawChar.name ? curEnc.combatants.find((c) => c.id === rawChar.id) : undefined) ??
        (activeTurnNode?.name === attackerName ? activeTurnNode : undefined) ??
        curEnc.combatants.find((c) => c.name === attackerName);
      const vis = rollVisibility(attackerNode, chosen);
      const affects = affectsOf(activity);
      const targets = chosen.filter((t) => {
        const spared = unaffectedReason(affects, t, speciesOf(t));
        if (spared) appendLog(`${attackerName} → ${t.name}: ${activity.name} has no effect (${spared}).`, 'info', { visibility: vis });
        return !spared;
      });
      if (targets.length === 0) return;
      const ability = activity.saveAbility;
      const outcomes = resolveTargetSaves(
        activity,
        targets,
        explicitDc,
        undefined,
        (t) => (ability ? sheetOf(t)?.abilities[ability].save.final : undefined),
        defensesOf,
        conditionsOf,
        (t) => isTokenInWater(t, curEnc.map?.terrainCells)
      );
      const shapeChanges = new Map(outcomes.map((o) => [o.targetId, throughBeast(o, targets.find((t) => t.id === o.targetId))]));
      const hpUpdates = new Map(
        outcomes
          .filter((o) => o.targetId !== rawChar.id)
          .map((o) => [o.targetId, { nextHp: o.nextHp, tempRemaining: o.tempRemaining }])
      );

      let nextEnc = curEnc;
      if (hpUpdates.size > 0) {
        nextEnc = {
          ...curEnc,
          combatants: curEnc.combatants.map((c) => {
            const hpUpd = hpUpdates.get(c.id);
            return hpUpd !== undefined
              ? { ...c, hp: { ...c.hp, current: hpUpd.nextHp, temp: hpUpd.tempRemaining } }
              : c;
          }),
        };
        persistEncounter(() => nextEnc);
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

      let promptedSaveReaction = false;
      if (ELEMENTAL_DAMAGE_RE.test(activity.damageType?.toLowerCase() ?? '')) {
        for (const o of outcomes) {
          if (o.appliedDamage <= 0 || o.nextHp <= 0) continue;
          const targetNode = targets.find((t) => t.id === o.targetId);
          if (!targetNode || !canCombatantTakeReaction(targetNode)) continue;
          const targetSheet = sheetOf(targetNode);
          if (!targetSheet) continue;
          const elemPrompts = matchCombatEventReactions(targetSheet, 'elemental_damage');
          if (elemPrompts.length > 0) {
            if (!promptedSaveReaction) {
              promptedSaveReaction = true;
              core.setPendingReactionPrompt({
                combatantId: targetNode.id,
                combatantName: targetNode.name,
                event: 'elemental_damage',
                prompts: elemPrompts,
              });
            }
            notifyReactionSeatNotice(core.liveSessionRef.current, targetNode.id, 'elemental_damage', elemPrompts);
          }
        }
      }

      {
        for (const o of outcomes) {
          if (o.nextHp <= 0) continue;
          const targetNode = targets.find((t) => t.id === o.targetId);
          if (!targetNode || !canCombatantTakeReaction(targetNode)) continue;
          const targetSheet = sheetOf(targetNode);
          if (!targetSheet) continue;
          const failPrompts = !o.passed ? matchCombatEventReactions(targetSheet, 'failed_check_or_save') : [];
          const dmgPrompts = o.appliedDamage > 0 ? matchCombatEventReactions(targetSheet, 'damage_taken') : [];
          const seenIds = new Set<string>();
          const savePrompts = [...failPrompts, ...dmgPrompts].filter((p) => {
            if (seenIds.has(p.activity.id)) return false;
            seenIds.add(p.activity.id);
            return true;
          });
          if (savePrompts.length > 0) {
            const event = failPrompts.length > 0 ? 'failed_check_or_save' : 'damage_taken';
            if (!promptedSaveReaction) {
              promptedSaveReaction = true;
              core.setPendingReactionPrompt({
                combatantId: targetNode.id,
                combatantName: targetNode.name,
                event,
                prompts: savePrompts,
              });
            }
            notifyReactionSeatNotice(core.liveSessionRef.current, targetNode.id, event, savePrompts);
          }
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
          nextEnc,
          activity,
          failed.filter((o) => o.appliedDamage > 0).map((o) => ({ targetId: o.targetId, appliedDamage: o.appliedDamage, damageParts: o.damageParts })),
          vis
        );
      }
    },
    [encounter, core.encounterRef, core.setPendingReactionPrompt, persistEncounter, appendLog, rollVisibility, rawChar.id, rawChar.name, liveStatus.role, liveSessionRef, adjustHp, hitSavedSheet, throughBeast, askConcentration, sheetOf, defensesOf, conditionsOf, exhaustionNote, inflictOn, speciesOf, applyMaxHpDrain]
  );

  /** Magic Missile and the like: no attack roll, no save, no effect left behind. */
  const targetAutoCombatants = useCallback(
    (attackerName: string, targetIds: string[], activity: Activity) => {
      // in the order chosen: that is the order the darts are dealt in
      const curEnc = core.encounterRef.current ?? encounter;
      const chosen = targetIds.flatMap((id) => curEnc.combatants.find((c) => c.id === id) ?? []);
      if (chosen.length === 0) return;

      if (liveStatus.role === 'player') {
        const session = liveSessionRef.current;
        session?.broadcast({ type: 'target_auto', senderId: session.senderId, senderName: rawChar.name, attackerName, targetIds, activity });
        return;
      }

      const activeTurnNode = curEnc.combatants[curEnc.activeTurnIndex];
      const attackerNode =
        (attackerName === rawChar.name ? curEnc.combatants.find((c) => c.id === rawChar.id) : undefined) ??
        (activeTurnNode?.name === attackerName ? activeTurnNode : undefined) ??
        curEnc.combatants.find((c) => c.name === attackerName);
      const vis = rollVisibility(attackerNode, chosen);
      // the darts go to those within range (an activity that names no range is not checked)
      const targets = chosen.filter((t) => {
        const far = activity.attackRange ? outOfRange(attackerNode, t, activity, curEnc.map?.gridFeet ?? 5) : undefined;
        if (far) appendLog(`${attackerName} → ${t.name} (${activity.name}): ${far}.`, 'warn', { visibility: vis });
        return !far;
      });
      if (targets.length === 0) return;
      const stopped = new Set(isMagicMissile(activity.name) ? targets.filter(shieldUpOn).map((t) => t.id) : []);
      const outcomes = resolveTargetAuto(
        activity,
        targets,
        undefined,
        defensesOf,
        (t) => isTokenInWater(t, curEnc.map?.terrainCells)
      ).map((o) => {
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
    [encounter.combatants, persistEncounter, appendLog, rollVisibility, rawChar.id, rawChar.name, liveStatus.role, liveSessionRef, adjustHp, hitSavedSheet, throughBeast, askConcentration, defensesOf, encounter.map?.gridFeet, encounter.map?.terrainCells, shieldUpOn]
  );

  const dismissMasteryPrompt = useCallback(() => {
    core.shiftMasteryPrompt();
  }, [core.shiftMasteryPrompt]);

  const applyPendingMastery = useCallback(() => {
    const prompt = core.pendingMasteryPrompt;
    if (!prompt) return;
    const curEnc = core.encounterRef.current ?? encounter;
    const target = curEnc.combatants.find((c) => c.id === prompt.targetId);
    const attacker = prompt.attackerId
      ? curEnc.combatants.find((c) => c.id === prompt.attackerId)
      : curEnc.combatants.find((c) => c.name === prompt.attackerName);
    const key = prompt.mastery.trim().toLowerCase();
    const vis = rollVisibility(attacker, target ? [target] : []);

    if (key === 'push' && attacker && target) {
      const cols = curEnc.map?.cols ?? 20;
      const rows = curEnc.map?.rows ?? 20;
      const dest = computePushDestination(attacker, target, 2, cols, rows, curEnc.map?.terrainCells ?? [], curEnc.combatants);
      if (dest) {
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) => (c.id === target.id ? { ...c, x: dest.x, y: dest.y } : c)),
        }));
        const gridFeet = curEnc.map?.gridFeet ?? 5;
        appendLog(`${prompt.attackerName} applied Push: ${target.name} pushed ${dest.cellsMoved * gridFeet} ft.`, 'info', { visibility: vis });
      } else {
        appendLog(`${prompt.attackerName} applied Push: ${target.name} could not be pushed further.`, 'info', { visibility: vis });
      }
    } else if (key === 'topple' && target) {
      const dc = prompt.saveDc ?? 10;
      const res = rollSaveFor(target, 'con', dc, false);
      if (res.passed) {
        appendLog(`${prompt.attackerName} applied Topple: ${target.name} CON save ${res.total} vs DC ${dc} — PASS (stays standing).`, 'info', { visibility: vis });
      } else {
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) =>
            c.id === target.id && !c.conditions.includes('Prone')
              ? { ...c, conditions: [...c.conditions, 'Prone'] }
              : c
          ),
        }));
        appendLog(`${prompt.attackerName} applied Topple: ${target.name} CON save ${res.autoFail ? 'fails' : res.total} vs DC ${dc} — FAIL (Prone).`, 'roll', { visibility: vis });
      }
    } else if (key === 'sap' || key === 'slow' || key === 'vex') {
      const effectLabel =
        key === 'sap'
          ? 'Sap (Disadvantage on next attack)'
          : key === 'slow'
            ? 'Slow (-10 ft Speed)'
            : `Vex (Advantage for ${prompt.attackerName})`;
      persistEncounter((prev) => ({
        ...prev,
        activeEffects: [
          ...prev.activeEffects,
          {
            id: `mastery-fx-${Date.now()}-${prompt.targetId}`,
            name: effectLabel,
            sourceCombatantId: attacker?.id ?? rawChar.id,
            targetCombatantId: prompt.targetId,
            isConcentration: false,
            expiration: key === 'vex' ? 'end_of_source_turn' : 'start_of_source_turn',
            roundsRemaining: 1,
          },
        ],
      }));
      appendLog(`${prompt.attackerName} applied ${prompt.prompt}.`, 'info', { visibility: vis });
    } else {
      appendLog(`${prompt.attackerName} applied ${prompt.prompt}.`, 'info', { visibility: vis });
    }

    core.shiftMasteryPrompt();
  }, [core.pendingMasteryPrompt, core.shiftMasteryPrompt, core.encounterRef, encounter, persistEncounter, appendLog, rollSaveFor, rollVisibility, rawChar.id]);

  return {
    targetAttackCombatants,
    triggerMultiattack,
    targetSaveCombatants,
    targetAutoCombatants,
    applyPendingMastery,
    dismissMasteryPrompt,
  };
}
