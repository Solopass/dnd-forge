/**
 * Starting equipment, proficiencies and background kits for the 12 SRD classes.
 *
 * 2014 (SRD 5.1): the first choice of every option in the class's "Starting Equipment".
 * 2024 (SRD 5.2): option A (items plus gold).
 * 2014 kits: weapons, armor and shields use the hand-made `srd-wpn-*` / `srd-arm-*` entries (they carry
 * attack and AC rules); where one does not exist the JSON weapon `srd14-wpn-*` is the fallback.
 * 2024 kits: weapons, armor and shields are the SRD 5.2 entries `srd24-gear-*` (attack, mastery and AC
 * rules since the SRD data fix, `scripts/srd-data-fix.ts`). Packs, tools and loose gear use the
 * equipment JSON of the matching ruleset (`srd14-gear-*` / `srd24-gear-*`).
 */
import { Ruleset } from '../types/core';

export interface KitItem {
  id: string;
  quantity?: number;
}

export interface ClassKitData {
  equipment: KitItem[];
  /** Gold pieces that come with the equipment option (2024 option A). */
  gold: number;
  armor: string[];
  weapons: string[];
  tools: string[];
}

export interface BackgroundKit {
  equipment: KitItem[];
  gold: number;
  tools: string[];
}

const w = (slug: string, quantity?: number): KitItem => ({ id: `srd-wpn-${slug}`, ...(quantity ? { quantity } : {}) });
const w14 = (slug: string, quantity?: number): KitItem => ({ id: `srd14-wpn-${slug}`, ...(quantity ? { quantity } : {}) });
const a = (slug: string): KitItem => ({ id: `srd-arm-${slug}` });
/** 2024 weapon (`srd24-gear-<slug>`, a weapon with its mastery since the SRD data fix). */
const w24 = (slug: string, quantity?: number): KitItem => ({ id: `srd24-gear-${slug}`, ...(quantity ? { quantity } : {}) });
/** 2024 armor or shield (`srd24-gear-<slug>`, with its AC rule). Leather armors use their full SRD 5.2 names. */
const a24 = (slug: string): KitItem => ({ id: `srd24-gear-${slug === 'leather' || slug === 'studded-leather' ? `${slug}-armor` : slug}` });
const g14 =(slug: string, quantity?: number): KitItem => ({ id: `srd14-gear-${slug}`, ...(quantity ? { quantity } : {}) });
const g24 = (slug: string, quantity?: number): KitItem => ({ id: `srd24-gear-${slug}`, ...(quantity ? { quantity } : {}) });

const LIGHT = 'Light armor';
const MEDIUM = 'Medium armor';
const HEAVY = 'Heavy armor';
const SHIELDS = 'Shields';
const SIMPLE = 'Simple weapons';
const MARTIAL = 'Martial weapons';

