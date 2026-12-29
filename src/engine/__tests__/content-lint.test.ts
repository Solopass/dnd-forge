import { describe, expect, it } from 'vitest';
import type { RawCharacterState } from '../../types/character';
import type { CompendiumEntity } from '../../types/compendium';
import { lintCompendiumEntities, lintPackCharacters } from '../content-lint';

const baseEntity: CompendiumEntity = {
  id: 'test-1',
  name: 'Test Item',
  source: 'Test',
  ruleset: '2024',
  category: 'gear',
  activities: [],
  entries: [],
};

describe('content-lint', () => {
  it('flags weapons missing damage dice or damage type, and gear with weapon metadata', () => {
    const missingAtk: CompendiumEntity = {
      ...baseEntity,
      id: 'w-no-atk',
      name: 'Mystery Blade',
      category: 'weapon',
    };
    const asGear: CompendiumEntity = {
      ...baseEntity,
      id: 'g-weapon',
      name: 'Secret Dagger',
      category: 'gear',
      weapon: { kind: 'simple', ranged: false, properties: ['light'] },
    };
    const net: CompendiumEntity = {
      ...baseEntity,
      id: 'srd-net',
      name: 'Net',
      category: 'weapon',
    };
    const issues = lintCompendiumEntities([missingAtk, asGear, net]);
    expect(issues.some((i) => i.id === 'w-no-atk' && i.code === 'weapon-missing-damage')).toBe(true);
    expect(issues.some((i) => i.id === 'g-weapon' && i.code === 'weapon-as-gear')).toBe(true);
    expect(issues.some((i) => i.id === 'srd-net')).toBe(false);
  });

  it('flags +1/+2/+3 items without matching magicBonus, but accepts set magicBonus or shield acFlatBonus', () => {
    const bad: CompendiumEntity = {
      ...baseEntity,
      id: 'bad-armor',
      name: 'Armor +2',
      category: 'armor',
    };
    const goodWeapon: CompendiumEntity = {
      ...baseEntity,
      id: 'good-wpn',
      name: 'Longsword +1',
      category: 'weapon',
      magicBonus: 1,
      activities: [{ id: 'a', name: 'Hit', type: 'attack', actionEconomy: 'action', damageFormula: '1d8 + @str', damageType: 'slashing' }],
    };
    const goodShield: CompendiumEntity = {
      ...baseEntity,
      id: 'good-sh',
      name: 'Shield +1',
      category: 'shield',
      acFlatBonus: 3,
    };
    const issues = lintCompendiumEntities([bad, goodWeapon, goodShield]);
    expect(issues.map((i) => i.id)).toEqual(['bad-armor']);
  });

  it('flags nonsense weights and uniform placeholder weights per category', () => {
    const lightPack: CompendiumEntity = {
      ...baseEntity,
      id: 'pack-1',
      name: "Explorer's Pack",
      weight: 2,
    };
    const lightHorse: CompendiumEntity = {
      ...baseEntity,
      id: 'horse-1',
      name: 'Riding Horse',
      weight: 1,
    };
    const uniform = Array.from({ length: 5 }, (_, i) => ({
      ...baseEntity,
      id: `u-${i}`,
      name: `Widget ${i}`,
      weight: 1,
    }));
    const issues = lintCompendiumEntities([lightPack, lightHorse]);
    expect(issues.some((i) => i.id === 'pack-1' && i.code === 'weight-sanity')).toBe(true);
    expect(issues.some((i) => i.id === 'horse-1' && i.code === 'weight-sanity')).toBe(true);

    const uniformIssues = lintCompendiumEntities(uniform);
    expect(uniformIssues.some((i) => i.code === 'category-placeholder-weight')).toBe(true);
  });

  it('flags monster stubs missing CR, AC, or HP', () => {
    const stub: CompendiumEntity = {
      ...baseEntity,
      id: 'hb-monster-aboleth',
      name: 'Aboleth',
      category: 'monster',
      monsterMeta: { ac: 17, hp: 135, dexModifier: -1 },
    };
    const ok: CompendiumEntity = {
      ...baseEntity,
      id: 'goblin',
      name: 'Goblin',
      category: 'monster',
      monsterMeta: { ac: 15, hp: 7, dexModifier: 2, cr: '1/4' },
    };
    const issues = lintCompendiumEntities([stub, ok]);
    expect(issues.length).toBe(1);
    expect(issues[0]?.code).toBe('monster-stub');
    expect(issues[0]?.id).toBe('hb-monster-aboleth');
  });

  it('flags 2014 magic weapons that mismatch their named base weapon', () => {
    const bad: CompendiumEntity = {
      ...baseEntity,
      id: 'bad-ls',
      name: 'Bad Flame Sword',
      ruleset: '2014',
      category: 'weapon',
      entries: ['Weapon (longsword), rare'],
      activities: [
        {
          id: 'atk',
          name: 'Bad Flame Sword',
          type: 'attack',
          actionEconomy: 'action',
          attackAbility: 'dex',
          damageFormula: '1d6 + @dex',
          damageType: 'piercing',
        },
      ],
    };
    const issues = lintCompendiumEntities([bad]);
    expect(issues.filter((i) => i.code === 'magic-weapon-base-mismatch').length).toBe(3);
  });

  it('flags pack characters whose proficiency bonus override mismatches level', () => {
    const badChar = {
      id: 'arata',
      name: 'Arata',
      classes: [{ className: 'Rogue', level: 1, hitDie: 8, casterProgression: 'none' }],
      overrides: { proficiencyBonus: 3 },
    } as unknown as RawCharacterState;
    const issues = lintPackCharacters([badChar]);
    expect(issues.length).toBe(1);
    expect(issues[0]?.code).toBe('character-prof-mismatch');
  });
});
