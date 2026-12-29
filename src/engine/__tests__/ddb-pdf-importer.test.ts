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
});