export const SRD_CLASS_KITS: Record<string, Record<'2014' | '2024', ClassKitData>> = {
  Barbarian: {
    '2014': {
      equipment: [w('greataxe'), w('handaxe', 2), w('javelin', 4), g14('explorer-s-pack')],
      gold: 0,
      armor: [LIGHT, MEDIUM, SHIELDS],
      weapons: [SIMPLE, MARTIAL],
      tools: [],
    },
    '2024': {
      equipment: [w24('greataxe'), w24('handaxe', 4), g24('explorer-s-pack')],
      gold: 15,
      armor: [LIGHT, MEDIUM, SHIELDS],
      weapons: [SIMPLE, MARTIAL],
      tools: [],
    },
  },
  Bard: {
    '2014': {
      equipment: [w('rapier'), g14('diplomat-s-pack'), g14('lute'), a('leather'), w('dagger')],
      gold: 0,
      armor: [LIGHT],
      weapons: [SIMPLE, 'Hand crossbows', 'Longswords', 'Rapiers', 'Shortswords'],
      tools: ['Three musical instruments of your choice'],
    },
    '2024': {
      equipment: [a24('leather'), w24('dagger', 2), g24('lute'), g24('entertainer-s-pack')],
      gold: 19,
      armor: [LIGHT],
      weapons: [SIMPLE],
      tools: ['Three musical instruments of your choice'],
    },
  },
  Cleric: {
    '2014': {
      equipment: [w('mace'), a('scale-mail'), w('light-crossbow'), g14('crossbow-bolt', 20), g14('priest-s-pack'), a('shield'), g14('emblem')],
      gold: 0,
      armor: [LIGHT, MEDIUM, SHIELDS],
      weapons: [SIMPLE],
      tools: [],
    },
    '2024': {
      equipment: [a24('chain-shirt'), a24('shield'), w24('mace'), g24('emblem'), g24('priest-s-pack')],
      gold: 7,
      armor: [LIGHT, MEDIUM, SHIELDS],
      weapons: [SIMPLE],
      tools: [],
    },
  },
  Druid: {
    '2014': {
      equipment: [a('shield'), w14('scimitar'), a('leather'), g14('explorer-s-pack'), g14('sprig-of-mistletoe')],
      gold: 0,
      armor: [LIGHT, MEDIUM, 'Shields (non-metal)'],
      weapons: ['Clubs', 'Daggers', 'Darts', 'Javelins', 'Maces', 'Quarterstaffs', 'Scimitars', 'Sickles', 'Slings', 'Spears'],
      tools: ['Herbalism Kit'],
    },
    '2024': {
      equipment: [a24('leather'), a24('shield'), w24('sickle'), w24('quarterstaff'), g24('explorer-s-pack'), g24('herbalism-kit')],
      gold: 9,
      armor: [LIGHT, SHIELDS],
      weapons: [SIMPLE],
      tools: ['Herbalism Kit'],
    },
  },
  Fighter: {
    '2014': {
      equipment: [a('chain-mail'), w('longsword'), a('shield'), w('light-crossbow'), g14('crossbow-bolt', 20), g14('dungeoneer-s-pack')],
      gold: 0,
      armor: [LIGHT, MEDIUM, HEAVY, SHIELDS],
      weapons: [SIMPLE, MARTIAL],
      tools: [],
    },
    '2024': {
      equipment: [a24('chain-mail'), w24('greatsword'), w24('flail'), w24('javelin', 8), g24('dungeoneer-s-pack')],
      gold: 4,
      armor: [LIGHT, MEDIUM, HEAVY, SHIELDS],
      weapons: [SIMPLE, MARTIAL],
      tools: [],
    },
  },
  Monk: {
    '2014': {
      equipment: [w('shortsword'), g14('dungeoneer-s-pack'), w14('dart', 10)],
      gold: 0,
      armor: [],
      weapons: [SIMPLE, 'Shortswords'],
      tools: ['One type of artisan\'s tools or one musical instrument'],
    },
    '2024': {
      equipment: [w24('spear'), w24('dagger', 5), g24('explorer-s-pack')],
      gold: 11,
      armor: [],
      weapons: [SIMPLE, 'Martial weapons with the Light property'],
      tools: [],
    },
  },
  Paladin: {
    '2014': {
      equipment: [w('longsword'), a('shield'), w('javelin', 5), g14('priest-s-pack'), a('chain-mail'), g14('emblem')],
      gold: 0,
      armor: [LIGHT, MEDIUM, HEAVY, SHIELDS],
      weapons: [SIMPLE, MARTIAL],
      tools: [],
    },
    '2024': {
      equipment: [a24('chain-mail'), a24('shield'), w24('longsword'), w24('javelin', 6), g24('emblem'), g24('priest-s-pack')],
      gold: 9,
      armor: [LIGHT, MEDIUM, HEAVY, SHIELDS],
      weapons: [SIMPLE, MARTIAL],
      tools: [],
    },
  },
  Ranger: {
    '2014': {
      equipment: [a('scale-mail'), w('shortsword', 2), g14('dungeoneer-s-pack'), w('longbow'), g14('arrow', 20), g14('quiver')],
      gold: 0,
      armor: [LIGHT, MEDIUM, SHIELDS],
      weapons: [SIMPLE, MARTIAL],
      tools: [],
    },
    '2024': {
      equipment: [a24('studded-leather'), w24('scimitar'), w24('shortsword'), w24('longbow'), g24('arrows', 20), g24('quiver'), g24('sprig-of-mistletoe'), g24('explorer-s-pack')],
      gold: 7,
      armor: [LIGHT, MEDIUM, SHIELDS],
      weapons: [SIMPLE, MARTIAL],
      tools: [],
    },
  },
  Rogue: {
    '2014': {
      equipment: [w('rapier'), w('shortbow'), g14('quiver'), g14('arrow', 20), g14('burglar-s-pack'), a('leather'), w('dagger', 2), g14('thieves-tools')],
      gold: 0,
      armor: [LIGHT],
      weapons: [SIMPLE, 'Hand crossbows', 'Longswords', 'Rapiers', 'Shortswords'],
      tools: ["Thieves' Tools"],
    },
    '2024': {
      equipment: [a24('leather'), w24('dagger', 2), w24('shortsword'), w24('shortbow'), g24('arrows', 20), g24('quiver'), g24('thieves-tools'), g24('burglar-s-pack')],
      gold: 8,
      armor: [LIGHT],
      weapons: [SIMPLE, 'Martial weapons with the Finesse or Light property'],
      tools: ["Thieves' Tools"],
    },
  },
  Sorcerer: {
    '2014': {
      equipment: [w('light-crossbow'), g14('crossbow-bolt', 20), g14('component-pouch'), g14('dungeoneer-s-pack'), w('dagger', 2)],
      gold: 0,
      armor: [],
      weapons: ['Daggers', 'Darts', 'Slings', 'Quarterstaffs', 'Light crossbows'],
      tools: [],
    },
    '2024': {
      equipment: [w24('spear'), w24('dagger', 2), g24('crystal'), g24('dungeoneer-s-pack')],
      gold: 28,
      armor: [],
      weapons: [SIMPLE],
      tools: [],
    },
  },
  Warlock: {
    '2014': {
      equipment: [w('light-crossbow'), g14('crossbow-bolt', 20), g14('component-pouch'), g14('scholar-s-pack'), a('leather'), w('quarterstaff'), w('dagger', 2)],
      gold: 0,
      armor: [LIGHT],
      weapons: [SIMPLE],
      tools: [],
    },
    '2024': {
      equipment: [a24('leather'), w24('sickle'), w24('dagger', 2), g24('orb'), g24('book'), g24('scholar-s-pack')],
      gold: 15,
      armor: [LIGHT],
      weapons: [SIMPLE],
      tools: [],
    },
  },
  Wizard: {
    '2014': {
      equipment: [w('quarterstaff'), g14('component-pouch'), g14('scholar-s-pack'), g14('spellbook')],
      gold: 0,
      armor: [],
      weapons: ['Daggers', 'Darts', 'Slings', 'Quarterstaffs', 'Light crossbows'],
      tools: [],
    },
    '2024': {
      equipment: [w24('dagger', 2), w24('quarterstaff'), g24('robe'), g24('spellbook'), g24('scholar-s-pack')],
      gold: 5,
      armor: [],
      weapons: [SIMPLE],
      tools: [],
    },
  },
};

