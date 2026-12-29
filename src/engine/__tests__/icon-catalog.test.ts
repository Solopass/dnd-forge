import { describe, expect, it } from 'vitest';
import {
  BUILTIN_ICON_KEYS,
  DEFAULT_CATEGORY_ICON,
  defaultIconForCategory,
  defaultIconForEntity,
  isBuiltinIconKey,
} from '../icon-catalog';
import type { ItemCategory } from '../../types/compendium';

const ALL_CATEGORIES: ItemCategory[] = [
  'weapon',
  'armor',
  'shield',
  'gear',
  'spell',
  'feature',
  'feat',
  'infusion',
  'monster',
  'background',
  'species',
];

describe('icon-catalog', () => {
  it('maps every ItemCategory to a valid built-in icon key', () => {
    for (const cat of ALL_CATEGORIES) {
      const key = DEFAULT_CATEGORY_ICON[cat];
      expect(isBuiltinIconKey(key), cat).toBe(true);
      expect(defaultIconForCategory(cat)).toBe(key);
    }
    expect(defaultIconForCategory(undefined)).toBe('star');
    expect(defaultIconForCategory('unknown')).toBe('star');
  });

  it('has unique built-in icon keys', () => {
    expect(new Set(BUILTIN_ICON_KEYS).size).toBe(BUILTIN_ICON_KEYS.length);
  });

  it('picks smart default icons for spells, weapons, gear, and monsters', () => {
    expect(defaultIconForEntity({ category: 'spell', name: 'Fireball', activities: [{ id: 'a', name: 'Fireball', type: 'save', actionEconomy: 'action', damageType: 'fire' }] })).toBe('flame');
    expect(defaultIconForEntity({ category: 'spell', name: 'Cure Wounds', activities: [{ id: 'a', name: 'Cure Wounds', type: 'heal', actionEconomy: 'action' }] })).toBe('heart');
    expect(defaultIconForEntity({ category: 'weapon', name: 'Longbow' })).toBe('bow');
    expect(defaultIconForEntity({ category: 'weapon', name: 'Greataxe' })).toBe('axe');
    expect(defaultIconForEntity({ category: 'gear', name: 'Potion of Healing' })).toBe('potion');
    expect(defaultIconForEntity({ category: 'monster', name: 'Young Red Dragon', monsterMeta: { ac: 18, hp: 178, dexModifier: 0, creatureType: 'dragon' } })).toBe('dragon');
  });
});
