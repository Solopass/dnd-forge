import { useCallback } from 'react';
import { ClassLevel, RawCharacterState } from '../../types/character';
import { CompendiumEntity } from '../../types/compendium';
import { AbilityKey, SkillKey } from '../../types/core';
import { BUILTIN_CONTENT_PACKS } from '../../engine/srd-packs';
import {
  buildClassIndex,
  buildSubclassGrantEntities,
  classGrantIds,
  getClassDefinition,
  planSrdClassFeatures,
  withSyncedPools,
} from '../../engine/classes';
import { summarizeLevelUp } from '../../engine/change-summary';
import { ledgerEntries, withLedger } from '../../engine/ability-ledger';
import { proficiencyEntries, withProficiencyLedger } from '../../engine/proficiency-ledger';
import { itemSourcesPatch, type ItemSource } from '../../engine/item-sources';
import { applyFeat } from '../../engine/feat-choices';
import { uniqueFeatSheetId } from '../../engine/feats';
import type { LevelUpPlanInput } from './types';
import type { StoreCore } from './core';
import { featSpellContext } from './character-items';

/** Level-up plan application and subclass grant actions. */
export function useCharacterLevelUp(core: StoreCore) {
  const {
    appendLog,
    effectiveCompendium,
    rawChar,
    rawCharRef,
    persistCharacter,
    pushUndoToast,
    persistEncounter,
  } = core;

  const applySubclassGrants = useCallback(
    (className: string, subclassName: string) => {
      const curChar = rawCharRef.current ?? rawChar;
      const clsLevel =
        curChar.classes.find((c) => c.className.toLowerCase() === className.toLowerCase())?.level ?? 20;
      const grants = buildSubclassGrantEntities(
        className,
        subclassName,
        curChar.ruleset,
        core.packs,
        effectiveCompendium,
        clsLevel
      );
      if (grants.length === 0) {
        appendLog(`No automatic SRD grants matched "${subclassName}" for ${className}.`, 'info');
        return 0;
      }
      persistCharacter((prev) => {
        const existingIds = new Set(prev.items.map((i) => i.id));
        const existingNames = new Set(prev.items.map((i) => i.name.toLowerCase()));
        const toAdd = grants.filter(
          (g) => !existingIds.has(g.id) && !existingNames.has(g.name.toLowerCase())
        );
        if (toAdd.length === 0) return prev;
        return { ...prev, items: [...prev.items, ...toAdd] };
      });
      appendLog(`Applied ${grants.length} ${subclassName} feature/spell grant(s).`, 'info');
      return grants.length;
    },
    [rawChar, rawCharRef, core.packs, effectiveCompendium, persistCharacter, appendLog]
  );

  const applyLevelUpPlan = useCallback(
    (input: LevelUpPlanInput) => {
      const startChar = rawCharRef.current ?? rawChar;
      const classNow = startChar.classes.find((c) => c.className.toLowerCase() === input.className.toLowerCase());
      if ((classNow && classNow.level >= 20) || startChar.classes.reduce((n, c) => n + c.level, 0) >= 20) {
        appendLog('Level 20 is the highest level: nothing changed.', 'info');
        return;
      }
      const allPackEntities = new Map<string, CompendiumEntity>(
        [...BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities), ...effectiveCompendium].map((e) => [e.id, e])
      );

      const buildNext = (prev: RawCharacterState): RawCharacterState => {
        const existingClass = prev.classes.find(
          (c) => c.className.toLowerCase() === input.className.toLowerCase()
        );
        if (
          (existingClass && existingClass.level >= 20) ||
          prev.classes.reduce((n, c) => n + c.level, 0) >= 20
        ) {
          return prev;
        }
        const exists = Boolean(existingClass);
        const nextClasses: ClassLevel[] = exists
          ? prev.classes.map((c) =>
              c.className.toLowerCase() === input.className.toLowerCase()
                ? {
                    ...c,
                    level: Math.min(20, c.level + 1),
                    subclassName: input.subclassName?.trim() || c.subclassName,
                    ...(!c.spellcastingAbility && input.spellcastingAbility
                      ? { spellcastingAbility: input.spellcastingAbility }
                      : {}),
                  }
                : c
            )
          : [
              ...prev.classes,
              {
                className: input.className,
                subclassName: input.subclassName?.trim() || undefined,
                level: 1,
                hitDie: input.hitDie,
                casterProgression: input.casterProgression,
                ...(input.spellcastingAbility ? { spellcastingAbility: input.spellcastingAbility } : {}),
              },
            ];

        const nextBonusAbilities = { ...prev.bonusAbilities };
        const asiGains: Partial<Record<AbilityKey, number>> = {};
        if (input.abilityIncreases) {
          (Object.entries(input.abilityIncreases) as Array<[AbilityKey, number | undefined]>).forEach(
            ([key, delta]) => {
              if (delta && delta !== 0) {
                nextBonusAbilities[key] = (nextBonusAbilities[key] ?? 0) + delta;
                asiGains[key] = delta;
              }
            }
          );
        }

        const existingIds = new Set(prev.items.map((i) => i.id));
        const existingNames = new Set(prev.items.map((i) => i.name.toLowerCase()));
        const additions: CompendiumEntity[] = [];
        const removedFeatureIds = new Set<string>();
        // where the new items came from (explains only): this class at the level just reached, or the subclass
        const newSources: ItemSource[] = [];
        const levelNow = nextClasses.find((c) => c.className.toLowerCase() === input.className.toLowerCase())?.level;
        let featSheetId: string | undefined;

        for (const eid of [...(input.bonusEntityIds ?? []), ...(input.choiceEntityIds ?? [])]) {
          const found = allPackEntities.get(eid);
          // a repeatable feat may be taken again: its copy gets its own sheet id and skips the duplicate check
          const repeatable = found?.category === 'feat' && found.feat?.repeatable === true;
          if (!found || (!repeatable && (existingIds.has(found.id) || existingNames.has(found.name.toLowerCase())))) continue;
          const clone = structuredClone(found);
          if (repeatable) clone.id = uniqueFeatSheetId(found.id, existingIds);
          clone.ruleset = prev.ruleset;
          clone.prepared = true;
          clone.equipped = true;
          additions.push(clone);
          existingIds.add(clone.id);
          existingNames.add(clone.name.toLowerCase());
          if (input.featPick && eid === input.featPick.entityId) featSheetId = clone.id;
          else if (clone.category !== 'feat') newSources.push({ itemId: clone.id, kind: 'class', label: input.className, ...(levelNow ? { level: levelNow } : {}) });
        }

        // features a pack class grants at the level just reached
        const reachedLevel = nextClasses.find((c) => c.className.toLowerCase() === input.className.toLowerCase())?.level ?? 1;
        const classGrants = classGrantIds(getClassDefinition(input.className, buildClassIndex(core.packs)), reachedLevel, reachedLevel);
        for (const gid of classGrants) {
          const found = allPackEntities.get(gid);
          if (!found || existingIds.has(found.id) || existingNames.has(found.name.toLowerCase())) continue;
          const clone = structuredClone(found);
          clone.ruleset = prev.ruleset;
          if (clone.category === 'spell') clone.prepared = true;
          else clone.equipped = true;
          newSources.push({ itemId: clone.id, kind: 'class', label: input.className, level: reachedLevel });
          additions.push(clone);
          existingIds.add(clone.id);
          existingNames.add(clone.name.toLowerCase());
        }

        // SRD base class features of the level just reached (a growing feature replaces its earlier row)
        const srdPlan = planSrdClassFeatures(
          input.className,
          prev.ruleset,
          reachedLevel,
          reachedLevel,
          [...prev.items.filter((i) => !removedFeatureIds.has(i.id)), ...additions],
          allPackEntities
        );
        for (const rid of srdPlan.removeIds) removedFeatureIds.add(rid);
        for (const f of srdPlan.add) {
          const clone = { ...f, ruleset: prev.ruleset, equipped: true };
          newSources.push({ itemId: clone.id, kind: 'class', label: input.className, level: reachedLevel });
          additions.push(clone);
          existingIds.add(clone.id);
          existingNames.add(clone.name.toLowerCase());
        }

        if (input.applySubclassGrants && input.subclassName) {
          const targetClassLevel = nextClasses.find(
            (c) => c.className.toLowerCase() === input.className.toLowerCase()
          )?.level ?? 20;
          const grants = buildSubclassGrantEntities(
            input.className,
            input.subclassName,
            prev.ruleset,
            core.packs,
            effectiveCompendium,
            targetClassLevel
          );
          for (const g of grants) {
            if (existingIds.has(g.id) || existingNames.has(g.name.toLowerCase())) continue;
            newSources.push({ itemId: g.id, kind: 'subclass', label: input.subclassName });
            additions.push(g);
            existingIds.add(g.id);
            existingNames.add(g.name.toLowerCase());
          }
        }

        const nextSkills = { ...prev.skillProficiencies };
        const expertiseGiven: SkillKey[] = [];
        for (const sk of input.expertiseSkills ?? []) {
          if (nextSkills[sk] === 1) {
            nextSkills[sk] = 2;
            expertiseGiven.push(sk);
          }
        }

        const hpDelta = Math.max(1, Math.round(input.hpGain));
        const nextHp = {
          ...prev.hp,
          max: prev.hp.max + hpDelta,
          current: Math.min(prev.hp.max + hpDelta, prev.hp.current + hpDelta),
        };
        const finalItems = [...prev.items.filter((i) => !removedFeatureIds.has(i.id)), ...additions];
        // the feat's own choices (ability points, skills, ...), worked out on the sheet as it was before the new level
        const pickedFeat = input.featPick && featSheetId ? allPackEntities.get(input.featPick.entityId) : undefined;
        const fed =
          input.featPick && featSheetId && pickedFeat?.feat
            ? applyFeat({ ...prev, bonusAbilities: nextBonusAbilities, skillProficiencies: nextSkills, hp: nextHp, items: finalItems }, pickedFeat.feat, featSheetId, input.featPick.choices, featSpellContext(allPackEntities, core.packs)).char
            : undefined;
        return {
          ...prev,
          ...(expertiseGiven.length > 0 || fed?.proficiencySources
            ? {
                proficiencySources: withProficiencyLedger(
                  fed?.proficiencySources ?? prev.proficiencySources,
                  proficiencyEntries('class', input.className, expertiseGiven.map((sk) => ({ type: 'skill' as const, target: sk, grants: 'expertise' as const })), {
                    level: nextClasses.reduce((n, c) => n + c.level, 0),
                    idPrefix: `class:${input.className}:L${nextClasses.reduce((n, c) => n + c.level, 0)}`,
                  })
                ),
              }
            : {}),
          abilityBonusSources: withLedger(fed?.abilityBonusSources ?? prev.abilityBonusSources, ledgerEntries('asi', 'Ability Score Improvement', asiGains, { level: nextClasses.reduce((n, c) => n + c.level, 0), idPrefix: `asi-L${nextClasses.reduce((n, c) => n + c.level, 0)}` })),
          ...(fed ? { saveProficiencies: fed.saveProficiencies, structuredProficiencies: fed.structuredProficiencies, featChoices: fed.featChoices, resources: fed.resources } : {}),
          classes: nextClasses,
          bonusAbilities: fed?.bonusAbilities ?? nextBonusAbilities,
          skillProficiencies: fed?.skillProficiencies ?? nextSkills,
          hp: fed?.hp ?? nextHp,
          items: fed?.items ?? finalItems,
          ...itemSourcesPatch(prev.itemSources, newSources, removedFeatureIds),
        };
      };

      const curChar = rawCharRef.current ?? rawChar;
      const built = buildNext(curChar);
      // worked out on the sheet as it is now, with the automatic pools in line, so new slots and class resources show
      const summary = summarizeLevelUp(withSyncedPools(curChar, core.packs), withSyncedPools(built, core.packs));
      persistCharacter(buildNext);

      const nextMax = built.hp.max;
      const nextCurrent = built.hp.current;
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === curChar.id ? { ...c, hp: { ...c.hp, max: nextMax, current: nextCurrent } } : c
        ),
      }));

      appendLog(`Leveled up ${input.className}: ${summary.lines.join(' · ')}.`, 'info');
      pushUndoToast(summary.headline);
    },
    [rawChar, rawCharRef, persistCharacter, persistEncounter, appendLog, pushUndoToast, effectiveCompendium, core.packs]
  );

  return { applySubclassGrants, applyLevelUpPlan };
}
