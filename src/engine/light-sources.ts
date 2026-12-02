/**
 * Light carried by equipment. Pure engine file.
 * Radii are the SRD 5.1 / 5.2 equipment text (bright radius, then dim light for an additional distance).
 */
import type { CompendiumEntity } from '../types/compendium';

export interface EquipmentLight {
  label: string;
  brightFeet: number;
  dimFeet: number;
}

/** Matched on the item name, lower case. The bullseye lantern is a cone, which the map does not model. */
const LIGHT_ITEMS: Array<{ match: RegExp; light: EquipmentLight }> = [
  { match: /^candle$/, light: { label: 'Candle', brightFeet: 5, dimFeet: 5 } },
  { match: /^torch$/, light: { label: 'Torch', brightFeet: 20, dimFeet: 20 } },
  { match: /^lamp$/, light: { label: 'Lamp', brightFeet: 15, dimFeet: 30 } },
  { match: /^lantern,?\s*hooded$|^hooded lantern$/, light: { label: 'Hooded lantern', brightFeet: 30, dimFeet: 30 } },
];

/**
 * The widest light among the items a character carries (equipped items win ties), or null.
 * Only the name is read; the player lights it with the token light control.
 */
export function lightFromEquipment(items: ReadonlyArray<Pick<CompendiumEntity, 'name' | 'equipped'>>): EquipmentLight | null {
  let best: { light: EquipmentLight; equipped: boolean } | null = null;
  for (const item of items) {
    const name = item.name.trim().toLowerCase();
    const hit = LIGHT_ITEMS.find((l) => l.match.test(name));
    if (!hit) continue;
    const equipped = Boolean(item.equipped);
    const reach = hit.light.brightFeet + hit.light.dimFeet;
    const bestReach = best ? best.light.brightFeet + best.light.dimFeet : -1;
    if (!best || reach > bestReach || (reach === bestReach && equipped && !best.equipped)) {
      best = { light: hit.light, equipped };
    }
  }
  return best ? { ...best.light } : null;
}
