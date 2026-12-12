/**
 * Base class features of the 12 SRD classes by level, per ruleset.
 *
 * Values are ids from the built-in feature JSON: `srd14-ftr-<suffix>` (SRD 5.1, 2014) and
 * `srd24-ftr-<suffix>` (SRD 5.2, 2024). The JSON entries carry no class or level, so this table is
 * the mapping. Only base class features are listed: no subclass features (see
 * `buildSubclassGrantEntities`), no subclass-choice placeholders, no Ability Score Improvement /
 * Epic Boon rows, and no sub-options of a feature (fighting styles, invocations, metamagic options).
 * Artificer, Blood Hunter and pack / Free5e classes are not SRD and have no entry.
 */
import { Ruleset } from '../types/core';

export type SrdFeatureLevels = Record<number, string[]>;
export type SrdClassFeatureTable = Record<'2014' | '2024', SrdFeatureLevels>;

const T = (a: SrdFeatureLevels, b: SrdFeatureLevels): SrdClassFeatureTable => ({ '2014': a, '2024': b });

export const SRD_CLASS_FEATURES: Record<string, SrdClassFeatureTable> = {
  Barbarian: T(
    {
      1: ['rage', 'unarmored-defense'],
      2: ['reckless-attack', 'danger-sense'],
      5: ['extra-attack', 'fast-movement'],
      7: ['feral-instinct'],
      9: ['brutal-critical-1-die'],
      11: ['relentless-rage'],
      13: ['brutal-critical-2-dice'],
      15: ['persistent-rage'],
      17: ['brutal-critical-3-dice'],
      18: ['indomitable-might'],
      20: ['primal-champion'],
    },
    {
      1: ['rage', 'unarmored-defense', 'weapon-mastery'],
      2: ['danger-sense', 'reckless-attack'],
      3: ['primal-knowledge'],
      5: ['extra-attack', 'fast-movement'],
      7: ['feral-instinct', 'instinctive-pounce'],
      9: ['brutal-strike'],
      11: ['relentless-rage'],
      13: ['improved-brutal-strike'],
      15: ['persistent-rage'],
      17: ['improved-brutal-strike-2'],
      18: ['indomitable-might'],
      20: ['primal-champion'],
    }
  ),
  Bard: T(
    {
      1: ['spellcasting-bard', 'bardic-inspiration-d6'],
      2: ['jack-of-all-trades', 'song-of-rest-d6'],
      3: ['expertise'],
      5: ['bardic-inspiration-d8', 'font-of-inspiration'],
      6: ['countercharm'],
      9: ['song-of-rest-d8'],
      10: ['bardic-inspiration-d10', 'expertise-2', 'magical-secrets'],
      13: ['song-of-rest-d10'],
      14: ['magical-secrets-2', 'peerless-skill'],
      15: ['bardic-inspiration-d12'],
      17: ['song-of-rest-d12'],
      18: ['magical-secrets-3'],
      20: ['superior-inspiration'],
    },
    {
      1: ['bardic-inspiration', 'spellcasting'],
      2: ['expertise', 'jack-of-all-trades'],
      5: ['font-of-inspiration'],
      7: ['countercharm'],
      10: ['magical-secrets'],
      18: ['superior-inspiration'],
      20: ['words-of-creation'],
    }
  ),
  Cleric: T(
    {
      1: ['spellcasting-cleric'],
      2: ['channel-divinity-1-rest', 'channel-divinity-turn-undead'],
      5: ['destroy-undead-cr-1-2-or-below'],
      6: ['channel-divinity-2-rest'],
      8: ['destroy-undead-cr-1-or-below'],
      10: ['divine-intervention'],
      11: ['destroy-undead-cr-2-or-below'],
      14: ['destroy-undead-cr-3-or-below'],
      17: ['destroy-undead-cr-4-or-below'],
      18: ['channel-divinity-3-rest'],
      20: ['divine-intervention-improvement'],
    },
    {
      1: ['spellcasting-2', 'divine-order'],
      2: ['channel-divinity'],
      5: ['sear-undead'],
      7: ['blessed-strikes'],
      10: ['divine-intervention'],
      14: ['improved-blessed-strikes'],
      20: ['greater-divine-intervention'],
    }
  ),
  Druid: T(
    {
      1: ['spellcasting-druid', 'druidic'],
      2: ['wild-shape-cr-1-4-or-below-no-flying-or-swim-speed'],
      4: ['wild-shape-cr-1-2-or-below-no-flying-speed'],
      8: ['wild-shape-cr-1-or-below'],
      18: ['timeless-body', 'beast-spells'],
      20: ['archdruid'],
    },
    {
      1: ['spellcasting-3', 'druidic', 'primal-order'],
      2: ['wild-shape', 'wild-companion'],
      5: ['wild-resurgence'],
      7: ['elemental-fury'],
      15: ['improved-elemental-fury'],
      18: ['beast-spells'],
      20: ['archdruid'],
    }
  ),
  Fighter: T(
    {
      1: ['fighting-style', 'second-wind'],
      2: ['action-surge-1-use'],
      5: ['extra-attack-2'],
      9: ['indomitable-1-use'],
      11: ['extra-attack-2-2'],
      13: ['indomitable-2-uses'],
      17: ['action-surge-2-uses', 'indomitable-3-uses'],
      20: ['extra-attack-3'],
    },
    {
      1: ['fighting-style', 'second-wind', 'weapon-mastery-2'],
      2: ['action-surge', 'tactical-mind'],
      5: ['extra-attack-2', 'tactical-shift'],
      9: ['indomitable', 'tactical-master'],
      11: ['two-extra-attacks'],
      13: ['studied-attacks'],
      20: ['three-extra-attacks'],
    }
  ),
  Monk: T(
    {
      1: ['unarmored-defense-2', 'martial-arts'],
      2: ['ki', 'unarmored-movement'],
      3: ['deflect-missiles'],
      4: ['slow-fall'],
      5: ['extra-attack-4', 'stunning-strike'],
      6: ['ki-empowered-strikes'],
      7: ['evasion', 'stillness-of-mind'],
      9: ['unarmored-movement-2'],
      10: ['purity-of-body'],
      13: ['tongue-of-the-sun-and-moon'],
      14: ['diamond-soul'],
      15: ['timeless-body-2'],
      18: ['empty-body'],
      20: ['perfect-self'],
    },
    {
      1: ['martial-arts', 'unarmored-defense-2'],
      2: ['monk-s-focus', 'unarmored-movement', 'uncanny-metabolism', 'deflect-attacks'],
      4: ['slow-fall'],
      5: ['extra-attack-3', 'stunning-strike'],
      6: ['empowered-strikes'],
      7: ['evasion'],
      9: ['acrobatic-movement'],
      10: ['heightened-focus', 'self-restoration'],
      13: ['deflect-energy'],
      14: ['disciplined-survivor'],
      15: ['perfect-focus'],
      18: ['superior-defense'],
      20: ['body-and-mind'],
    }
  ),
  Paladin: T(
    {
      1: ['divine-sense', 'lay-on-hands'],
      2: ['fighting-style-2', 'spellcasting-paladin', 'divine-smite'],
      3: ['divine-health', 'channel-divinity'],
      5: ['extra-attack-5'],
      6: ['aura-of-protection'],
      10: ['aura-of-courage'],
      11: ['improved-divine-smite'],
      14: ['cleansing-touch'],
      18: ['aura-improvements'],
    },
    {
      1: ['lay-on-hands', 'spellcasting-4', 'weapon-mastery-3'],
      2: ['fighting-style-2', 'paladin-s-smite'],
      3: ['channel-divinity-2'],
      5: ['extra-attack-4', 'faithful-steed'],
      6: ['aura-of-protection'],
      9: ['abjure-foes'],
      10: ['aura-of-courage'],
      11: ['radiant-strikes'],
      14: ['restoring-touch'],
      18: ['aura-expansion'],
    }
  ),
  Ranger: T(
    {
      1: ['favored-enemy-1-type', 'natural-explorer-1-terrain-type'],
      2: ['fighting-style-3', 'spellcasting-ranger'],
      3: ['primeval-awareness'],
      5: ['extra-attack-6'],
      6: ['favored-enemy-2-types', 'natural-explorer-2-terrain-types'],
      8: ['land-s-stride-2'],
      10: ['natural-explorer-3-terrain-types', 'hide-in-plain-sight'],
      14: ['favored-enemy-3-enemies', 'vanish'],
      18: ['feral-senses'],
      20: ['foe-slayer'],
    },
    {
      1: ['spellcasting-5', 'favored-enemy', 'weapon-mastery-4'],
      2: ['deft-explorer', 'fighting-style-3'],
      5: ['extra-attack-5'],
      6: ['roving'],
      9: ['expertise-2'],
      10: ['tireless'],
      13: ['relentless-hunter'],
      14: ['nature-s-veil'],
      17: ['precise-hunter'],
      18: ['feral-senses'],
      20: ['foe-slayer'],
    }
  ),
  Rogue: T(
    {
      1: ['expertise-3', 'sneak-attack', 'thieves-cant'],
      2: ['cunning-action'],
      5: ['uncanny-dodge'],
      6: ['expertise-4'],
      7: ['evasion-2'],
      11: ['reliable-talent'],
      14: ['blindsense'],
      15: ['slippery-mind'],
      18: ['elusive'],
      20: ['stroke-of-luck'],
    },
    {
      1: ['expertise-3', 'sneak-attack', 'thieves-cant', 'weapon-mastery-5'],
      2: ['cunning-action'],
      3: ['steady-aim'],
      5: ['cunning-strike', 'uncanny-dodge'],
      6: ['expertise-3'],
      7: ['evasion-2', 'reliable-talent'],
      11: ['improved-cunning-strike'],
      14: ['devious-strikes'],
      15: ['slippery-mind'],
      18: ['elusive'],
      20: ['stroke-of-luck'],
    }
  ),
  Sorcerer: T(
    {
      1: ['spellcasting-sorcerer'],
      2: ['font-of-magic'],
      3: ['metamagic'],
      10: ['metamagic-2'],
      17: ['metamagic-3'],
      20: ['sorcerous-restoration'],
    },
    {
      1: ['spellcasting-6', 'innate-sorcery'],
      2: ['font-of-magic', 'metamagic'],
      5: ['sorcerous-restoration'],
      7: ['sorcery-incarnate'],
      20: ['arcane-apotheosis'],
    }
  ),
  Warlock: T(
    {
      1: ['pact-magic'],
      2: ['eldritch-invocations'],
      3: ['pact-boon'],
      11: ['mystic-arcanum-6th-level'],
      13: ['mystic-arcanum-7th-level'],
      15: ['mystic-arcanum-8th-level'],
      17: ['mystic-arcanum-9th-level'],
      20: ['eldritch-master'],
    },
    {
      1: ['eldritch-invocations', 'pact-magic'],
      2: ['magical-cunning'],
      9: ['contact-patron'],
      11: ['mystic-arcanum'],
      20: ['eldritch-master'],
    }
  ),
  Wizard: T(
    {
      1: ['spellcasting-wizard', 'arcane-recovery'],
      18: ['spell-mastery'],
      20: ['signature-spell'],
    },
    {
      1: ['spellcasting-7', 'ritual-adept', 'arcane-recovery'],
      2: ['scholar'],
      5: ['memorize-spell'],
      18: ['spell-mastery'],
      20: ['signature-spells'],
    }
  ),
};

