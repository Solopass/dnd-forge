import type { CampaignEntry } from '../types/campaign';
import type { GeneratedEncounter } from './improv';
import { evaluateEncounterDifficulty } from './encounter-math';

export interface StarterSessionPack {
  entries: Array<Omit<CampaignEntry, 'updatedAt'>>;
  encounter: GeneratedEncounter;
}

export interface StarterSessionOptions {
  partyLevels?: number[];
  partySize?: number;
  seed?: string;
}

/**
 * Generates a beginner-friendly, zero-prep Session 1 pack:
 * - 1 starter location
 * - 2 NPCs (one ally/quest-giver, one suspicious/complicating contact)
 * - 1 quest hook pre-linked with `@Entity` / `@[Multi Word]` Binder mentions
 * - 1 balanced starter encounter scaled lightly to the party's average level
 */
export function buildStarterSessionPack(options: StarterSessionOptions = {}): StarterSessionPack {
  const normalizeLevel = (lv: number): number =>
    Number.isFinite(lv) ? Math.max(1, Math.min(20, Math.round(lv))) : 1;
  const safePartySize = Number.isFinite(options.partySize)
    ? Math.max(1, Math.min(8, Math.round(options.partySize!)))
    : 4;
  const levels =
    options.partyLevels && options.partyLevels.length > 0
      ? options.partyLevels.map(normalizeLevel)
      : Array.from({ length: safePartySize }, () => 1);
  const avgLevel = levels.reduce((sum, lv) => sum + lv, 0) / levels.length;
  const tagSeed = (options.seed ?? Date.now().toString(36)).replace(/[^a-z0-9_-]/gi, '').slice(0, 12) || 's1';

  const locationTitle = 'Oakhaven Crossroads';
  const allyName = 'Maren Hearthwell';
  const rivalName = 'Verrin Slate';
  const questTitle = 'Lanterns in the Old Mill';

  const entries: Array<Omit<CampaignEntry, 'updatedAt'>> = [
    {
      id: `starter-loc-${tagSeed}`,
      category: 'location',
      title: locationTitle,
      summary: 'A quiet timber-and-stone crossroads inn beside an abandoned watermill.',
      body: `Start the session here as rain taps the tavern shutters. @[${allyName}] tends the hearth and welcomes the party with warm stew. Across the bridge sits the Old Mill, where strange flickers have rattled the townsfolk. @[${rivalName}] watches from the corner booth, nursing a cheap ale.`,
      tags: ['starter', 'session-1', 'hub'],
      status: 'active',
      pinned: true,
    },
    {
      id: `starter-npc-ally-${tagSeed}`,
      category: 'npc',
      title: allyName,
      summary: 'Warm-hearted innkeeper offering room, board, and the opening quest.',
      body: `Runs the common room at @[${locationTitle}]. Offers 25 gp each (plus free rooms for a week) if the party checks out @[${questTitle}]. Speaks plainly and remembers everyone's name.`,
      tags: ['starter', 'session-1', 'ally'],
      status: 'active',
    },
    {
      id: `starter-npc-rival-${tagSeed}`,
      category: 'npc',
      title: rivalName,
      summary: 'Cautious local courier who knows more than they let on.',
      body: `Frequents @[${locationTitle}] between caravan runs. Saw small green shadows hauling crates into the mill after dusk, connected to @[${questTitle}]. Willing to share a back-door shortcut for a favor or a DC 12 Persuasion check.`,
      tags: ['starter', 'session-1', 'contact'],
      status: 'active',
    },
    {
      id: `starter-quest-${tagSeed}`,
      category: 'quest',
      title: questTitle,
      summary: 'Investigate eerie lights at the abandoned mill outside Oakhaven Crossroads.',
      body: `Hook: @[${allyName}] asks the party to inspect the Old Mill just past @[${locationTitle}] before the next supply wagon arrives at dawn. Twist: ask @[${rivalName}] about the broken lock on the cellar hatch—the creatures inside are guarding stolen lanterns and a scared captive dog.`,
      tags: ['starter', 'session-1', 'hook'],
      status: 'active',
    },
  ];

  // Pick a simple, classic SRD monster pairing scaled to average party level
  let monsters: Array<{ name: string; cr: string; count: number }>;
  if (avgLevel <= 2) {
    monsters = [{ name: 'Goblin', cr: '1/4', count: Math.max(2, Math.min(5, levels.length)) }];
  } else if (avgLevel <= 4) {
    monsters = [
      { name: 'Hobgoblin', cr: '1/2', count: 1 },
      { name: 'Goblin', cr: '1/4', count: Math.max(2, Math.min(4, levels.length - 1)) },
    ];
  } else if (avgLevel <= 7) {
    monsters = [
      { name: 'Bugbear', cr: '1', count: 1 },
      { name: 'Goblin', cr: '1/4', count: Math.max(2, Math.min(4, levels.length)) },
    ];
  } else {
    monsters = [
      { name: 'Ogre', cr: '2', count: 1 },
      { name: 'Hobgoblin', cr: '1/2', count: Math.max(2, Math.min(4, levels.length - 1)) },
    ];
  }

  const monsterCrs = monsters.flatMap((m) => Array.from({ length: m.count }, () => m.cr));
  const diff = evaluateEncounterDifficulty(levels, monsterCrs);

  const encounter: GeneratedEncounter = {
    title: 'Ambush at the Old Mill',
    environment: 'Abandoned Watermill (Dim Light)',
    hook: `Flickering lantern light slips through the shutters outside ${locationTitle}.`,
    difficulty: diff.rating,
    adjustedXp: diff.adjustedXp,
    monsters,
  };

  return { entries, encounter };
}
