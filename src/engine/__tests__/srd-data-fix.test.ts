import { describe, expect, it } from 'vitest';
import type { CompendiumEntity } from '../../types/compendium';
import { fixEquipment, fixMagicItems, fixRiders, fixSpells, parseDamageType } from '../srd-data-fix';
import features14 from '../../custom-content/features/srd-2014-features.json';
import features24 from '../../custom-content/features/srd-2024-features.json';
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
    ['2014 magic items', magic14, fixMagicItems],
    ['2024 magic items', magic24, fixMagicItems],
    ['2014 spells', spells14, fixSpells],
    ['2024 spells', spells24, fixSpells],
    ['2014 features (riders)', features14, fixRiders],
    ['2024 features (riders)', features24, fixRiders],
    ['2014 spells (riders)', spells14, fixRiders],
    ['2024 spells (riders)', spells24, fixRiders],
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

describe('srd-data-fix riders', () => {
  it('fills the built-in rider by name and ruleset, once, and leaves other entries alone', () => {
    const rows = [
      ent({ id: 'f1', name: 'Rage', category: 'feature', ruleset: '2014' }),
      ent({ id: 'f2', name: 'Divine Smite', category: 'spell', ruleset: '2024', spellLevel: 1 }),
      ent({ id: 'f3', name: "Paladin's Smite", category: 'feature' }),
      ent({ id: 'f4', name: 'Divine Smite', category: 'feature', ruleset: '2014' }),
      ent({ id: 'f5', name: 'Rage', category: 'gear' }),
    ];
    const first = fixRiders(rows);
    expect(first.report.changed).toEqual({ 'rider filled': 2 });
    expect(first.entities.map((e) => e.rider?.id)).toEqual(['rage', undefined, undefined, 'divine-smite', undefined]);
    expect(fixRiders(first.entities).report.changed).toEqual({});
  });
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

  it('types a damaging utility spell as a save from its one named saving throw', () => {
    const ball = spell(['Each creature in the area makes a Dexterity saving throw, taking 8d6 Fire damage on a failed save.'], { type: 'utility', damageFormula: '8d6', damageType: 'fire' });
    const { entities, report } = fixSpells([ball]);
    expect(entities[0]?.activities[0]).toMatchObject({ type: 'save', saveAbility: 'dex', saveDcFormula: '8+@prof+@spell', damageFormula: '8d6', damageType: 'fire' });
    expect(report.changed).toEqual({ 'utility made save': 1 });
    expect(fixSpells(entities).report.changed).toEqual({});
  });

  it('types a spell attack as an attack, and a heal that deals damage by its text', () => {
    const ray = spell(['Make a ranged spell attack. On a hit, the target takes 2d6 Fire damage.'], { type: 'utility', damageFormula: '2d6', damageType: 'fire' });
    const touch = spell(['Make a melee spell attack. On a hit, the target takes 3d6 necrotic damage and you regain hit points equal to half the damage.'], { type: 'heal', damageFormula: '3d6' });
    const kill = spell(['The target makes a Constitution saving throw, taking 14d6 Necrotic damage on a failed save.'], { type: 'heal', damageFormula: '14d6' });
    const { entities } = fixSpells([ray, touch, kill]);
    expect(entities[0]?.activities[0]).toMatchObject({ type: 'attack', attackBonusFormula: '@prof+@spell' });
    expect(entities[1]?.activities[0]).toMatchObject({ type: 'attack', attackBonusFormula: '@prof+@spell', damageType: 'necrotic' });
    expect(entities[2]?.activities[0]).toMatchObject({ type: 'save', saveAbility: 'con', damageType: 'necrotic' });
  });

  it('leaves real heals, hit point pools and temporary hit points alone or makes them utility', () => {
    const cure = spell(['A creature regains hit points equal to 2d8 plus your spellcasting ability modifier.'], { type: 'heal', damageFormula: '2d8 + @spell', damageType: 'healing' });
    const pool = spell(['Roll 5d8; the total is how many hit points of creatures this spell can affect.'], { type: 'heal', damageFormula: '5d8' });
    const temp = spell(['The target gains 2d4 + 4 temporary hit points. The target makes a Wisdom saving throw against something else.'], { type: 'utility', damageFormula: '2d4 + 4' });
    const { entities, report } = fixSpells([cure, pool, temp]);
    expect(entities[0]).toBe(cure);
    expect(entities[1]?.activities[0]?.type).toBe('utility');
    expect(entities[2]).toBe(temp);
    expect(report.changed).toEqual({ 'heal made utility': 1 });
  });

  it('reports a spell with several saving throws, or a save and a spell attack, and leaves it alone', () => {
    const wall = spell(['Make a Dexterity saving throw, taking 10d6 Cold damage. Later a Constitution saving throw applies.'], { type: 'utility', damageFormula: '10d6', damageType: 'cold' });
    const hand = spell(['Make a melee spell attack: 4d8 Force damage. The target must succeed on a Strength saving throw.'], { type: 'heal', damageFormula: '4d8' });
    const { entities, report } = fixSpells([wall, hand]);
    expect(entities[0]).toBe(wall);
    expect(entities[1]).toBe(hand);
    expect(report.unparsed.filter((u) => u.code === 'activity-type-ambiguous')).toHaveLength(2);
  });
});