const ID_PREFIX: Record<'2014' | '2024', string> = { '2014': 'srd14-ftr-', '2024': 'srd24-ftr-' };

function table(className: string, ruleset: Ruleset): SrdFeatureLevels | undefined {
  const row = SRD_CLASS_FEATURES[className];
  if (!row) return undefined;
  if (ruleset === '2014' || ruleset === '2024') return row[ruleset];
  return undefined;
}

/** Full ids of the SRD base class features a class gains from level `from` to `to` (inclusive), in level order. */
export function srdClassFeatureIds(className: string, ruleset: Ruleset, from: number, to: number): string[] {
  const levels = table(className, ruleset);
  if (!levels || (ruleset !== '2014' && ruleset !== '2024')) return [];
  const out: string[] = [];
  for (const lvl of Object.keys(levels).map(Number).sort((a, b) => a - b)) {
    if (lvl < from || lvl > to) continue;
    for (const suffix of levels[lvl] ?? []) out.push(`${ID_PREFIX[ruleset]}${suffix}`);
  }
  return out;
}

let reverseIndex: Map<string, string> | null = null;

/** Class an SRD feature id belongs to (`srd14-ftr-rage` -> `Barbarian`), or undefined. */
export function srdFeatureClass(id: string): string | undefined {
  if (!reverseIndex) {
    reverseIndex = new Map();
    for (const [cls, row] of Object.entries(SRD_CLASS_FEATURES)) {
      for (const ruleset of ['2014', '2024'] as const) {
        for (const suffixes of Object.values(row[ruleset])) {
          for (const s of suffixes) reverseIndex.set(`${ID_PREFIX[ruleset]}${s}`, cls);
        }
      }
    }
  }
  return reverseIndex.get(id);
}

