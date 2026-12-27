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
});
