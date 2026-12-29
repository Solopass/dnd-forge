import type { AbilityKey } from '../types/core';
import type { FeatMeta, PassiveModifierRule } from '../types/compendium';

/**
 * Structured data of the built-in feats, one row per entity id (the SRD JSON feats and the hand-made ones in
 * `srd-packs.ts`). `bun run srd:fix` (`fixFeats`) writes the rows into the SRD JSON; `srd-packs.ts` reads the same
 * rows, so a JSON entry and its hand-made twin agree. `srd-feat-data.test.ts` checks every number against the
 * `prerequisite.text` of its row (the rule as printed in SRD 5.1 / 5.2).
 */
const ALL_ABILITIES: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

export const SRD_FEAT_DATA: Readonly<Record<string, FeatMeta>> = {
  // SRD 5.1 (2014)
  'srd14-feat-grappler': {
    type: 'general',
    prerequisite: { abilities: { anyOf: [{ ability: 'str', min: 13 }] }, text: 'Strength 13 or higher' },
  },
  // SRD 5.2 (2024) origin feats
  'srd24-feat-alert': { type: 'origin' },
  'srd24-feat-magic-initiate': {
    type: 'origin',
    repeatable: true,
    repeatKey: 'spellList',
    grants: { spells: { lists: ['cleric', 'druid', 'wizard'], cantrips: 2, level1: 1, abilityFrom: ['int', 'wis', 'cha'], freeCast: 'long_rest' } },
  },
  'srd24-feat-savage-attacker': { type: 'origin' },
  'srd24-feat-skilled': { type: 'origin', repeatable: true, grants: { skills: { choose: 3 } } },
  // SRD 5.2 general feats
  'srd24-feat-ability-score-improvement': {
    type: 'general',
    repeatable: true,
    abilityIncrease: { points: 2, from: ALL_ABILITIES, maxPerAbility: 2, cap: 20 },
    prerequisite: { level: 4, text: 'Level 4+' },
  },
  'srd24-feat-grappler': {
    type: 'general',
    abilityIncrease: { points: 1, from: ['str', 'dex'], maxPerAbility: 1, cap: 20 },
    prerequisite: {
      level: 4,
      abilities: {
        anyOf: [
          { ability: 'str', min: 13 },
          { ability: 'dex', min: 13 },
        ],
      },
      text: 'Level 4+, Strength or Dexterity 13+',
    },
  },
  // SRD 5.2 fighting style feats
  'srd24-feat-archery': { type: 'fighting_style' },
  'srd24-feat-defense': { type: 'fighting_style' },
  'srd24-feat-great-weapon-fighting': { type: 'fighting_style' },
  'srd24-feat-two-weapon-fighting': { type: 'fighting_style' },
  // SRD 5.2 epic boons
  'srd24-feat-boon-of-combat-prowess': {
    type: 'epic_boon',
    prerequisite: { level: 19, text: 'Level 19+' },
    abilityIncrease: { points: 1, from: ALL_ABILITIES, maxPerAbility: 1, cap: 30 },
  },
  'srd24-feat-boon-of-dimensional-travel': {
    type: 'epic_boon',
    prerequisite: { level: 19, text: 'Level 19+' },
    abilityIncrease: { points: 1, from: ALL_ABILITIES, maxPerAbility: 1, cap: 30 },
  },
  'srd24-feat-boon-of-fate': {
    type: 'epic_boon',
    prerequisite: { level: 19, text: 'Level 19+' },
    abilityIncrease: { points: 1, from: ALL_ABILITIES, maxPerAbility: 1, cap: 30 },
  },
  'srd24-feat-boon-of-irresistible-offense': {
    type: 'epic_boon',
    prerequisite: { level: 19, text: 'Level 19+' },
    abilityIncrease: { points: 1, from: ['str', 'dex'], maxPerAbility: 1, cap: 30 },
  },
  'srd24-feat-boon-of-spell-recall': {
    type: 'epic_boon',
    prerequisite: { level: 19, text: 'Level 19+' },
    abilityIncrease: { points: 1, from: ['int', 'wis', 'cha'], maxPerAbility: 1, cap: 30 },
  },
  'srd24-feat-boon-of-the-night-spirit': {
    type: 'epic_boon',
    prerequisite: { level: 19, text: 'Level 19+' },
    abilityIncrease: { points: 1, from: ALL_ABILITIES, maxPerAbility: 1, cap: 30 },
  },
  'srd24-feat-boon-of-truesight': {
    type: 'epic_boon',
    prerequisite: { level: 19, text: 'Level 19+' },
    abilityIncrease: { points: 1, from: ALL_ABILITIES, maxPerAbility: 1, cap: 30 },
  },

  // Hand-made, not in the SRD (source "Hand-made (not SRD)")
  'srd-feat-tough': { type: 'general' },
  'srd-feat-war-caster': { type: 'general', prerequisite: { spellcasting: true, text: 'The ability to cast at least one spell' } },
  'srd-feat-lucky': { type: 'general' },
  'srd-feat-alert': { type: 'general' },
  'srd24-origin-musician': { type: 'origin' },
  'srd24-origin-healer': { type: 'origin' },

  // Hand-made PHB-style feats in srd-expansion.ts (not SRD)
  'srd-feat-gwm': { type: 'general' },
  'srd-feat-sharpshooter': { type: 'general' },
  'srd-feat-pam': { type: 'general' },
  'srd-feat-sentinel': { type: 'general' },
  'srd-feat-resilient': { type: 'general' },
  'srd-feat-mobile': { type: 'general' },
  'srd-feat-spell-sniper': { type: 'general', prerequisite: { spellcasting: true, text: 'The ability to cast at least one spell' } },
  'srd-feat-dual-wielder': { type: 'general' },
  'srd-feat-heavy-armor-master': { type: 'general', prerequisite: { proficiency: 'heavy_armor', text: 'Proficiency with heavy armor' } },

  // Hand-made fighting styles (SRD 5.1 Fighter / Paladin / Ranger options)
  'srd-style-defense': { type: 'fighting_style' },
  'srd-style-archery': { type: 'fighting_style' },
  'srd-style-dueling': { type: 'fighting_style' },
  'srd-style-gwf': { type: 'fighting_style' },
  'srd-style-protection': { type: 'fighting_style' },
  'srd-style-two-weapon-fighting': { type: 'fighting_style' },
};

