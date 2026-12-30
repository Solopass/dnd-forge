import { ledgerEntries } from './ability-ledger';
import { proficiencyEntries } from './proficiency-ledger';
import { ClassLevel, FeatChoices, RawCharacterState, ResourcePool } from '../types/character';
import { CompendiumEntity } from '../types/compendium';
import { AbilityKey, Ruleset, SkillKey } from '../types/core';
import { InstalledPack, PackClassDef, PackSubclassResourceRule } from '../types/pack';
import { BACKGROUND_PRESETS, SPECIES_PRESETS } from './backgrounds';
import { getEditionRule } from './edition-rules';
import { carriedCurrent, computeAbilityModifier, createBlankCharacter, syncSpellSlotPools } from './rules-math';
import { FREE5E_CLASS_DEFS } from './free5e-classes';
import { BUILTIN_CONTENT_PACKS } from './srd-packs';
import {
  featureKey,
  featureStacks,
  featurePerClass,
  isSrdClassFeatureId,
  srdClassFeatureIds,
  srdFeatureClass,
  srdFeatureLevel,
} from './srd-class-features';
import { computeSpellLimits } from './spell-limits';
import { perLevelHpBonus } from './hp-bonus';
import { explainFixedMaxHp } from './max-hp';
import { applyFeat } from './feat-choices';
import type { ItemSource } from './item-sources';
import { backgroundKitFor, classKitFor, KitItem } from './srd-starting-kits';

export interface SubclassPreset {
  name: string;
  summary: string;
  imageUrl?: string;
  icon?: string;
  bonusEntityIds?: string[];
}

export interface ClassDefinition {
  className: string;
  imageUrl?: string;
  icon?: string;
  hitDie: 6 | 8 | 10 | 12;
  casterProgression: ClassLevel['casterProgression'];
  /** Ability the class casts with; stamped on the sheet's `ClassLevel`. */
  spellcastingAbility?: AbilityKey;
  primaryAbility: AbilityKey;
  saveProficiencies: AbilityKey[];
  recommendedArray: Record<AbilityKey, number>;
  defaultSkills: SkillKey[];
  unarmoredDefense?: { extraAbility: AbilityKey; label: string; noShield?: boolean };
  startingEntityIds: string[];
  subclassPresets: SubclassPreset[];
  /** Entity ids granted when the class reaches a level (pack classes, and the hand-made feats with activities for SRD classes). */
  grantsByLevel?: Record<number, string[]>;
  /** Levels with an Ability Score Improvement or feat; absent = 4, 8, 12, 16, 19 (see `featLevelsFor` in feats.ts). */
  featLevels?: number[];
  /** `ruleset` picks the SRD 5.1 or 5.2 numbers where they differ; pack and Free5e classes ignore it. */
  resourcePoolsForLevel: (level: number, abilities?: Record<AbilityKey, number>, ruleset?: Ruleset) => ResourcePool[];
}

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;

const SRD_SPELL_LIST_CLASSES = [
  'artificer',
  'bard',
  'cleric',
  'druid',
  'paladin',
  'ranger',
  'sorcerer',
  'warlock',
  'wizard',
] as const;

/**
 * Extracts normalized SRD spell-list class names (e.g. "Wizard (Evocation)" -> "wizard",
 * "Eldritch Knight" / "Arcane Trickster" -> "wizard"). Returns an empty set for classes that have
 * no known spell list, so callers can fall back to showing all level-eligible spells. Artificer is
 * listed even though the SRD has no Artificer spells, so it is filtered instead of shown everything.
 */
export function extractSrdSpellcasterClasses(classNames: string[]): Set<string> {
  const out = new Set<string>();
  for (const raw of classNames) {
    const lower = raw.toLowerCase();
    for (const srdCls of SRD_SPELL_LIST_CLASSES) {
      if (lower.includes(srdCls)) out.add(srdCls);
    }
    if (lower.includes('eldritch knight') || lower.includes('arcane trickster')) {
      out.add('wizard');
    }
  }
  return out;
}

export function buildPackSpellListIndex(installedPacks: InstalledPack[] = []): Map<string, Set<string>> {
  const index = new Map<string, Set<string>>();
  for (const pack of installedPacks) {
    if (!pack.spellLists) continue;
    for (const [clsKey, spells] of Object.entries(pack.spellLists)) {
      const normClass = clsKey.trim().toLowerCase();
      if (!normClass) continue;
      let set = index.get(normClass);
      if (!set) {
        set = new Set<string>();
        index.set(normClass, set);
      }
      for (const s of spells) {
        const clean = s.trim().toLowerCase();
        if (clean) set.add(clean);
      }
    }
  }
  return index;
}

/**
 * True when a spell may be offered to a character whose classes map to `classSet`
 * (see extractSrdSpellcasterClasses). A spell with no class info never matches a non-empty class
 * set unless a pack's `spellLists` extension includes it; an empty set matches everything.
 */
