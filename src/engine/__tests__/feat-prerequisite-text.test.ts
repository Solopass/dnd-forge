import { describe, expect, it } from 'vitest';
import { featTypeFromText, findPrerequisiteLine, parseFeatPrerequisiteText } from '../feat-prerequisite-text';

describe('parseFeatPrerequisiteText', () => {
  it.each([
    ['Strength 13 or higher', { abilities: { anyOf: [{ ability: 'str', min: 13 }] } }],
    ['Strength or Dexterity 13 or higher', { abilities: { anyOf: [{ ability: 'str', min: 13 }, { ability: 'dex', min: 13 }] } }],
    ['Dexterity 13 or Strength 15', { abilities: { anyOf: [{ ability: 'dex', min: 13 }, { ability: 'str', min: 15 }] } }],
    ['Level 4+', { level: 4 }],
    ['The ability to cast at least one spell of 1st-level or higher', { spellcasting: true }],
    ['4th level or higher', { level: 4 }],
    ['The ability to cast at least one spell', { spellcasting: true }],
    ['Proficiency with medium armor', { proficiency: 'medium_armor' }],
    ['Proficiency with heavy armor', { proficiency: 'heavy_armor' }],
    ['Level 4+, Strength or Dexterity 13+', { level: 4, abilities: { anyOf: [{ ability: 'str', min: 13 }, { ability: 'dex', min: 13 }] } }],
  ])('%s', (text, expected) => {
    expect(parseFeatPrerequisiteText(text)).toMatchObject({ text, ...expected });
  });
  it('a spell level is not a character level', () => {
    expect(parseFeatPrerequisiteText('The ability to cast at least one spell of 1st-level or higher')?.level).toBeUndefined();
  });
  it('keeps unknown rules as text only and ignores "None"', () => {
    expect(parseFeatPrerequisiteText('Dwarf, gnome or halfling')).toEqual({ text: 'Dwarf, gnome or halfling' });
    expect(parseFeatPrerequisiteText('None')).toBeUndefined();
  });
  it('finds the line and the 2024 type', () => {
    expect(findPrerequisiteLine(['*Prerequisite: Strength 13 or higher*', 'text'])).toBe('Strength 13 or higher');
    expect(findPrerequisiteLine(['Prerequisites: Level 4+', 'x'])).toBe('Level 4+');
    expect(findPrerequisiteLine(['nothing here'])).toBeUndefined();
    expect(featTypeFromText('General Feat (Prerequisite: Level 4+)')).toBe('general');
    expect(featTypeFromText('Epic Boon Feat')).toBe('epic_boon');
  });
});