/** Source label of the hand-made feats that are not in the SRD. */
export const HAND_MADE_SOURCE = 'Hand-made (not SRD)';

/** The structured data of a built-in feat, or undefined. */
export function srdFeatData(id: string): FeatMeta | undefined {
  return SRD_FEAT_DATA[id];
}

/** Id of the hand-made Tough feat. Its +2 HP per level is read by id until feats carry the effect as data (a later phase). */
export const TOUGH_FEAT_ID = 'srd-feat-tough';

/** True when the sheet items include the Tough feat (a repeat copy has the id `srd-feat-tough#2`). */
export function hasToughFeat(items: readonly { id: string }[] | undefined): boolean {
  return !!items?.some((i) => i.id === TOUGH_FEAT_ID || i.id.startsWith(`${TOUGH_FEAT_ID}#`));
}

/**
 * Passive effects of built-in entries, by id: what the sheet resolver reads as `modifiers`. `bun run srd:fix`
 * (`fixPassiveModifiers`) writes them into the SRD JSON and `srd-packs.ts` reads the same rows for the hand-made
 * entries. `srd-feat-data.test.ts` checks each row against the entry's own text.
 */
export const SRD_PASSIVE_MODIFIERS: Readonly<Record<string, PassiveModifierRule[]>> = {
  // SRD 5.2 Alert: "you can add your Proficiency Bonus to the roll" when you roll Initiative
  'srd24-feat-alert': [{ target: 'initiative', value: 0, formula: '@prof' }],
  // SRD 5.2 Defense: "While you're wearing Light, Medium, or Heavy armor, you gain a +1 bonus to Armor Class."
  'srd24-feat-defense': [{ target: 'ac.bonus', value: 1, condition: 'wearing_armor' }],
  // hand-made Mobile: "Your speed increases by 10 feet"
  'srd-feat-mobile': [{ target: 'speed.walk', value: 10 }],
  // hand-made Tough: +2 HP for every level
  'srd-feat-tough': [{ target: 'hp.perLevel', value: 2 }],
  // Dwarf: +1 HP now and +1 each level (SRD 5.1 and 5.2)
  'srd14-trt-ftr-dwarven-toughness': [{ target: 'hp.perLevel', value: 1 }],
  'srd24-trt-ftr-dwarven-toughness': [{ target: 'hp.perLevel', value: 1 }],
};