export function spellOnClassList(
  spell: { id?: string; name?: string; classes?: string[] },
  classSet: Set<string>,
  packSpellIndex?: Map<string, Set<string>>
): boolean {
  if (classSet.size === 0) return true;
  if (spell.classes?.some((c) => classSet.has(c.toLowerCase()))) return true;
  if (packSpellIndex && packSpellIndex.size > 0) {
    const idLower = spell.id?.toLowerCase() ?? '';
    const slugLower = (spell.name ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const nameLower = spell.name?.trim().toLowerCase() ?? '';
    for (const cls of classSet) {
      const entries = packSpellIndex.get(cls);
      if (!entries) continue;
      if (
        (idLower && entries.has(idLower)) ||
        (slugLower && entries.has(slugLower)) ||
        (nameLower && entries.has(nameLower))
      ) {
        return true;
      }
    }
  }
  return false;
}

export const CLASS_DEFINITIONS: ClassDefinition[] = [
  {
    className: 'Artificer',
    hitDie: 8,
    casterProgression: 'half_up',
    spellcastingAbility: 'int',
    primaryAbility: 'int',
    saveProficiencies: ['con', 'int'],
    recommendedArray: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 },
    defaultSkills: ['arcana', 'investigation'],
    startingEntityIds: ['srd-arm-scale-mail', 'srd-arm-shield', 'srd-wpn-light-crossbow', 'srd-spell-fire-bolt', 'srd-spell-cure-wounds', 'srd-spell-faerie-fire'],
    subclassPresets: [
      { name: 'Armorer', summary: 'Arcane Armor, Thunder Gauntlets & Defensive Field.' },
      { name: 'Battle Smith', summary: 'Steel Defender companion & INT-based weapon attacks.' },
    ],
    resourcePoolsForLevel: (level) =>
      level >= 3
        ? [{ id: 'auto_class_defensive_field', name: 'Defensive Field', current: Math.max(2, Math.ceil(level / 2)), max: Math.max(2, Math.ceil(level / 2)), recovery: 'long_rest', isAutoClassPool: true }]
        : [],
  },
  {
    className: 'Barbarian',
    hitDie: 12,
    casterProgression: 'none',
    primaryAbility: 'str',
    saveProficiencies: ['str', 'con'],
    recommendedArray: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 },
    defaultSkills: ['athletics', 'perception'],
    unarmoredDefense: { extraAbility: 'con', label: 'Unarmored Defense (CON)' },
    startingEntityIds: [],
    grantsByLevel: { 1: ['srd-feat-rage'] },
    subclassPresets: [
      { name: 'Path of the Berserker', summary: 'Frenzy bonus-action attacks & Mindless Rage.' },
      { name: 'Path of the Totem Warrior', summary: 'Bear/Eagle/Wolf totem resistances and aura.', bonusEntityIds: ['srd-sub-totem-spirit'] },
    ],
    resourcePoolsForLevel: (level, _abilities, ruleset) => {
      // SRD 5.1: unlimited at 20. SRD 5.2: 6.
      const rages =
        level >= 20 && getEditionRule('barbarianLevel20RagesUnlimited', ruleset)
          ? 99
          : level >= 17 ? 6 : level >= 12 ? 5 : level >= 6 ? 4 : level >= 3 ? 3 : 2;
      return [{ id: 'auto_class_rage', name: 'Rage', current: rages, max: rages, recovery: 'long_rest', isAutoClassPool: true }];
    },
  },
  {
    className: 'Bard',
    hitDie: 8,
    casterProgression: 'full',
    spellcastingAbility: 'cha',
    primaryAbility: 'cha',
    saveProficiencies: ['dex', 'cha'],
    recommendedArray: { str: 8, dex: 14, con: 13, int: 10, wis: 12, cha: 15 },
    defaultSkills: ['performance', 'persuasion', 'deception'],
    startingEntityIds: ['srd-spell-vicious-mockery', 'srd-spell-healing-word', 'srd-spell-faerie-fire'],
    grantsByLevel: { 1: ['srd-feat-bardic-inspiration'] },
    subclassPresets: [
      { name: 'College of Lore', summary: 'Cutting Words & extra Magical Secrets.', bonusEntityIds: ['srd-sub-cutting-words'] },
      { name: 'College of Valor', summary: 'Medium armor, shields, martial weapons & Extra Attack.' },
    ],
    resourcePoolsForLevel: (level, abilities) => {
      const chaMod = abilities ? Math.max(1, computeAbilityModifier(abilities.cha)) : 3;
      return [{
        id: 'auto_class_bardic_insp',
        name: 'Bardic Inspiration',
        current: chaMod,
        max: chaMod,
        recovery: level >= 5 ? 'short_rest' : 'long_rest',
        isAutoClassPool: true,
      }];
    },
  },
  {
    className: 'Blood Hunter',
    hitDie: 10,
    casterProgression: 'pact',
    primaryAbility: 'dex',
    saveProficiencies: ['dex', 'int'],
    recommendedArray: { str: 10, dex: 15, con: 14, int: 13, wis: 12, cha: 8 },
    defaultSkills: ['acrobatics', 'investigation'],
    startingEntityIds: ['srd-arm-studded-leather', 'srd-wpn-rapier', 'srd-wpn-light-crossbow'],
    subclassPresets: [
      { name: 'Order of the Ghostslayer', summary: 'Radiant Rite & Curse Specialist.' },
      { name: 'Order of the Profane Soul', summary: 'Pact Magic casting & Rite Focus.' },
    ],
    resourcePoolsForLevel: (level) => [
      { id: 'auto_class_blood_maledict', name: 'Blood Maledict', current: level >= 17 ? 4 : level >= 13 ? 3 : level >= 6 ? 2 : 1, max: level >= 17 ? 4 : level >= 13 ? 3 : level >= 6 ? 2 : 1, recovery: 'short_rest', isAutoClassPool: true },
    ],
  },
  {
    className: 'Cleric',
    hitDie: 8,
    casterProgression: 'full',
    spellcastingAbility: 'wis',
    primaryAbility: 'wis',
    saveProficiencies: ['wis', 'cha'],
    recommendedArray: { str: 13, dex: 10, con: 14, int: 8, wis: 15, cha: 12 },
    defaultSkills: ['insight', 'religion'],
    startingEntityIds: ['srd-spell-sacred-flame', 'srd-spell-guidance', 'srd-spell-bless', 'srd-spell-guiding-bolt', 'srd-spell-healing-word'],
    grantsByLevel: { 2: ['srd-feat-channel-divinity'] },
    subclassPresets: [
      { name: 'Life Domain', summary: 'Heavy armor, Disciple of Life (+2+lvl healing) & Preserve Life.', bonusEntityIds: ['srd-sub-disciple-of-life', 'srd-spell-bless', 'srd-spell-cure-wounds'] },
      { name: 'Light Domain', summary: 'Warding Flare & Radiance of the Dawn.', bonusEntityIds: ['srd-sub-radiance-of-dawn', 'srd-spell-burning-hands', 'srd-spell-faerie-fire', 'srd-spell-scorching-ray', 'srd-spell-fireball'] },
    ],
    resourcePoolsForLevel: (level, _abilities, ruleset) => {
      if (level < 2) return [];
      // SRD 5.1: 1 / 2 / 3. SRD 5.2: 2 / 3 / 4.
      const cd = (level >= 18 ? 3 : level >= 6 ? 2 : 1) + getEditionRule('clericChannelDivinityBonus', ruleset);
      return [{ id: 'auto_class_channel_divinity', name: 'Channel Divinity', current: cd, max: cd, recovery: 'short_rest', isAutoClassPool: true }];
    },
  },
  {
    className: 'Druid',
    hitDie: 8,
    casterProgression: 'full',
    spellcastingAbility: 'wis',
    primaryAbility: 'wis',
    saveProficiencies: ['int', 'wis'],
    recommendedArray: { str: 8, dex: 13, con: 14, int: 12, wis: 15, cha: 10 },
    defaultSkills: ['nature', 'perception'],
    startingEntityIds: ['srd-spell-guidance', 'srd-spell-cure-wounds', 'srd-spell-faerie-fire'],
    grantsByLevel: { 2: ['srd-feat-wild-shape'] },
    subclassPresets: [
      { name: 'Circle of the Land', summary: 'Natural Recovery & Circle Spells.' },
      { name: 'Circle of the Moon', summary: 'Combat Wild Shape (bonus action, higher CR beasts).' },
    ],
    resourcePoolsForLevel: (level, _abilities, ruleset) => {
      if (level < 2) return [];
      // SRD 5.1: 2. SRD 5.2: 2, then 3 at level 6 and 4 at level 17.
      const uses = getEditionRule('druidWildShapeScales', ruleset) ? (level >= 17 ? 4 : level >= 6 ? 3 : 2) : 2;
      return [{ id: 'auto_class_wild_shape', name: 'Wild Shape', current: uses, max: uses, recovery: 'short_rest', isAutoClassPool: true }];
    },
  },
  {
    className: 'Fighter',
    hitDie: 10,
    casterProgression: 'none',
    primaryAbility: 'str',
    saveProficiencies: ['str', 'con'],
    recommendedArray: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 },
    defaultSkills: ['athletics', 'intimidation'],
    startingEntityIds: [],
    grantsByLevel: { 1: ['srd-feat-second-wind'], 2: ['srd-feat-action-surge'] },
    featLevels: [4, 6, 8, 12, 14, 16, 19],
    subclassPresets: [
      { name: 'Champion', summary: 'Improved Critical (19–20) & Remarkable Athlete.', bonusEntityIds: ['srd-sub-improved-critical'] },
    ],
    resourcePoolsForLevel: (level, _abilities, ruleset) => {
      // SRD 5.1: 1. SRD 5.2: 2, then 3 at level 4 and 4 at level 10.
      const wind = getEditionRule('fighterSecondWindScales', ruleset) ? (level >= 10 ? 4 : level >= 4 ? 3 : 2) : 1;
      const pools: ResourcePool[] = [
        { id: 'auto_class_second_wind', name: 'Second Wind', current: wind, max: wind, recovery: 'short_rest', isAutoClassPool: true },
      ];
      if (level >= 2) {
        const surge = level >= 17 ? 2 : 1;
        pools.push({ id: 'auto_class_action_surge', name: 'Action Surge', current: surge, max: surge, recovery: 'short_rest', isAutoClassPool: true });
      }
      return pools;
    },
  },
  {
    className: 'Monk',
    hitDie: 8,
    casterProgression: 'none',
    primaryAbility: 'dex',
    saveProficiencies: ['str', 'dex'],
    recommendedArray: { str: 8, dex: 15, con: 13, int: 10, wis: 14, cha: 12 },
    defaultSkills: ['acrobatics', 'stealth'],
    unarmoredDefense: { extraAbility: 'wis', label: 'Unarmored Defense (WIS)', noShield: true },
    startingEntityIds: [],
    grantsByLevel: { 2: ['srd-feat-flurry-of-blows'] },
    subclassPresets: [
      { name: 'Way of the Open Hand', summary: 'Open Hand Technique (knock prone / push on Flurry).' },
      { name: 'Way of Shadow', summary: 'Shadow Arts spells & Shadow Step teleport.', bonusEntityIds: ['srd-sub-shadow-step'] },
    ],
    resourcePoolsForLevel: (level) =>
      level >= 2
        ? [{ id: 'auto_class_ki', name: 'Focus / Ki Points', current: level, max: level, recovery: 'short_rest', isAutoClassPool: true }]
        : [],
  },
  {
    className: 'Paladin',
    hitDie: 10,
    casterProgression: 'half',
    spellcastingAbility: 'cha',
    primaryAbility: 'str',
    saveProficiencies: ['wis', 'cha'],
    recommendedArray: { str: 15, dex: 10, con: 13, int: 8, wis: 12, cha: 14 },
    defaultSkills: ['athletics', 'persuasion'],
    startingEntityIds: ['srd-spell-bless', 'srd-spell-cure-wounds'],
    grantsByLevel: { 1: ['srd-feat-lay-on-hands'], 2: ['srd-feat-divine-smite'], 3: ['srd-feat-channel-divinity'] },
    subclassPresets: [
      { name: 'Oath of Devotion', summary: 'Sacred Weapon (+CHA to hit) & Turn the Unholy.', bonusEntityIds: ['srd-sub-sacred-weapon'] },
      { name: 'Oath of Vengeance', summary: 'Vow of Enmity (advantage) & Misty Step.', bonusEntityIds: ['srd-sub-vow-of-enmity', 'srd-spell-hunters-mark', 'srd-spell-misty-step', 'srd-spell-hold-person', 'srd-spell-haste'] },
    ],
    resourcePoolsForLevel: (level, _abilities, ruleset) => {
      const pools: ResourcePool[] = [
        { id: 'auto_class_lay_on_hands', name: 'Lay on Hands (HP Pool)', current: level * 5, max: level * 5, recovery: 'long_rest', isAutoClassPool: true },
      ];
      if (level >= 3) {
        // SRD 5.1: 1. SRD 5.2: 2, then 3 at level 11.
        const cd = getEditionRule('paladinChannelDivinityScales', ruleset) ? (level >= 11 ? 3 : 2) : 1;
        pools.push({ id: 'auto_class_channel_divinity', name: 'Channel Divinity', current: cd, max: cd, recovery: 'short_rest', isAutoClassPool: true });
      }
      return pools;
    },
  },
  {
    className: 'Ranger',
    hitDie: 10,
    casterProgression: 'half',
    spellcastingAbility: 'wis',
    primaryAbility: 'dex',
    saveProficiencies: ['str', 'dex'],
    recommendedArray: { str: 10, dex: 15, con: 13, int: 8, wis: 14, cha: 12 },
    defaultSkills: ['perception', 'stealth', 'survival'],
    startingEntityIds: ['srd-spell-hunters-mark', 'srd-spell-cure-wounds'],
    subclassPresets: [
      { name: 'Hunter', summary: 'Colossus Slayer (+1d8) or Horde Breaker.' },
      { name: 'Gloom Stalker', summary: 'Dread Ambusher (+WIS to Init, extra opening attack) & Umbral Sight.', bonusEntityIds: ['srd-sub-dread-ambusher'] },
    ],
    resourcePoolsForLevel: () => [],
  },
  {
    className: 'Rogue',
    hitDie: 8,
    casterProgression: 'none',
    primaryAbility: 'dex',
    saveProficiencies: ['dex', 'int'],
    recommendedArray: { str: 8, dex: 15, con: 13, int: 14, wis: 12, cha: 10 },
    defaultSkills: ['acrobatics', 'sleight_of_hand', 'stealth', 'perception'],
    startingEntityIds: [],
    grantsByLevel: { 1: ['srd-feat-sneak-attack'], 2: ['srd-feat-cunning-action'] },
    featLevels: [4, 8, 10, 12, 16, 19],
    subclassPresets: [
      { name: 'Thief', summary: 'Fast Hands bonus-action Sleight of Hand / Use Object.' },
      { name: 'Assassin', summary: 'Assassinate (advantage & auto-crit vs surprised foes).' },
    ],
    resourcePoolsForLevel: () => [],
  },
  {
    className: 'Sorcerer',
    hitDie: 6,
    casterProgression: 'full',
    spellcastingAbility: 'cha',
    primaryAbility: 'cha',
    saveProficiencies: ['con', 'cha'],
    recommendedArray: { str: 8, dex: 13, con: 14, int: 10, wis: 12, cha: 15 },
    defaultSkills: ['arcana', 'persuasion'],
    startingEntityIds: ['srd-spell-fire-bolt', 'srd-spell-mage-hand', 'srd-spell-magic-missile', 'srd-spell-shield', 'srd-spell-mage-armor'],
    subclassPresets: [
      { name: 'Draconic Bloodline', summary: 'Draconic Resilience (13 + DEX AC) & +1 HP/level.', bonusEntityIds: ['srd-sub-draconic-resilience'] },
      { name: 'Wild Magic', summary: 'Tides of Chaos advantage & Wild Magic Surge.' },
    ],
    resourcePoolsForLevel: (level) =>
      level >= 2
        ? [{ id: 'auto_class_sorcery_points', name: 'Sorcery Points', current: level, max: level, recovery: 'long_rest', isAutoClassPool: true }]
        : [],
  },
  {
    className: 'Warlock',
    hitDie: 8,
    casterProgression: 'pact',
    spellcastingAbility: 'cha',
    primaryAbility: 'cha',
    saveProficiencies: ['wis', 'cha'],
    recommendedArray: { str: 8, dex: 13, con: 14, int: 12, wis: 10, cha: 15 },
    defaultSkills: ['arcana', 'deception'],
    startingEntityIds: ['srd-spell-eldritch-blast', 'srd-spell-mage-hand', 'srd-spell-hex'],
    subclassPresets: [
      { name: 'The Fiend', summary: 'Dark One’s Blessing (temp HP on kill) & Fireball access.', bonusEntityIds: ['srd-sub-dark-ones-blessing', 'srd-spell-burning-hands', 'srd-spell-scorching-ray', 'srd-spell-fireball'] },
      { name: 'The Hexblade', summary: 'Hexblade’s Curse & CHA-based martial weapons + shield.', bonusEntityIds: ['srd-sub-hexblades-curse', 'srd-spell-shield'] },
    ],
    resourcePoolsForLevel: () => [],
  },
  {
    className: 'Wizard',
    hitDie: 6,
    casterProgression: 'full',
    spellcastingAbility: 'int',
    primaryAbility: 'int',
    saveProficiencies: ['int', 'wis'],
    recommendedArray: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 },
    defaultSkills: ['arcana', 'investigation'],
    startingEntityIds: ['srd-spell-fire-bolt', 'srd-spell-mage-hand', 'srd-spell-ray-of-frost', 'srd-spell-magic-missile', 'srd-spell-shield', 'srd-spell-mage-armor'],
    subclassPresets: [
      { name: 'School of Evocation', summary: 'Sculpt Spells (protect allies from AoE) & Empowered Evocation.', bonusEntityIds: ['srd-sub-sculpt-spells'] },
      { name: 'School of Abjuration', summary: 'Arcane Ward barrier & improved Counterspell/Dispel.', bonusEntityIds: ['srd-sub-arcane-ward', 'srd-spell-counterspell', 'srd-spell-dispel-magic'] },
    ],
    resourcePoolsForLevel: () => [
      { id: 'auto_class_arcane_recovery', name: 'Arcane Recovery', current: 1, max: 1, recovery: 'long_rest', isAutoClassPool: true },
    ],
  },
];


