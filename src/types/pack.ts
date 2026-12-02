import type { DeckDef } from '../engine/card-decks';
import type { RollTable } from '../engine/roll-tables';
import type { RecoveryTrigger } from './core';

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
  grantsByLevel?: Record<number, string[]>;
  bonusPreparedSpells?: Record<number, string[]>;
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
  spellLists?: Record<string, string[]>;
  rollTables?: RollTable[];
  decks?: DeckDef[];
}
