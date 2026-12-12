import { useCallback, useRef } from 'react';
import { ClassLevel, FeatChoices, RawCharacterState, WildShapeForm } from '../../types/character';
import { CombatEncounterState } from '../../types/combat';
import { CompendiumEntity } from '../../types/compendium';
import { AbilityKey, RecoveryTrigger, SkillKey } from '../../types/core';
import { applyRestRecovery, createBlankCharacter } from '../../engine/rules-math';
import { evaluateDiceExpression } from '../../engine/dice';
import { describeSpellEffect, spellEffectOf } from '../../engine/spell-effects';
import { rollCardFromResult } from '../../engine/game-log';
import { dropConcentrationForCombatant } from '../../engine/combat-machine';
import { BUILTIN_CONTENT_PACKS } from '../../engine/srd-packs';
import {
  buildCharacterFromPreset,
  buildClassIndex,
  buildSubclassGrantEntities,
  classGrantIds,
  getClassDefinition,
  NewCharacterPresetInput,
  planSrdClassFeatures,
  withSyncedPools,
  buildPackSpellListIndex,
  spellOnClassList,
} from '../../engine/classes';
import { summarizeLevelUp, summarizeRest } from '../../engine/change-summary';
import { canHaveMagicBonus, clampMagicBonus, type MagicBonus } from '../../engine/magic-variants';
import { withPerLevelHpChange } from '../../engine/hp-bonus';
import { entityIdForSheetItem } from '../../engine/content-fixes';
import { ledgerEntries, withLedger } from '../../engine/ability-ledger';
import { proficiencyEntries, withProficiencyLedger } from '../../engine/proficiency-ledger';
import { itemSourcesPatch, withoutItemSources, type ItemSource } from '../../engine/item-sources';
import { applyFeat, removeFeatChoices, type FeatSpellContext } from '../../engine/feat-choices';
import { uniqueFeatSheetId } from '../../engine/feats';
import { playTableSound } from '../../engine/sound';
import { db, saveCharacter } from '../../storage/db';
import { noteDataChanged } from '../../storage/change-tracker';
import type { LevelUpPlanInput } from './types';
import type { StoreCore } from './core';

/** How a granted spell is found and checked against a class list (pack `spellLists` included). */
function featSpellContext(entities: ReadonlyMap<string, CompendiumEntity>, packs: Parameters<typeof buildPackSpellListIndex>[0]): FeatSpellContext {
  const index = buildPackSpellListIndex(packs);
  return { spellById: (id) => entities.get(id), onList: (spell, list) => spellOnClassList(spell, new Set([list]), index) };
}