/** The pool size a pack resource rule gives at `level`, or 0 when it does not apply yet. */
export function packPoolMax(rule: PackSubclassResourceRule, level: number): number {
  if (rule.minLevel !== undefined && level < rule.minLevel) return 0;
  let poolMax = rule.maxFlat ?? 0;
  if (rule.maxByLevel) {
    const best = Object.keys(rule.maxByLevel)
      .map((k) => Number.parseInt(k, 10))
      .filter((lvl) => Number.isFinite(lvl) && lvl <= level)
      .sort((a, b) => b - a)[0];
    if (best !== undefined) poolMax = rule.maxByLevel[best] ?? poolMax;
  }
  return poolMax;
}

const ARRAY_VALUES = [15, 14, 13, 12, 10, 8];
const ARRAY_ORDER: AbilityKey[] = ['dex', 'wis', 'int', 'cha', 'str'];

/** Standard array with the primary ability highest and CON second (packs rarely give an array). */
function defaultArrayFor(primary: AbilityKey): Record<AbilityKey, number> {
  const order: AbilityKey[] = [primary, ...(primary === 'con' ? [] : (['con'] as AbilityKey[])), ...ARRAY_ORDER.filter((a) => a !== primary)];
  const out = {} as Record<AbilityKey, number>;
  order.forEach((a, i) => {
    out[a] = ARRAY_VALUES[i] ?? 8;
  });
  return out;
}

