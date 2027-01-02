import { useCallback, useRef } from 'react';
import { RawCharacterState, WildShapeForm } from '../../types/character';
import { CombatEncounterState } from '../../types/combat';
import { RecoveryTrigger } from '../../types/core';
import { applyRestRecovery, createBlankCharacter } from '../../engine/rules-math';
import { evaluateDiceExpression } from '../../engine/dice';
import { applyHpDelta, deathFailureLine, deathFailuresFrom, effectiveMaxHp, shapeLine } from '../../engine/hp-change';
import { resolveConditionRollMode } from '../../engine/conditions';
import { explainRollMode } from '../../engine/roll-reasons';
import { endSpellEffects } from '../../engine/spell-effects';
import { rollCardFromResult } from '../../engine/game-log';
import { dropConcentrationForCombatant } from '../../engine/combat-machine';
import { releaseGrapplesHeldBy } from '../../engine/combat-maneuvers';
import { buildCharacterFromPreset, NewCharacterPresetInput } from '../../engine/classes';
import { summarizeRest } from '../../engine/change-summary';
import { playTableSound } from '../../engine/sound';
import { saveCharacter } from '../../storage/db';
import { noteDataChanged } from '../../storage/change-tracker';
import type { StoreCore } from './core';
import { useCharacterItemActions } from './character-items';
import { useCharacterLevelUp } from './character-levelup';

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
    db,
  } = core;

  const itemActions = useCharacterItemActions(core);
  const { applySubclassGrants, applyLevelUpPlan } = useCharacterLevelUp(core);

  const switchCharacter = useCallback(
    async (characterId: string) => {
      const found = characterList.find((c) => c.id === characterId) ?? (await db.characters.get(characterId));
      if (found) {
        setRawChar(found);
        appendLog(`Switched active sheet to ${found.name}.`, 'info');
      }
    },
    [characterList, appendLog]
  );

  const createNewCharacter = useCallback(
    async (name: string) => {
      const id = `char-${Date.now().toString(36)}`;
      const fresh = createBlankCharacter(id, name.trim() || 'New Hero');
      await saveCharacter(fresh, db);
      setCharacterList((prev) => [...prev, fresh]);
      setRawChar(fresh);
      appendLog(`Created new character "${fresh.name}".`, 'info');
    },
    [appendLog]
  );

  const createCharacterFromPreset = useCallback(
    async (input: Omit<NewCharacterPresetInput, 'id'>) => {
      const id = `char-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const fresh = buildCharacterFromPreset({ ...input, id }, effectiveCompendium, core.packs);
      await saveCharacter(fresh, db);
      setCharacterList((prev) => [...prev, fresh]);
      setRawChar(fresh);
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
    await saveCharacter(copy, db);
    setCharacterList((prev) => [...prev, copy]);
    setRawChar(copy);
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
    (delta: number, opts?: { crit?: boolean }) => {
      const prevChar = rawCharRef.current ?? rawChar;
      const curEnc = encounterRef.current ?? encounter;
      // one rule for every path (beast form first, then temporary HP): engine/hp-change.ts
      const { sheet: after, shape } = applyHpDelta(prevChar, delta, opts?.crit);
      const resolvedNextHp = after.hp;
      let nextChar: RawCharacterState = { ...prevChar, hp: after.hp, wildShapeForm: after.wildShapeForm, deathSaves: after.deathSaves };

      // at 0 HP concentration simply ends (no save), also for a sheet that has no token
      const fell = prevChar.hp.current > 0 && resolvedNextHp.current <= 0;
      if (fell) nextChar = { ...nextChar, items: endSpellEffects(nextChar.items, 'concentration'), conditions: nextChar.conditions.filter((x) => x.toLowerCase() !== 'concentrating') };
      const failures = delta < 0 && prevChar.deathSaves.failures < 3 && !prevChar.wildShapeForm ? deathFailuresFrom(prevChar.hp, -delta, opts?.crit) : 0;
      const fallenSheets = fell ? [{ id: prevChar.id, name: prevChar.name }] : undefined;
      if (fell) core.setRage(false, prevChar.id);
      // the DM damaging a player's character: that player is asked too (nothing happens without a Live Table seat)
      if (delta < 0) {
        const token = curEnc.combatants.find((c) => c.kind === 'pc' && (c.characterId ?? c.id) === prevChar.id);
        if (token && resolvedNextHp.current > 0) core.promptSeatConcentration(token.id, Math.max(10, Math.floor(-delta / 2)));
        else if (token) core.seatChecksRef.current.delete(token.id);
        if (token) core.sendSeatDeathHit(token.id, failures);
      }

      persistCharacter(() => nextChar);
      rawCharRef.current = nextChar;
      if (failures > 0) appendLog(deathFailureLine(prevChar.name, failures, after.deathSaves.failures), 'warn');

      if (shape) {
        if (shape.kind === 'heal') {
          playTableSound('heal');
          appendLog(shapeLine(shape), 'info');
          return;
        }
        const dc = Math.max(10, Math.floor(shape.amount / 2));
        const hasActiveConc =
          curEnc.activeEffects.some(
            (e) => e.sourceCombatantId === prevChar.id && e.isConcentration
          ) || prevChar.conditions.some((c) => c.toLowerCase() === 'concentrating');
        if (hasActiveConc && resolvedNextHp.current > 0) {
          setPendingConcDc(dc);
          appendLog(`Concentration Check required: DC ${dc} CON save! (took ${shape.amount} damage)`, 'warn');
        }
        if (shape.reverted) {
          appendLog(shapeLine(shape), 'warn');
          pushToast(`Wild Shape (${shape.beastName}) ended!`, 'warn');
        } else {
          appendLog(shapeLine(shape), 'info');
          return;
        }
      }

      persistEncounter((prev) => {
        let nextCombatants = prev.combatants.map((c) =>
          c.id === prevChar.id
            ? { ...c, hp: { ...c.hp, current: resolvedNextHp.current, temp: resolvedNextHp.temp } }
            : c
        );
        if (fell) {
          const rel = releaseGrapplesHeldBy(nextCombatants, prevChar.id);
          nextCombatants = rel.combatants;
        }
        return { ...prev, combatants: nextCombatants };
      }, fallenSheets);

      // a hit through a beast form has asked already
      if (delta < 0 && !shape) {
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
    // a death save is a saving throw: 2014 exhaustion from level 3 gives it disadvantage
    const cond = resolveConditionRollMode(core.resolvedSheet.rollConditions, 'save');
    const roll = evaluateDiceExpression('1d20', cond.mode);
    const why = explainRollMode(cond.sources, cond.mode);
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
        card: rollCardFromResult('Death Save', roll, [...why, 'Natural 20: regains 1 HP']),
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
        card: rollCardFromResult('Death Save', roll, [...why, `2 failures (${nextFail}/3)`]),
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
        card: rollCardFromResult('Death Save', roll, [...why, `Success ${nextSucc}/3`, ...(nextSucc >= 3 ? ['Stabilized'] : [])]),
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
      card: rollCardFromResult('Death Save', roll, [...why, `Failure ${nextFail}/3`]),
    });
  }, [
    rawChar.id,
    rawChar.name,
    rawChar.deathSaves.successes,
    rawChar.deathSaves.failures,
    core.resolvedSheet.rollConditions,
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

  const spendInspirationReroll = useCallback(
    (label: string, modifier: number, originalTotal?: number): number | null => {
      const cur = core.rawCharRef.current;
      if (!cur.inspiration) return null;
      const safeMod = Number.isFinite(modifier) ? Math.trunc(modifier) : 0;
      const sign = safeMod >= 0 ? '+' : '';
      const expr = safeMod === 0 ? '1d20' : `1d20${sign}${safeMod}`;
      const res = evaluateDiceExpression(expr, 'normal');
      persistCharacter((prev) => ({ ...prev, inspiration: false }));
      const wasText = originalTotal !== undefined ? ` (was ${originalTotal})` : '';
      const rerollLabel = `${label} (Heroic Inspiration Reroll)`;
      appendLog(
        `${cur.name} spent Heroic Inspiration to reroll ${label}${wasText}: ${res.total} [${res.terms.map((t) => t.kept.join(',')).join('+')}]`,
        res.isCrit ? 'crit' : res.isFumble ? 'warn' : 'roll',
        {
          kind: 'roll',
          card: rollCardFromResult(rerollLabel, res, [`Heroic Inspiration spent${wasText}`]),
        }
      );
      return res.total;
    },
    [core.rawCharRef, persistCharacter, appendLog]
  );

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

      const breaksConc =
        adding &&
        (condition === 'Incapacitated' ||
          condition === 'Paralyzed' ||
          condition === 'Stunned' ||
          condition === 'Unconscious');
      persistCharacter((prev) => ({
        ...prev,
        conditions: resolvedConditions,
        ...(breaksConc ? { items: endSpellEffects(prev.items, 'concentration') } : {}),
      }));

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
        if (breaksConc) {
          const rel = releaseGrapplesHeldBy(updated.combatants, prevChar.id);
          if (rel.releasedNames.length > 0) {
            updated = { ...updated, combatants: rel.combatants };
          }
        }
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
        nextChar.hp.max !== curChar.hp.max ||
        nextChar.hp.maxPenalty !== curChar.hp.maxPenalty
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
    const cap = effectiveMaxHp(curChar.hp);
    const nextCurrent = Math.min(cap, curChar.hp.current + healed);
    persistCharacter((prev) => {
      const prevCap = effectiveMaxHp(prev.hp);
      const updatedHp = Math.min(prevCap, prev.hp.current + healed);
      return {
        ...prev,
        hp: {
          ...prev.hp,
          current: updatedHp,
        },
        deathSaves: prev.hp.current <= 0 && updatedHp > 0 ? { successes: 0, failures: 0 } : prev.deathSaves,
        resources: prev.resources.map((r) =>
          r.id === 'hit_dice' ? { ...r, current: Math.max(0, r.current - 1) } : r
        ),
      };
    });
    persistEncounter((prev) => ({
      ...prev,
      combatants: prev.combatants.map((c) =>
        (c.characterId ?? c.id) === curChar.id ? { ...c, hp: { ...c.hp, current: nextCurrent } } : c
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
      const safeCount = Number.isFinite(count) ? Math.floor(count) : 0;
      const toSpend = Math.min(available, Math.max(0, safeCount));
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
      const cap = effectiveMaxHp(curChar.hp);
      const nextCurrent = Math.min(cap, curChar.hp.current + totalHealed);
      persistCharacter((prev) => {
        const prevCap = effectiveMaxHp(prev.hp);
        const updatedHp = Math.min(prevCap, prev.hp.current + totalHealed);
        return {
          ...prev,
          hp: {
            ...prev.hp,
            current: updatedHp,
          },
          deathSaves: prev.hp.current <= 0 && updatedHp > 0 ? { successes: 0, failures: 0 } : prev.deathSaves,
          resources: prev.resources.map((r) =>
            r.id === 'hit_dice' ? { ...r, current: Math.max(0, r.current - toSpend) } : r
          ),
        };
      });
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          (c.characterId ?? c.id) === curChar.id ? { ...c, hp: { ...c.hp, current: nextCurrent } } : c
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
    spendInspirationReroll,
    toggleDefense,
    applySubclassGrants,
    adjustResourcePool,
    addCustomResourcePool,
    toggleCondition,
    takeRest,
    spendHitDie,
    spendHitDiceBulk,
    ...itemActions,
    applyLevelUpPlan,
    setCharacterAvatar,
  };
}
