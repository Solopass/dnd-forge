import { normalizeEntityName } from './compendium-dedupe';

/**
 * Activities that hit without an attack roll or a save (Magic Missile). No rule over the data separates them from
 * riders, healing pools and weather, so they are marked: `autoHit: true` on the activity.
 */

/** The built-in entries that carry the marker. Also used for copies put on a sheet before the marker existed. */
export const SRD_AUTO_HIT_IDS: ReadonlySet<string> = new Set([
  'srd-spell-magic-missile',
  'srd14-spl-magic-missile',
  'srd24-spl-magic-missile',
  'srd-item-wand-magic-missiles',
]);

/** True for a sheet item that is one of those entries (its id may carry a copy suffix). */
export function isSrdAutoHitItem(itemId: string): boolean {
  return SRD_AUTO_HIT_IDS.has(itemId) || SRD_AUTO_HIT_IDS.has(itemId.replace(/(#\d+|-[a-z0-9]{6,9})$/, ''));
}

export interface AutoHitShare {
  damage: number;
  /** Darts that struck this target; 0 when the damage was split as one total. */
  darts: number;
}

/**
 * Divides one casting over the chosen targets, never giving each the full amount. Dice with a flat bonus that divides
 * evenly over them are that many darts (`3d4 + 3` = three darts of `1d4+1`), dealt to the targets in turn in the order
 * they were chosen, so a target beyond the number of darts gets none. Anything else is rolled once and split evenly,
 * the remainder going to the first targets.
 */
export function splitAutoHit(formula: string, targets: number, roll: (expr: string) => number): AutoHitShare[] {
  const shares: AutoHitShare[] = Array.from({ length: targets }, () => ({ damage: 0, darts: 0 }));
  if (targets === 0) return shares;
  const darts = /^\s*(\d+)d(\d+)((?:\s*\+\s*\d+)+)\s*$/i.exec(formula);
  const count = darts ? Number(darts[1]) : 0;
  const flat = darts ? (darts[3]?.match(/\d+/g) ?? []).reduce((sum, n) => sum + Number(n), 0) : 0;
  if (darts && count > 0 && count <= 100 && flat % count === 0) {
    for (let i = 0; i < count; i++) {
      const share = shares[i % targets]!;
      share.damage += Math.max(0, roll(`1d${darts[2]}+${flat / count}`));
      share.darts += 1;
    }
    return shares;
  }
  const total = Math.max(0, roll(formula));
  shares.forEach((s, i) => (s.damage = Math.floor(total / targets) + (i < total % targets ? 1 : 0)));
  return shares;
}

/** A spell called Magic Missile from any pack (Free5e included) follows the same rule, marked or not. */
export function isAutoHitItem(item: { id: string; name: string; category: string }): boolean {
  return isSrdAutoHitItem(item.id) || (item.category === 'spell' && normalizeEntityName(item.name) === 'magicmissile');
}

/** Also the one thing the Shield spell stops: other automatic hits go through it. */
export function isMagicMissile(activityName: string): boolean {
  return /magic missile/i.test(activityName);
}