/** Turns a pack's class data into the same shape the built-in classes use. */
export function packClassToDefinition(def: PackClassDef): ClassDefinition {
  const primary = def.primaryAbility ?? def.saveProficiencies?.[0] ?? 'str';
  const rules = def.resourcePools ?? [];
  return {
    className: def.name,
    ...(def.imageUrl ? { imageUrl: def.imageUrl } : {}),
    ...(def.icon ? { icon: def.icon } : {}),
    hitDie: def.hitDie,
    casterProgression: def.casterProgression ?? 'none',
    ...(def.spellcastingAbility ? { spellcastingAbility: def.spellcastingAbility } : {}),
    primaryAbility: primary,
    saveProficiencies: [...(def.saveProficiencies ?? [])],
    recommendedArray: defaultArrayFor(primary),
    defaultSkills: def.skills ? def.skills.from.slice(0, def.skills.choose) : [],
    startingEntityIds: [...(def.startingEntityIds ?? [])],
    subclassPresets: (def.subclasses ?? []).map((s) => ({ name: s.name, summary: s.summary ?? '' })),
    ...(def.grantsByLevel ? { grantsByLevel: def.grantsByLevel } : {}),
    ...(def.featLevels ? { featLevels: def.featLevels } : {}),
    resourcePoolsForLevel: (level) =>
      rules.flatMap((rule): ResourcePool[] => {
        const max = packPoolMax(rule, level);
        return max > 0
          ? [{ id: rule.id, name: rule.name, current: max, max, recovery: rule.recovery, isAutoClassPool: true }]
          : [];
      }),
  };
}

/** Class name (lower case) to definition. Built-in SRD classes first, then pack classes, then Free5e. */
export type ClassIndex = Map<string, ClassDefinition>;

const FREE5E_CLASS_DEFINITIONS: ClassDefinition[] = FREE5E_CLASS_DEFS.map(packClassToDefinition);
const BUILTIN_CLASS_INDEX: ClassIndex = new Map(CLASS_DEFINITIONS.map((c) => [c.className.toLowerCase(), c]));
for (const c of FREE5E_CLASS_DEFINITIONS) {
  if (!BUILTIN_CLASS_INDEX.has(c.className.toLowerCase())) BUILTIN_CLASS_INDEX.set(c.className.toLowerCase(), c);
}

/**
 * Every class the app knows: the built-ins, the `classes` of the installed packs, then the Free5e
 * extras. A pack never replaces a built-in or an earlier pack's class of the same name; it does win over Free5e.
 */
export function buildClassIndex(installedPacks: InstalledPack[] = []): ClassIndex {
  if (!installedPacks.some((p) => p.classes?.length)) return BUILTIN_CLASS_INDEX;
  const index: ClassIndex = new Map(CLASS_DEFINITIONS.map((c) => [c.className.toLowerCase(), c]));
  for (const pack of installedPacks) {
    for (const cls of pack.classes ?? []) {
      const key = cls.name.trim().toLowerCase();
      if (!key || index.has(key)) continue;
      index.set(key, packClassToDefinition(cls));
    }
  }
  for (const c of FREE5E_CLASS_DEFINITIONS) {
    const key = c.className.toLowerCase();
    if (!index.has(key)) index.set(key, c);
  }
  return index;
}

/** All classes of an index, in display order. */
export function listClassDefinitions(index: ClassIndex = BUILTIN_CLASS_INDEX): ClassDefinition[] {
  return [...index.values()];
}

export function getClassDefinition(className: string, index: ClassIndex = BUILTIN_CLASS_INDEX): ClassDefinition | undefined {
  return index.get(className.trim().toLowerCase());
}

/**
 * Like `extractSrdSpellcasterClasses`, and also names the pack / Free5e classes of `index`
 * (e.g. Vanguard, Wodewose), whose spells are tagged with the class name by the Free5e sync.
 */
export function spellListClassSet(classNames: string[], index: ClassIndex = BUILTIN_CLASS_INDEX): Set<string> {
  const out = extractSrdSpellcasterClasses(classNames);
  const builtin = new Set(CLASS_DEFINITIONS.map((c) => c.className.toLowerCase()));
  for (const raw of classNames) {
    const key = raw.trim().toLowerCase();
    if (key && index.has(key) && !builtin.has(key)) out.add(key);
  }
  return out;
}

/** Level at which a class picks its subclass: SRD 5.1 Cleric, Sorcerer and Warlock at 1, Druid and Wizard at 2, the rest at 3; SRD 5.2 and pack / Free5e classes at 3. */
export function subclassLevelFor(className: string, ruleset: Ruleset): number {
  if (getEditionRule('uniformSubclassLevel3', ruleset)) return 3;
  const key = className.trim().toLowerCase();
  if (key === 'cleric' || key === 'sorcerer' || key === 'warlock') return 1;
  if (key === 'druid' || key === 'wizard') return 2;
  return 3;
}

export function getSubclassPresets(className: string, index: ClassIndex = BUILTIN_CLASS_INDEX): SubclassPreset[] {
  return getClassDefinition(className, index)?.subclassPresets ?? [];
}

export function getMergedSubclassPresets(
  className: string,
  installedPacks: InstalledPack[] = []
): SubclassPreset[] {
  const base = getSubclassPresets(className, buildClassIndex(installedPacks));
  const seen = new Set(base.map((s) => s.name.trim().toLowerCase()));
  const merged = [...base];
  const clsLower = className.trim().toLowerCase();
  for (const pack of installedPacks) {
    for (const sc of pack.subclasses ?? []) {
      if (sc.parentClass.trim().toLowerCase() !== clsLower) continue;
      const key = sc.name.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const bonusIds = [
        ...Object.values(sc.grantsByLevel ?? {}).flat(),
        ...Object.values(sc.bonusPreparedSpells ?? {}).flat(),
      ];
      merged.push({
        name: sc.name,
        summary: sc.summary || `From ${pack.name}`,
        ...(bonusIds.length > 0 ? { bonusEntityIds: bonusIds } : {}),
      });
    }
  }
  return merged;
}

/**
 * Computes standard fixed HP for a class stack: Level 1 = max hit die + CON mod;
 * Levels 2..N = (hitDie / 2 + 1 + CON mod) per level (min 1 HP per level).
 * Adds the items' `hp.perLevel` HP per total level (Tough +2, Dwarven Toughness +1).
 */
export function computeFixedMaxHp(
  classes: ClassLevel[],
  conScore: number,
  items?: CompendiumEntity[]
): number {
  return Math.max(1, explainFixedMaxHp(classes, conScore, items).reduce((n, p) => n + p.value, 0));
}

/**
 * Syncs auto-managed class resource pools and hit dice pool when classes/levels change,
 * preserving user-added pools and keeping spent `current` counts clamped to new `max`.
 */
/**
 * A character with its automatic pools (spell slots, class and subclass resources) brought in line with its
 * classes. The store does this on every sheet edit; an imported character needs it once before it is opened,
 * or a caster shows no spell slots until the first edit.
 */
