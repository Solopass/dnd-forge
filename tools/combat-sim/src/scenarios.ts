/** What the simulator can play: the five Auto-DM scenarios plus simulator-only ones (never part of the app). */
import { AUTO_DM_SCENARIOS } from '../../../src/engine/auto-dm-scenarios';
import type { ScenarioBeat, ScenarioMap } from '../../../src/engine/auto-dm';

export interface PartySpec {
  className: string;
  level: number;
  /** Spells added to the class's starting ones (SRD 5.1 entity ids). */
  extra?: string[];
  /** Damage resistances written on the sheet. */
  resists?: string[];
}

export interface MonsterSpec {
  name: string;
  count: number;
  at: { x: number; y: number };
  hidden?: boolean;
  key?: string;
}

/** `condition` is simulator-only: it toggles a condition on the named combatant at the top of a round. */
export type SimBeat = ScenarioBeat | { kind: 'condition'; on: string; condition: string };

export interface SimScenario {
  id: string;
  description: string;
  party: PartySpec[];
  monsters: MonsterSpec[];
  map: ScenarioMap;
  seatLights: Array<{ seat: number; brightFeet: number; dimFeet: number }>;
  beats: Array<{ round: number; beat: SimBeat }>;
  maxRounds: number;
  /** Casters spend their highest slot first. */
  upcastHigh?: boolean;
  /** Heroes pick any attack that reaches, not only the strongest. */
  mixActions?: boolean;
  /** Concentration spells a caster keeps casting in turn, replacing the one held every other round. */
  concentrationCycle?: string[];
}

const SPELLS: Record<string, string[]> = {
  cleric: ['bless', 'shield-of-faith', 'spirit-guardians', 'healing-word', 'cure-wounds'],
  wizard: ['fire-bolt', 'burning-hands', 'fireball', 'hold-person', 'web'],
  bard: ['healing-word', 'cure-wounds', 'hold-person'],
  druid: ['healing-word', 'cure-wounds'],
};

export const CLASS_NAMES = ['Barbarian', 'Bard', 'Cleric', 'Druid', 'Fighter', 'Monk', 'Paladin', 'Ranger', 'Rogue', 'Sorcerer', 'Warlock', 'Wizard'] as const;

export function member(className: string, level: number): PartySpec {
  const extra = SPELLS[className.toLowerCase()];
  return { className, level, ...(extra ? { extra: extra.map((s) => `srd14-spl-${s}`) } : {}) };
}

export const openMap = (cols = 20, rows = 12): ScenarioMap => ({ cols, rows, gridFeet: 5, ambient: 'bright', lights: [], terrain: [] });

/** The Auto-DM's fights with a two-hero party standing in for its two AI seats. */
const fromAutoDm: SimScenario[] = AUTO_DM_SCENARIOS.map((s) => ({
  id: s.id,
  description: s.description,
  party: s.id === 'spells-and-saves' ? [member('Wizard', 3), member('Cleric', 3)] : [member('Fighter', 3), member('Wizard', 3)],
  monsters: s.monsters.map((m) => ({ ...m })),
  map: s.map,
  seatLights: s.seatLights,
  beats: s.beats,
  maxRounds: s.end.maxRounds,
}));

