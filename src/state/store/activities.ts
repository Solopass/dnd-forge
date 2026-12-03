import { useCallback } from 'react';
import { ResolvedActivity } from '../../types/character';
import { resolveConditionRollMode } from '../../engine/conditions';
import { Activity } from '../../types/compendium';
import { AbilityKey, ActiveBuffState, RollMode, SkillKey } from '../../types/core';
import { isPactMagicPoolId, resolveResourcePoolForCost, SKILL_ABILITY_MAP } from '../../engine/rules-math';
import { doubleDiceForCrit, evaluateDiceExpression, scaleDiceForUpcast } from '../../engine/dice';
import { dropConcentrationForCombatant, sortInitiativeOrder, spawnLinkedSummon } from '../../engine/combat-machine';
import type { ActiveEffect } from '../../types/combat';
import { mergeAttackDamage, rollCardFromResult, type RollCard, type RollCardDamage } from '../../engine/game-log';
import type { StoreCore } from './core';
import type { useCombatActions } from './combat';

export interface RollCheckInput {
  label: string;
  modifier: number;
  kind: 'skill' | 'ability' | 'save';
  ability?: AbilityKey;
  skill?: SkillKey;
}

export type ActivitiesDeps = Pick<
  ReturnType<typeof useCombatActions>,
  'targetAttackCombatants' | 'targetSaveCombatants'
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
    liveSessionRef,
    encounter,
    setActiveBuffs,
    rollVisibility,
  } = core;

  const rollCharacterInitiative = useCallback(() => {
    const initMod = resolvedSheet.initiative.final;
    const sign = initMod >= 0 ? '+' : '';
    const roll = evaluateDiceExpression(`1d20${sign}${initMod}`, rollMode);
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
              turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
            },
          ];
      return { ...prev, combatants: sortInitiativeOrder(updated) };
    });
    appendLog(`${rawChar.name} rolled Initiative: ${roll.total} (${roll.mode}).`, 'roll', { card: rollCardFromResult(`${rawChar.name} Initiative`, roll) });
  }, [rawChar, resolvedSheet, rollMode, persistEncounter, appendLog]);

  const rollCheck = useCallback(
    (input: RollCheckInput) => {
      const abilityKey = input.ability ?? (input.skill ? SKILL_ABILITY_MAP[input.skill] : undefined);
      const condRoll = resolveConditionRollMode(
        rawChar.conditions,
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
      const condReasons = [...condRoll.reasons];
      if (rawChar.exhaustion > 0) {
        condReasons.push(`Exhaustion ${rawChar.exhaustion}`);
      }
      const condTag = condReasons.length > 0 ? ` [${condReasons.join(', ')}]` : '';
      appendLog(
        `${input.label} (${res.mode}): ${res.total}${tag}${condTag} [${res.terms.map((t) => t.kept.join(',')).join('+')}]`,
        res.isCrit ? 'crit' : 'roll',
        { card: rollCardFromResult(input.label, res, condReasons) }
      );
    },
    [rawChar.conditions, rawChar.exhaustion, rollMode, appendLog]
  );

  const rollInlineExpression = useCallback(
    (label: string, expression: string) => {
      const res = evaluateDiceExpression(expression, rollMode);
      const tag = res.isCrit ? ' [CRIT!]' : res.isFumble ? ' [FUMBLE]' : '';
      appendLog(
        `${label} (${expression}, ${res.mode}): ${res.total}${tag} [${res.terms.map((t) => t.kept.join(',')).join('+')}]`,
        res.isCrit ? 'crit' : 'roll',
        { card: rollCardFromResult(label, res) }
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
            { rollModeOverride: condRoll.mode }
          );
          return;
        }
        if (act.type === 'save' || (act.saveDcFormula && act.saveAbility)) {
          deps.targetSaveCombatants(combatantName, targetIds, act);
          return;
        }
      }

      const vis = rollVisibility(node);
      let pendingAttack: { text: string; tone: 'roll' | 'crit'; card: RollCard } | null = null;
      let attackIsCrit = false;
      if (act.attackBonusFormula) {
        const sign = act.attackBonusFormula.startsWith('+') || act.attackBonusFormula.startsWith('-') ? '' : '+';
        const atk = evaluateDiceExpression(`1d20${sign}${act.attackBonusFormula}`, condRoll.mode);
        attackIsCrit = atk.isCrit;
        const tag = atk.isCrit ? ' [CRIT!]' : atk.isFumble ? ' [FUMBLE]' : '';
        const condTag = condRoll.reasons.length > 0 ? ` [${condRoll.reasons.join(', ')}]` : '';
        pendingAttack = {
          text: `${combatantName} — ${act.name} Attack (${atk.mode}): ${atk.total}${tag}${condTag}`,
          tone: atk.isCrit ? 'crit' : 'roll',
          card: rollCardFromResult(`${combatantName} — ${act.name}`, atk, condRoll.reasons),
        };
      }
      if (act.damageFormula) {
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
      if (!act.attackBonusFormula && act.saveDcFormula && act.saveAbility) {
        appendLog(
          `${combatantName} — ${act.name}: Targets make DC ${act.saveDcFormula} ${act.saveAbility.toUpperCase()} saving throw${act.damageFormula ? ` (${act.damageFormula} ${act.damageType ?? ''})` : ''}.`,
          'info'
        );
        return;
      }
      if (!act.attackBonusFormula && !act.damageFormula) {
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
    (activity: ResolvedActivity, slotLevelOverride?: number, asRitual = false, targetIds: string[] = []) => {
      let spentNote = '';
      const baseSlotMatch = activity.resourceCost?.poolId.match(/^spell_slot_(\d+)$/);
      const parsedPoolLevel = baseSlotMatch?.[1] ? Number.parseInt(baseSlotMatch[1], 10) : 0;
      const baseSpellLevel = activity.spellLevel ?? parsedPoolLevel;
      let effectiveSlotLevel = baseSpellLevel > 0 ? baseSpellLevel : activity.resourceCost?.amount ?? 4;

      if (asRitual && activity.ritual) {
        spentNote = ' (Ritual — 10 min, no slot spent)';
      } else if (activity.resourceCost) {
        const requestedPoolId =
          baseSpellLevel > 0 && slotLevelOverride && slotLevelOverride > baseSpellLevel
            ? `spell_slot_${slotLevelOverride}`
            : activity.resourceCost.poolId;

        const resolution = resolveResourcePoolForCost(
          rawChar.resources,
          rawChar.classes,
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
          const pactLevel = rawChar.classes
            .filter((c) => c.casterProgression === 'pact')
            .reduce((sum, c) => sum + c.level, 0);
          effectiveSlotLevel = Math.min(5, Math.ceil(pactLevel / 2));
        }

        const hasPool = rawChar.resources.some((r) => r.id === resolution.poolId);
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

      const extraLevels = baseSpellLevel > 0 ? Math.max(0, effectiveSlotLevel - baseSpellLevel) : 0;
      const rawBaseDamage = activity.computedDamage ?? activity.damageFormula;
      let targetAttackDamageFormula = rawBaseDamage
        ? scaleDiceForUpcast(rawBaseDamage, activity.upcastDicePerLevel, extraLevels)
        : undefined;
      const rogueLevel =
        rawChar.classes.find((c) => c.className.toLowerCase() === 'rogue')?.level ?? 0;
      const barbLevel =
        rawChar.classes.find((c) => c.className.toLowerCase() === 'barbarian')?.level ?? 0;
      const rageBonus = barbLevel >= 16 ? 4 : barbLevel >= 9 ? 3 : 2;
      const isMeleeWeaponAttack =
        activity.type === 'attack' &&
        !activity.spellMeta &&
        !/\b(longbow|shortbow|crossbow|sling|dart|blowgun)\b/i.test(activity.name);
      const sneakDice = Math.max(
        1,
        Math.ceil((rogueLevel > 0 ? rogueLevel : resolvedSheet.totalLevel) / 2)
      );

      if (targetIds.length > 0 && activity.computedAttackBonus !== null && activity.type === 'attack' && targetAttackDamageFormula) {
        if (activeBuffs.rage && isMeleeWeaponAttack) {
          targetAttackDamageFormula = `${targetAttackDamageFormula} + ${rageBonus}`;
        }
        if (activeBuffs.sneakAttack) {
          targetAttackDamageFormula = `${targetAttackDamageFormula} + ${sneakDice}d6`;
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
        damageFormula: targetAttackDamageFormula,
      };
      const hasTargets = targetIds.length > 0;
      const handledTargetAttack = hasTargets && activity.computedAttackBonus !== null;
      const handledTargetSave =
        hasTargets && activity.computedSaveDc !== null && Boolean(activity.saveAbility);

      if (handledTargetAttack && activity.computedAttackBonus !== null) {
        const abilityMod = activity.attackAbility
          ? resolvedSheet.abilities[activity.attackAbility].modifier
          : Math.max(0, activity.computedAttackBonus - resolvedSheet.proficiencyBonus.final);
        const condRoll = resolveConditionRollMode(rawChar.conditions, 'attack', undefined, rollMode);
        const flankAdv = activeBuffs.flanking && houseRules.flankingRule === 'advantage';
        const flankBonus = activeBuffs.flanking && houseRules.flankingRule === 'plus2' ? '+2' : '';
        const effectiveAtkMode: RollMode =
          flankAdv && condRoll.mode === 'disadvantage'
            ? 'normal'
            : flankAdv
              ? 'advantage'
              : condRoll.mode;
        const blessTerm = activeBuffs.bless ? '+1d4' : '';
        deps.targetAttackCombatants(
          rawChar.name,
          targetIds,
          resolvedActivityForTarget,
          activity.computedAttackBonus,
          activity.weaponMastery,
          abilityMod,
          {
            rollModeOverride: effectiveAtkMode,
            extraAttackBonusExpr: `${blessTerm}${flankBonus}`,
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
      let attackIsCrit = false;
      if (!handledTargetAttack && activity.computedAttackBonus !== null) {
        const condRoll = resolveConditionRollMode(rawChar.conditions, 'attack', undefined, rollMode);
        const flankAdv = activeBuffs.flanking && houseRules.flankingRule === 'advantage';
        const flankBonus = activeBuffs.flanking && houseRules.flankingRule === 'plus2' ? '+2' : '';
        const effectiveAtkMode: RollMode =
          flankAdv && condRoll.mode === 'disadvantage'
            ? 'normal'
            : flankAdv
              ? 'advantage'
              : condRoll.mode;
        const sign = activity.computedAttackBonus >= 0 ? '+' : '';
        const blessTerm = activeBuffs.bless ? '+1d4' : '';
        const atk = evaluateDiceExpression(
          `1d20${sign}${activity.computedAttackBonus}${blessTerm}${flankBonus}`,
          effectiveAtkMode,
          resolvedSheet.critThreshold
        );
        attackIsCrit = atk.isCrit;
        const tag = atk.isCrit
          ? resolvedSheet.critThreshold < 20
            ? ` [CRIT ${resolvedSheet.critThreshold}-20!]`
            : ' [CRIT!]'
          : atk.isFumble
          ? ' [FUMBLE]'
          : '';
        const condTag = condRoll.reasons.length > 0 ? ` [${condRoll.reasons.join(', ')}]` : '';
        const flankTag =
          activeBuffs.flanking && houseRules.flankingRule !== 'off'
            ? houseRules.flankingRule === 'advantage'
              ? ' [Flanking ADV]'
              : ' [Flanking +2]'
            : '';
        const masteryTag = activity.weaponMastery ? ` [Mastery: ${activity.weaponMastery}]` : '';
        const blessTag = activeBuffs.bless ? ' [+Bless 1d4]' : '';
        pendingAttack = {
          text: `${activity.name}${spentNote} Attack (${atk.mode}): ${atk.total}${tag}${condTag}${flankTag}${blessTag}${masteryTag} [${atk.terms.map((t) => t.kept.join(',')).join('+')}]`,
          tone: atk.isCrit ? 'crit' : 'roll',
          card: rollCardFromResult(`${activity.name} Attack`, atk, [
            ...condRoll.reasons,
            ...(activeBuffs.bless ? ['Bless +1d4'] : []),
            ...(activeBuffs.flanking && houseRules.flankingRule !== 'off' ? [houseRules.flankingRule === 'advantage' ? 'Flanking (advantage)' : 'Flanking +2'] : []),
            ...(activity.weaponMastery ? [`Mastery: ${activity.weaponMastery}`] : []),
          ]),
        };
      }

      if (!handledTargetAttack && !handledTargetSave && activity.computedDamage) {
        const extraLevels = baseSpellLevel > 0 ? Math.max(0, effectiveSlotLevel - baseSpellLevel) : 0;
        let upcastFormula = scaleDiceForUpcast(
          activity.computedDamage,
          activity.upcastDicePerLevel,
          extraLevels
        );
        const buffNotes: string[] = [];
        if (activeBuffs.rage && isMeleeWeaponAttack) {
          upcastFormula = `${upcastFormula} + ${rageBonus}`;
          buffNotes.push(`Rage +${rageBonus}`);
        }
        if (activity.type === 'attack' && activeBuffs.sneakAttack) {
          upcastFormula = `${upcastFormula} + ${sneakDice}d6`;
          buffNotes.push(`Sneak +${sneakDice}d6`);
        }
        const dmgExpr = attackIsCrit
          ? doubleDiceForCrit(upcastFormula, houseRules.critRule)
          : upcastFormula;
        const dmg = evaluateDiceExpression(dmgExpr, 'normal');
        const critTag = attackIsCrit ? ' [CRIT DICE DOUBLED]' : '';
        const upcastTag = extraLevels > 0 && activity.upcastDicePerLevel ? ` [UPCAST +${extraLevels}]` : '';
        const buffTag = buffNotes.length > 0 ? ` [${buffNotes.join(', ')}]` : '';
        const kindLabel = activity.type === 'heal' ? 'Healing' : 'Damage';
        const dmgText = `${activity.name}${activity.computedAttackBonus === null ? spentNote : ''} ${kindLabel}: ${dmg.total} ${activity.damageType ?? ''} (${dmgExpr})${upcastTag}${buffTag}${critTag}`;
        const dmgPart: RollCardDamage = { formula: dmgExpr, total: dmg.total, ...(activity.damageType ? { type: activity.damageType } : {}), ...(attackIsCrit ? { crit: true } : {}) };
        if (pendingAttack) {
          const p: { text: string; tone: 'roll' | 'crit'; card: RollCard } = pendingAttack;
          pendingAttack = null;
          appendLog(`${p.text}\n${dmgText}`, attackIsCrit ? 'crit' : 'roll', { card: mergeAttackDamage(p.card, dmgPart) });
        } else {
          appendLog(dmgText, attackIsCrit ? 'crit' : 'roll', {
            card: { label: `${activity.name} ${kindLabel}`, mode: 'normal', total: dmg.total, expression: dmgExpr, damage: [dmgPart] },
          });
        }

        if (activity.type === 'heal' && dmg.total > 0) {
          const healAmount = dmg.total;
          if (targetIds.length > 0) {
            const healedNames = (core.encounterRef.current ?? encounter).combatants
              .filter((c) => targetIds.includes(c.id))
              .map((c) => c.name);
            persistEncounter((prev) => ({
              ...prev,
              combatants: prev.combatants.map((c) =>
                targetIds.includes(c.id)
                  ? { ...c, hp: { ...c.hp, current: Math.min(c.hp.max, c.hp.current + healAmount) } }
                  : c
              ),
            }));
            if (targetIds.includes(rawChar.id)) {
              persistCharacter((prev) => ({
                ...prev,
                hp: { ...prev.hp, current: Math.min(prev.hp.max, prev.hp.current + healAmount) },
              }));
            }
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
            persistCharacter((prev) => ({
              ...prev,
              hp: { ...prev.hp, current: Math.min(prev.hp.max, prev.hp.current + healAmount) },
            }));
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
        appendLog(p.text, p.tone, { card: p.card });
      }

      if (!handledTargetSave && activity.computedSaveDc !== null && activity.saveAbility) {
        appendLog(
          `${activity.name}${spentNote}: Target makes DC ${activity.computedSaveDc} ${activity.saveAbility.toUpperCase()} saving throw.`,
          'info'
        );
      }

      if (activity.concentration || activity.type === 'summon' || (activity.type === 'utility' && targetIds.length > 0)) {
        const concId = `eff-${Date.now()}`;
        const durLow = activity.spellMeta?.duration?.toLowerCase() ?? '';
        let durationRounds: number | undefined;
        if (durLow.includes('1 min')) durationRounds = 10;
        else if (durLow.includes('10 min')) durationRounds = 100;
        else if (durLow.includes('1 hr') || durLow.includes('1 hour')) durationRounds = 600;
        else if (durLow.includes('1 round')) durationRounds = 1;

        const effectTargets =
          targetIds.length > 0 && activity.type !== 'summon' ? targetIds : [rawChar.id];
        const targetNames = encounter.combatants
          .filter((c) => effectTargets.includes(c.id))
          .map((c) => c.name);

        persistEncounter((prev) => {
          let updated = activity.concentration
            ? dropConcentrationForCombatant(prev, rawChar.id, 'Cast new concentration spell')
            : prev;
          const newEffects = effectTargets.map((tid, idx) => ({
            id: `${concId}-${idx}`,
            name: activity.parentItemName || activity.name,
            sourceCombatantId: rawChar.id,
            targetCombatantId: tid,
            isConcentration: activity.concentration,
            expiration: (activity.concentration ? 'concentration' : durationRounds ? 'rounds_remaining' : 'indefinite') as ActiveEffect['expiration'],
            roundsRemaining: durationRounds,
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
        if (targetIds.length > 0 && activity.type !== 'summon' && targetNames.length > 0) {
          appendLog(`Applied ${activity.parentItemName || activity.name} to: ${targetNames.join(', ')}.`, 'info');
        }
        if (liveStatus.role === 'player' && targetIds.length > 0 && activity.type !== 'summon' && liveSessionRef.current) {
          liveSessionRef.current.broadcast({
            type: 'target_buff',
            senderId: liveSessionRef.current.senderId,
            senderName: rawChar.name,
            targetIds,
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
      resolvedSheet.spellcasting.attackBonus.final,
      resolvedSheet.critThreshold,
      resolvedSheet.totalLevel,
      resolvedSheet.abilities,
      resolvedSheet.proficiencyBonus.final,
      rollMode,
      activeBuffs,
      houseRules,
      persistCharacter,
      persistEncounter,
      appendLog,
      liveStatus.role,
      liveSessionRef,
      encounter.combatants,
      deps.targetAttackCombatants,
      deps.targetSaveCombatants,
    ]
  );

  const toggleBuff = useCallback((key: keyof ActiveBuffState) => {
    setActiveBuffs((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const dashCombatant = useCallback(
    (combatantId?: string) => {
      const targetId = combatantId ?? rawChar.id;
      const node = encounter.combatants.find((c) => c.id === targetId);
      const speed =
        targetId === rawChar.id
          ? resolvedSheet.speed.final
          : (node?.speedFeet ?? 30);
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
      appendLog(
        `${node?.name ?? rawChar.name} takes the Dash action (movement doubled to ${speed * 2} ft).`,
        'info'
      );
    },
    [rawChar.id, rawChar.name, resolvedSheet.speed.final, encounter.combatants, persistEncounter, appendLog]
  );

  const divineSmite = useCallback(
    (slotLevel: number) => {
      const res = resolveResourcePoolForCost(
        rawChar.resources,
        rawChar.classes,
        `spell_slot_${slotLevel}`,
        1
      );
      if ('error' in res) {
        appendLog(`${res.error} (Divine Smite)`, 'warn');
        return;
      }
      persistCharacter((prev) => ({
        ...prev,
        resources: prev.resources.map((r) =>
          r.id === res.poolId ? { ...r, current: Math.max(0, r.current - 1) } : r
        ),
      }));
      const diceCount = Math.min(5, 1 + slotLevel);
      const dmg = evaluateDiceExpression(`${diceCount}d8`, 'normal');
      appendLog(`Divine Smite (L${slotLevel} slot): ${dmg.total} radiant damage (${diceCount}d8)!`, 'crit');
    },
    [rawChar.resources, rawChar.classes, persistCharacter, appendLog]
  );

  return {
    rollCharacterInitiative,
    rollCheck,
    rollInlineExpression,
    triggerCombatantActivity,
    triggerActivity,
    toggleBuff,
    dashCombatant,
    divineSmite,
  };
}
