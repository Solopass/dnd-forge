import { rollHitSaveLine } from '../../engine/hit-save';
import { breakdownLine } from '../../engine/stat-breakdown';
import type { StatBreakdown } from '../../types/breakdown';
import { useCallback } from 'react';
import { ResolvedActivity } from '../../types/character';
import { exhaustionPenaltyNote, initiativeRollMode, resolveConditionRollMode } from '../../engine/conditions';
import { causesOf, explainRollMode, handSources } from '../../engine/roll-reasons';
import { Activity } from '../../types/compendium';
import { AbilityKey, ActiveBuffState, SkillKey } from '../../types/core';
import { computeCharacterSheet, isPactMagicPoolId, resolveResourcePoolForCost, SKILL_ABILITY_MAP } from '../../engine/rules-math';
import { doubleDiceForCrit, evaluateDiceExpression, isRollableExpression } from '../../engine/dice';
import { planActivityRoll, rollActivity, type ActivityRollResult } from '../../engine/activity-roll';
import { LEGACY_RIDER_BUFFS, activeRiderIds, builtinResolvedById, ridersFor, spendDice } from '../../engine/class-riders';
import { sortInitiativeOrder, spawnLinkedSummon } from '../../engine/combat-machine';
import { describeSpellEffect, endSpellEffects, spellEffectOf } from '../../engine/spell-effects';
import { replaceConcentration } from '../../engine/effect-conditions';
import { unaffectedReason } from '../../engine/creature-types';
import { measureGridDistanceFeet, outOfRange } from '../../engine/vtt-aoe';
import { isMagicMissile } from '../../engine/auto-hit';
import { effectiveSpeedFeet } from '../../engine/combat-maneuvers';
import { canCombatantTakeReaction, matchCombatEventReactions } from '../../engine/reactions';
import { notifyReactionSeatNotice } from './reaction-notify';
import { checkSpellComponent } from '../../engine/spell-components';
import type { LiveCombatActionKind } from '../../engine/live-types';
import type { ActiveEffect } from '../../types/combat';
import { getConcentrationOverwriteWarning, readTurnAssistantEnabled } from '../../engine/turn-assistant';
import { mergeAttackDamage, rollCardFromResult, type RollCard, type RollCardDamage } from '../../engine/game-log';
import type { StoreCore } from './core';
import type { useCombatActions } from './combat';

/** The roll card with its "where the bonus comes from" line (appendLog hands it only to the audience the roller picked). */
function withLine(card: RollCard, b: StatBreakdown | undefined, shown?: number): RollCard {
  return b ? { ...card, breakdown: breakdownLine(b, shown ?? b.total) } : card;
}

function checkKey(input: { kind?: string; skill?: string }, ability: string | undefined): string {
  if (input.kind === 'skill' && input.skill) return `skill.${input.skill}`;
  return `${input.kind === 'save' ? 'save' : 'check'}.${ability ?? ''}`;
}

export interface RollCheckInput {
  label: string;
  modifier: number;
  kind: 'skill' | 'ability' | 'save';
  ability?: AbilityKey;
  skill?: SkillKey;
}

export type ActivitiesDeps = Pick<
  ReturnType<typeof useCombatActions>,
  'targetAttackCombatants' | 'targetSaveCombatants' | 'targetAutoCombatants' | 'healCombatants'
>;

