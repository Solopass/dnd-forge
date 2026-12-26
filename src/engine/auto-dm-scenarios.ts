/** Built-in Auto-DM scenarios (test tool, see `auto-dm.ts`). SRD monsters only. Party tokens start at x=1, y=1,3,5... */
import type { Scenario } from './auto-dm';

const open = (cols: number, rows: number) => ({ cols, rows, gridFeet: 5, ambient: 'bright' as const, lights: [], terrain: [] });

const skirmish: Scenario = {
  id: 'skirmish',
  title: 'Skirmish',
  description: '2 AI players against 3 goblins on an open field. One seat on Auto, one on Approve (with one scripted rejection).',
  seed: 1101,
  seats: 2,
  seatModes: ['auto', 'approve'],
  autoApproveMs: 1500,
  map: open(20, 12),
  seatLights: [],
  monsters: [{ key: 'goblins', name: 'Goblin', count: 3, at: { x: 9, y: 2 } }],
  beats: [],
  end: { minRounds: 0, maxRounds: 12 },
};

const spellsAndSaves: Scenario = {
  id: 'spells-and-saves',
  title: 'Spells and saves',
  description: 'Casters against a tight pack of wolves: area spells, saving throws and concentration.',
  seed: 1202,
  seats: 2,
  seatModes: ['auto', 'auto'],
  autoApproveMs: 1500,
  map: open(20, 12),
  seatLights: [],
  monsters: [{ key: 'pack', name: 'Wolf', count: 4, at: { x: 10, y: 3 } }],
  beats: [],
  end: { minRounds: 0, maxRounds: 12 },
};

const darkDungeon: Scenario = {
  id: 'dark-dungeon',
  title: 'Dark dungeon',
  description: 'A dark map lit by torches, a closed door, and a hidden ambusher revealed in round 2.',
  seed: 1303,
  seats: 2,
  seatModes: ['auto', 'auto'],
  autoApproveMs: 1500,
  map: {
    cols: 20,
    rows: 12,
    gridFeet: 5,
    ambient: 'dark',
    lights: [{ x: 14, y: 5, brightFeet: 20, dimFeet: 20 }],
    terrain: [
      { x: 7, y: 2, kind: 'wall' },
      { x: 7, y: 3, kind: 'door', doorOpen: false },
      { x: 7, y: 4, kind: 'wall' },
      { x: 7, y: 5, kind: 'wall' },
    ],
  },
  seatLights: [{ seat: 0, brightFeet: 20, dimFeet: 20 }],
  monsters: [
    { key: 'guards', name: 'Goblin', count: 2, at: { x: 10, y: 2 } },
    { key: 'ambusher', name: 'Bandit', count: 1, at: { x: 5, y: 6 }, hidden: true },
  ],
  beats: [
    { round: 1, beat: { kind: 'door', x: 7, y: 3, open: true } },
    { round: 2, beat: { kind: 'reveal', monster: 'ambusher' } },
  ],
  end: { minRounds: 2, maxRounds: 12 },
};

const tableTools: Scenario = {
  id: 'table-tools',
  title: 'Table tools',
  description: 'Roll requests, a dealt card, a whisper and a chat line that names an AI player, around a small fight.',
  seed: 1404,
  seats: 2,
  seatModes: ['auto', 'auto'],
  autoApproveMs: 1500,
  map: open(20, 12),
  seatLights: [],
  monsters: [{ key: 'rats', name: 'Giant Rat', count: 2, at: { x: 9, y: 3 } }],
  beats: [
    { round: 1, beat: { kind: 'chat', text: '{seat0}, what do you make of those rats?' } },
    { round: 1, beat: { kind: 'roll_request', label: 'Perception check', check: 'check', ability: 'perception', dc: 12 } },
    { round: 1, beat: { kind: 'deal_card', deck: 'builtin:playing-cards', seat: 0 } },
    { round: 2, beat: { kind: 'whisper', seat: 1, text: 'You notice one rat limping.' } },
    { round: 2, beat: { kind: 'roll_request', label: 'Dexterity save', check: 'save', ability: 'dex', dc: 10 } },
  ],
  end: { minRounds: 2, maxRounds: 12 },
};

const lastStand: Scenario = {
  id: 'last-stand',
  title: 'Last stand',
  description: 'A strong foe; runs until one side is down, with death saving throws for fallen PCs.',
  seed: 1505,
  seats: 2,
  seatModes: ['auto', 'auto'],
  autoApproveMs: 1500,
  map: open(20, 12),
  seatLights: [],
  monsters: [
    { key: 'ogre', name: 'Ogre', count: 1, at: { x: 8, y: 3 } },
    { key: 'goblins', name: 'Goblin', count: 2, at: { x: 9, y: 5 } },
  ],
  beats: [],
  end: { minRounds: 0, maxRounds: 30 },
};

const concentrationTrio: Scenario = {
  id: 'concentration-trio',
  title: 'Concentration trio',
  description: '3 seats (auto, approve, auto) against a longer mixed fight to cover concentration spells, approve-mode turns, and 3+ seat play.',
  seed: 1606,
  seats: 3,
  seatModes: ['auto', 'approve', 'auto'],
  autoApproveMs: 1500,
  map: open(20, 12),
  seatLights: [],
  monsters: [
    { key: 'goblins', name: 'Goblin', count: 2, at: { x: 9, y: 2 } },
    { key: 'wolves', name: 'Wolf', count: 2, at: { x: 10, y: 5 } },
  ],
  beats: [],
  end: { minRounds: 0, maxRounds: 20 },
};

export const AUTO_DM_SCENARIOS: readonly Scenario[] = [skirmish, spellsAndSaves, darkDungeon, tableTools, lastStand, concentrationTrio];

export function findScenario(id: string): Scenario | undefined {
  return AUTO_DM_SCENARIOS.find((s) => s.id === id);
}