export function withSyncedPools(char: RawCharacterState, installedPacks: InstalledPack[] = []): RawCharacterState {
  const abilities = Object.fromEntries(
    (['str', 'dex', 'con', 'int', 'wis', 'cha'] as const).map((k) => [k, char.baseAbilities[k] + (char.bonusAbilities?.[k] ?? 0)])
  ) as Record<AbilityKey, number>;
  const withClassPools = syncClassResourcePools(char.classes, char.resources, abilities, installedPacks, char.ruleset);
  return { ...char, resources: syncSpellSlotPools(char.classes, withClassPools, char.ruleset) };
}

/** The Unarmored Defense feature of a class that has one (Barbarian, Monk): the sheet item that carries the AC rule. */
export function unarmoredDefenseItem(classDef: ClassDefinition, ruleset: Ruleset): CompendiumEntity | undefined {
  if (!classDef.unarmoredDefense) return undefined;
  return {
    id: `feat-unarmored-${classDef.className.toLowerCase()}`,
    name: classDef.unarmoredDefense.label,
    source: 'SRD 5.1',
    ruleset,
    category: 'feature',
    equipped: true,
    acFormula: {
      base: 10,
      dexCap: null,
      extraAbility: classDef.unarmoredDefense.extraAbility,
      requiresUnarmored: true,
      ...(classDef.unarmoredDefense.noShield ? { requiresNoShield: true } : {}),
    },
    activities: [],
    entries: [`While wearing no armor, your AC equals 10 + DEX + ${classDef.unarmoredDefense.extraAbility.toUpperCase()}.`],
  };
}

/**
 * An imported character made ready to open: its automatic pools (spell slots, hit dice, class resources), and
 * the Unarmored Defense of a Barbarian or Monk when the file brought no such feature (a character file lists
 * features by id, and this one is made by the app, so a file cannot name it). A file that sets `ac` keeps it.
 */
export function prepareImportedCharacter(char: RawCharacterState, installedPacks: InstalledPack[] = []): RawCharacterState {
  const index = buildClassIndex(installedPacks);
  const items = [...char.items];
  const hasRule = (id: string) => items.some((i) => i.id === id || (i.acFormula?.requiresUnarmored && /unarmored defense/i.test(i.name)));
  for (const c of char.classes) {
    const def = getClassDefinition(c.className, index);
    const feature = def ? unarmoredDefenseItem(def, char.ruleset) : undefined;
    if (feature && !hasRule(feature.id)) items.push(feature);
  }
  return withSyncedPools(items.length === char.items.length ? char : { ...char, items }, installedPacks);
}

export function syncClassResourcePools(
  classes: ClassLevel[],
  existingPools: ResourcePool[],
  abilities?: Record<AbilityKey, number>,
  installedPacks: InstalledPack[] = [],
  ruleset: Ruleset = '2014'
): ResourcePool[] {
  const classIndex = buildClassIndex(installedPacks);
  const prevMap = new Map(existingPools.map((p) => [p.id, p]));
  const preservedSpellSlots = existingPools.filter((p) => p.isAutoSpellSlot);
  const customPools = existingPools.filter(
    (p) => !p.isAutoSpellSlot && !p.isAutoClassPool && p.id !== 'hit_dice'
  );

  const totalLevel = Math.max(1, classes.reduce((s, c) => s + c.level, 0));
  const prevHitDice = prevMap.get('hit_dice');
  const hitDicePool: ResourcePool = {
    id: 'hit_dice',
    name: 'Hit Dice',
    current: prevHitDice ? carriedCurrent(prevHitDice, totalLevel) : totalLevel,
    max: totalLevel,
    recovery: 'long_rest',
    isAutoClassPool: true,
    maxSource: `One hit die per level (${totalLevel})`,
  };

  const autoClassPools: ResourcePool[] = [];
  const seenIds = new Set<string>();
  for (const cls of classes) {
    const def = getClassDefinition(cls.className, classIndex);
    if (!def) continue;
    const subclassPools: ResourcePool[] = [];
    const subLower = (cls.subclassName ?? '').trim().toLowerCase();
    if (subLower) {
      for (const pack of installedPacks) {
        for (const sc of pack.subclasses ?? []) {
          if (sc.parentClass.trim().toLowerCase() !== cls.className.trim().toLowerCase()) continue;
          if (sc.name.trim().toLowerCase() !== subLower) continue;
          for (const rule of sc.resourcePools ?? []) {
            const poolMax = packPoolMax(rule, cls.level);
            if (poolMax > 0) {
              subclassPools.push({
                id: rule.id,
                name: rule.name,
                current: poolMax,
                max: poolMax,
                recovery: rule.recovery,
                isAutoClassPool: true,
              });
            }
          }
        }
      }
    }
    for (const pool of [...def.resourcePoolsForLevel(cls.level, abilities, ruleset), ...subclassPools]) {
      const prev = prevMap.get(pool.id);
      if (seenIds.has(pool.id)) {
        const existingIdx = autoClassPools.findIndex((p) => p.id === pool.id);
        const existing = existingIdx >= 0 ? autoClassPools[existingIdx] : undefined;
        if (existing && pool.max > existing.max) {
          autoClassPools[existingIdx] = {
            ...pool,
            maxSource: pool.maxSource ?? `${cls.className} level ${cls.level}`,
            current: prev ? carriedCurrent(prev, pool.max) : pool.max,
          };
        }
        continue;
      }
      seenIds.add(pool.id);
      autoClassPools.push({
        ...pool,
        maxSource: pool.maxSource ?? `${cls.className} level ${cls.level}`,
        current: prev ? carriedCurrent(prev, pool.max) : pool.max,
      });
    }
  }

  return [...preservedSpellSlots, hitDicePool, ...autoClassPools, ...customPools];
}

export function buildSubclassGrantEntities(
  className: string,
  subclassName: string,
  ruleset: Ruleset,
  installedPacks: InstalledPack[] = [],
  extraEntities: CompendiumEntity[] = [],
  upToLevel = 20
): CompendiumEntity[] {
  const trimmedSub = subclassName.trim().toLowerCase();
  if (!trimmedSub) return [];
  const def = getClassDefinition(className, buildClassIndex(installedPacks));
  const preset = def?.subclassPresets.find((sub) => {
    const subLower = sub.name.toLowerCase();
    return subLower === trimmedSub || subLower.includes(trimmedSub) || trimmedSub.includes(subLower);
  });

  const bonusIds = new Set<string>(preset?.bonusEntityIds ?? []);
  const clsLower = className.trim().toLowerCase();
  for (const pack of installedPacks) {
    for (const sc of pack.subclasses ?? []) {
      if (sc.parentClass.trim().toLowerCase() !== clsLower) continue;
      if (sc.name.trim().toLowerCase() !== trimmedSub) continue;
      for (const [lvlStr, ids] of Object.entries(sc.grantsByLevel ?? {})) {
        const lvl = Number.parseInt(lvlStr, 10);
        if (Number.isFinite(lvl) && lvl <= upToLevel) {
          for (const id of ids) bonusIds.add(id);
        }
      }
      for (const [lvlStr, ids] of Object.entries(sc.bonusPreparedSpells ?? {})) {
        const lvl = Number.parseInt(lvlStr, 10);
        if (Number.isFinite(lvl) && lvl <= upToLevel) {
          for (const id of ids) bonusIds.add(id);
        }
      }
    }
  }
  if (bonusIds.size === 0) return [];

  const packLookup = new Map<string, CompendiumEntity>(
    BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).map((e) => [e.id, e])
  );
  for (const e of extraEntities) {
    packLookup.set(e.id, e);
  }

  const granted: CompendiumEntity[] = [];
  for (const entityId of bonusIds) {
    const found = packLookup.get(entityId);
    if (!found) continue;
    const clone = structuredClone(found);
    clone.ruleset = ruleset;
    if (ruleset === '2024' && clone.source === 'SRD 5.1') {
      clone.source = 'SRD 5.2';
    }
    if (clone.category === 'spell') {
      clone.prepared = true;
      clone.alwaysPrepared = true;
    } else {
      clone.equipped = true;
    }
    granted.push(clone);
  }
  return granted;
}

