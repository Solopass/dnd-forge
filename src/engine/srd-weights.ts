/**
 * SRD 5.1 weights (pounds) for the hand-written base weapons, armor and shield in `srd-packs.ts`.
 * Values are the ones in the SRD equipment tables (`src/custom-content/items/srd-2014-equipment.json`);
 * a test keeps the two in step. Keys are normalized names (see `normalizeGearName`).
 */
export const SRD_WEAPON_ARMOR_WEIGHTS: Readonly<Record<string, number>> = {
  club: 2, dagger: 1, greatclub: 10, handaxe: 2, javelin: 2, 'light hammer': 2, mace: 4, quarterstaff: 4, sickle: 2, spear: 3,
  'light crossbow': 5, dart: 0.25, shortbow: 2, sling: 0, battleaxe: 4, flail: 2, glaive: 6, greataxe: 7, greatsword: 6, halberd: 6,
  lance: 6, longsword: 3, maul: 10, morningstar: 4, pike: 18, rapier: 2, scimitar: 3, shortsword: 2, trident: 4, 'war pick': 2,
  warhammer: 2, whip: 3, blowgun: 1, 'hand crossbow': 3, 'heavy crossbow': 18, longbow: 2,
  padded: 8, leather: 10, 'studded leather': 13, hide: 12, 'chain shirt': 20, 'scale mail': 45, breastplate: 20,
  'half plate': 40, 'ring mail': 40, 'chain mail': 55, splint: 60, plate: 65, shield: 6,
};

/** "+1 Plate Armor" -> "plate", "Dagger (Nick)" -> "dagger", "Flame Tongue Greatsword" -> "greatsword". */
export function normalizeGearName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/^\s*\+\d+\s+/, '')
    .replace(/^flame tongue\s+/, '')
    .replace(/\s+armor\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function srdWeightFor(name: string): number | undefined {
  return SRD_WEAPON_ARMOR_WEIGHTS[normalizeGearName(name)];
}
