import { describe, expect, it } from 'vitest';
import type { CompendiumEntity } from '../../types/compendium';
import { fixEquipment, fixMagicWeapons, fixSpells, parseDamageType } from '../srd-data-fix';
import equipment14 from '../../custom-content/items/srd-2014-equipment.json';
import equipment24 from '../../custom-content/items/srd-2024-equipment.json';
import magic14 from '../../custom-content/items/srd-2014-magic-items.json';
import magic24 from '../../custom-content/items/srd-2024-magic-items.json';
import spells14 from '../../custom-content/spells/srd-2014-spells.json';
import spells24 from '../../custom-content/spells/srd-2024-spells.json';

const ent = (over: Partial<CompendiumEntity> & { name: string; category: CompendiumEntity['category'] }): CompendiumEntity => ({
  id: `t-${over.name}`,
  source: 'SRD 5.2',
  ruleset: '2024',
  activities: [],
  entries: [over.name],
  ...over,
});

const spell = (entries: string[], activity: Partial<NonNullable<CompendiumEntity['activities']>[number]>, level = 1): CompendiumEntity =>
  ent({
    name: 'Test Spell',
    category: 'spell',
    spellLevel: level,
    entries,
    activities: [{ id: 'a', name: 'Test Spell', type: 'save', actionEconomy: 'action', ...activity }],
  });

describe('srd-data-fix is idempotent on the built-in data', () => {
  const cases: Array<[string, unknown, (e: CompendiumEntity[]) => ReturnType<typeof fixEquipment>]> = [
    ['2014 equipment', equipment14, fixEquipment],
    ['2024 equipment', equipment24, fixEquipment],
    ['2014 magic items', magic14, fixMagicWeapons],
    ['2024 magic items', magic24, fixMagicWeapons],
    ['2014 spells', spells14, fixSpells],
    ['2024 spells', spells24, fixSpells],
  ];
  for (const [label, rows, fix] of cases) {
    it(`${label}: a second pass changes nothing`, () => {
      const before = rows as CompendiumEntity[];
      const { entities, report } = fix(before);
      expect(report.changed).toEqual({});
      expect(JSON.stringify(entities)).toBe(JSON.stringify(before));
    });
  }
});

describe('srd-data-fix equipment', () => {
  it('turns 2024 gear weapons and armor into weapons and armor, keeping ids', () => {
    const { entities, report } = fixEquipment([
      ent({ id: 'srd24-gear-dagger', name: 'Dagger', category: 'gear', weight: 1 }),
      ent({ id: 'srd24-gear-chain-mail', name: 'Chain Mail', category: 'gear', weight: 55 }),
      ent({ id: 'srd24-gear-half-plate-armor', name: 'Half-Plate Armor', category: 'gear', weight: 40 }),
      ent({ id: 'srd24-gear-shield', name: 'Shield', category: 'gear', weight: 6 }),
      ent({ id: 'srd24-gear-rope', name: 'Rope', category: 'gear', weight: 5 }),
    ]);
    const [dagger, mail, half, shield, rope] = entities;
    expect([dagger?.id, dagger?.category, dagger?.weaponMastery, dagger?.activities[0]?.attackAbility, dagger?.activities[0]?.damageFormula]).toEqual(['srd24-gear-dagger', 'weapon', 'Nick', 'dex', '1d4+@mod']);
    expect(dagger?.weapon?.properties).toEqual(['finesse', 'light', 'thrown']);
    expect([mail?.category, mail?.acFormula]).toEqual(['armor', { base: 16, dexCap: 0 }]);
    expect([half?.category, half?.acFormula]).toEqual(['armor', { base: 15, dexCap: 2 }]);
    expect([shield?.category, shield?.acFlatBonus, shield?.acFormula]).toEqual(['shield', 2, undefined]);
    expect(rope?.category).toBe('gear');
    expect(report.changed).toEqual({ '2024 gear became weapon': 1, '2024 gear became armor': 2, '2024 gear became shield': 1 });
  });

  it('makes the 2014 Shield a shield', () => {
    const { entities } = fixEquipment([ent({ id: 'srd14-arm-shield', name: 'Shield', ruleset: '2014', category: 'armor', acFormula: { base: 2, dexCap: 0 } })]);
    expect([entities[0]?.category, entities[0]?.acFlatBonus, entities[0]?.acFormula]).toEqual(['shield', 2, undefined]);
  });
});

describe('srd-data-fix spells', () => {
  it('reads the damage type for the activity\'s own dice', () => {
    expect(parseDamageType('A target takes 8d6 fire damage on a failed save.', '8d6')).toBe('fire');
    expect(parseDamageType('the target takes 1d4 + 1 Force damage', '1d4+1')).toBe('force');
    expect(parseDamageType('takes Force damage equal to 1d8 plus your spellcasting ability modifier', '1d8')).toBe('force');
    expect(parseDamageType('deals 3d8 damage of the chosen type', '3d8')).toBeUndefined();
    expect(parseDamageType('takes 18d6 fire damage', '8d6')).toBeUndefined();
  });

  it('fills damage type, upcast dice and cantrip scaling from the text', () => {
    const bolt = spell(
      ['A target takes 8d6 fire damage.', 'At Higher Levels: The damage increases by 1d6 for each slot level above 3rd.'],
      { damageFormula: '8d6' },
      3
    );
    const cantrip = spell(['The target takes 1d10 fire damage.', "This spell's damage increases by 1d10 when you reach 5th level (2d10), 11th level (3d10)."], { damageFormula: '1d10' }, 0);
    const { entities, report } = fixSpells([bolt, cantrip]);
    expect(entities[0]?.activities[0]).toMatchObject({ damageType: 'fire', upcastDicePerLevel: '1d6' });
    expect(entities[1]?.activities[0]).toMatchObject({ damageType: 'fire', damageFormula: '@cantripd10' });
    expect(report.unparsed).toEqual([]);
  });

  it('adds the spellcasting modifier once, only where the text states it', () => {
    const cure = spell(['A creature regains hit points equal to 2d8 plus your spellcasting ability modifier.'], { type: 'heal', damageFormula: '2d8' });
    const odd = spell(['You regain 2d8 hit points. Your spellcasting ability modifier matters elsewhere.'], { type: 'heal', damageFormula: '2d8' });
    const first = fixSpells([cure, odd]);
    expect(first.entities[0]?.activities[0]?.damageFormula).toBe('2d8 + @spell');
    expect(first.entities[1]?.activities[0]?.damageFormula).toBe('2d8');
    expect(first.report.unparsed.map((u) => u.code)).toEqual(['heal-no-mod']);
    expect(fixSpells(first.entities).entities[0]?.activities[0]?.damageFormula).toBe('2d8 + @spell');
  });

  it('leaves a spell it cannot read alone and reports it', () => {
    const orb = spell(['The target takes 3d8 damage of the chosen type.'], { damageFormula: '3d8' });
    const { entities, report } = fixSpells([orb]);
    expect(entities[0]).toBe(orb);
    expect(report.unparsed.map((u) => u.code)).toEqual(['damage-no-type']);
  });
});