/** Entity ids a class grants for levels `from` to `to` (inclusive). */
export function classGrantIds(def: ClassDefinition | undefined, from: number, to: number): string[] {
  const ids: string[] = [];
  for (const [lvlStr, list] of Object.entries(def?.grantsByLevel ?? {})) {
    const lvl = Number.parseInt(lvlStr, 10);
    if (Number.isFinite(lvl) && lvl >= from && lvl <= to) ids.push(...list);
  }
  return ids;
}


export interface SrdFeaturePlan {
  add: CompendiumEntity[];
  /** Ids of earlier SRD rows of the same class that the new rows replace ("Brutal Critical (1 die)" -> "(2 dice)"). */
  removeIds: string[];
}

/**
 * Which SRD base class features to put on a sheet for the class levels `from`..`to`, given the items it
 * already has. Rows of one feature that grow with level ("Extra Attack", "Brutal Critical") keep only the
 * newest. A feature the sheet already has under the same name (the hand-made Rage, Unarmored Defense) is
 * not added again. Pure: nothing is changed.
 */
export function planSrdClassFeatures(
  className: string,
  ruleset: Ruleset,
  from: number,
  to: number,
  existing: CompendiumEntity[],
  pool: ReadonlyMap<string, CompendiumEntity>
): SrdFeaturePlan {
  const rows: CompendiumEntity[] = [];
  for (const id of srdClassFeatureIds(className, ruleset, from, to)) {
    const found = pool.get(id);
    if (found && !rows.some((r) => r.id === id)) rows.push(found);
  }
  // keep the newest row of a growing feature
  const newest = new Map<string, string>();
  for (const r of rows) {
    if (!featureStacks(r.name)) newest.set(featureKey(r.name), r.id);
  }
  const add: CompendiumEntity[] = [];
  const removeIds: string[] = [];
  for (const row of rows) {
    const key = featureKey(row.name);
    if (!featureStacks(row.name) && newest.get(key) !== row.id) continue;
    if (existing.some((it) => it.id === row.id) || add.some((it) => it.id === row.id)) continue;
    const same = [...existing, ...add].find(
      (it) => (it.category === 'feature' || it.category === 'feat') && featureKey(it.name) === key
    );
    if (same) {
      if (featureStacks(row.name)) {
        // stacking rows (Mystic Arcanum 6th..9th) all stay
      } else if (isSrdClassFeatureId(same.id) && srdFeatureClass(same.id) === className) {
        removeIds.push(same.id);
      } else if (featurePerClass(row.name) && srdFeatureClass(same.id) !== className) {
        // another class's Spellcasting / Fighting Style / Expertise: this class still gets its own
      } else {
        continue;
      }
    }
    add.push(structuredClone(row));
  }
  return { add, removeIds };
}

export interface ClassKit {
  /** SRD base class features for levels 1..level. */
  features: CompendiumEntity[];
  /** Starting gear (class, then background), quantities set, armor / weapons marked equipped. */
  equipment: CompendiumEntity[];
  gold: number;
  armor: string[];
  weapons: string[];
  tools: string[];
}

function addKitItems(
  out: CompendiumEntity[],
  list: KitItem[],
  ruleset: Ruleset,
  pool: ReadonlyMap<string, CompendiumEntity>,
  equip: boolean
): void {
  for (const k of list) {
    const found = pool.get(k.id);
    if (!found) continue;
    const have = out.find((e) => e.id === found.id);
    if (have) {
      have.quantity = (have.quantity ?? 1) + (k.quantity ?? 1);
      continue;
    }
    const clone = structuredClone(found);
    clone.ruleset = ruleset;
    if (ruleset === '2024' && clone.source === 'SRD 5.1') {
      clone.source = 'SRD 5.2';
    }
    if ((k.quantity ?? 1) > 1) clone.quantity = k.quantity;
    if (equip) {
      const hasArmor = out.some((e) => e.category === 'armor' && e.equipped);
      const hasShield = out.some((e) => e.category === 'shield' && e.equipped);
      if (clone.category === 'weapon') clone.equipped = true;
      else if (clone.category === 'armor') clone.equipped = !hasArmor;
      else if (clone.category === 'shield') clone.equipped = !hasShield;
    }
    out.push(clone);
  }
}

/**
 * What a new SRD character gets from its class (and background): features by level, starting equipment,
 * gold and armor / weapon / tool proficiencies. Classes with no SRD data (Artificer, Blood Hunter, pack
 * and Free5e classes) return empty lists. `taken` lists items already on the sheet (for the feature dedupe).
 */
export function collectClassKit(
  className: string,
  ruleset: Ruleset,
  level: number,
  backgroundName: string,
  pool: ReadonlyMap<string, CompendiumEntity>,
  taken: CompendiumEntity[] = []
): ClassKit {
  const features = planSrdClassFeatures(className, ruleset, 1, level, taken, pool).add;
  const equipment: CompendiumEntity[] = [];
  const kit = classKitFor(className, ruleset);
  const bg = backgroundKitFor(backgroundName, ruleset);
  if (kit) addKitItems(equipment, kit.equipment, ruleset, pool, true);
  if (kit && bg) addKitItems(equipment, bg.equipment, ruleset, pool, false);
  const uniq = (xs: string[]) => [...new Set(xs)];
  return {
    features,
    equipment,
    gold: (kit?.gold ?? 0) + (kit && bg ? bg.gold : 0),
    armor: uniq(kit?.armor ?? []),
    weapons: uniq(kit?.weapons ?? []),
    tools: uniq([...(kit?.tools ?? []), ...(kit && bg ? bg.tools : [])]),
  };
}

function presetPool(extraPool: CompendiumEntity[]): Map<string, CompendiumEntity> {
  return new Map<string, CompendiumEntity>(
    [...BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities), ...extraPool].map((e) => [e.id, e])
  );
}

export interface StartingKitPreview {
  /** Feature names, level order (hand-made features with activities first at their level). */
  features: string[];
  /** Gear as "Handaxe ×2" display parts. */
  equipment: { name: string; quantity: number }[];
  gold: number;
  armor: string[];
  weapons: string[];
  tools: string[];
}

/** Read-only summary of what `buildCharacterFromPreset` will add for the class kit, for the New Character dialog. */
export function previewStartingKit(
  input: Pick<NewCharacterPresetInput, 'className' | 'level' | 'ruleset' | 'backgroundName'>,
  extraPool: CompendiumEntity[] = [],
  installedPacks: InstalledPack[] = []
): StartingKitPreview {
  const classDef = getClassDefinition(input.className, buildClassIndex(installedPacks));
  const level = Math.max(1, Math.min(20, input.level));
  const pool = presetPool(extraPool);
  const handMade = classGrantIds(classDef, 1, level)
    .map((id) => pool.get(id))
    .filter((e): e is CompendiumEntity => !!e && (e.category === 'feat' || e.category === 'feature'));
  const reserved: CompendiumEntity[] = classDef?.unarmoredDefense
    ? [{ id: 'reserved', name: classDef.unarmoredDefense.label, source: '', ruleset: input.ruleset, category: 'feat', activities: [], entries: [] }]
    : [];
  const kit = collectClassKit(input.className, input.ruleset, level, input.backgroundName, pool, [...handMade, ...reserved]);
  return {
    features: [...(classDef?.unarmoredDefense ? [classDef.unarmoredDefense.label] : []), ...handMade.map((e) => e.name), ...kit.features.map((e) => e.name)],
    equipment: kit.equipment.map((e) => ({ name: e.name, quantity: e.quantity ?? 1 })),
    gold: kit.gold,
    armor: kit.armor,
    weapons: kit.weapons,
    tools: kit.tools,
  };
}

export interface NewCharacterPresetInput {
  id: string;
  name: string;
  className: string;
  subclassName?: string;
  level: number;
  speciesName: string;
  backgroundName: string;
  ruleset: Ruleset;
  avatarUrl?: string;
  alignment?: string;
  baseAbilities?: Record<AbilityKey, number>;
  extraEntityIds?: string[];
  /** Skills that start with Expertise (must be skills the class or background makes proficient). */
  expertiseSkills?: SkillKey[];
  /**
   * 2024: how the background's ability points are spent (+2 / +1 or +1 / +1 / +1, only on the abilities the
   * background lists). The species gives no ability points on a 2024 sheet.
   */
  backgroundAbilities?: Partial<Record<AbilityKey, number>>;
  /** Feats taken at creation: the background's origin feat first, then one per feat slot the level has reached. */
  feats?: { entityId: string; choices: FeatChoices }[];
  /** Plain ability score points (an Ability Score Improvement slot spent on scores); each ability stops at 20. */
  scoreIncreases?: Partial<Record<AbilityKey, number>>;
}

