import { describe, expect, it } from 'vitest';
import { buildCharacterFromDdbFields, findUnmappedDdbFields } from '../ddb-pdf-importer';

describe('ddb-pdf-importer diagnostics', () => {
  it('identifies unmapped non-empty PDF fields and ignores known DDB fields and blanks', () => {
    const fields: Record<string, string> = {
      CharacterName: 'Aria',
      ClassLevel: 'Fighter 3',
      STR: '16',
      AthleticsProf: 'Yes',
      CustomHomebrewBox: 'Runs fast',
      EmptyExtraField: '   ',
      MysteryTag2: 'Value',
    };

    expect(findUnmappedDdbFields(fields)).toEqual(['CustomHomebrewBox', 'MysteryTag2']);

    const summary = buildCharacterFromDdbFields(fields, 'Fallback');
    expect(summary.unmappedFields).toEqual(['CustomHomebrewBox', 'MysteryTag2']);
    expect(summary.warnings.some((w) => w.includes('2 unmapped PDF fields skipped: CustomHomebrewBox, MysteryTag2'))).toBe(true);
  });

  it('omits unmappedFields and unmapped warning when all non-empty fields are recognized', () => {
    const summary = buildCharacterFromDdbFields({
      CharacterName: 'Aria',
      ClassLevel: 'Wizard 2',
      INT: '16',
    });
    expect(summary.unmappedFields).toBeUndefined();
    expect(summary.warnings.some((w) => w.includes('unmapped PDF field'))).toBe(false);
  });

  it('flags unknown fields that start with known prefixes', () => {
    const fields: Record<string, string> = {
      AC: '15',
      CON: '14',
      'Wpn Name 2': 'Dagger',
      SpellName1: 'Shield',
      ConnectionNotes: 'Rival guild',
      SpeedNote: 'Slowed in mud',
      ActionSummary: 'Extra flavor',
    };
    expect(findUnmappedDdbFields(fields)).toEqual(['ActionSummary', 'ConnectionNotes', 'SpeedNote']);
  });

  it('recognizes all spaced and 2024 D&D Beyond field variants without false unmapped warnings', () => {
    const fields: Record<string, string> = {
      CharacterName: 'Theren',
      ClassLevel: 'Fighter 4',
      Species: 'Orc',
      FeaturesTraits1: '* Weapon Mastery • Fighter 1\nPush.',
      FeaturesTraits4: '* Tough • PHB',
      'Eq Name0': 'Longsword',
      'Eq Qty0': '1',
      'Eq Weight0': '3',
      'Attuned Name1': 'Cloak of Protection',
      AttunedName2: 'Ring of Protection',
      spellPrepared1: 'O',
      spellCastingTime1: '1 Action',
      spellSaveHit1: '+7',
      'Wpn Notes 1': 'Vex',
      'Wpn1 Notes': 'Sap',
      WpnNotes2: 'Nick',
      'Spells 1': 'Shield',
    };
    expect(findUnmappedDdbFields(fields)).toEqual([]);
    const summary = buildCharacterFromDdbFields(fields, 'Fallback');
    expect(summary.unmappedFields).toBeUndefined();
  });

  it('parses primary damage formula and type without mashing multi-clause weapon damage', () => {
    const summary = buildCharacterFromDdbFields({
      CharacterName: 'Flameblade',
      ClassLevel: 'Fighter 5',
      'Wpn Name': 'Flaming Longsword',
      'Wpn1 Damage': '1d8+3 slashing + 1d6 fire',
    });
    const wpn = summary.character.items.find((i) => i.name === 'Flaming Longsword');
    expect(wpn?.activities[0]?.damageFormula).toBe('1d8+3');
    expect(wpn?.activities[0]?.damageType).toBe('slashing');
  });

  it('grants 2024 Orc 120 ft darkvision fallback without misclassifying Half-Orc', () => {
    const orc = buildCharacterFromDdbFields(
      {
        CharacterName: 'Grum',
        ClassLevel: 'Barbarian 1',
        Species: 'Orc',
        FeaturesTraits1: '* Weapon Mastery • Barbarian 1\nCleave.',
      },
      'Fallback',
      '2024'
    );
    expect(orc.character.senses?.darkvision).toBe(120);

    const halfOrc = buildCharacterFromDdbFields(
      {
        CharacterName: 'Krag',
        ClassLevel: 'Fighter 1',
        Species: 'Half-Orc',
      },
      'Fallback',
      '2024'
    );
    expect(halfOrc.character.senses?.darkvision).toBe(60);
  });

  it('does not leak Fighter Second Wind into non-Fighter imports', () => {
    const summary = buildCharacterFromDdbFields(
      {
        CharacterName: 'Xillian',
        ClassLevel: 'Ranger 4',
        Race: 'Half-Orc',
        STR: '16',
        DEX: '12',
        CON: '15',
        INT: '10',
        WIS: '14',
        CHA: '8',
      },
      'Fallback',
      '2014'
    );
    expect(summary.character.resources.some((r) => r.id === 'auto_class_second_wind')).toBe(false);
    expect(summary.character.resources.find((r) => r.id === 'spell_slot_1')?.max).toBe(3);
  });

  it('parses actionEconomy and concentration for non-SRD spells from castingTime and duration', () => {
    const summary = buildCharacterFromDdbFields(
      {
        CharacterName: 'Xillian',
        ClassLevel: 'Ranger 4',
        spellHeader1: '=== 1st Level ===',
        spellName1: 'Hail of Thorns',
        spellCastingTime1: '1BA',
        spellDuration1: 'Concentration, up to 1 minute',
        spellNotes1: 'D: 1m, V',
        spellName2: 'Absorb Elements',
        spellCastingTime2: '1R',
        spellDuration2: '1 round',
      },
      'Fallback',
      '2014'
    );
    const hail = summary.character.items.find((i) => i.name === 'Hail of Thorns');
    expect(hail?.concentration).toBe(true);
    expect(hail?.activities[0]?.actionEconomy).toBe('bonus_action');

    const absorb = summary.character.items.find((i) => i.name === 'Absorb Elements');
    expect(absorb?.concentration).toBeUndefined();
    expect(absorb?.activities[0]?.actionEconomy).toBe('reaction');
  });

  it('only sets overrides.ac when computed AC differs from the PDF AC', () => {
    const matching = buildCharacterFromDdbFields(
      {
        CharacterName: 'Xillian',
        ClassLevel: 'Ranger 4',
        DEX: '12',
        AC: '15',
        'Eq Name0': 'Scale Mail',
      },
      'Fallback',
      '2014'
    );
    expect(matching.character.overrides.ac).toBeUndefined();

    const differing = buildCharacterFromDdbFields(
      {
        CharacterName: 'Xillian',
        ClassLevel: 'Ranger 4',
        DEX: '12',
        AC: '17',
        'Eq Name0': 'Scale Mail',
      },
      'Fallback',
      '2014'
    );
    expect(differing.character.overrides.ac).toBe(17);
  });

  it('infers scaling weapon formulas for SRD-matched weapons and inherited Sentinel attack', () => {
    const summary = buildCharacterFromDdbFields(
      {
        CharacterName: 'Xillian',
        ClassLevel: 'Ranger 4',
        STR: '16',
        DEX: '12',
        'Wpn Name': 'Axe of Famine',
        'Wpn1 AtkBonus': '+6',
        'Wpn1 Damage': '1d6+4 slashing',
        'Wpn Name 2': 'Javelin',
        'Wpn2 AtkBonus': '+5',
        'Wpn2 Damage': '1d6+3 piercing',
        'Wpn Name 3': 'Longbow',
        'Wpn3 AtkBonus': '+3',
        'Wpn3 Damage': '1d8+1 piercing',
        Actions1: '* Sentinel Attack • PHB 169\nMake a melee weapon attack.',
      },
      'Fallback',
      '2014'
    );

    const axe = summary.character.items.find((i) => i.name === 'Axe of Famine');
    expect(axe?.activities[0]?.attackAbility).toBe('str');
    expect(axe?.activities[0]?.attackBonusFormula).toBe('@mod+@prof+1');
    expect(axe?.activities[0]?.damageFormula).toBe('1d6+@mod+1');

    const javelin = summary.character.items.find((i) => i.name === 'Javelin');
    expect(javelin?.activities[0]?.attackAbility).toBe('str');
    expect(javelin?.activities[0]?.attackBonusFormula).toBe('@mod+@prof');
    expect(javelin?.activities[0]?.damageFormula).toBe('1d6+@mod');

    const longbow = summary.character.items.find((i) => i.name === 'Longbow');
    expect(longbow?.activities[0]?.attackAbility).toBe('dex');
    expect(longbow?.activities[0]?.attackBonusFormula).toBe('@mod+@prof');
    expect(longbow?.activities[0]?.damageFormula).toBe('1d8+@mod');

    const sentinel = summary.character.items.find((i) => i.name === 'Sentinel Attack');
    expect(sentinel?.activities[0]?.attackBonusFormula).toBe('@mod+@prof+1');
    expect(sentinel?.activities[0]?.damageFormula).toBe('1d6+@mod+1');
  });

  it('infers scaling formulas for Finesse weapons using either DEX or STR regardless of SRD default', () => {
    const dexFighter = buildCharacterFromDdbFields(
      {
        CharacterName: 'Lyra',
        ClassLevel: 'Fighter 4',
        STR: '10',
        DEX: '18',
        'Wpn Name': 'Dagger',
        'Wpn1 AtkBonus': '+6',
        'Wpn1 Damage': '1d4+4 piercing',
        Actions1: '* Sentinel Attack • PHB 169\nMake a melee weapon attack.',
      },
      'Fallback',
      '2014'
    );
    const dagger = dexFighter.character.items.find((i) => i.name === 'Dagger');
    expect(dagger?.activities[0]?.attackAbility).toBe('dex');
    expect(dagger?.activities[0]?.attackBonusFormula).toBe('@mod+@prof');
    expect(dagger?.activities[0]?.damageFormula).toBe('1d4+@mod');

    const sentinel = dexFighter.character.items.find((i) => i.name === 'Sentinel Attack');
    expect(sentinel?.activities[0]?.attackAbility).toBe('dex');
    expect(sentinel?.activities[0]?.attackBonusFormula).toBe('@mod+@prof');
    expect(sentinel?.activities[0]?.damageFormula).toBe('1d4+@mod');
  });

  it('matches non-SRD spells, feats, and features from custom extraPool in mine > SRD > free5e order', () => {
    const customHail = {
      id: 'my-pack:hail-of-thorns',
      packId: 'my-pack',
      name: 'Hail of Thorns',
      source: 'My Homebrew Pack',
      ruleset: '2014' as const,
      category: 'spell' as const,
      spellLevel: 1,
      concentration: true,
      castingTime: '1 bonus action',
      duration: 'Concentration, up to 1 minute',
      activities: [
        {
          id: 'act-hail',
          name: 'Cast Hail of Thorns',
          type: 'save' as const,
          actionEconomy: 'bonus_action' as const,
          saveAbility: 'dex' as const,
          saveDcFormula: '8+@prof+@spell',
          damageFormula: '1d10',
          damageType: 'piercing',
          description: 'Thorns erupt in a 5-foot radius around the target.',
        },
      ],
      entries: ['Thorns erupt in a 5-foot radius around the target.'],
    };
    const customLongbow = {
      id: 'my-pack:longbow',
      packId: 'my-pack',
      name: 'Longbow',
      source: 'My Homebrew Pack',
      ruleset: '2014' as const,
      category: 'weapon' as const,
      activities: [
        {
          id: 'act-custom-longbow',
          name: 'Longbow',
          type: 'attack' as const,
          actionEconomy: 'action' as const,
          attackAbility: 'dex' as const,
          attackBonusFormula: '@mod+@prof',
          damageFormula: '1d10+@mod',
          damageType: 'piercing',
          description: 'Custom heavy-draw longbow.',
        },
      ],
      entries: ['Custom heavy-draw longbow.'],
    };
    const free5eLongbow = {
      id: 'free5e:longbow',
      packId: 'free5e',
      name: 'Longbow',
      source: 'Free5e',
      ruleset: '2014' as const,
      category: 'weapon' as const,
      activities: [
        {
          id: 'act-f5e-longbow',
          name: 'Longbow',
          type: 'attack' as const,
          actionEconomy: 'action' as const,
          damageFormula: '1d4',
          damageType: 'piercing',
          description: 'Should not beat mine or SRD.',
        },
      ],
      entries: ['Should not beat mine or SRD.'],
    };
    const customFeat = {
      id: 'my-pack:sentinel',
      packId: 'my-pack',
      name: 'Sentinel',
      source: 'My Homebrew Pack',
      ruleset: '2014' as const,
      category: 'feat' as const,
      activities: [
        {
          id: 'act-sentinel',
          name: 'Sentinel Opportunity Stop',
          type: 'utility' as const,
          actionEconomy: 'reaction' as const,
          description: 'Reduces target speed to 0 on opportunity hit.',
        },
      ],
      entries: ['Reduces target speed to 0 on opportunity hit.'],
    };

    const summary = buildCharacterFromDdbFields(
      {
        CharacterName: 'Xillian',
        ClassLevel: 'Ranger 4',
        DEX: '12',
        'Wpn Name': 'Longbow',
        'Wpn1 Notes': 'Ranged',
        spellHeader1: '=== 1st Level ===',
        spellName1: 'Hail of Thorns',
        spellCastingTime1: '1BA',
        spellDuration1: 'Concentration, up to 1 minute',
        FeaturesTraits1: '=== Feats ===\n* Sentinel • PHB 169\nSpeed drops to 0.',
      },
      'Fallback',
      '2014',
      [free5eLongbow, customHail, customLongbow, customFeat]
    );

    const hail = summary.character.items.find((i) => i.name === 'Hail of Thorns');
    expect(hail?.activities[0]?.damageFormula).toBe('1d10');
    expect(hail?.activities[0]?.actionEconomy).toBe('bonus_action');
    expect(hail?.concentration).toBe(true);
    expect(hail?.entries.some((e) => e.includes('5-foot radius'))).toBe(true);

    const longbow = summary.character.items.find((i) => i.name === 'Longbow');
    expect(longbow?.source).toBe('My Homebrew Pack');
    expect(longbow?.entries).toContain('Custom heavy-draw longbow.');

    const sentinel = summary.character.items.find((i) => i.name === 'Sentinel');
    expect(sentinel?.source).toBe('My Homebrew Pack');
    expect(sentinel?.activities[0]?.actionEconomy).toBe('reaction');
    expect(sentinel?.entries[0]).toContain('opportunity hit');
  });

  it('marks weapon/item and charge-based spells with excludeFromSpellLimits without forcing alwaysPrepared', () => {
    const summary = buildCharacterFromDdbFields(
      {
        CharacterName: 'Arin',
        ClassLevel: 'Wizard 5',
        INT: '16',
        spellHeader1: '=== 1st Level ===',
        spellName1: 'Shield',
        spellSource1: 'Wizard',
        spellName2: 'Fireball',
        spellSource2: 'Wand of Fireballs',
        spellNotes2: '3 Charges',
        spellName3: 'Custom Spark',
        spellSource3: 'Ring of Sparks',
      },
      'Fallback',
      '2014'
    );

    const shield = summary.character.items.find((i) => i.name === 'Shield');
    expect(shield?.excludeFromSpellLimits).toBeUndefined();
    expect(shield?.alwaysPrepared).toBeUndefined();

    const fireball = summary.character.items.find((i) => i.name === 'Fireball');
    expect(fireball?.excludeFromSpellLimits).toBe(true);
    expect(fireball?.alwaysPrepared).toBeUndefined();

    const spark = summary.character.items.find((i) => i.name === 'Custom Spark');
    expect(spark?.excludeFromSpellLimits).toBe(true);
    expect(spark?.alwaysPrepared).toBeUndefined();
  });

  it('preserves multiclass levels, attuned items, and does not wipe non-empty resources', () => {
    const summary = buildCharacterFromDdbFields(
      {
        CharacterName: 'Vaelen',
        ClassLevel: 'Fighter 3 / Wizard 2',
        STR: '16',
        INT: '16',
        'Eq Name0': 'Cloak of Protection',
        'Eq Qty0': '1',
        'Attuned Name1': 'Cloak of Protection',
      },
      'Fallback',
      '2014'
    );

    expect(summary.character.classes).toHaveLength(2);
    const totalLevels = summary.character.classes.reduce((sum, c) => sum + c.level, 0);
    expect(totalLevels).toBe(5);
    const cloak = summary.character.items.find((i) => i.name === 'Cloak of Protection');
    expect(cloak?.attuned).toBe(true);
    expect(Array.isArray(summary.character.resources)).toBe(true);
  });

  it('does not hijack 2014 Ranger features with 2024 or wrong-class compendium entries', () => {
    const bard2024Spellcasting = {
      id: 'srd24-feat-bard-spellcasting',
      name: 'Spellcasting',
      source: 'SRD 5.2',
      ruleset: '2024' as const,
      category: 'feature' as const,
      activities: [],
      entries: ['You have learned to cast spells through your bardic arts. Charisma is your spellcasting ability for your Bard spells.'],
    };
    const bard2014Spellcasting = {
      id: 'srd14-feat-bard-spellcasting',
      name: 'Spellcasting',
      source: 'SRD 5.1',
      ruleset: '2014' as const,
      category: 'feature' as const,
      activities: [],
      entries: ['Charisma is your spellcasting ability for your Bard spells.'],
    };
    const ranger2024FavoredEnemy = {
      id: 'srd24-feat-favored-enemy',
      name: 'Favored Enemy',
      source: 'SRD 5.2',
      ruleset: '2024' as const,
      category: 'feature' as const,
      activities: [],
      entries: ["You always have the Hunter's Mark spell prepared."],
    };

    const summary = buildCharacterFromDdbFields(
      {
        CharacterName: 'Xillian the Wise',
        ClassLevel: 'Ranger 4',
        WIS: '14',
        FeaturesTraits1: [
          '=== RANGER FEATURES ===',
          '* Favored Enemy • PHB 91',
          'You have advantage on Survival checks to track your favored enemies.',
          '* Spellcasting • PHB 91',
          'You can cast known ranger spells using WIS as your spellcasting modifier (Spell DC 12, Spell Attack +4).',
        ].join('\n'),
      },
      'Fallback',
      '2014',
      [bard2024Spellcasting, bard2014Spellcasting, ranger2024FavoredEnemy]
    );

    const favored = summary.character.items.find((i) => i.name === 'Favored Enemy');
    expect(favored?.ruleset).toBe('2014');
    expect(favored?.entries.join(' ')).toContain('advantage on Survival checks');
    expect(favored?.entries.join(' ')).not.toContain("Hunter's Mark");

    const spellcasting = summary.character.items.find((i) => i.name === 'Spellcasting');
    expect(spellcasting?.ruleset).toBe('2014');
    expect(spellcasting?.entries.join(' ')).toContain('ranger spells using WIS');
    expect(spellcasting?.entries.join(' ')).not.toContain('Bard spells');
  });

  it('converts standard Unarmed Strike to dynamic STR formulas, skips empty boilerplate stubs, and cleans NBSP backstory', () => {
    const summary = buildCharacterFromDdbFields(
      {
        CharacterName: 'Xillian the Wise',
        ClassLevel: 'Ranger 4',
        STR: '16',
        'Wpn Name': 'Unarmed Strike',
        'Wpn1 AtkBonus': '+5',
        'Wpn1 Damage': '4 Bludgeoning',
        FeaturesTraits1: [
          '=== RANGER FEATURES ===',
          '* Hit Points • PHB 90',
          '* Proficiencies • PHB 90',
          '* Darkvision • BR 41',
          'You can see in darkness up to 60 ft.',
        ].join('\n'),
        Backstory: 'Hello\u00a0world\u00a0from\u00a0Durant.',
      },
      'Fallback',
      '2014'
    );

    const unarmed = summary.character.items.find((i) => i.name === 'Unarmed Strike');
    expect(unarmed?.activities[0]?.attackAbility).toBe('str');
    expect(unarmed?.activities[0]?.attackBonusFormula).toBe('@mod+@prof');
    expect(unarmed?.activities[0]?.damageFormula).toBe('1+@mod');
    expect(unarmed?.activities[0]?.damageType).toBe('bludgeoning');

    expect(summary.character.items.some((i) => i.name === 'Hit Points')).toBe(false);
    expect(summary.character.items.some((i) => i.name === 'Proficiencies')).toBe(false);
    expect(summary.character.items.some((i) => i.name === 'Darkvision')).toBe(true);

    expect(summary.character.details?.backstory).toBe('Hello world from Durant.');
  });

  it('converts DDB PDF total stack weights to per-unit weights for encumbrance math', () => {
    const summary = buildCharacterFromDdbFields(
      {
        CharacterName: 'Xillian the Wise',
        ClassLevel: 'Ranger 4',
        STR: '16',
        'Eq Name0': 'Rations (1 day)',
        'Eq Qty0': '10',
        'Eq Weight0': '20 lb.',
        'Eq Name1': 'Piton',
        'Eq Qty1': '10',
        'Eq Weight1': '2.5 lb.',
        'Eq Name2': 'Arrows',
        'Eq Qty2': '20',
        'Eq Weight2': '1 lb.',
        'Eq Name3': 'Backpack',
        'Eq Qty3': '1',
        'Eq Weight3': '5 lb.',
      },
      'Fallback',
      '2014'
    );

    const rations = summary.character.items.find((i) => i.name === 'Rations (1 day)');
    expect(rations?.quantity).toBe(10);
    expect(rations?.weight).toBe(2);

    const piton = summary.character.items.find((i) => i.name === 'Piton');
    expect(piton?.quantity).toBe(10);
    expect(piton?.weight).toBe(0.25);

    const arrows = summary.character.items.find((i) => i.name === 'Arrows');
    expect(arrows?.quantity).toBe(20);
    expect(arrows?.weight).toBe(0.05);

    const backpack = summary.character.items.find((i) => i.name === 'Backpack');
    expect(backpack?.quantity).toBe(1);
    expect(backpack?.weight).toBe(5);
  });
});