export function useActivitiesActions(core: StoreCore, deps: ActivitiesDeps) {
  const {
    resolvedSheet,
    rollMode,
    persistEncounter,
    rawChar,
    appendLog,
    houseRules,
    persistCharacter,
    activeBuffs,
    liveStatus,
    pendingConcDc,
    setPendingConcDc,
    liveSessionRef,
    encounter,
    setActiveBuffs,
    activeRiders,
    setActiveRiders,
    rollVisibility,
  } = core;

  const rollCharacterInitiative = useCallback(() => {
    const initMod = resolvedSheet.initiative.final;
    const sign = initMod >= 0 ? '+' : '';
    // the token too: the DM marks someone Surprised there
    const onToken = core.encounterRef.current.combatants.find((c) => c.id === rawChar.id)?.conditions ?? [];
    const why = initiativeRollMode([...new Set([...onToken, ...resolvedSheet.rollConditions])], houseRules.surpriseRule, rollMode);
    const roll = evaluateDiceExpression(`1d20${sign}${initMod}`, why.mode);
    const darkvision = resolvedSheet.senses.darkvision > 0 ? resolvedSheet.senses.darkvision : undefined;
    persistEncounter((prev) => {
      const exists = prev.combatants.some((c) => c.id === rawChar.id);
      const updated = exists
        ? prev.combatants.map((c) =>
            c.id === rawChar.id
              ? { ...c, name: rawChar.name, ac: resolvedSheet.ac.final, hp: { ...rawChar.hp }, initiative: roll.total, darkvisionFeet: darkvision }
              : c
          )
        : [
            ...prev.combatants,
            {
              id: rawChar.id,
              characterId: rawChar.id,
              name: rawChar.name,
              kind: 'pc' as const,
              initiative: roll.total,
              dexModifier: resolvedSheet.abilities.dex.modifier,
              darkvisionFeet: darkvision,
              ac: resolvedSheet.ac.final,
              hp: { ...rawChar.hp },
              x: 2,
              y: 2 + (prev.combatants.filter((c) => c.kind === 'pc').length % 6),
              conditions: [...rawChar.conditions],
              ...(core.ragingSheetsRef.current[rawChar.id] && rawChar.hp.current > 0 ? { raging: true } : {}),
              turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
            },
          ];
      return { ...prev, combatants: sortInitiativeOrder(updated) };
    });
    appendLog(`${rawChar.name} rolled Initiative: ${roll.total} (${roll.mode}).`, 'roll', { card: withLine(rollCardFromResult(`${rawChar.name} Initiative`, roll, [...explainRollMode(why.sources, roll.mode), ...exhaustionPenaltyNote(resolvedSheet)]), resolvedSheet.breakdowns.initiative, resolvedSheet.initiative.final) });
  }, [rawChar, resolvedSheet, rollMode, houseRules.surpriseRule, core.encounterRef, persistEncounter, appendLog]);

  const rollCheck = useCallback(
    (input: RollCheckInput) => {
      const abilityKey = input.ability ?? (input.skill ? SKILL_ABILITY_MAP[input.skill] : undefined);
      const condRoll = resolveConditionRollMode(
        resolvedSheet.rollConditions,
        input.kind === 'save' ? 'save' : 'check',
        abilityKey,
        rollMode
      );
      if (condRoll.autoFail) {
        const condTag = condRoll.reasons.length > 0 ? ` [${condRoll.reasons.join(', ')}]` : '';
        appendLog(`${input.label}: AUTO-FAIL${condTag}`, 'warn');
        return;
      }
      const sign = input.modifier >= 0 ? '+' : '';
      const res = evaluateDiceExpression(`1d20${sign}${input.modifier}`, condRoll.mode);
      const tag = res.isCrit ? ' [CRIT!]' : res.isFumble ? ' [FUMBLE]' : '';
      // Card notes name the cause of any advantage / disadvantage ("Disadvantage: Poisoned"); the log tag keeps the short form.
      const condReasons = [...condRoll.reasons];
      const cardNotes = explainRollMode(condRoll.sources, res.mode);
      const penalty = exhaustionPenaltyNote(resolvedSheet);
      condReasons.push(...penalty);
      cardNotes.push(...penalty);
      const condTag = condReasons.length > 0 ? ` [${condReasons.join(', ')}]` : '';
      appendLog(
        `${input.label} (${res.mode}): ${res.total}${tag}${condTag} [${res.terms.map((t) => t.kept.join(',')).join('+')}]`,
        res.isCrit ? 'crit' : 'roll',
        { card: withLine(rollCardFromResult(input.label, res, cardNotes), resolvedSheet.breakdowns[checkKey(input, abilityKey)], input.modifier) }
      );
      // A plain CON save that meets a pending concentration check settles it (a failed one leaves the banner for the player to decide).
      if (input.kind === 'save' && input.ability === 'con' && pendingConcDc !== null && res.total >= pendingConcDc) {
        setPendingConcDc(null);
        core.settleConcentration(rawChar.id, true);
        appendLog(`Concentration maintained: CON save ${res.total} met DC ${pendingConcDc}.`, 'info');
      }
    },
    [rawChar.id, rollMode, appendLog, pendingConcDc, setPendingConcDc, core.settleConcentration, resolvedSheet]
  );

  const rollInlineExpression = useCallback(
    (label: string, expression: string) => {
      if (!isRollableExpression(expression)) {
        appendLog(`Can't roll "${expression.trim().slice(0, 40)}": type dice like 1d20+5, 2d6+3 or 4d6kh3.`, 'warn');
        return;
      }
      const res = evaluateDiceExpression(expression, rollMode);
      const tag = res.isCrit ? ' [CRIT!]' : res.isFumble ? ' [FUMBLE]' : '';
      appendLog(
        `${label} (${expression}, ${res.mode}): ${res.total}${tag} [${res.terms.map((t) => t.kept.join(',')).join('+')}]`,
        res.isCrit ? 'crit' : 'roll',
        { card: rollCardFromResult(label, res, explainRollMode(handSources(rollMode), res.mode)) }
      );
    },
    [rollMode, appendLog]
  );

  const triggerCombatantActivity = useCallback(
    (combatantIdOrName: string, act: Activity, targetIds?: string[]) => {
      const node = encounter.combatants.find(
        (c) => c.id === combatantIdOrName || c.name === combatantIdOrName
      );
      const combatantName = node?.name ?? combatantIdOrName;
      const condRoll = resolveConditionRollMode(node?.conditions ?? [], 'attack', undefined, rollMode);

      if (targetIds && targetIds.length > 0) {
        if (act.type === 'attack' || act.attackBonusFormula) {
          deps.targetAttackCombatants(
            combatantName,
            targetIds,
            act,
            undefined,
            undefined,
            3,
            { rollModeOverride: condRoll.mode, modeCauses: causesOf(condRoll.sources) }
          );
          return;
        }
        if (act.type === 'save' || (act.saveDcFormula && act.saveAbility)) {
          deps.targetSaveCombatants(combatantName, targetIds, act);
          return;
        }
        if (act.damageFormula && (act.autoHit || isMagicMissile(act.name))) {
          deps.targetAutoCombatants(combatantName, targetIds, act);
          return;
        }
      }

      const vis = rollVisibility(node);
      let pendingAttack: { text: string; tone: 'roll' | 'crit'; card: RollCard } | null = null;
      let attackIsCrit = false;
      // A natural 1 always misses, so no damage is rolled for it.
      let attackFumbled = false;
      if (act.attackBonusFormula) {
        const sign = act.attackBonusFormula.startsWith('+') || act.attackBonusFormula.startsWith('-') ? '' : '+';
        const atk = evaluateDiceExpression(`1d20${sign}${act.attackBonusFormula}`, condRoll.mode);
        attackIsCrit = atk.isCrit;
        attackFumbled = atk.isFumble && !atk.isCrit;
        const tag = atk.isCrit ? ' [CRIT!]' : atk.isFumble ? ' [FUMBLE]' : '';
        const condTag = condRoll.reasons.length > 0 ? ` [${condRoll.reasons.join(', ')}]` : '';
        pendingAttack = {
          text: `${combatantName} — ${act.name} Attack (${atk.mode}): ${atk.total}${tag}${condTag}`,
          tone: atk.isCrit ? 'crit' : 'roll',
          card: rollCardFromResult(`${combatantName} — ${act.name}`, atk, explainRollMode(condRoll.sources, atk.mode)),
        };
      }
      if (act.damageFormula && !attackFumbled) {
        const dmgExpr = attackIsCrit
          ? doubleDiceForCrit(act.damageFormula, houseRules.critRule)
          : act.damageFormula;
        const dmg = evaluateDiceExpression(dmgExpr, 'normal');
        const critTag = attackIsCrit ? ' [CRIT DICE DOUBLED]' : '';
        const dmgText = `${combatantName} — ${act.name} Damage: ${dmg.total} ${act.damageType ?? ''}${critTag}`;
        const dmgPart: RollCardDamage = { formula: dmgExpr, total: dmg.total, ...(act.damageType ? { type: act.damageType } : {}), ...(attackIsCrit ? { crit: true } : {}) };
        if (pendingAttack) {
          const p: { text: string; tone: 'roll' | 'crit'; card: RollCard } = pendingAttack;
          pendingAttack = null;
          appendLog(`${p.text}\n${dmgText}`, attackIsCrit ? 'crit' : 'roll', { visibility: vis, card: mergeAttackDamage(p.card, dmgPart) });
        } else {
          appendLog(dmgText, attackIsCrit ? 'crit' : 'roll', {
            visibility: vis,
            card: { label: `${combatantName} — ${act.name} Damage`, mode: 'normal', total: dmg.total, expression: dmgExpr, damage: [dmgPart] },
          });
        }
      }
      if (pendingAttack) {
        const p: { text: string; tone: 'roll' | 'crit'; card: RollCard } = pendingAttack;
        appendLog(p.text, p.tone, { visibility: vis, card: p.card });
      }
      // no target to save: the DC and the extra damage go on their own line, outside the attack's damage
      if (act.hitSave && !attackFumbled) {
        const line = rollHitSaveLine(act.hitSave);
        appendLog(`${combatantName} — ${act.name}: ${line}.`, 'roll', { visibility: vis });
      }
      if (!act.attackBonusFormula && act.saveDcFormula && act.saveAbility) {
        appendLog(
          `${combatantName} — ${act.name}: Targets make DC ${act.saveDcFormula} ${act.saveAbility.toUpperCase()} saving throw${act.damageFormula ? ` (${act.damageFormula} ${act.damageType ?? ''})` : ''}.`,
          'info'
        );
        return;
      }
      if (!act.attackBonusFormula && !act.damageFormula && !act.hitSave) {
        appendLog(
          `${combatantName} uses ${act.name}${act.description ? `: ${act.description}` : '.'}`,
          'info'
        );
      }
    },
    [
      encounter.combatants,
      rollMode,
      houseRules.critRule,
      appendLog,
      rollVisibility,
      deps.targetAttackCombatants,
      deps.targetSaveCombatants,
    ]
  );

  const triggerActivity = useCallback(
    (
      activity: ResolvedActivity,
      slotLevelOverride?: number,
      asRitual = false,
      targetIds: string[] = [],
      skipMaterialCheck = false,
      skipConcentrationCheck = false
    ) => {
      // everyone chosen is too far away: say so before a slot or the action is spent
      const enc = core.encounterRef.current ?? encounter;
      const me = enc.combatants.find((c) => c.id === rawChar.id) ?? enc.combatants.find((c) => c.name === rawChar.name);
      if (targetIds.length > 0 && (activity.computedAttackBonus !== null || (activity.autoHit && activity.attackRange))) {
        const chosen = enc.combatants.filter((c) => targetIds.includes(c.id));
        const far = chosen.map((t) => outOfRange(me, t, activity, enc.map?.gridFeet ?? 5));
        if (chosen.length > 0 && far.every(Boolean)) {
          chosen.forEach((t, i) => appendLog(`${rawChar.name} → ${t.name} (${activity.name}): ${far[i]}. Nothing was spent.`, 'warn'));
          core.pushToast(`${activity.name}: out of range. Nothing was spent.`, 'warn');
          return;
        }
      }
      // "choose a humanoid": nobody chosen is one
      if (targetIds.length > 0 && activity.affects && activity.computedSaveDc !== null) {
        const chosen = enc.combatants.filter((c) => targetIds.includes(c.id));
        const speciesOf = (id: string) => (id === rawChar.id ? rawChar.species : core.characterList.find((c) => c.id === id)?.species);
        const spared = chosen.map((t) => unaffectedReason(activity.affects ?? null, t, t.kind === 'pc' ? speciesOf(t.characterId ?? t.id) : undefined));
        if (chosen.length > 0 && spared.every(Boolean)) {
          chosen.forEach((t, i) => appendLog(`${activity.name} has no effect on ${t.name} (${spared[i]}). Nothing was spent.`, 'warn'));
          core.pushToast(`${activity.name}: no effect on that target. Nothing was spent.`, 'warn');
          return;
        }
      }
      // Wild Shape needs a beast: the charge is spent when a form is picked (Wild Shape button in Vitals),
      // not by this button, which used to spend it and change nothing.
      if (activity.resourceCost?.poolId === 'auto_class_wild_shape' && !activity.computedDamage && activity.computedAttackBonus === null) {
        const msg = rawChar.wildShapeForm
          ? `You are already in beast form (${rawChar.wildShapeForm.name}). Revert Form is in Vitals.`
          : 'Pick your beast form with the Wild Shape button in Vitals: it spends the use and starts the form.';
        appendLog(msg, 'info');
        core.pushToast(msg, 'info');
        return;
      }
      // Ask "Cast anyway?" when a required material component is missing from inventory.
      const curChar = core.rawCharRef.current ?? rawChar;
      if (!skipMaterialCheck && activity.spellMeta?.components) {
        const preCheck = checkSpellComponent(activity.spellMeta.components, curChar.items);
        if (!preCheck.ok && (preCheck.consumed || preCheck.costly)) {
          const msg = `${activity.name}: ${preCheck.warning ?? 'Missing required material component.'} Nothing was spent.`;
          appendLog(msg, 'warn');
          core.pushToast(msg, 'warn', undefined, {
            label: 'Cast anyway?',
            onClick: () => triggerActivity(activity, slotLevelOverride, asRitual, targetIds, true, skipConcentrationCheck),
          });
          return;
        }
      }
      // Ask "Cast anyway?" before spending any slot if this would break active concentration.
      if (!skipConcentrationCheck && readTurnAssistantEnabled() && activity.concentration) {
        const existingConc = enc.activeEffects.find(
          (e) => e.sourceCombatantId === curChar.id && e.isConcentration
        );
        const warning = getConcentrationOverwriteWarning(
          existingConc?.name,
          activity.parentItemName || activity.name,
          true
        );
        if (warning) {
          appendLog(`${warning} Nothing was spent.`, 'warn');
          core.pushToast(warning, 'warn', undefined, {
            label: 'Cast anyway?',
            onClick: () => triggerActivity(activity, slotLevelOverride, asRitual, targetIds, skipMaterialCheck, true),
          });
          return;
        }
      }
      let spentNote = '';
      const baseSlotMatch = activity.resourceCost?.poolId.match(/^spell_slot_(\d+)$/);
      const parsedPoolLevel = baseSlotMatch?.[1] ? Number.parseInt(baseSlotMatch[1], 10) : 0;
      const baseSpellLevel = activity.spellLevel ?? parsedPoolLevel;
      let effectiveSlotLevel = baseSpellLevel > 0 ? baseSpellLevel : activity.resourceCost?.amount ?? 0;

      if (asRitual && activity.ritual) {
        spentNote = ' (Ritual — 10 min, no slot spent)';
      } else if (
        activity.freeCastPoolId &&
        !(slotLevelOverride && slotLevelOverride > baseSpellLevel) &&
        (curChar.resources.find((r) => r.id === activity.freeCastPoolId)?.current ?? 0) >= 1
      ) {
        // a granted spell's free cast (Magic Initiate): spent before any slot
        spentNote = ' (free cast, no slot spent)';
        const poolId = activity.freeCastPoolId;
        persistCharacter((prev) => ({
          ...prev,
          resources: prev.resources.map((r) => (r.id === poolId ? { ...r, current: Math.max(0, r.current - 1) } : r)),
        }));
      } else if (activity.resourceCost) {
        const requestedPoolId =
          baseSpellLevel > 0 && slotLevelOverride && slotLevelOverride > baseSpellLevel
            ? `spell_slot_${slotLevelOverride}`
            : activity.resourceCost.poolId;

        const resolution = resolveResourcePoolForCost(
          curChar.resources,
          curChar.classes,
          requestedPoolId,
          activity.resourceCost.amount
        );
        if ('error' in resolution) {
          appendLog(`${resolution.error} (${activity.name})`, 'warn');
          return;
        }
        if (resolution.note) {
          spentNote = ` (${resolution.note})`;
        } else if (
          baseSpellLevel > 0 &&
          slotLevelOverride &&
          slotLevelOverride > baseSpellLevel &&
          resolution.poolId === `spell_slot_${slotLevelOverride}`
        ) {
          spentNote = ` (upcast Level ${slotLevelOverride} slot)`;
        }
        const slotMatch = resolution.poolId.match(/^spell_slot_(\d+)$/);
        if (slotMatch && slotMatch[1]) {
          effectiveSlotLevel = Number.parseInt(slotMatch[1], 10);
        } else if (isPactMagicPoolId(resolution.poolId)) {
          const pactLevel = curChar.classes
            .filter((c) => c.casterProgression === 'pact')
            .reduce((sum, c) => sum + c.level, 0);
          effectiveSlotLevel = Math.min(5, Math.ceil(pactLevel / 2));
        }

        const hasPool = curChar.resources.some((r) => r.id === resolution.poolId);
        if (hasPool) {
          persistCharacter((prev) => ({
            ...prev,
            resources: prev.resources.map((r) =>
              r.id === resolution.poolId
                ? { ...r, current: Math.max(0, r.current - (activity.resourceCost?.amount ?? 1)) }
                : r
            ),
          }));
        }
      }

      if (activity.spellMeta?.components) {
        const compCheck = checkSpellComponent(activity.spellMeta.components, rawChar.items);
        if (compCheck.consumed && compCheck.matchingItemId) {
          const itemId = compCheck.matchingItemId;
          const item = rawChar.items.find((it) => it.id === itemId);
          const itemName = item?.name ?? 'material component';
          const remainingAfter = Math.max(0, (item?.quantity ?? 1) - 1);
          appendLog(
            `${activity.name}: consumes 1 ${itemName} (${remainingAfter} would remain).`,
            'warn'
          );
          core.pushToast(
            `${activity.name} consumes 1 ${itemName}.`,
            'warn',
            undefined,
            {
              label: 'Consume 1',
              onClick: () => {
                persistCharacter((prev) => ({
                  ...prev,
                  items: prev.items.flatMap((it) => {
                    if (it.id !== itemId) return [it];
                    const nextQty = (it.quantity ?? 1) - 1;
                    return nextQty > 0 ? [{ ...it, quantity: nextQty }] : [];
                  }),
                }));
                appendLog(`Consumed 1 ${itemName} for ${activity.name}.`, 'info');
              },
            }
          );
        } else if ((compCheck.consumed || !compCheck.ok) && compCheck.warning) {
          appendLog(`${activity.name}: ${compCheck.warning}`, 'warn');
        }
      }

      if (
        !asRitual &&
        (activity.actionEconomy === 'action' ||
          activity.actionEconomy === 'bonus_action' ||
          activity.actionEconomy === 'reaction')
      ) {
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) =>
            c.id === rawChar.id
              ? {
                  ...c,
                  turnEconomyUsed: {
                    ...c.turnEconomyUsed,
                    [activity.actionEconomy]: true,
                  },
                }
              : c
          ),
        }));
      }

      if (baseSpellLevel > 0 && !asRitual) {
        const gridFeet = enc.map?.gridFeet ?? 5;
        for (const other of enc.combatants) {
          if (
            (me && other.id === me.id) ||
            other.id === rawChar.id ||
            other.characterId === rawChar.id ||
            other.hidden ||
            !canCombatantTakeReaction(other)
          ) {
            continue;
          }
          if (me && measureGridDistanceFeet(me, other, gridFeet) > 60) continue;
          const otherChar = other.characterId
            ? core.characterList.find((c) => c.id === other.characterId)
            : core.characterList.find((c) => c.id === other.id);
          if (!otherChar) continue;
          const spellPrompts = matchCombatEventReactions(computeCharacterSheet(otherChar), 'spell_cast');
          if (spellPrompts.length > 0) {
            core.setPendingReactionPrompt({
              combatantId: other.id,
              combatantName: other.name,
              event: 'spell_cast',
              prompts: spellPrompts,
            });
            notifyReactionSeatNotice(core.liveSessionRef.current, other.id, 'spell_cast', spellPrompts);
            break;
          }
        }
      }

      // Casting switches the spell's effect on (Shield of Faith, Mage Armor) when it is on the caster, and a new
      // concentration spell ends the effect of the one before.
      const cast = rawChar.items.find((i) => i.id === activity.parentItemId && i.category === 'spell');
      const effect = cast ? spellEffectOf(cast) : undefined;
      const onSelf = targetIds.length === 0 || /^\s*self/i.test(cast?.range ?? '') || targetIds.includes(me?.id ?? rawChar.id);
      const switchOn = Boolean(cast && effect && onSelf);
      if (switchOn || activity.concentration) {
        persistCharacter((prev) => {
          const items = activity.concentration ? endSpellEffects(prev.items, 'concentration') : prev.items;
          return { ...prev, items: switchOn ? items.map((i) => (i.category === 'spell' && i.name === cast?.name ? { ...i, effectActive: true } : i)) : items };
        });
        if (cast && effect && switchOn) appendLog(`${cast.name} effect on (${describeSpellEffect(effect)}).`, 'info');
      }

      const hasTargets = targetIds.length > 0;
      const onIds = activeRiderIds(activeBuffs, activeRiders);
      const activeRiderList = ridersFor(rawChar, { activeIds: onIds }).filter((r) => r.mode === 'toggle' && onIds.includes(r.id));
      const plan = planActivityRoll(resolvedSheet, activity, {
        mode: rollMode,
        slotLevel: effectiveSlotLevel,
        riders: activeRiderList,
        flanking: activeBuffs.flanking,
        flankingRule: houseRules.flankingRule,
        critRule: houseRules.critRule,
        classes: rawChar.classes,
        conditions: resolvedSheet.rollConditions,
        targeted: hasTargets,
      });
      const { handledTargetAttack, handledTargetSave } = plan;
      // a marked automatic hit goes straight to its targets: no self-rolled card and no lingering effect
      const handledTargetAuto = hasTargets && !handledTargetAttack && !handledTargetSave && activity.autoHit === true && Boolean(plan.targetDamageFormula);
      // A once-per-turn rider (Sneak Attack) switches off after an attack roll that used it: the hit is not known here.
      if (plan.usedOncePerTurnIds.length > 0) {
        const legacyOff = plan.usedOncePerTurnIds.flatMap((id) => (LEGACY_RIDER_BUFFS[id] ? [LEGACY_RIDER_BUFFS[id]] : []));
        const otherOff = plan.usedOncePerTurnIds.filter((id) => !LEGACY_RIDER_BUFFS[id]);
        if (legacyOff.length > 0) {
          setActiveBuffs((prev) => {
            const next = { ...prev };
            for (const key of legacyOff) next[key] = false;
            return next;
          });
        }
        if (otherOff.length > 0) {
          setActiveRiders((prev) => {
            const next = { ...prev };
            for (const id of otherOff) next[id] = false;
            return next;
          });
        }
      }

      const resolvedActivityForTarget: Activity = {
        ...activity,
        attackBonusFormula:
          activity.computedAttackBonus !== null
            ? String(activity.computedAttackBonus)
            : activity.attackBonusFormula,
        saveDcFormula:
          activity.computedSaveDc !== null
            ? String(activity.computedSaveDc)
            : activity.saveDcFormula,
        damageFormula: plan.targetDamageFormula,
      };

      if (handledTargetAttack && plan.targetAttack && activity.computedAttackBonus !== null) {
        deps.targetAttackCombatants(
          rawChar.name,
          targetIds,
          resolvedActivityForTarget,
          activity.computedAttackBonus,
          activity.weaponMastery,
          plan.targetAttack.abilityMod,
          {
            rollModeOverride: plan.targetAttack.rollModeOverride,
            modeCauses: plan.attackModeCauses,
            extraAttackBonusExpr: plan.targetAttack.extraAttackBonusExpr,
            critThreshold: resolvedSheet.critThreshold,
          }
        );
      }

      if (handledTargetSave && activity.computedSaveDc !== null) {
        deps.targetSaveCombatants(
          rawChar.name,
          targetIds,
          resolvedActivityForTarget,
          activity.computedSaveDc
        );
      }

      let pendingAttack: { text: string; tone: 'roll' | 'crit'; card: RollCard } | null = null;
      let rolled: ActivityRollResult | null = null;
      if (handledTargetAuto) {
        if (spentNote) appendLog(`Cast ${activity.name}${spentNote}`, 'info');
        deps.targetAutoCombatants(rawChar.name, targetIds, resolvedActivityForTarget);
      } else if ((plan.attackExpr !== undefined && !handledTargetAttack) || plan.damageParts.length > 0) {
        rolled = rollActivity(plan, Math.random, { spentNote });
        if (rolled.attack) pendingAttack = { text: rolled.attack.text, tone: rolled.attack.tone, card: rolled.attack.card };
      }

      const dmg = rolled?.damage;
      if (rolled && dmg) {
        // Attack and damage are one merged card; the attack is not logged again below.
        pendingAttack = null;
        appendLog(rolled.text, rolled.tone, { card: withLine(rolled.card, activity.breakdowns?.attack, activity.computedAttackBonus ?? undefined) });

        if (activity.type === 'heal' && dmg.total > 0) {
          const healAmount = dmg.total;
          if (targetIds.length > 0) {
            const healedNames = (core.encounterRef.current ?? encounter).combatants
              .filter((c) => targetIds.includes(c.id))
              .map((c) => c.name);
            deps.healCombatants(targetIds, healAmount);
            if (healedNames.length > 0) {
              appendLog(`Applied +${healAmount} HP healing to: ${healedNames.join(', ')}.`, 'info');
            }
            if (liveStatus.role === 'player' && liveSessionRef.current) {
              liveSessionRef.current.broadcast({
                type: 'target_heal',
                senderId: liveSessionRef.current.senderId,
                senderName: rawChar.name,
                targetIds,
                amount: healAmount,
                sourceName: activity.name,
              });
            }
          } else {
            deps.healCombatants([rawChar.id], healAmount);
          }
        }
      } else if (
        activity.computedAttackBonus === null &&
        activity.computedSaveDc === null &&
        !activity.concentration &&
        activity.type !== 'summon' &&
        !(activity.type === 'utility' && targetIds.length > 0)
      ) {
        const desc = activity.description?.trim();
        const snippet = desc ? ` — ${desc.length > 100 ? `${desc.slice(0, 97)}...` : desc}` : '';
        appendLog(
          `${spentNote ? `Cast ${activity.name}${spentNote}` : `Used ${activity.name}`}${snippet}`,
          'info'
        );
      }

      if (pendingAttack) {
        const p: { text: string; tone: 'roll' | 'crit'; card: RollCard } = pendingAttack;
        appendLog(p.text, p.tone, { card: withLine(p.card, activity.breakdowns?.attack, activity.computedAttackBonus ?? undefined) });
      }

      if (!handledTargetSave && activity.computedSaveDc !== null && activity.saveAbility) {
        appendLog(
          `${activity.name}${spentNote}: Target makes DC ${activity.computedSaveDc} ${activity.saveAbility.toUpperCase()} saving throw.`,
          'info'
        );
      }

      if (activity.concentration || activity.type === 'summon' || (activity.type === 'utility' && targetIds.length > 0 && !handledTargetAuto)) {
        const concId = `eff-${Date.now()}`;
        const durLow = activity.spellMeta?.duration?.toLowerCase() ?? '';
        let durationRounds: number | undefined;
        if (durLow.includes('1 min')) durationRounds = 10;
        else if (durLow.includes('10 min')) durationRounds = 100;
        else if (durLow.includes('1 hr') || durLow.includes('1 hour')) durationRounds = 600;
        else if (durLow.includes('1 round')) durationRounds = 1;

        const effectTargets =
          // a spell that puts conditions on those who fail: each has an effect of its own, the spell itself stays with the caster
          targetIds.length > 0 && activity.type !== 'summon' && !activity.inflicts ? targetIds : [rawChar.id];
        const targetNames = encounter.combatants
          .filter((c) => effectTargets.includes(c.id))
          .map((c) => c.name);

        persistEncounter((prev) => {
          let updated = activity.concentration
            ? replaceConcentration(prev, rawChar.id, 'Cast new concentration spell')
            : prev;
          const newEffects = effectTargets.map((tid, idx) => ({
            id: `${concId}-${idx}`,
            name: activity.parentItemName || activity.name,
            sourceCombatantId: rawChar.id,
            targetCombatantId: tid,
            isConcentration: activity.concentration,
            expiration: (activity.concentration ? 'concentration' : durationRounds ? 'rounds_remaining' : 'indefinite') as ActiveEffect['expiration'],
            roundsRemaining: durationRounds,
            ...(liveStatus.role === 'player' && activity.concentration ? { localOnly: true } : {}),
          }));
          updated = {
            ...updated,
            activeEffects: [...updated.activeEffects, ...newEffects],
          };
          if (activity.type === 'summon') {
            updated = spawnLinkedSummon(
              updated,
              {
                id: `sum-${Date.now()}`,
                name: `${activity.parentItemName} Construct`,
                ownerId: rawChar.id,
                initiative: 0,
                dexModifier: 0,
                ac: 13 + effectiveSlotLevel,
                hp: { current: 40, max: 40, temp: 0 },
                conditions: [],
                actions: [
                  {
                    id: `sum-slam-${Date.now()}`,
                    name: 'Slam',
                    type: 'attack',
                    actionEconomy: 'action',
                    attackBonusFormula: `+${resolvedSheet.spellcasting.attackBonus.final}`,
                    damageFormula: `1d8+4+${effectiveSlotLevel}`,
                    damageType: 'bludgeoning',
                  },
                ],
              },
              activity.concentration ? `${concId}-0` : undefined
            );
          }
          return updated;
        });
        if (targetIds.length > 0 && activity.type !== 'summon' && targetNames.length > 0 && !activity.inflicts) {
          appendLog(`Applied ${activity.parentItemName || activity.name} to: ${targetNames.join(', ')}.`, 'info');
        }
        if (liveStatus.role === 'player' && targetIds.length > 0 && activity.type !== 'summon' && liveSessionRef.current) {
          liveSessionRef.current.broadcast({
            type: 'target_buff',
            senderId: liveSessionRef.current.senderId,
            senderName: rawChar.name,
            targetIds: effectTargets,
            effectName: activity.parentItemName || activity.name,
            sourceCombatantId: rawChar.id,
            isConcentration: activity.concentration,
            durationRounds,
          });
        }
        appendLog(`Active effect started: ${activity.parentItemName}${spentNote}`, 'info');
      }
    },
    [
      rawChar,
      resolvedSheet,
      rollMode,
      activeBuffs,
      activeRiders,
      setActiveBuffs,
      setActiveRiders,
      houseRules,
      persistCharacter,
      persistEncounter,
      appendLog,
      liveStatus.role,
      liveSessionRef,
      encounter.combatants,
      core.characterList,
      core.setPendingReactionPrompt,
      deps.targetAttackCombatants,
      deps.targetSaveCombatants,
      deps.targetAutoCombatants,
      deps.healCombatants,
    ]
  );

  const toggleBuff = useCallback(
    (key: keyof ActiveBuffState) => {
      // Rage is per character and reaches the DM; the other switches belong to this browser only
      if (key === 'rage') core.setRage(!activeBuffs.rage);
      else setActiveBuffs((prev) => ({ ...prev, [key]: !prev[key] }));
    },
    [core.setRage, activeBuffs.rage, setActiveBuffs]
  );

  /** Flips a rider toggle: Bless, Rage and Sneak use their old `activeBuffs` switch, every other rider `activeRiders`. */
  const toggleRider = useCallback(
    (id: string) => {
      const legacy = LEGACY_RIDER_BUFFS[id];
      if (legacy) toggleBuff(legacy);
      else setActiveRiders((prev) => ({ ...prev, [id]: !prev[id] }));
    },
    [toggleBuff, setActiveRiders]
  );

  const dashCombatant = useCallback(
    (combatantId?: string) => {
      const currentEnc = core.encounterRef.current ?? encounter;
      const targetId = combatantId ?? rawChar.id;
      const node = currentEnc.combatants.find((c) => c.id === targetId);
      const baseSpeed =
        targetId === rawChar.id
          ? resolvedSheet.speed.final
          : (node?.speedFeet ?? 30);
      const speed = node
        ? effectiveSpeedFeet(node, baseSpeed, currentEnc.activeEffects)
        : baseSpeed;
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === targetId
            ? {
                ...c,
                dashed: true,
                turnEconomyUsed: { ...c.turnEconomyUsed, action: true },
              }
            : c
        ),
      }));
      const session = core.liveSessionRef.current;
      if (session && session.getState().role === 'player') {
        session.broadcast({
          type: 'combat_action',
          senderId: session.senderId,
          senderName: rawChar.name,
          combatantId: targetId,
          action: 'dash',
        });
      }
      appendLog(
        `${node?.name ?? rawChar.name} takes the Dash action (movement doubled to ${speed * 2} ft).`,
        'info'
      );
    },
    [rawChar.id, rawChar.name, resolvedSheet.speed.final, core.encounterRef, core.liveSessionRef, encounter, persistEncounter, appendLog]
  );

  const sendCombatActionIfPlayer = useCallback(
    (
      action: LiveCombatActionKind,
      combatantId: string,
      extra?: { targetId?: string; trigger?: string; description?: string }
    ) => {
      const session = core.liveSessionRef.current;
      if (session && session.getState().role === 'player') {
        session.broadcast({
          type: 'combat_action',
          senderId: session.senderId,
          senderName: rawChar.name,
          combatantId,
          action,
          ...(extra?.targetId ? { targetId: extra.targetId } : {}),
          ...(extra?.trigger ? { trigger: extra.trigger } : {}),
          ...(extra?.description ? { description: extra.description } : {}),
        });
      }
    },
    [core.liveSessionRef, rawChar.name]
  );

  const disengageCombatant = useCallback(
    (combatantId?: string) => {
      const targetId = combatantId ?? rawChar.id;
      const node = (core.encounterRef.current ?? encounter).combatants.find((c) => c.id === targetId);
      if (!node) return;
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === targetId
            ? {
                ...c,
                disengaged: true,
                turnEconomyUsed: { ...c.turnEconomyUsed, action: true },
              }
            : c
        ),
      }));
      sendCombatActionIfPlayer('disengage', targetId);
      appendLog(
        `${node.name} takes the Disengage action (movement does not provoke opportunity attacks until next turn).`,
        'info'
      );
    },
    [rawChar.id, core.encounterRef, encounter, persistEncounter, sendCombatActionIfPlayer, appendLog]
  );

  const dodgeCombatant = useCallback(
    (combatantId?: string) => {
      const targetId = combatantId ?? rawChar.id;
      const node = (core.encounterRef.current ?? encounter).combatants.find((c) => c.id === targetId);
      if (!node) return;
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === targetId
            ? {
                ...c,
                dodging: true,
                turnEconomyUsed: { ...c.turnEconomyUsed, action: true },
              }
            : c
        ),
      }));
      sendCombatActionIfPlayer('dodge', targetId);
      appendLog(
        `${node.name} takes the Dodge action (attackers have disadvantage until next turn).`,
        'info'
      );
    },
    [rawChar.id, core.encounterRef, encounter, persistEncounter, sendCombatActionIfPlayer, appendLog]
  );

  const helpCombatant = useCallback(
    (helperId?: string, targetId?: string) => {
      const currentEnc = core.encounterRef.current ?? encounter;
      const actorId = helperId ?? rawChar.id;
      const actor = currentEnc.combatants.find((c) => c.id === actorId);
      if (!actor) return;
      const target = targetId && targetId !== actor.id ? currentEnc.combatants.find((c) => c.id === targetId) : undefined;
      const isHostile = Boolean(
        target && (actor.kind === 'monster' ? target.kind === 'pc' : target.kind === 'monster')
      );
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) => {
          if (c.id === actorId) {
            return { ...c, turnEconomyUsed: { ...c.turnEconomyUsed, action: true } };
          }
          if (isHostile && target && c.id === target.id) {
            return { ...c, helped: true };
          }
          return c;
        }),
      }));
      sendCombatActionIfPlayer('help', actorId, target ? { targetId: target.id } : undefined);
      appendLog(
        isHostile && target
          ? `${actor.name} takes the Help action against ${target.name} (next attack roll has advantage).`
          : target
            ? `${actor.name} helps ${target.name} (advantage on their next ability check).`
            : `${actor.name} takes the Help action (ally gains advantage on their next ability check).`,
        'info'
      );
    },
    [rawChar.id, core.encounterRef, encounter, persistEncounter, sendCombatActionIfPlayer, appendLog]
  );

  const readyCombatantAction = useCallback(
    (combatantId?: string, trigger = 'When an enemy moves or acts', description = 'Readied attack or spell') => {
      const targetId = combatantId ?? rawChar.id;
      const node = (core.encounterRef.current ?? encounter).combatants.find((c) => c.id === targetId);
      if (!node) return;
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === targetId
            ? {
                ...c,
                readiedAction: { trigger, description },
                turnEconomyUsed: { ...c.turnEconomyUsed, action: true },
              }
            : c
        ),
      }));
      sendCombatActionIfPlayer('ready', targetId, { trigger, description });
      appendLog(`${node.name} readies an action: "${description}" (Trigger: ${trigger}).`, 'info');
    },
    [rawChar.id, core.encounterRef, encounter, persistEncounter, sendCombatActionIfPlayer, appendLog]
  );

  const triggerReadyAction = useCallback(
    (combatantId?: string) => {
      const targetId = combatantId ?? rawChar.id;
      const node = (core.encounterRef.current ?? encounter).combatants.find((c) => c.id === targetId);
      if (!node?.readiedAction) return;
      if (node.turnEconomyUsed?.reaction) {
        const msg = `${node.name} cannot trigger their Readied action: Reaction already used this round.`;
        appendLog(msg, 'warn');
        core.pushToast(msg, 'warn');
        return;
      }
      const { trigger, description } = node.readiedAction;
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === targetId
            ? {
                ...c,
                readiedAction: undefined,
                turnEconomyUsed: { ...c.turnEconomyUsed, reaction: true },
              }
            : c
        ),
      }));
      sendCombatActionIfPlayer('trigger_ready', targetId);
      appendLog(
        `${node.name} triggers their Readied action (Reaction): "${description}" (Trigger: ${trigger}).`,
        'info'
      );
    },
    [rawChar.id, core, encounter, persistEncounter, sendCombatActionIfPlayer, appendLog]
  );

  const hideCombatant = useCallback(
    (combatantId?: string) => {
      const currentEnc = core.encounterRef.current ?? encounter;
      const targetId = combatantId ?? rawChar.id;
      const node = currentEnc.combatants.find((c) => c.id === targetId);
      if (!node) return;
      const session = core.liveSessionRef.current;
      if (session && session.getState().role === 'player') {
        sendCombatActionIfPlayer('hide', targetId);
        return;
      }
      const stealthBonus =
        (node.characterId ?? node.id) === rawChar.id
          ? resolvedSheet.skills.stealth.final
          : node.dexModifier;
      const roll = Math.floor(Math.random() * 20) + 1;
      const total = roll + stealthBonus;
      const hostiles = currentEnc.combatants.filter(
        (c) =>
          c.id !== node.id &&
          !c.hidden &&
          c.hp.current > 0 &&
          (node.kind === 'monster' ? c.kind === 'pc' : c.kind === 'monster')
      );
      const maxPassive = hostiles.reduce((max, h) => {
        if ((h.characterId ?? h.id) === rawChar.id) {
          return Math.max(max, 10 + resolvedSheet.skills.perception.final);
        }
        const wisScore = h.monsterMeta?.abilities?.wis;
        const wisMod = wisScore !== undefined ? Math.floor((wisScore - 10) / 2) : 0;
        return Math.max(max, 10 + wisMod);
      }, 10);
      const succeeded = total >= maxPassive;
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === targetId
            ? {
                ...c,
                ...(succeeded ? { hidden: true } : {}),
                turnEconomyUsed: { ...c.turnEconomyUsed, action: true },
              }
            : c
        ),
      }));
      sendCombatActionIfPlayer('hide', targetId);
      appendLog(
        `${node.name} attempts to Hide (Stealth ${total} [${roll}${stealthBonus >= 0 ? `+${stealthBonus}` : stealthBonus}] vs Passive Perception ${maxPassive}) — ${succeeded ? 'HIDDEN' : 'SPOTTED'}.`,
        succeeded ? 'roll' : 'info'
      );
    },
    [rawChar.id, resolvedSheet.skills.stealth.final, resolvedSheet.skills.perception.final, core.encounterRef, encounter, persistEncounter, sendCombatActionIfPlayer, appendLog]
  );

  const utilizeCombatant = useCallback(
    (combatantId?: string) => {
      const targetId = combatantId ?? rawChar.id;
      const node = (core.encounterRef.current ?? encounter).combatants.find((c) => c.id === targetId);
      if (!node) return;
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === targetId
            ? { ...c, turnEconomyUsed: { ...c.turnEconomyUsed, action: true } }
            : c
        ),
      }));
      sendCombatActionIfPlayer('utilize', targetId);
      appendLog(`${node.name} takes the Utilize / Use an Object action.`, 'info');
    },
    [rawChar.id, core.encounterRef, encounter, persistEncounter, sendCombatActionIfPlayer, appendLog]
  );

  /** Spend riders (Divine Smite): spends a spell slot of the chosen level and rolls the rider's dice as one card. */
  const spendRider = useCallback(
    (riderId: string, slotLevel: number) => {
      const rider =
        ridersFor(rawChar).find((r) => r.id === riderId && r.mode === 'spend') ??
        builtinResolvedById(riderId, rawChar.classes);
      if (!rider?.spend || rider.mode !== 'spend') {
        appendLog(`No such spend button: ${riderId}`, 'warn');
        return;
      }
      const name = rider.sourceName;
      const res = resolveResourcePoolForCost(rawChar.resources, rawChar.classes, `spell_slot_${slotLevel}`, 1);
      if ('error' in res) {
        appendLog(`${res.error} (${name})`, 'warn');
        return;
      }
      persistCharacter((prev) => ({
        ...prev,
        resources: prev.resources.map((r) =>
          r.id === res.poolId ? { ...r, current: Math.max(0, r.current - 1) } : r
        ),
      }));
      const dice = spendDice(rider.spend, slotLevel);
      const type = rider.spend.damageType;
      const dmg = evaluateDiceExpression(dice, 'normal');
      appendLog(`${name} (L${slotLevel} slot): ${dmg.total} ${type} damage (${dice})!`, 'crit', {
        kind: 'roll',
        card: {
          label: name,
          mode: 'normal',
          total: dmg.total,
          expression: dice,
          damage: [{ formula: dice, total: dmg.total, type }],
          notes: [`L${slotLevel} slot`],
        },
      });
    },
    [rawChar, persistCharacter, appendLog]
  );

  /** The Divine Smite button of older callers: the built-in smite rider. */
  const divineSmite = useCallback((slotLevel: number) => spendRider('divine-smite', slotLevel), [spendRider]);

  return {
    rollCharacterInitiative,
    rollCheck,
    rollInlineExpression,
    triggerCombatantActivity,
    triggerActivity,
    toggleBuff,
    toggleRider,
    dashCombatant,
    disengageCombatant,
    dodgeCombatant,
    helpCombatant,
    readyCombatantAction,
    triggerReadyAction,
    hideCombatant,
    utilizeCombatant,
    spendRider,
    divineSmite,
  };
}
