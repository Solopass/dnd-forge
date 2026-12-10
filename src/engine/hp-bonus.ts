/**
 * Hit points that come from items: the modifier target `hp.perLevel` (Tough +2, Dwarven Toughness +1) adds that
 * many HP per character level. Pure: no React, DOM or storage.
 */
import type { RawCharacterState } from '../types/character';
import type { CompendiumEntity } from '../types/compendium';
import { hasToughFeat } from './srd-feat-data';

type HpItem = Pick<CompendiumEntity, 'id' | 'modifiers' | 'equipped' | 'category'> & Partial<Pick<CompendiumEntity, 'requiresAttunement' | 'attuned'>>;

/** HP per level one entry gives: its `hp.perLevel` modifiers, or 2 for an old sheet copy of the hand-made Tough feat (made before it had data). */
export function perLevelHpOf(item: HpItem): number {
  const mods = (item.modifiers ?? []).filter((m) => m.target === 'hp.perLevel');
  if (mods.length > 0) return mods.reduce((n, m) => n + m.value, 0);
  return hasToughFeat([item]) ? 2 : 0;
}

/** HP per level from every active item on a sheet (an item the player switched off gives nothing). */
export function perLevelHpBonus(items: readonly HpItem[] | undefined): number {
  return (items ?? []).reduce((n, i) => (i.equipped === false || (i.requiresAttunement && !i.attuned) ? n : n + perLevelHpOf(i)), 0);
}

const totalLevelOf = (c: Pick<RawCharacterState, 'classes'>): number => c.classes.reduce((n, k) => n + k.level, 0);

/**
 * The sheet with its maximum (and current) HP moved by what changing the item list does: adding Tough at level 5
 * is +10, removing it is -10. Current HP never drops below 0 or rises above the new maximum. The same HP is
 * not counted twice: Level-Up adds a new feat's HP itself and does not call this.
 */
export function withPerLevelHpChange(prev: RawCharacterState, nextItems: CompendiumEntity[]): RawCharacterState {
  const delta = (perLevelHpBonus(nextItems) - perLevelHpBonus(prev.items)) * totalLevelOf(prev);
  if (delta === 0) return { ...prev, items: nextItems };
  const max = Math.max(1, prev.hp.max + delta);
  const current = Math.min(max, Math.max(0, prev.hp.current + (max - prev.hp.max)));
  return { ...prev, items: nextItems, hp: { ...prev.hp, max, current } };
}
