import type { FeatMeta } from '../types/compendium';

/**
 * Structured data of the built-in feats, one row per entity id (the SRD JSON feats and the hand-made ones in
 * `srd-packs.ts`). `bun run srd:fix` (`fixFeats`) writes the rows into the SRD JSON; `srd-packs.ts` reads the same
 * rows, so a JSON entry and its hand-made twin agree. `srd-feat-data.test.ts` checks every number against the
 * `prerequisite.text` of its row (the rule as printed in SRD 5.1 / 5.2).
 */
export const SRD_FEAT_DATA: Readonly<Record<string, FeatMeta>> = {
  // SRD 5.1 (2014)
  'srd14-feat-grappler': {
    type: 'general',
    prerequisite: { abilities: { anyOf: [{ ability: 'str', min: 13 }] }, text: 'Strength 13 or higher' },
  },
  // SRD 5.2 (2024) origin feats
  'srd24-feat-alert': { type: 'origin' },
  'srd24-feat-magic-initiate': { type: 'origin', repeatable: true, repeatKey: 'spellList' },
  'srd24-feat-savage-attacker': { type: 'origin' },
  'srd24-feat-skilled': { type: 'origin', repeatable: true },
  // SRD 5.2 general feats
  'srd24-feat-ability-score-improvement': {
    type: 'general',
    repeatable: true,
    prerequisite: { level: 4, text: 'Level 4+' },
  },
  'srd24-feat-grappler': {
    type: 'general',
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
  'srd24-feat-boon-of-combat-prowess': { type: 'epic_boon', prerequisite: { level: 19, text: 'Level 19+' } },
  'srd24-feat-boon-of-dimensional-travel': { type: 'epic_boon', prerequisite: { level: 19, text: 'Level 19+' } },
  'srd24-feat-boon-of-fate': { type: 'epic_boon', prerequisite: { level: 19, text: 'Level 19+' } },
  'srd24-feat-boon-of-irresistible-offense': { type: 'epic_boon', prerequisite: { level: 19, text: 'Level 19+' } },
  'srd24-feat-boon-of-spell-recall': { type: 'epic_boon', prerequisite: { level: 19, text: 'Level 19+' } },
  'srd24-feat-boon-of-the-night-spirit': { type: 'epic_boon', prerequisite: { level: 19, text: 'Level 19+' } },
  'srd24-feat-boon-of-truesight': { type: 'epic_boon', prerequisite: { level: 19, text: 'Level 19+' } },

  // Hand-made, not in the SRD (source "Hand-made (not SRD)")
  'srd-feat-tough': { type: 'general' },
  'srd-feat-war-caster': { type: 'general', prerequisite: { spellcasting: true, text: 'The ability to cast at least one spell' } },
  'srd-feat-lucky': { type: 'general' },
  'srd-feat-alert': { type: 'general' },
  'srd24-origin-musician': { type: 'origin' },
  'srd24-origin-healer': { type: 'origin' },

  // Hand-made fighting styles (SRD 5.1 Fighter / Paladin / Ranger options)
  'srd-style-defense': { type: 'fighting_style' },
  'srd-style-archery': { type: 'fighting_style' },
  'srd-style-dueling': { type: 'fighting_style' },
  'srd-style-gwf': { type: 'fighting_style' },
  'srd-style-protection': { type: 'fighting_style' },
  'srd-style-two-weapon-fighting': { type: 'fighting_style' },
};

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
