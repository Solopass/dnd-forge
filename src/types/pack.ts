import type { DeckDef } from '../engine/card-decks';
import type { RollTable } from '../engine/roll-tables';
import type { AbilityKey, RecoveryTrigger, SkillKey } from './core';

/** Pack format v1: the `pack.json` at the root of a pack repo. */
export const PACK_FORMAT_V1 = 'dnd-forge-pack@1';

export interface PackSubclassResourceRule {
  id: string;
  name: string;
  recovery: RecoveryTrigger;
  maxByLevel?: Record<number, number>;
  maxFlat?: number;
  minLevel?: number;
}

export interface PackSubclassDefinition {
  id: string;
  parentClass: string;
  name: string;
  summary?: string;
  imageUrl?: string;
  icon?: string;
  grantsByLevel?: Record<number, string[]>;
  bonusPreparedSpells?: Record<number, string[]>;
  resourcePools?: PackSubclassResourceRule[];
}

/** A whole class defined by a pack (`classes` in pack.json); same data as a built-in `ClassDefinition`. */
export interface PackClassDef {
  /** Class name as shown on sheets (matched case-insensitively). */
  name: string;
  imageUrl?: string;
  icon?: string;
  hitDie: 6 | 8 | 10 | 12;
  /** Slot progression for the sheet's spell slots. Default `none`. */
  casterProgression?: 'none' | 'full' | 'half' | 'half_up' | 'third' | 'pact';
  /** Ability the class casts with (spell DC and attack). */
  spellcastingAbility?: AbilityKey;
  primaryAbility?: AbilityKey;
  saveProficiencies?: AbilityKey[];
  /** Skill list the player picks from; the first `choose` are ticked on a new character. */
  skills?: { choose: number; from: SkillKey[] };
  /** Entity ids (pack ids as `<packId>:<slug>`) added to a new level-1 character. */
  startingEntityIds?: string[];
  /** Entity ids granted when the class reaches that level (`{ "3": ["<id>"] }`). */
  grantsByLevel?: Record<number, string[]>;
  /** Levels at which the class gains an Ability Score Improvement or feat (default 4, 8, 12, 16, 19). */
  featLevels?: number[];
  /** Subclass names offered at the subclass prompt (full subclasses come from `subclasses`). */
  subclasses?: { name: string; summary?: string }[];
  /** Class resource pools, same rule shape as a subclass's `resourcePools`. */
  resourcePools?: PackSubclassResourceRule[];
}

export interface PackManifest {
  format: typeof PACK_FORMAT_V1;
  /** Lower-case id, letters/digits/hyphens: used to namespace entity ids (`<id>:<slug>`). */
  id: string;
  name: string;
  version: string;
  author?: string;
  license?: string;
  ruleset?: '2014' | '2024' | 'any';
  description?: string;
  /** Ids of other packs this one builds on (informational: the app warns when one is missing). */
  requires: string[];
  /** File paths or globs (`*`, `**`) of content files. */
  content: string[];
  /** File paths or globs of character files. */
  characters: string[];
  /** Optional JSON file with campaign binder entries. */
  campaign?: string;
  /** Optional data-driven subclass definitions merged into Level-Up and resource sync. */
  subclasses?: PackSubclassDefinition[];
  /** Optional whole classes (hit die, slot progression, saves, skills, grants) merged into Level-Up and New Character. */
  classes?: PackClassDef[];
  /** Optional class spell list extensions (e.g. `{ artificer: ["cure-wounds", ...] }`). */
  spellLists?: Record<string, string[]>;
  /** Optional rollable tables (`{ name, formula?, rows: [{ weight?, text }] }`). */
  rollTables?: RollTable[];
  /** Optional card decks (`{ name, cards: ["name" | { name, text?, count? }] }`). */
  decks?: DeckDef[];
}

/** A pack that is installed in this browser (the Dexie `packs` table). */
export interface InstalledPack {
  id: string;
  name: string;
  version: string;
  /** `owner/repo` */
  repo: string;
  /** The ref the user asked for ("" = the repo's default, treated as main). */
  ref: string;
  /** Commit sha the files were read from, when GitHub could tell us. */
  sha?: string;
  license?: string;
  requires?: string[];
  entityCount?: number;
  installedAt: string;
  /** Installed for a campaign by the Live Table sync (pinned to the DM's commit); personal packs leave this unset. */
  managedByCampaign?: boolean;
  subclasses?: PackSubclassDefinition[];
  classes?: PackClassDef[];
  spellLists?: Record<string, string[]>;
  rollTables?: RollTable[];
  decks?: DeckDef[];
}
