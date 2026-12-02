import { CompendiumEntity, PassiveModifierRule } from '../types/compendium';

/**
 * Rules effects for SRD magic items whose text sets or adds a number the sheet can resolve.
 * Effects come from the item text in `src/custom-content/items/srd-20*-magic-items.json`; a test keeps
 * the two in step (the number in the table must appear in the item's text).
 *
 * Targets understood by `computeCharacterSheet`:
 * `ac.bonus`, `save.all`, `check.all`, `spell.attack`, `spell.dc`, and `ability.<key>.min`
 * (the score is at least N while the item is worn: Gauntlets of Ogre Power, Belts of Giant Strength...).
 */
export interface SrdItemEffect {
  modifiers: PassiveModifierRule[];
  requiresAttunement?: true;
}

const PROTECTION: PassiveModifierRule[] = [
  { target: 'ac.bonus', value: 1 },
  { target: 'save.all', value: 1 },
];

/** Keys are the part of the SRD id after `-mi-gear-` (the same in the 2014 and 2024 files). */
export const SRD_ITEM_EFFECTS: Readonly<Record<string, SrdItemEffect>> = {
  'ring-of-protection': { modifiers: PROTECTION, requiresAttunement: true },
  'cloak-of-protection': { modifiers: PROTECTION, requiresAttunement: true },
  'bracers-of-defense': {
    modifiers: [{ target: 'ac.bonus', value: 2, condition: 'unarmored_no_shield' }],
    requiresAttunement: true,
  },
  'stone-of-good-luck-luckstone': {
    modifiers: [
      { target: 'check.all', value: 1 },
      { target: 'save.all', value: 1 },
    ],
    requiresAttunement: true,
  },
  'gauntlets-of-ogre-power': { modifiers: [{ target: 'ability.str.min', value: 19 }], requiresAttunement: true },
  'headband-of-intellect': { modifiers: [{ target: 'ability.int.min', value: 19 }], requiresAttunement: true },
  'amulet-of-health': { modifiers: [{ target: 'ability.con.min', value: 19 }], requiresAttunement: true },
  // SRD 5.1 lists one belt per giant type; SRD 5.2 has a single belt with a table, so it is not set here.
  'belt-of-hill-giant-strength': { modifiers: [{ target: 'ability.str.min', value: 21 }], requiresAttunement: true },
  'belt-of-stone-giant-strength': { modifiers: [{ target: 'ability.str.min', value: 23 }], requiresAttunement: true },
  'belt-of-frost-giant-strength': { modifiers: [{ target: 'ability.str.min', value: 23 }], requiresAttunement: true },
  'belt-of-fire-giant-strength': { modifiers: [{ target: 'ability.str.min', value: 25 }], requiresAttunement: true },
  'belt-of-cloud-giant-strength': { modifiers: [{ target: 'ability.str.min', value: 27 }], requiresAttunement: true },
  'belt-of-storm-giant-strength': { modifiers: [{ target: 'ability.str.min', value: 29 }], requiresAttunement: true },
  'wand-of-the-war-mage-1': { modifiers: [{ target: 'spell.attack', value: 1 }], requiresAttunement: true },
  'wand-of-the-war-mage-2': { modifiers: [{ target: 'spell.attack', value: 2 }], requiresAttunement: true },
  'wand-of-the-war-mage-3': { modifiers: [{ target: 'spell.attack', value: 3 }], requiresAttunement: true },
};

const SRD_MAGIC_ITEM_ID = /^srd(?:14|24)-mi-gear-(.+)$/;

export function srdItemEffectFor(id: string): SrdItemEffect | undefined {
  const m = SRD_MAGIC_ITEM_ID.exec(id);
  return m?.[1] ? SRD_ITEM_EFFECTS[m[1]] : undefined;
}

/** Returns the entity with its SRD effect filled in (unchanged when it has none, or already has modifiers). */
export function applySrdItemEffects(e: CompendiumEntity): CompendiumEntity {
  if (e.modifiers && e.modifiers.length > 0) return e;
  const effect = srdItemEffectFor(e.id);
  if (!effect) return e;
  return {
    ...e,
    modifiers: effect.modifiers.map((m) => ({ ...m })),
    ...(effect.requiresAttunement ? { requiresAttunement: true } : {}),
  };
}