const simOnly: SimScenario[] = [
  {
    id: 'concentration',
    description: 'A cleric keeps concentrating, takes hits, saves, and replaces the spell with another one.',
    party: [member('Cleric', 5), member('Fighter', 5)],
    monsters: [{ name: 'Orc', count: 4, at: { x: 6, y: 2 } }],
    map: openMap(),
    seatLights: [],
    beats: [],
    maxRounds: 20,
    concentrationCycle: ['Bless', 'Shield of Faith', 'Spirit Guardians'],
  },
  {
    id: 'defenses',
    description: 'Monsters with vulnerabilities, immunities and resistances against bludgeoning, fire, cold and radiant damage.',
    party: [member('Cleric', 5), member('Wizard', 5), member('Fighter', 5)],
    monsters: [
      { name: 'Skeleton', count: 2, at: { x: 7, y: 2 } },
      { name: 'Azer', count: 1, at: { x: 8, y: 5 } },
      { name: 'Gargoyle', count: 1, at: { x: 8, y: 7 } },
    ],
    map: openMap(),
    seatLights: [],
    beats: [],
    maxRounds: 20,
    mixActions: true,
  },
  {
    id: 'conditions',
    description: 'Heroes and monsters poisoned, blinded, prone, restrained or invisible: their attack rolls change.',
    party: [member('Fighter', 5), member('Rogue', 5), member('Wizard', 5)],
    monsters: [{ name: 'Orc', count: 4, at: { x: 7, y: 2 } }],
    map: openMap(),
    seatLights: [],
    beats: [
      { round: 1, beat: { kind: 'condition', on: 'Fighter', condition: 'Poisoned' } },
      { round: 1, beat: { kind: 'condition', on: 'Orc 1', condition: 'Prone' } },
      { round: 1, beat: { kind: 'condition', on: 'Orc 2', condition: 'Invisible' } },
      { round: 2, beat: { kind: 'condition', on: 'Rogue', condition: 'Blinded' } },
      { round: 2, beat: { kind: 'condition', on: 'Orc 3', condition: 'Restrained' } },
      { round: 3, beat: { kind: 'condition', on: 'Fighter', condition: 'Poisoned' } },
    ],
    maxRounds: 20,
  },
  {
    id: 'upcast',
    description: 'Casters spend their highest slots first until none are left, against tough monsters.',
    party: [member('Wizard', 5), member('Cleric', 5), member('Fighter', 5)],
    monsters: [{ name: 'Ogre', count: 3, at: { x: 8, y: 2 } }],
    map: openMap(),
    seatLights: [],
    beats: [],
    maxRounds: 25,
    upcastHigh: true,
  },
  {
    id: 'resistances',
    description: 'A raging barbarian and allies with sheet resistances against imps whose sting mixes piercing and poison.',
    party: [member('Barbarian', 8), { ...member('Wizard', 8), resists: ['poison'] }, { ...member('Cleric', 8), resists: ['piercing', 'poison'] }],
    monsters: [{ name: 'Mixed Imp', count: 6, at: { x: 7, y: 3 } }],
    map: openMap(),
    seatLights: [],
    beats: [],
    maxRounds: 25,
    mixActions: true,
  },
  {
    id: 'hit-saves',
    description: 'Giant spiders and imps whose bite forces a CON save for poison, against heroes with and without poison resistance.',
    party: [member('Fighter', 8), { ...member('Wizard', 8), resists: ['poison'] }, member('Cleric', 8)],
    monsters: [
      { name: 'Giant Spider', count: 3, at: { x: 7, y: 2 } },
      { name: 'Imp', count: 3, at: { x: 7, y: 7 } },
    ],
    map: openMap(),
    seatLights: [],
    beats: [],
    maxRounds: 25,
    mixActions: true,
  },
  {
    id: 'high-level',
    description: 'A level 11 party of four against a young red dragon (fire breath, saves, recharge) and two ogres.',
    party: [{ ...member('Fighter', 11), resists: ['fire'] }, member('Cleric', 11), member('Wizard', 11), member('Rogue', 11)],
    monsters: [
      { name: 'Young Red Dragon', count: 1, at: { x: 9, y: 4 } },
      { name: 'Ogre', count: 2, at: { x: 9, y: 8 } },
    ],
    map: openMap(),
    seatLights: [],
    beats: [],
    maxRounds: 25,
  },
  {
    id: 'life-drain',
    description: 'Wights and specters whose Life Drain reduces hit point maximum across multiple rounds.',
    party: [member('Fighter', 5), member('Cleric', 5), member('Wizard', 5)],
    monsters: [
      { name: 'Wight', count: 2, at: { x: 6, y: 2 } },
      { name: 'Specter', count: 2, at: { x: 6, y: 6 } },
    ],
    map: openMap(),
    seatLights: [],
    beats: [],
    maxRounds: 20,
    mixActions: true,
  },
  {
    id: 'tactical-actions',
    description: 'Close-quarters skirmish with mixed actions to stress flanking, dodging, grappling, and OA spacing.',
    party: [member('Fighter', 5), member('Rogue', 5), member('Monk', 5)],
    monsters: [
      { name: 'Hobgoblin', count: 2, at: { x: 4, y: 3 } },
      { name: 'Bugbear', count: 1, at: { x: 5, y: 5 } },
    ],
    map: openMap(),
    seatLights: [],
    beats: [],
    maxRounds: 20,
    mixActions: true,
  },
];

export const SIM_SCENARIOS: readonly SimScenario[] = [...fromAutoDm, ...simOnly];

export function findSimScenario(id: string): SimScenario | undefined {
  return SIM_SCENARIOS.find((s) => s.id === id);
}
