/**
 * Weapon proficiency: does this sheet add its proficiency bonus to attacks with this weapon?
 * Pure. The answer errs on the side of "proficient": a weapon with no `weapon` data, a class with no SRD
 * proficiency list (pack classes, Artificer, Blood Hunter, Free5e) or a homebrew ruleset never loses the bonus.
 */
import type { RawCharacterState } from '../types/character';
import type { CompendiumEntity } from '../types/compendium';
import { classKitFor } from './srd-starting-kits';

/** "Longsword +1", "+1 Longsword", "Dagger (silvered)" -> "longsword", "dagger". */
export function weaponBaseName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[+-]\d+/g, ' ')
    .replace(/[^a-z' -]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Everything the sheet says about weapon proficiency, as one lower-case text: the class lists of every class on
 * the sheet (SRD 5.1 or 5.2 by the sheet's ruleset), the list stored at creation, and the free-text
 * Proficiencies note (species, feats and anything the player types there). `null` = no list to check against.
 */
export function weaponProficiencyText(char: Pick<RawCharacterState, 'classes' | 'ruleset' | 'structuredProficiencies' | 'notes'>): string | null {
  const parts: string[] = [];
  for (const c of char.classes) {
    const kit = classKitFor(c.className, char.ruleset);
    if (!kit) return null;
    parts.push(...kit.weapons);
  }
  if (char.classes.length === 0) return null;
  parts.push(...(char.structuredProficiencies?.weapons ?? []), char.notes?.proficiencies ?? '');
  return parts.join(' ; ').toLowerCase();
}

export function isProficientWithWeapon(
  char: Pick<RawCharacterState, 'classes' | 'ruleset' | 'structuredProficiencies' | 'notes'>,
  item: Pick<CompendiumEntity, 'name' | 'weapon'>
): boolean {
  if (!item.weapon) return true;
  const text = weaponProficiencyText(char);
  if (text === null) return true;
  const base = weaponBaseName(item.name);
  if (base.includes('unarmed')) return true;
  if (text.includes('all weapons')) return true;
  if (item.weapon.kind === 'simple' && /simple weapons/.test(text)) return true;
  if (item.weapon.kind === 'martial') {
    if (/martial weapons(?! (?:with|that have) the)/.test(text)) return true;
    const props = item.weapon.properties;
    if (/martial weapons (?:with|that have) the finesse or light property/.test(text) && (props.includes('finesse') || props.includes('light'))) return true;
    if (/martial weapons (?:with|that have) the light property/.test(text) && props.includes('light')) return true;
  }
  // A weapon named on a list ("Longswords", "Light crossbows"), also for its magic versions ("Longsword +1",
  // "Flame Tongue Longsword"). Whole list entries only, so "Light crossbows" does not cover a hand crossbow.
  for (const raw of text.split(/[;,:.\n]| and | or /)) {
    const entry = raw.trim().replace(/(?:es|s)$/, '');
    if (entry.length < 4) continue;
    const singular = base.replace(/(?:es|s)$/, '');
    if (singular === entry || singular.endsWith(` ${entry}`)) return true;
  }
  return false;
}
