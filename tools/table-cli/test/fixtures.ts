import path from 'node:path';
import { redactEncounterForPlayers } from '../../../src/engine/live-redact';
import type { CombatEncounterState, CombatantNode } from '../../../src/types/combat';
import { loadCharacter } from '../src/character';

const dir = path.resolve(import.meta.dir, '../examples/characters');
export const brennaSheet = () => loadCharacter(path.join(dir, 'brenna-fighter.json'));
export const pipSheet = () => loadCharacter(path.join(dir, 'pip-wizard.json'));

const used = { action: false, bonus_action: false, reaction: false, free: false, special: false };

function node(p: Partial<CombatantNode> & Pick<CombatantNode, 'id' | 'name' | 'kind' | 'x' | 'y' | 'initiative'>): CombatantNode {
  return { dexModifier: 1, ac: 13, hp: { current: 7, max: 7, temp: 0 }, conditions: [], turnEconomyUsed: { ...used }, ...p };
}

/** The DM's encounter: two PCs, two goblins in view and one hidden goblin, on a 20x12 map with a wall. */
export function dmEncounter(activeTurnIndex = 0): CombatEncounterState {
  return {
    id: 'enc-test',
    name: 'Goblin ambush',
    round: 1,
    activeTurnIndex,
    initiativeRolled: true,
    combatants: [
      node({ id: 'char-cli-brenna', name: 'Brenna Ashford', kind: 'pc', x: 2, y: 5, initiative: 18, ac: 18, hp: { current: 31, max: 31, temp: 0 } }),
      node({ id: 'goblin-1', name: 'Goblin 1', kind: 'monster', x: 8, y: 5, initiative: 15, size: 'small' }),
      node({ id: 'char-cli-pip', name: 'Pip Quillfeather', kind: 'pc', x: 2, y: 7, initiative: 12, ac: 12, hp: { current: 20, max: 20, temp: 0 } }),
      node({ id: 'goblin-2', name: 'Goblin 2', kind: 'monster', x: 9, y: 7, initiative: 10, size: 'small' }),
      node({ id: 'goblin-3', name: 'Hidden Goblin', kind: 'monster', x: 4, y: 5, initiative: 8, size: 'small', hidden: true }),
    ],
    activeEffects: [],
    log: [],
    map: { cols: 20, rows: 12, gridFeet: 5, templates: [], terrainCells: [{ x: 5, y: 3, kind: 'wall' }, { x: 5, y: 4, kind: 'wall' }] },
  };
}

/** What a player receives of it (hidden goblin gone, monsters reduced to a health band). */
export const playerEncounter = (activeTurnIndex = 0): CombatEncounterState => redactEncounterForPlayers(dmEncounter(activeTurnIndex));

export const BRENNA_ID = 'char-cli-brenna';
export const PIP_ID = 'char-cli-pip';
