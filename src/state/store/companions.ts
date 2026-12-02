import { useCallback } from 'react';
import type { Companion, CompanionKind } from '../../types/character';
import { evaluateDiceExpression } from '../../engine/dice';
import { sortInitiativeOrder } from '../../engine/combat-machine';
import {
  adjustCompanionHp as adjustHpPure,
  blankCompanion,
  companionFromMonster,
  companionToCombatant,
} from '../../engine/companions';
import type { StoreCore } from './core';

export type AddCompanionInput =
  | { kind: CompanionKind; monsterId: string; name?: string }
  | { kind: CompanionKind; name: string; ac: number; hp: number };

/** Animal companions, familiars and summons kept on the character sheet. */
export function useCompanionActions(core: StoreCore) {
  const { persistCharacter, persistEncounter, appendLog, rawChar, effectiveCompendium, encounter } = core;

  const addCompanion = useCallback(
    (input: AddCompanionInput) => {
      let companion: Companion | null = null;
      if ('monsterId' in input) {
        const entity = effectiveCompendium.find((e) => e.id === input.monsterId && e.category === 'monster');
        if (!entity?.monsterMeta) {
          appendLog('That creature has no statblock and cannot be added as a companion.', 'warn');
          return;
        }
        companion = companionFromMonster(entity, input.kind, { name: input.name });
      } else {
        companion = blankCompanion(input.kind, input.name, input.ac, input.hp);
      }
      const added = companion;
      persistCharacter((prev) => ({ ...prev, companions: [...(prev.companions ?? []), added] }));
      appendLog(`${rawChar.name} gained a ${input.kind}: ${added.node.name}.`, 'info');
    },
    [persistCharacter, appendLog, rawChar.name, effectiveCompendium]
  );

  const removeCompanion = useCallback(
    (id: string) => {
      const gone = rawChar.companions?.find((c) => c.id === id);
      persistCharacter((prev) => {
        const next = (prev.companions ?? []).filter((c) => c.id !== id);
        return { ...prev, companions: next.length > 0 ? next : undefined };
      });
      if (gone) appendLog(`${gone.node.name} left ${rawChar.name}'s side.`, 'info');
    },
    [persistCharacter, appendLog, rawChar.companions, rawChar.name]
  );

  const adjustCompanionHp = useCallback(
    (id: string, delta: number) => {
      persistCharacter((prev) => ({
        ...prev,
        companions: (prev.companions ?? []).map((c) => (c.id === id ? adjustHpPure(c, delta) : c)),
      }));
    },
    [persistCharacter]
  );

  const addCompanionToEncounter = useCallback(
    (id: string) => {
      const comp = rawChar.companions?.find((c) => c.id === id);
      if (!comp) return;
      if (encounter.combatants.some((c) => c.id.startsWith(`${comp.id}-enc-`))) {
        appendLog(`${comp.node.name} is already in this encounter.`, 'info');
        return;
      }
      const dex = comp.node.dexModifier;
      const roll = evaluateDiceExpression(`1d20${dex >= 0 ? `+${dex}` : dex}`, 'normal');
      persistEncounter((prev) => {
        const slot = prev.combatants.filter((c) => c.kind === 'summon').length;
        const node = companionToCombatant(comp, rawChar.id, roll.total, slot);
        return { ...prev, combatants: sortInitiativeOrder([...prev.combatants, node]) };
      });
      appendLog(`${comp.node.name} joined the encounter (Init ${roll.total}, AC ${comp.node.ac}, HP ${comp.node.hp.current}).`, 'info');
    },
    [rawChar.companions, rawChar.id, encounter.combatants, persistEncounter, appendLog]
  );

  return { addCompanion, removeCompanion, adjustCompanionHp, addCompanionToEncounter };
}