export function useCharacterActions(core: StoreCore) {
  // when the Short Rest dialog last spent hit dice: its own healing toast already said what the rest gave
  const hitDiceSpentAtRef = useRef(0);
  const {
    characterList,
    setRawChar,
    setPendingConcDc,
    appendLog,
    setCharacterList,
    effectiveCompendium,
    rawChar,
    rawCharRef,
    persistCharacter,
    encounter,
    encounterRef,
    pushToast,
    pushUndoToast,
    persistEncounter,
    resolvedSheet,
  } = core;

  const switchCharacter = useCallback(
    async (characterId: string) => {
      const found = characterList.find((c) => c.id === characterId) ?? (await db.characters.get(characterId));
      if (found) {
        setRawChar(found);
        setPendingConcDc(null);
        appendLog(`Switched active sheet to ${found.name}.`, 'info');
      }
    },
    [characterList, appendLog]
  );

  const createNewCharacter = useCallback(
    async (name: string) => {
      const id = `char-${Date.now().toString(36)}`;
      const fresh = createBlankCharacter(id, name.trim() || 'New Hero');
      await saveCharacter(fresh);
      setCharacterList((prev) => [...prev, fresh]);
      setRawChar(fresh);
      setPendingConcDc(null);
      appendLog(`Created new character "${fresh.name}".`, 'info');
    },
    [appendLog]
  );

  const createCharacterFromPreset = useCallback(
    async (input: Omit<NewCharacterPresetInput, 'id'>) => {
      const id = `char-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const fresh = buildCharacterFromPreset({ ...input, id }, effectiveCompendium, core.packs);
      await saveCharacter(fresh);
      setCharacterList((prev) => [...prev, fresh]);
      setRawChar(fresh);
      setPendingConcDc(null);
      appendLog(
        `Created Lvl ${input.level} ${input.speciesName} ${input.className} "${fresh.name}".`,
        'info'
      );
      if (input.name === `${input.speciesName} ${input.className}`) {
        appendLog(`No name was typed, so the character was named "${fresh.name}". Rename it in Build / Stats.`, 'info');
      }
    },
    [appendLog, effectiveCompendium, core.packs]
  );

  const duplicateCharacter = useCallback(async (targetId?: string) => {
    const sourceChar = (targetId ? characterList.find((c) => c.id === targetId) : null) ?? rawChar;
    const id = `char-${Date.now().toString(36)}`;
    const copy: RawCharacterState = {
      ...structuredClone(sourceChar),
      id,
      name: `${sourceChar.name} (Copy)`,
    };
    await saveCharacter(copy);
    setCharacterList((prev) => [...prev, copy]);
    setRawChar(copy);
    setPendingConcDc(null);
    appendLog(`Duplicated character as "${copy.name}".`, 'info');
  }, [characterList, rawChar, appendLog]);

  const deleteCharacter = useCallback(
    async (characterId: string) => {
      if (characterList.length <= 1) {
        appendLog('Cannot delete the only remaining character.', 'warn');
        return;
      }
      await db.characters.delete(characterId);
      noteDataChanged();
      const remaining = characterList.filter((c) => c.id !== characterId);
      setCharacterList(remaining);
      if (rawChar.id === characterId && remaining[0]) {
        setRawChar(remaining[0]);
        setPendingConcDc(null);
      }
      appendLog('Deleted character from local storage.', 'warn');
    },
    [characterList, rawChar.id, appendLog]
  );

  const setStatOverride = useCallback(
    (field: 'ac' | 'initiative' | 'speed', value: number | null) => {
      persistCharacter((prev) => ({
        ...prev,
        overrides: { ...prev.overrides, [field]: value },
      }));
      appendLog(
        value === null
          ? `Cleared manual override on ${field.toUpperCase()}.`
          : `Set manual override ${field.toUpperCase()} = ${value}.`,
        'info'
      );
    },
    [persistCharacter, appendLog]
  );

  const adjustHp = useCallback(
    (delta: number) => {
      const prevChar = rawCharRef.current ?? rawChar;
      const curEnc = encounterRef.current ?? encounter;
      let resolvedNextHp: RawCharacterState['hp'] = prevChar.hp;
      let wildShapeOutcome: {
        kind: 'damage' | 'heal';
        beastName: string;
        dmgOrHeal: number;
        nextBeastHp: number;
        beastMaxHp: number;
        reverted: boolean;
        leftover: number;
      } | null = null;
      let nextChar: RawCharacterState;

      if (prevChar.wildShapeForm) {
        const beast = prevChar.wildShapeForm;
        if (delta < 0) {
          const dmg = Math.abs(delta);
          const beastAbsorb = Math.min(beast.hp.current, dmg);
          const leftover = dmg - beastAbsorb;
          const nextBeastHp = beast.hp.current - beastAbsorb;
          const reverted = nextBeastHp <= 0;

          let nextHumanHp = prevChar.hp;
          if (reverted && leftover > 0) {
            const absorbedTemp = Math.min(prevChar.hp.temp, leftover);
            nextHumanHp = {
              ...prevChar.hp,
              temp: prevChar.hp.temp - absorbedTemp,
              current: Math.max(0, prevChar.hp.current - (leftover - absorbedTemp)),
            };
          }
          resolvedNextHp = reverted ? nextHumanHp : prevChar.hp;
          wildShapeOutcome = {
            kind: 'damage',
            beastName: beast.name,
            dmgOrHeal: dmg,
            nextBeastHp,
            beastMaxHp: beast.hp.max,
            reverted,
            leftover,
          };
          nextChar = {
            ...prevChar,
            wildShapeForm: reverted ? null : { ...beast, hp: { ...beast.hp, current: nextBeastHp } },
            hp: resolvedNextHp,
            deathSaves: reverted && nextHumanHp.current > 0 ? { successes: 0, failures: 0 } : prevChar.deathSaves,
          };
        } else {
          const healedBeastHp = Math.min(beast.hp.max, beast.hp.current + delta);
          resolvedNextHp = prevChar.hp;
          wildShapeOutcome = {
            kind: 'heal',
            beastName: beast.name,
            dmgOrHeal: delta,
            nextBeastHp: healedBeastHp,
            beastMaxHp: beast.hp.max,
            reverted: false,
            leftover: 0,
          };
          nextChar = {
            ...prevChar,
            wildShapeForm: { ...beast, hp: { ...beast.hp, current: healedBeastHp } },
          };
        }
      } else {
        let nextTemp = prevChar.hp.temp;
        let nextCurrent = prevChar.hp.current;
        if (delta < 0) {
          const dmg = Math.abs(delta);
          const absorbed = Math.min(nextTemp, dmg);
          nextTemp -= absorbed;
          nextCurrent = Math.max(0, nextCurrent - (dmg - absorbed));
        } else {
          nextCurrent = Math.min(prevChar.hp.max, nextCurrent + delta);
        }
        const updated = { ...prevChar.hp, current: nextCurrent, temp: nextTemp };
        resolvedNextHp = updated;
        nextChar = {
          ...prevChar,
          hp: updated,
          deathSaves: updated.current > 0 ? { successes: 0, failures: 0 } : prevChar.deathSaves,
        };
      }

      // at 0 HP concentration simply ends (no save), also for a sheet that has no token
      const fell = prevChar.hp.current > 0 && resolvedNextHp.current <= 0;
      if (fell) nextChar = { ...nextChar, conditions: nextChar.conditions.filter((x) => x.toLowerCase() !== 'concentrating') };
      const fallenSheets = fell ? [{ id: prevChar.id, name: prevChar.name }] : undefined;

      persistCharacter(() => nextChar);

      if (wildShapeOutcome) {
        if (wildShapeOutcome.kind === 'heal') {
          playTableSound('heal');
          appendLog(
            `Wild Shape (${wildShapeOutcome.beastName}) healed +${wildShapeOutcome.dmgOrHeal} (${wildShapeOutcome.nextBeastHp}/${wildShapeOutcome.beastMaxHp} HP).`,
            'info'
          );
          return;
        }
        const dc = Math.max(10, Math.floor(wildShapeOutcome.dmgOrHeal / 2));
        const hasActiveConc =
          curEnc.activeEffects.some(
            (e) => e.sourceCombatantId === prevChar.id && e.isConcentration
          ) || prevChar.conditions.some((c) => c.toLowerCase() === 'concentrating');
        if (hasActiveConc && resolvedNextHp.current > 0) {
          setPendingConcDc(dc);
          appendLog(
            `Concentration Check required: DC ${dc} CON save! (took ${wildShapeOutcome.dmgOrHeal} damage)`,
            'warn'
          );
        }
        if (wildShapeOutcome.reverted) {
          appendLog(
            `${wildShapeOutcome.beastName} dropped to 0 HP — reverted!${wildShapeOutcome.leftover > 0 ? ` Carry-over damage: ${wildShapeOutcome.leftover}.` : ''}`,
            'warn'
          );
          pushToast(`Wild Shape (${wildShapeOutcome.beastName}) ended!`, 'warn');
        } else {
          appendLog(
            `Wild Shape (${wildShapeOutcome.beastName}) took ${wildShapeOutcome.dmgOrHeal} damage (${wildShapeOutcome.nextBeastHp}/${wildShapeOutcome.beastMaxHp} HP).`,
            'info'
          );
          return;
        }
      }

      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === prevChar.id
            ? { ...c, hp: { ...c.hp, current: resolvedNextHp.current, temp: resolvedNextHp.temp } }
            : c
        ),
      }), fallenSheets);

      if (delta < 0) {
        const dc = Math.max(10, Math.floor(Math.abs(delta) / 2));
        const hasActiveConc =
          curEnc.activeEffects.some(
            (e) => e.sourceCombatantId === prevChar.id && e.isConcentration
          ) || prevChar.conditions.some((c) => c.toLowerCase() === 'concentrating');
        if (hasActiveConc && resolvedNextHp.current > 0) {
          setPendingConcDc(dc);
          appendLog(
            `Concentration Check required: DC ${dc} CON save! (took ${Math.abs(delta)} damage)`,
            'warn'
          );
        }
      } else if (delta > 0) {
        playTableSound('heal');
      }
      appendLog(`HP adjusted by ${delta >= 0 ? `+${delta}` : delta}.`, 'info');
    },
    [rawChar, rawCharRef, encounter, encounterRef, persistCharacter, persistEncounter, appendLog, pushToast]
  );

  const enterWildShape = useCallback(
    (form: WildShapeForm) => {
      const cloned: WildShapeForm = structuredClone(form);
      persistCharacter((prev) => {
        const wsPool = prev.resources.find((r) => r.id === 'auto_class_wild_shape');
        const nextResources =
          wsPool && wsPool.current > 0
            ? prev.resources.map((r) =>
                r.id === 'auto_class_wild_shape' ? { ...r, current: r.current - 1 } : r
              )
            : prev.resources;
        return {
          ...prev,
          wildShapeForm: cloned,
          resources: nextResources,
        };
      });
      appendLog(`Shifted into Wild Shape: ${form.name} (AC ${form.ac}, ${form.hp.max} HP, ${form.speed} ft).`, 'info');
      pushToast(`Wild Shape: ${form.name} (${form.hp.max} HP)`, 'info');
    },
    [persistCharacter, appendLog, pushToast]
  );

  const revertWildShape = useCallback(() => {
    persistCharacter((prev) => ({ ...prev, wildShapeForm: null }));
    appendLog(`${rawChar.name} reverted from Wild Shape.`, 'info');
  }, [rawChar.name, persistCharacter, appendLog]);

  const setTempHp = useCallback(
    (temp: number) => {
      const clamped = Math.max(0, temp);
      if (clamped > 0 && clamped < rawChar.hp.temp) {
        appendLog(`Temp HP stays at ${rawChar.hp.temp}: the new value (${clamped}) is lower. Set it to 0 first to clear it.`, 'info');
        return;
      }
      persistCharacter((prev) => ({
        ...prev,
        hp: { ...prev.hp, temp: clamped },
      }));
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === rawChar.id ? { ...c, hp: { ...c.hp, temp: clamped } } : c
        ),
      }));
      appendLog(`Set Temp HP to ${clamped}.`, 'info');
    },
    [rawChar.id, rawChar.hp.temp, persistCharacter, persistEncounter, appendLog]
  );

  const setExhaustion = useCallback(
    (level: number) => {
      const clamped = Math.max(0, Math.min(6, level));
      persistCharacter((prev) => ({ ...prev, exhaustion: clamped }));
      appendLog(`Set Exhaustion level to ${clamped}.`, clamped > 0 ? 'warn' : 'info');
    },
    [persistCharacter, appendLog]
  );

  const updateDeathSaves = useCallback(
    (kind: 'successes' | 'failures', count: number) => {
      const clamped = Math.max(0, Math.min(3, count));
      persistCharacter((prev) => ({
        ...prev,
        deathSaves: { ...prev.deathSaves, [kind]: clamped },
      }));
    },
    [persistCharacter]
  );

  const rollDeathSave = useCallback(() => {
    const roll = evaluateDiceExpression('1d20', 'normal');
    const d20 = roll.total;
    if (d20 === 20) {
      persistCharacter((prev) => ({
        ...prev,
        hp: { ...prev.hp, current: 1 },
        deathSaves: { successes: 0, failures: 0 },
      }));
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === rawChar.id ? { ...c, hp: { ...c.hp, current: 1 } } : c
        ),
      }));
      appendLog(`Death Save: Natural 20! ${rawChar.name} regains 1 HP and resets Death Saves.`, 'crit', {
        kind: 'roll',
        card: rollCardFromResult('Death Save', roll, ['Natural 20: regains 1 HP']),
      });
      return;
    }
    if (d20 === 1) {
      const nextFail = Math.min(3, rawChar.deathSaves.failures + 2);
      persistCharacter((prev) => ({
        ...prev,
        deathSaves: { ...prev.deathSaves, failures: Math.min(3, prev.deathSaves.failures + 2) },
      }));
      appendLog(`Death Save: Natural 1! +2 Failures (${nextFail}/3).`, 'warn', {
        kind: 'roll',
        card: rollCardFromResult('Death Save', roll, [`2 failures (${nextFail}/3)`]),
      });
      return;
    }
    if (d20 >= 10) {
      const nextSucc = Math.min(3, rawChar.deathSaves.successes + 1);
      persistCharacter((prev) => ({
        ...prev,
        deathSaves: { ...prev.deathSaves, successes: Math.min(3, prev.deathSaves.successes + 1) },
      }));
      appendLog(`Death Save: ${d20} — Success (${nextSucc}/3)${nextSucc >= 3 ? ' (Stabilized)' : '.'}`, 'info', {
        kind: 'roll',
        card: rollCardFromResult('Death Save', roll, [`Success ${nextSucc}/3`, ...(nextSucc >= 3 ? ['Stabilized'] : [])]),
      });
      return;
    }
    const nextFail = Math.min(3, rawChar.deathSaves.failures + 1);
    persistCharacter((prev) => ({
      ...prev,
      deathSaves: { ...prev.deathSaves, failures: Math.min(3, prev.deathSaves.failures + 1) },
    }));
    appendLog(`Death Save: ${d20} — Failure (${nextFail}/3).`, 'warn', {
      kind: 'roll',
      card: rollCardFromResult('Death Save', roll, [`Failure ${nextFail}/3`]),
    });
  }, [
    rawChar.id,
    rawChar.name,
    rawChar.deathSaves.successes,
    rawChar.deathSaves.failures,
    persistCharacter,
    persistEncounter,
    appendLog,
  ]);

  const toggleInspiration = useCallback(() => {
    persistCharacter((prev) => ({ ...prev, inspiration: !prev.inspiration }));
    appendLog(
      rawChar.inspiration
        ? `${rawChar.name} used Heroic Inspiration.`
        : `${rawChar.name} gained Heroic Inspiration!`,
      'info'
    );
  }, [rawChar.inspiration, rawChar.name, persistCharacter, appendLog]);

  const toggleDefense = useCallback(
    (kind: 'resistances' | 'immunities' | 'vulnerabilities', damageType: string) => {
      const clean = damageType.trim().toLowerCase();
      if (!clean) return;
      persistCharacter((prev) => {
        const current = prev.defenses ?? { resistances: [], immunities: [], vulnerabilities: [] };
        const list = current[kind];
        const exists = list.includes(clean);
        return {
          ...prev,
          defenses: {
            ...current,
            [kind]: exists ? list.filter((d) => d !== clean) : [...list, clean],
          },
        };
      });
      appendLog(`Toggled ${kind.slice(0, -1)}: ${clean}.`, 'info');
    },
    [persistCharacter, appendLog]
  );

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

  const adjustResourcePool = useCallback(
    (poolId: string, delta: number) => {
      persistCharacter((prev) => ({
        ...prev,
        resources: prev.resources.map((r) =>
          r.id === poolId
            ? { ...r, current: Math.max(0, Math.min(r.max, r.current + delta)) }
            : r
        ),
      }));
    },
    [persistCharacter]
  );

  const addCustomResourcePool = useCallback(
    (name: string, max: number, recovery: RecoveryTrigger) => {
      const cleanName = name.trim();
      if (!cleanName) return;
      const safeMax = Math.max(1, max);
      persistCharacter((prev) => ({
        ...prev,
        resources: [
          ...prev.resources,
          {
            id: `pool-${Date.now().toString(36)}`,
            name: cleanName,
            current: safeMax,
            max: safeMax,
            recovery,
          },
        ],
      }));
      appendLog(`Added resource pool "${cleanName}" (${safeMax}/${safeMax}).`, 'info');
    },
    [persistCharacter, appendLog]
  );

  const toggleCondition = useCallback(
    (condition: string) => {
      const prevChar = rawCharRef.current ?? rawChar;
      const curEnc = encounterRef.current ?? encounter;
      const adding = !prevChar.conditions.includes(condition);
      const resolvedConditions = adding
        ? [...prevChar.conditions, condition]
        : prevChar.conditions.filter((c) => c !== condition);

      persistCharacter((prev) => ({
        ...prev,
        conditions: resolvedConditions,
      }));

      const breaksConc =
        adding &&
        (condition === 'Incapacitated' ||
          condition === 'Paralyzed' ||
          condition === 'Stunned' ||
          condition === 'Unconscious');
      const hadConc = curEnc.activeEffects.some(
        (e) => e.sourceCombatantId === prevChar.id && e.isConcentration
      );

      persistEncounter((prev) => {
        const hasConc = prev.activeEffects.some(
          (e) => e.sourceCombatantId === prevChar.id && e.isConcentration
        );
        let updated: CombatEncounterState = {
          ...prev,
          combatants: prev.combatants.map((c) =>
            c.id === prevChar.id ? { ...c, conditions: resolvedConditions } : c
          ),
        };
        if (breaksConc && hasConc) {
          updated = dropConcentrationForCombatant(
            updated,
            prevChar.id,
            `${condition} broke Concentration`
          );
        }
        return updated;
      });
      if (breaksConc && hadConc) {
        setPendingConcDc(null);
        appendLog(`${condition} automatically ended ${prevChar.name}'s Concentration.`, 'warn');
      } else {
        appendLog(`Toggled condition: ${condition}.`, 'info');
      }
    },
    [rawChar, rawCharRef, encounter, encounterRef, persistCharacter, persistEncounter, appendLog]
  );

  const takeRest = useCallback(
    (restType: 'short_rest' | 'long_rest') => {
      const curChar = rawCharRef.current ?? rawChar;
      const nextChar = applyRestRecovery(curChar, restType);
      // Applied to the latest state, not `curChar`: the Short Rest dialog spends hit dice and finishes the rest in
      // the same click, and writing `nextChar` here would undo the healing and give the dice back.
      persistCharacter((prev) => applyRestRecovery(prev, restType));
      if (
        nextChar.hp.current !== curChar.hp.current ||
        nextChar.hp.temp !== curChar.hp.temp ||
        nextChar.hp.max !== curChar.hp.max
      ) {
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) =>
            c.id === curChar.id ? { ...c, hp: { ...nextChar.hp } } : c
          ),
        }));
      }
      // what the rest really gave back (hit dice spent in the Short Rest dialog have their own roll card)
      const summary = summarizeRest(curChar, nextChar, restType);
      const label = restType === 'long_rest' ? 'Completed Long Rest' : 'Completed Short Rest';
      appendLog(`${label}: ${summary.lines.length > 0 ? summary.lines.join(' · ') : 'nothing to regain'}.`, 'info');
      // hit dice spent a moment ago already toasted the healing: do not add "nothing to regain" on top of it
      const justHealed = restType === 'short_rest' && summary.lines.length === 0 && Date.now() - hitDiceSpentAtRef.current < 5000;
      if (!justHealed) pushUndoToast(summary.headline);
    },
    [rawChar, rawCharRef, persistCharacter, persistEncounter, appendLog, pushUndoToast]
  );

  const spendHitDie = useCallback(() => {
    const curChar = rawCharRef.current ?? rawChar;
    const hitDicePool = curChar.resources.find((r) => r.id === 'hit_dice');
    if (!hitDicePool || hitDicePool.current <= 0) {
      appendLog('No Hit Dice remaining.', 'warn');
      return;
    }
    const primaryDie = curChar.classes[0]?.hitDie ?? 8;
    const conMod = resolvedSheet.abilities.con.modifier;
    const sign = conMod >= 0 ? '+' : '';
    const roll = evaluateDiceExpression(`1d${primaryDie}${sign}${conMod}`, 'normal');
    const healed = Math.max(1, roll.total);
    const nextCurrent = Math.min(curChar.hp.max, curChar.hp.current + healed);
    persistCharacter((prev) => ({
      ...prev,
      hp: {
        ...prev.hp,
        current: Math.min(prev.hp.max, prev.hp.current + healed),
      },
      resources: prev.resources.map((r) =>
        r.id === 'hit_dice' ? { ...r, current: Math.max(0, r.current - 1) } : r
      ),
    }));
    persistEncounter((prev) => ({
      ...prev,
      combatants: prev.combatants.map((c) =>
        c.id === curChar.id ? { ...c, hp: { ...c.hp, current: nextCurrent } } : c
      ),
    }));
    appendLog(`Spent Hit Die (1d${primaryDie}${sign}${conMod}): healed ${healed} HP.`, 'roll', {
      kind: 'roll',
      card: rollCardFromResult('Hit Die', roll, [`healed ${healed} HP`]),
    });
  }, [rawChar, rawCharRef, resolvedSheet.abilities.con.modifier, persistCharacter, persistEncounter, appendLog]);

  const spendHitDiceBulk = useCallback(
    (count: number, dieSize?: 6 | 8 | 10 | 12) => {
      const curChar = rawCharRef.current ?? rawChar;
      const hitDicePool = curChar.resources.find((r) => r.id === 'hit_dice');
      const available = hitDicePool?.current ?? 0;
      const toSpend = Math.min(available, Math.max(0, Math.floor(count)));
      if (toSpend <= 0) return;
      const die = dieSize ?? curChar.classes[0]?.hitDie ?? 8;
      const conMod = resolvedSheet.abilities.con.modifier;
      const sign = conMod >= 0 ? '+' : '';
      let totalHealed = 0;
      const rolls: number[] = [];
      for (let i = 0; i < toSpend; i += 1) {
        const r = evaluateDiceExpression(`1d${die}${sign}${conMod}`, 'normal');
        const val = Math.max(1, r.total);
        rolls.push(val);
        totalHealed += val;
      }
      hitDiceSpentAtRef.current = Date.now();
      const nextCurrent = Math.min(curChar.hp.max, curChar.hp.current + totalHealed);
      persistCharacter((prev) => ({
        ...prev,
        hp: {
          ...prev.hp,
          current: Math.min(prev.hp.max, prev.hp.current + totalHealed),
        },
        resources: prev.resources.map((r) =>
          r.id === 'hit_dice' ? { ...r, current: Math.max(0, r.current - toSpend) } : r
        ),
      }));
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === curChar.id ? { ...c, hp: { ...c.hp, current: nextCurrent } } : c
        ),
      }));
      appendLog(`Short Rest Hit Dice (${toSpend}×d${die}${sign}${conMod} = [${rolls.join(', ')}]): healed ${totalHealed} HP.`, 'roll', {
        kind: 'roll',
        card: {
          label: 'Hit Dice',
          mode: 'normal',
          total: totalHealed,
          expression: `${toSpend}d${die}${sign}${conMod}`,
          notes: [`rolls ${rolls.join(', ')}`, `healed ${totalHealed} HP`],
        },
      });
    },
    [rawChar, rawCharRef, resolvedSheet.abilities.con.modifier, persistCharacter, persistEncounter, appendLog]
  );

  const toggleItemEquipped = useCallback(
    (itemId: string) => {
      persistCharacter((prev) =>
        withPerLevelHpChange(prev, prev.items.map((it) => (it.id === itemId ? { ...it, equipped: !it.equipped } : it)))
      );
    },
    [persistCharacter]
  );

  const toggleItemPrepared = useCallback(
    (itemId: string) => {
      persistCharacter((prev) => ({
        ...prev,
        items: prev.items.map((it) =>
          it.id === itemId ? { ...it, prepared: !(it.prepared ?? true) } : it
        ),
      }));
    },
    [persistCharacter]
  );

  /** A spell's sheet effect on or off (its modifiers / AC formula count while on); the same spell's other copies follow. */
  const toggleSpellEffect = useCallback(
    (itemId: string) => {
      const target = rawChar.items.find((i) => i.id === itemId);
      const effect = target ? spellEffectOf(target) : undefined;
      if (!target || !effect) return;
      const on = !target.effectActive;
      persistCharacter((prev) => ({
        ...prev,
        items: prev.items.map((it) =>
          it.category === 'spell' && it.name === target.name ? { ...it, effectActive: on } : it
        ),
      }));
      appendLog(`${target.name} effect ${on ? 'on' : 'off'} (${describeSpellEffect(effect)}).`, 'info');
    },
    [rawChar.items, persistCharacter, appendLog]
  );

  const toggleItemAttuned = useCallback(
    (itemId: string) => {
      const currentAttuned = rawChar.items.filter((i) => i.requiresAttunement && i.attuned).length;
      const target = rawChar.items.find((i) => i.id === itemId);
      if (target && !target.attuned && currentAttuned >= 3) {
        appendLog('Attunement limit reached (3/3 items). Unattune an item first.', 'warn');
        return;
      }
      persistCharacter((prev) => ({
        ...prev,
        items: prev.items.map((it) =>
          it.id === itemId ? { ...it, attuned: !it.attuned } : it
        ),
      }));
    },
    [rawChar.items, persistCharacter, appendLog]
  );

  /** Applies (or replaces) the choices for a feat on the sheet: ability points, skills, expertise, saves, tools. */
  const chooseFeat = useCallback(
    (sheetId: string, choices: FeatChoices) => {
      const item = rawCharRef.current.items.find((i) => i.id === sheetId);
      const known = new Set(effectiveCompendium.map((e) => e.id));
      const entityId = entityIdForSheetItem(sheetId, known);
      const feat = item?.feat ?? effectiveCompendium.find((e) => e.id === entityId)?.feat;
      if (!item || !feat) return;
      const before = removeFeatChoices(rawCharRef.current, sheetId).char;
      const ctx = featSpellContext(new Map(effectiveCompendium.map((e) => [e.id, e])), core.packs);
      const { lines } = applyFeat(before, feat, sheetId, choices, ctx);
      persistCharacter((prev) => applyFeat(removeFeatChoices(prev, sheetId).char, feat, sheetId, choices, ctx).char);
      appendLog(`${item.name}: ${lines.length > 0 ? lines.join('; ') : 'choices saved (nothing on the sheet changed)'}.`, 'info');
      pushUndoToast(`${item.name}: ${lines.length > 0 ? lines.join('; ') : 'choices saved'}.`);
    },
    [rawCharRef, effectiveCompendium, persistCharacter, appendLog, pushUndoToast, core.packs]
  );

  const removeSheetItem = useCallback(
    (itemId: string) => {
      const gone = rawCharRef.current.items.find((it) => it.id === itemId);
      persistCharacter((prev) => {
        // a feat's choices (ability points, skills, ...) go back with it
        const back = removeFeatChoices(prev, itemId).char;
        const left = withPerLevelHpChange(back, back.items.filter((it) => it.id !== itemId));
        return back.itemSources ? { ...left, itemSources: withoutItemSources(back.itemSources, new Set([itemId])) } : left;
      });
      appendLog(gone ? `Removed ${gone.name} from the character sheet.` : 'Removed item/spell from character sheet.', 'info');
      if (gone) pushUndoToast(`Removed ${gone.name}.`);
    },
    [persistCharacter, appendLog, pushUndoToast, rawCharRef]
  );

  const updateCurrency = useCallback(
    (coin: 'cp' | 'sp' | 'ep' | 'gp' | 'pp', value: number) => {
      const safe = Math.max(0, Math.floor(value) || 0);
      persistCharacter((prev) => ({
        ...prev,
        currency: {
          cp: prev.currency?.cp ?? 0,
          sp: prev.currency?.sp ?? 0,
          ep: prev.currency?.ep ?? 0,
          gp: prev.currency?.gp ?? 0,
          pp: prev.currency?.pp ?? 0,
          [coin]: safe,
        },
      }));
    },
    [persistCharacter]
  );

  const updateItemQuantity = useCallback(
    (itemId: string, delta: number) => {
      persistCharacter((prev) => ({
        ...prev,
        items: prev.items.map((it) =>
          it.id === itemId
            ? { ...it, quantity: Math.max(0, (it.quantity ?? 1) + delta) }
            : it
        ),
      }));
    },
    [persistCharacter]
  );

  const updateCharacterNotes = useCallback(
    (patch: Partial<NonNullable<RawCharacterState['notes']>>) => {
      persistCharacter((prev) => ({
        ...prev,
        notes: {
          bio: prev.notes?.bio ?? '',
          campaign: prev.notes?.campaign ?? '',
          proficiencies: prev.notes?.proficiencies ?? '',
          ...patch,
        },
      }));
    },
    [persistCharacter]
  );

  const updateSenses = useCallback(
    (patch: Partial<NonNullable<RawCharacterState['senses']>>) => {
      persistCharacter((prev) => ({
        ...prev,
        senses: {
          darkvision: prev.senses?.darkvision ?? 0,
          blindsight: prev.senses?.blindsight ?? 0,
          tremorsense: prev.senses?.tremorsense ?? 0,
          truesight: prev.senses?.truesight ?? 0,
          ...patch,
        },
      }));
    },
    [persistCharacter]
  );

  const updateSpeeds = useCallback(
    (patch: Partial<NonNullable<RawCharacterState['speeds']>>) => {
      persistCharacter((prev) => ({
        ...prev,
        speeds: {
          walk: prev.speeds?.walk ?? 30,
          fly: prev.speeds?.fly ?? 0,
          swim: prev.speeds?.swim ?? 0,
          climb: prev.speeds?.climb ?? 0,
          burrow: prev.speeds?.burrow ?? 0,
          ...patch,
        },
      }));
    },
    [persistCharacter]
  );

  const updateStructuredProficiencies = useCallback(
    (patch: Partial<NonNullable<RawCharacterState['structuredProficiencies']>>) => {
      persistCharacter((prev) => ({
        ...prev,
        structuredProficiencies: {
          armor: prev.structuredProficiencies?.armor ?? [],
          weapons: prev.structuredProficiencies?.weapons ?? [],
          tools: prev.structuredProficiencies?.tools ?? [],
          languages: prev.structuredProficiencies?.languages ?? [],
          ...patch,
        },
      }));
    },
    [persistCharacter]
  );

  const updateDetails = useCallback(
    (patch: Partial<NonNullable<RawCharacterState['details']>>) => {
      persistCharacter((prev) => ({
        ...prev,
        details: {
          ...(prev.details ?? {}),
          ...patch,
        },
      }));
    },
    [persistCharacter]
  );

  const updateItemContainer = useCallback(
    (itemId: string, container: string) => {
      persistCharacter((prev) => ({
        ...prev,
        items: prev.items.map((it) =>
          it.id === itemId ? { ...it, container: container || undefined } : it
        ),
      }));
    },
    [persistCharacter]
  );

  const updateItemMagic = useCallback(
    (itemId: string, patch: { magicBonus?: MagicBonus; customName?: string }) => {
      persistCharacter((prev) => ({
        ...prev,
        items: prev.items.map((it) => {
          if (it.id !== itemId || !canHaveMagicBonus(it)) return it;
          const next: CompendiumEntity = { ...it };
          if (patch.magicBonus !== undefined) {
            const b = clampMagicBonus(patch.magicBonus);
            if (b === 0) delete next.magicBonus;
            else next.magicBonus = b;
          }
          if (patch.customName !== undefined) {
            const n = patch.customName.trim();
            if (n) next.customName = n;
            else delete next.customName;
          }
          return next;
        }),
      }));
    },
    [persistCharacter]
  );

  const simplifyCurrency = useCallback(() => {
    persistCharacter((prev) => {
      const c = prev.currency ?? { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
      const totalCp = c.cp + c.sp * 10 + c.ep * 50 + c.gp * 100 + c.pp * 1000;
      const pp = Math.floor(totalCp / 1000);
      const remAfterPp = totalCp % 1000;
      const gp = Math.floor(remAfterPp / 100);
      const remAfterGp = remAfterPp % 100;
      const sp = Math.floor(remAfterGp / 10);
      const cp = remAfterGp % 10;
      return {
        ...prev,
        currency: { cp, sp, ep: 0, gp, pp },
      };
    });
    appendLog('Converted currency to optimal denominations (PP/GP/SP/CP).', 'info');
  }, [persistCharacter, appendLog]);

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
        const exists = prev.classes.some(
          (c) => c.className.toLowerCase() === input.className.toLowerCase()
        );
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
      // worked out on the sheet as it is now, with the automatic pools in line, so new slots and class resources show
      const summary = summarizeLevelUp(withSyncedPools(curChar, core.packs), withSyncedPools(buildNext(curChar), core.packs));
      persistCharacter(buildNext);

      const built = buildNext(curChar);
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

  const setCharacterAvatar = useCallback(
    (avatarUrl: string | undefined) => {
      persistCharacter((prev) => ({ ...prev, avatarUrl }));
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === rawChar.id ? { ...c, portraitUrl: avatarUrl } : c
        ),
      }));
      appendLog(avatarUrl ? 'Updated character portrait.' : 'Cleared character portrait.', 'info');
    },
    [persistCharacter, persistEncounter, rawChar.id, appendLog]
  );

  return {
    switchCharacter,
    createNewCharacter,
    createCharacterFromPreset,
    duplicateCharacter,
    deleteCharacter,
    setStatOverride,
    adjustHp,
    enterWildShape,
    revertWildShape,
    setTempHp,
    setExhaustion,
    updateDeathSaves,
    rollDeathSave,
    toggleInspiration,
    toggleDefense,
    applySubclassGrants,
    adjustResourcePool,
    addCustomResourcePool,
    toggleCondition,
    takeRest,
    spendHitDie,
    spendHitDiceBulk,
    toggleItemEquipped,
    toggleItemPrepared,
    toggleSpellEffect,
    toggleItemAttuned,
    removeSheetItem,
    chooseFeat,
    updateCurrency,
    updateItemQuantity,
    updateCharacterNotes,
    updateSenses,
    updateSpeeds,
    updateStructuredProficiencies,
    updateDetails,
    updateItemContainer,
    updateItemMagic,
    simplifyCurrency,
    applyLevelUpPlan,
    setCharacterAvatar,
  };
}
