import type { ClassLevel } from '../types/character';
import type { CompendiumEntity } from '../types/compendium';
import { perLevelHpOf } from './hp-bonus';
import { displayItemName } from './magic-variants';
import type { PartInput } from './stat-breakdown';

const modOf = (score: number): number => Math.floor((score - 10) / 2);

/**
 * Where a fixed maximum HP comes from, as labelled parts that add up to it (before the "at least 1" floor):
 * the first level's full hit die, the average for each later level, CON per level, Draconic Sorcerer and
 * `hp.perLevel` items (Tough). Pure; `computeFixedMaxHp` is its sum.
 */
export function explainFixedMaxHp(
  classes: ClassLevel[],
  conScore: number,
  items?: CompendiumEntity[]
): PartInput[] {
  const conMod = modOf(conScore);
  const parts: PartInput[] = [];
  let totalLevel = 0;
  let ideal = 0;
  let actual = 0;
  for (const cls of classes) {
    const isDraconicSorc =
      cls.className.toLowerCase() === 'sorcerer' &&
      (cls.subclassName ?? '').toLowerCase().includes('draconic');
    const first = totalLevel === 0 && cls.level > 0 ? 1 : 0;
    const later = cls.level - first;
    if (first) {
      parts.push({ kind: 'add', label: `${cls.className} level 1`, value: cls.hitDie, detail: `d${cls.hitDie} maximum`, source: { kind: 'class', name: cls.className } });
      ideal += cls.hitDie;
      actual += Math.max(1, cls.hitDie + conMod) + (isDraconicSorc ? 1 : 0);
    }
    if (later > 0) {
      const avg = cls.hitDie / 2 + 1;
      parts.push({ kind: 'add', label: `${cls.className} levels ${first ? '2' : `${totalLevel + 1}`}-${totalLevel + cls.level}`, value: avg * later, detail: `${later} × ${avg} (d${cls.hitDie} average)`, source: { kind: 'class', name: cls.className } });
      ideal += avg * later;
      actual += later * (Math.max(1, avg + conMod) + (isDraconicSorc ? 1 : 0));
    }
    if (isDraconicSorc && cls.level > 0) {
      parts.push({ kind: 'add', label: 'Draconic Resilience', value: cls.level, detail: `${cls.level} × 1`, source: { kind: 'class', name: 'Sorcerer' } });
      ideal += cls.level;
    }
    totalLevel += cls.level;
  }
  if (totalLevel > 0) {
    parts.push({ kind: 'add', label: 'CON modifier', value: conMod * totalLevel, detail: `${conMod} × ${totalLevel} levels` });
    ideal += conMod * totalLevel;
  }
  // a level never gives less than 1 HP: only shows when a very low CON bites
  if (actual !== ideal) parts.push({ kind: 'add', label: 'At least 1 HP per level', value: actual - ideal });
  for (const item of items ?? []) {
    if (item.equipped === false || (item.requiresAttunement && !item.attuned)) continue;
    const per = perLevelHpOf(item);
    if (per !== 0) parts.push({ kind: 'add', label: displayItemName(item), value: per * totalLevel, detail: `${per} × ${totalLevel} levels`, source: { kind: 'item', name: displayItemName(item), itemId: item.id } });
  }
  return parts;
}