const SPECIES_LANGUAGES: Record<string, string[]> = {
  Human: ['Common'],
  Elf: ['Common', 'Elvish'],
  Dwarf: ['Common', 'Dwarvish'],
  Halfling: ['Common', 'Halfling'],
  Dragonborn: ['Common', 'Draconic'],
  Gnome: ['Common', 'Gnomish'],
  'Half-Elf': ['Common', 'Elvish'],
  'Half-Orc': ['Common', 'Orc'],
  Tiefling: ['Common', 'Infernal'],
};

export function buildCharacterFromPreset(
  input: NewCharacterPresetInput,
  extraPool: CompendiumEntity[] = [],
  installedPacks: InstalledPack[] = []
): RawCharacterState {
  const classDef = getClassDefinition(input.className, buildClassIndex(installedPacks)) ?? CLASS_DEFINITIONS[6]!; // Fighter fallback
  const species = SPECIES_PRESETS.find((s) => s.name === input.speciesName) ?? SPECIES_PRESETS[0]!;
  const background = BACKGROUND_PRESETS.find((b) => b.name === input.backgroundName) ?? BACKGROUND_PRESETS[7]!;

  const level = Math.max(1, Math.min(20, input.level));
  const char = createBlankCharacter(input.id, input.name.trim() || `${species.name} ${classDef.className}`);
  char.ruleset = input.ruleset;
  char.species = species.name;
  char.background = background.name;
  if (input.avatarUrl?.trim()) {
    char.avatarUrl = input.avatarUrl.trim();
  }
  char.inspiration = false;
  char.defenses = {
    resistances: [...(species.resistances ?? [])],
    immunities: [],
    vulnerabilities: [],
  };
  char.speeds = { walk: species.speed };
  const hasDarkvision = species.traits.some((t) => /darkvision\s*60/i.test(t));
  if (hasDarkvision) {
    char.senses = { darkvision: 60 };
  }
  const allPackEntities = presetPool(extraPool);
  const kitPlan = collectClassKit(classDef.className, input.ruleset, level, background.name, allPackEntities);
  char.structuredProficiencies = {
    armor: [...kitPlan.armor],
    weapons: [...kitPlan.weapons],
    tools: [...kitPlan.tools],
    languages: SPECIES_LANGUAGES[species.name] ?? ['Common'],
  };
  char.details = {
    alignment: input.alignment?.trim() || undefined,
    size: species.name === 'Halfling' || species.name === 'Gnome' ? 'Small' : 'Medium',
  };
  char.classes = [
    {
      className: classDef.className,
      subclassName: input.subclassName?.trim() || undefined,
      level,
      hitDie: classDef.hitDie,
      casterProgression: classDef.casterProgression,
      ...(classDef.spellcastingAbility ? { spellcastingAbility: classDef.spellcastingAbility } : {}),
    },
  ];
  char.baseAbilities = input.baseAbilities ? { ...input.baseAbilities } : { ...classDef.recommendedArray };
  // 2024: the species gives no ability points, the background does (and only on the abilities it lists)
  const useBgOrigin = getEditionRule('originAbilityBonuses', input.ruleset) === 'background';
  const speciesBonus: Partial<Record<AbilityKey, number>> = useBgOrigin ? {} : species.abilityBonuses;
  const originAbilities = new Set<AbilityKey>(useBgOrigin ? background.origin?.abilities ?? [] : []);
  const bgPoints = (a: AbilityKey): number => (originAbilities.has(a) ? Math.max(0, Math.min(2, Math.floor(input.backgroundAbilities?.[a] ?? 0))) : 0);
  char.bonusAbilities = {
    str: (speciesBonus.str ?? 0) + bgPoints('str'),
    dex: (speciesBonus.dex ?? 0) + bgPoints('dex'),
    con: (speciesBonus.con ?? 0) + bgPoints('con'),
    int: (speciesBonus.int ?? 0) + bgPoints('int'),
    wis: (speciesBonus.wis ?? 0) + bgPoints('wis'),
    cha: (speciesBonus.cha ?? 0) + bgPoints('cha'),
  };
  const picked: Partial<Record<AbilityKey, number>> = {};
  for (const a of ['str', 'dex', 'con', 'int', 'wis', 'cha'] as AbilityKey[]) {
    const want = Math.max(0, Math.floor(input.scoreIncreases?.[a] ?? 0));
    const room = Math.max(0, 20 - (char.baseAbilities[a] + char.bonusAbilities[a]));
    const got = Math.min(want, room);
    char.bonusAbilities[a] += got;
    picked[a] = got;
  }
  // the ledger that explains the bonus on the sheet (species, background points, plain score picks)
  const bgGains: Partial<Record<AbilityKey, number>> = {};
  for (const a of ['str', 'dex', 'con', 'int', 'wis', 'cha'] as AbilityKey[]) bgGains[a] = bgPoints(a);
  const ledger = [
    ...ledgerEntries('species', species.name, speciesBonus),
    ...ledgerEntries('background', background.name, bgGains),
    ...ledgerEntries('asi', 'Ability Score Improvement', picked),
  ];
  if (ledger.length > 0) char.abilityBonusSources = ledger;
  char.saveProficiencies = [...classDef.saveProficiencies];

  // createBlankCharacter pre-ticks Athletics and Perception; a new hero only keeps what the class or background gives.
  for (const sk of Object.keys(char.skillProficiencies) as SkillKey[]) {
    char.skillProficiencies[sk] = 0;
  }
  for (const sk of classDef.defaultSkills) {
    char.skillProficiencies[sk] = 1;
  }
  for (const sk of background.skills) {
    char.skillProficiencies[sk] = 1;
  }

  const className = classDef.className;
  const expertiseGiven: SkillKey[] = [];
  for (const sk of input.expertiseSkills ?? []) {
    if (char.skillProficiencies[sk] === 1) {
      char.skillProficiencies[sk] = 2;
      expertiseGiven.push(sk);
    }
  }
  // where the proficiencies came from (explains only; the sheet's own lists decide what is true)
  const classKit = classKitFor(className, input.ruleset);
  const bgKit = backgroundKitFor(background.name, input.ruleset);
  const profLedger = [
    ...proficiencyEntries('class', className, [
      ...classDef.saveProficiencies.map((a) => ({ type: 'save' as const, target: a })),
      ...classDef.defaultSkills.filter((sk) => !background.skills.includes(sk)).map((sk) => ({ type: 'skill' as const, target: sk })),
      ...(classKit?.armor ?? []).map((t) => ({ type: 'armor' as const, target: t })),
      ...(classKit?.weapons ?? []).map((t) => ({ type: 'weapon' as const, target: t })),
      ...(classKit?.tools ?? []).map((t) => ({ type: 'tool' as const, target: t })),
    ], { level: 1 }),
    ...proficiencyEntries('background', background.name, [
      ...background.skills.map((sk) => ({ type: 'skill' as const, target: sk })),
      ...(classKit && bgKit ? bgKit.tools : []).map((t) => ({ type: 'tool' as const, target: t })),
    ]),
    // a skill both the class list and the background give: both are recorded
    ...proficiencyEntries('class', className, classDef.defaultSkills.filter((sk) => background.skills.includes(sk)).map((sk) => ({ type: 'skill' as const, target: sk })), { level: 1 }),
    ...proficiencyEntries('class', className, expertiseGiven.map((sk) => ({ type: 'skill' as const, target: sk, grants: 'expertise' as const })), { level: level, idPrefix: `class:${className}:expertise` }),
  ];
  if (profLedger.length > 0) char.proficiencySources = profLedger;

  const totalCon = char.baseAbilities.con + char.bonusAbilities.con;
  const maxHp = computeFixedMaxHp(char.classes, totalCon);
  char.hp = { current: maxHp, max: maxHp, temp: 0 };

  const items: CompendiumEntity[] = [];
  const startIds = [...new Set([...classDef.startingEntityIds, ...classGrantIds(classDef, 1, level)])];
  // Starting leveled spells: a half caster has none before it can cast (2014 level 1), and the
  // number prepared never passes the class limit (prepared or known). Extras stay on the sheet unprepared.
  const startMods = {} as Record<AbilityKey, number>;
  for (const a of ['str', 'dex', 'con', 'int', 'wis', 'cha'] as AbilityKey[]) {
    startMods[a] = computeAbilityModifier(char.baseAbilities[a] + char.bonusAbilities[a]);
  }
  const startLimits = computeSpellLimits(char.classes, startMods, input.ruleset);
  const cannotCastYet = !getEditionRule('halfCasterStartsAtLevel1', input.ruleset) && classDef.casterProgression === 'half' && level < 2;
  let leveledPrepared = 0;
  for (const entityId of startIds) {
    const found = allPackEntities.get(entityId);
    if (!found) continue;
    if (cannotCastYet && found.category === 'spell' && (found.spellLevel ?? 0) > 0) continue;
    const clone = structuredClone(found);
    clone.ruleset = input.ruleset;
    if (input.ruleset === '2024' && clone.source === 'SRD 5.1') {
      clone.source = 'SRD 5.2';
    }
    if (clone.category === 'armor' || clone.category === 'shield' || clone.category === 'weapon') {
      clone.equipped = true;
    }
    if (clone.category === 'spell') {
      const cap = startLimits.maxKnown ?? startLimits.maxPrepared;
      if ((clone.spellLevel ?? 0) === 0 || cap === null || leveledPrepared < cap) {
        clone.prepared = true;
        if ((clone.spellLevel ?? 0) > 0) leveledPrepared++;
      } else {
        clone.prepared = false;
      }
    }
    if (clone.id === 'srd-feat-sneak-attack') {
      const sneakDice = `${Math.ceil(level / 2)}d6`;
      clone.entries = [`Rogue: Deal extra ${sneakDice} damage once per turn with a finesse or ranged weapon.`];
      if (clone.activities[0]) {
        clone.activities[0].damageFormula = sneakDice;
        clone.activities[0].description = `Rogue: Deal extra {@damage ${sneakDice}} damage once per turn with finesse/ranged weapon.`;
      }
    }
    items.push(clone);
  }

  const unarmored = unarmoredDefenseItem(classDef, input.ruleset);
  if (unarmored) items.push(unarmored);

  // SRD base class features for levels 1..level (skips what the sheet already has by name: Rage, Unarmored Defense)
  const srdFeatures = planSrdClassFeatures(classDef.className, input.ruleset, 1, level, items, allPackEntities);
  for (const f of srdFeatures.add) {
    f.ruleset = input.ruleset;
    if (input.ruleset === '2024' && f.source === 'SRD 5.1') {
      f.source = 'SRD 5.2';
    }
    items.push(f);
  }

  for (const gear of kitPlan.equipment) {
    if (!items.some((it) => it.id === gear.id)) items.push(gear);
  }
  if (kitPlan.gold > 0) {
    const cur = char.currency ?? { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
    char.currency = { ...cur, gp: cur.gp + kitPlan.gold };
  }

  for (const trait of species.traits) {
    items.push({
      id: `trait-${species.name.toLowerCase()}-${trait.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      name: trait,
      source: species.name,
      ruleset: input.ruleset,
      category: 'feature',
      activities: [],
      entries: [`${species.name} racial trait: ${trait}.`],
    });
  }

  const subGrantIds = new Set<string>();
  if (input.subclassName?.trim()) {
    const subGrants = buildSubclassGrantEntities(
      classDef.className,
      input.subclassName.trim(),
      input.ruleset,
      installedPacks,
      extraPool,
      level
    );
    for (const g of subGrants) {
      if (!items.some((it) => it.id === g.id)) {
        items.push({ ...g, ruleset: input.ruleset });
        subGrantIds.add(g.id);
      }
    }
  }

  for (const extraId of input.extraEntityIds ?? []) {
    const found = allPackEntities.get(extraId);
    if (!found || items.some((it) => it.id === found.id)) continue;
    const clone = structuredClone(found);
    clone.ruleset = input.ruleset;
    if (input.ruleset === '2024' && clone.source === 'SRD 5.1') {
      clone.source = 'SRD 5.2';
    }
    if (clone.category === 'armor' || clone.category === 'shield' || clone.category === 'weapon') {
      clone.equipped = true;
    }
    if (clone.category === 'spell') {
      clone.prepared = true;
    }
    items.push(clone);
  }

  char.items = items;
  // where the class / subclass / species items came from (explains only; names them on the action rows)
  const itemSources: ItemSource[] = [];
  const grantLevel = (id: string) => Object.entries(classDef.grantsByLevel ?? {}).find(([, ids]) => ids.includes(id))?.[0];
  for (const it of items) {
    const srdLvl = srdFeatures.add.some((f) => f.id === it.id) ? srdFeatureLevel(classDef.className, input.ruleset, it.id) : undefined;
    const grantLvl = grantLevel(it.id);
    if (srdLvl !== undefined) itemSources.push({ itemId: it.id, kind: 'class', label: classDef.className, level: srdLvl });
    else if (grantLvl !== undefined) itemSources.push({ itemId: it.id, kind: 'class', label: classDef.className, level: Number(grantLvl) });
    else if (it.id.startsWith('trait-')) itemSources.push({ itemId: it.id, kind: 'species', label: species.name });
    else if (subGrantIds.has(it.id)) itemSources.push({ itemId: it.id, kind: 'subclass', label: input.subclassName?.trim() ?? '' });
  }
  if (itemSources.length > 0) char.itemSources = itemSources.filter((s) => s.label);

  // feats taken at creation (origin feat, feat slots): the same path as Level-Up and the Choose dialog
  if (input.feats?.length) {
    const spellIndex = buildPackSpellListIndex(installedPacks);
    const ctx = { spellById: (id: string) => allPackEntities.get(id), onList: (sp: CompendiumEntity, list: string) => spellOnClassList(sp, new Set([list]), spellIndex) };
    let sheet = char;
    for (const pick of input.feats) {
      const entity = allPackEntities.get(pick.entityId);
      if (!entity || entity.category !== 'feat') continue;
      // a repeatable feat taken twice gets `<id>#2` (same rule as `uniqueFeatSheetId` in feats.ts, which imports this file)
      const taken = new Set(sheet.items.map((i) => i.id));
      let sheetId = entity.id;
      for (let n = 2; taken.has(sheetId); n++) sheetId = `${entity.id}#${n}`;
      const clone = { ...structuredClone(entity), id: sheetId, ruleset: input.ruleset };
      sheet = { ...sheet, items: [...sheet.items, clone] };
      sheet = applyFeat(sheet, entity.feat, sheetId, pick.choices, ctx).char;
    }
    // Tough and the like: hit points per level for the levels the sheet already has
    const perLevel = perLevelHpBonus(sheet.items) * level;
    sheet = { ...sheet, hp: { ...sheet.hp, max: sheet.hp.max + perLevel, current: sheet.hp.current + perLevel } };
    Object.assign(char, sheet);
  }

  const totalAbilities: Record<AbilityKey, number> = {
    str: char.baseAbilities.str + char.bonusAbilities.str,
    dex: char.baseAbilities.dex + char.bonusAbilities.dex,
    con: char.baseAbilities.con + char.bonusAbilities.con,
    int: char.baseAbilities.int + char.bonusAbilities.int,
    wis: char.baseAbilities.wis + char.bonusAbilities.wis,
    cha: char.baseAbilities.cha + char.bonusAbilities.cha,
  };
  const classPools = syncClassResourcePools(char.classes, char.resources, totalAbilities, installedPacks, char.ruleset);
  char.resources = syncSpellSlotPools(char.classes, classPools, char.ruleset);

  return char;
}