describe('srd-data-fix magic shields', () => {
  const shield = (name: string): CompendiumEntity => ent({ id: `m-${name}`, name, category: 'armor', entries: ['Armor (Shield)', 'Text.'] });
  it('makes magic shields shields with 2 + N AC and leaves other magic armor alone', () => {
    const mail = ent({ id: 'm-mail', name: 'Armor +1', category: 'armor', entries: ['Armor (Any Light, Medium, or Heavy)'] });
    const { entities, report } = fixMagicItems([shield('Shield'), shield('Shield +2'), shield('Sentinel Shield'), mail]);
    expect(entities.map((e) => [e.category, e.acFlatBonus, e.weight])).toEqual([
      ['shield', 2, 6],
      ['shield', 4, 6],
      ['shield', 2, 6],
      ['armor', undefined, undefined],
    ]);
    expect(entities.every((e) => e.magicBonus === undefined && e.modifiers === undefined)).toBe(true);
    expect(report.changed).toEqual({ 'magic shield made a shield': 3 });
    expect(fixMagicItems(entities).report.changed).toEqual({});
  });

  it('the built-in magic shields carry an AC, standard 6 lb weight, and no second bonus', () => {
    const all = [...(magic14 as unknown as CompendiumEntity[]), ...(magic24 as unknown as CompendiumEntity[])].filter((e) => /^Armor \(shield\)/i.test(e.entries[0] ?? ''));
    expect(all.length).toBeGreaterThan(10);
    for (const e of all) {
      expect([e.id, e.category]).toEqual([e.id, 'shield']);
      const bakedBonus = Number(/\+(\d)$/.exec(e.name)?.[1] ?? 0);
      expect(e.acFlatBonus).toBe(2 + bakedBonus);
      expect(e.weight).toBe(6);
      if (bakedBonus > 0) expect(e.magicBonus).toBeUndefined();
    }
  });
});

describe('srd-data-fix Web', () => {
  it('removes bogus on-cast 2d4 fire damage and restrains on a failed save', () => {
    const web14 = (spells14 as unknown as CompendiumEntity[]).find((e) => e.id === 'srd14-spl-web')!;
    const web24 = (spells24 as unknown as CompendiumEntity[]).find((e) => e.id === 'srd24-spl-web')!;
    for (const web of [web14, web24]) {
      const a = web.activities[0]!;
      expect(a.damageFormula).toBeUndefined();
      expect(a.damageType).toBeUndefined();
      expect(a.inflicts).toEqual({ conditions: ['Restrained'], rounds: 600, concentration: true });
      expect(fixSpells([web]).report.changed).toEqual({});
    }
    const broken: CompendiumEntity = {
      ...web14,
      activities: [{ ...web14.activities[0]!, damageFormula: '2d4', damageType: 'fire', inflicts: undefined }],
    };
    const fixed = fixSpells([broken]);
    expect(fixed.report.changed).toEqual({ 'web spell fixed': 1 });
    expect(fixed.entities[0]!.activities[0]!.damageFormula).toBeUndefined();
    expect(fixed.entities[0]!.activities[0]!.damageType).toBeUndefined();
    expect(fixed.entities[0]!.activities[0]!.inflicts).toEqual({ conditions: ['Restrained'], rounds: 600, concentration: true });
  });

  it('wires Phase 4 save disadvantage and Flesh to Stone permanent petrification', () => {
    const shatter14 = (spells14 as unknown as CompendiumEntity[]).find((e) => e.id === 'srd14-spl-shatter')!;
    const shatter24 = (spells24 as unknown as CompendiumEntity[]).find((e) => e.id === 'srd24-spl-shatter')!;
    const sunbeam14 = (spells14 as unknown as CompendiumEntity[]).find((e) => e.id === 'srd14-spl-sunbeam')!;
    const sunburst14 = (spells14 as unknown as CompendiumEntity[]).find((e) => e.id === 'srd14-spl-sunburst')!;
    const fts14 = (spells14 as unknown as CompendiumEntity[]).find((e) => e.id === 'srd14-spl-flesh-to-stone')!;
    const fts24 = (spells24 as unknown as CompendiumEntity[]).find((e) => e.id === 'srd24-spl-flesh-to-stone')!;

    expect(shatter14.activities[0]!.affects).toEqual({ disadvantage: ['construct'] });
    expect(shatter24.activities[0]!.affects).toEqual({ disadvantage: ['construct'] });
    expect(sunbeam14.activities[0]!.affects).toEqual({ disadvantage: ['undead', 'ooze'] });
    expect(sunburst14.activities[0]!.affects).toEqual({ disadvantage: ['undead', 'ooze'] });
    expect(fts14.activities[0]!.inflicts?.then?.permanentOnExpire).toBe(true);
    expect(fts24.activities[0]!.inflicts?.then?.permanentOnExpire).toBe(true);
    expect(fixSpells([shatter14, shatter24, sunbeam14, sunburst14, fts14, fts24]).report.changed).toEqual({});
  });
});