/**
 * Background equipment for the backgrounds that appear in the SRD (5.1: Acolyte; 5.2: Acolyte, Criminal,
 * Sage, Soldier). The other presets (Clan Crafter, Folk Hero, Noble, Outlander) are not SRD and get none.
 */
export const SRD_BACKGROUND_KITS: Record<string, Partial<Record<'2014' | '2024', BackgroundKit>>> = {
  Acolyte: {
    '2014': {
      equipment: [g14('emblem'), g14('block-of-incense', 5), g14('vestments'), g14('clothes-common'), g14('pouch')],
      gold: 15,
      tools: [],
    },
    '2024': {
      equipment: [g24('calligrapher-s-supplies'), g24('book'), g24('emblem'), g24('parchment', 10), g24('robe')],
      gold: 8,
      tools: ["Calligrapher's Supplies"],
    },
  },
  Criminal: {
    '2024': {
      equipment: [w24('dagger', 2), g24('thieves-tools'), g24('crowbar'), g24('pouch', 2), g24('clothes-traveler-s')],
      gold: 16,
      tools: ["Thieves' Tools"],
    },
  },
  Sage: {
    '2024': {
      equipment: [w24('quarterstaff'), g24('calligrapher-s-supplies'), g24('book'), g24('parchment', 8), g24('robe')],
      gold: 8,
      tools: ["Calligrapher's Supplies"],
    },
  },
  Soldier: {
    '2024': {
      equipment: [w24('spear'), w24('shortbow'), g24('arrows', 20), g24('healer-s-kit'), g24('quiver'), g24('clothes-traveler-s')],
      gold: 14,
      tools: ['One gaming set of your choice'],
    },
  },
};

export function classKitFor(className: string, ruleset: Ruleset): ClassKitData | undefined {
  if (ruleset !== '2014' && ruleset !== '2024') return undefined;
  return SRD_CLASS_KITS[className]?.[ruleset];
}

export function backgroundKitFor(backgroundName: string, ruleset: Ruleset): BackgroundKit | undefined {
  if (ruleset !== '2014' && ruleset !== '2024') return undefined;
  return SRD_BACKGROUND_KITS[backgroundName]?.[ruleset];
}