/** True for ids that come from the built-in SRD class feature JSON. */
export function isSrdClassFeatureId(id: string): boolean {
  return id.startsWith('srd14-ftr-') || id.startsWith('srd24-ftr-');
}

// Features that replace an earlier row under another name ("Two Extra Attacks" replaces "Extra Attack").
const KEY_ALIASES: Record<string, string> = {
  'two extra attacks': 'extra attack',
  'three extra attacks': 'extra attack',
  "paladin's smite": 'divine smite',
};

// Rows that stack instead of replacing one another.
const STACKING_KEYS = new Set(['mystic arcanum']);

/**
 * Name key used to avoid duplicates: lower case, without "(d6)", "(2 dice)" or "(CR 1/4 ...)" tails or
 * a "Spellcasting: Bard" style suffix, with aliases folded. "Rage" and "Rage" match; "Brutal Critical
 * (1 die)" and "Brutal Critical (2 dice)" match.
 */
export function featureKey(name: string): string {
  const base = name
    .replace(/\s*\(.*$/, '')
    .replace(/\s*:.*$/, '')
    .replace(/[’]/g, "'")
    .trim()
    .toLowerCase();
  return KEY_ALIASES[base] ?? base;
}

export function featureStacks(name: string): boolean {
  return STACKING_KEYS.has(featureKey(name));
}

// Rows each class has its own copy of (a multiclass character gets Wizard's Spellcasting as well as Bard's).
const PER_CLASS_KEYS = new Set(['spellcasting', 'fighting style', 'expertise']);

export function featurePerClass(name: string): boolean {
  return PER_CLASS_KEYS.has(featureKey(name));
}

/** The class level at which an SRD base class feature (full entity id) is gained, or undefined when the table does not list it. */
export function srdFeatureLevel(className: string, ruleset: Ruleset, entityId: string): number | undefined {
  const levels = table(className, ruleset);
  if (!levels || (ruleset !== '2014' && ruleset !== '2024')) return undefined;
  for (const lvl of Object.keys(levels).map(Number)) {
    if ((levels[lvl] ?? []).some((suffix) => `${ID_PREFIX[ruleset]}${suffix}` === entityId)) return lvl;
  }
  return undefined;
}
