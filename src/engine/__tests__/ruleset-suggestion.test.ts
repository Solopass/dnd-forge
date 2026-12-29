import { describe, expect, it } from 'vitest';
import {
  combineSuggestions,
  editionFromText,
  suggestRulesetFromCharacterJson,
  suggestRulesetFromDdbFields,
} from '../ruleset-suggestion';

// Synthetic field data only. The keys were checked once against one real 2014 sheet; no real 2024 sheet was available.
const base = { CharacterName: 'Synth', ClassLevel: 'Fighter 3', Race: 'Elf', 'Wpn Name': 'Longsword' };

describe('suggestRulesetFromDdbFields', () => {
  it('a weapon mastery in the weapon notes is only a weak sign (D&D Beyond prints it on 2014 sheets too)', () => {
    const s = suggestRulesetFromDdbFields({ ...base, 'Wpn Notes 1': 'Martial, Versatile, Sap' });
    expect(s.ruleset).toBeNull();
    expect(s.reason).toMatch(/weak.*mastery "Sap"/);
  });

  it('a 2014 sheet whose weapons list masteries is still 2014', () => {
    const s = suggestRulesetFromDdbFields({ ...base, 'Wpn Notes 1': 'Vex', FeaturesTraits1: '* Ability Score Increase • PHB 23\nDex +2.' });
    expect(s.ruleset).toBe('2014');
  });

  it('Savage Attacker is a feat in both editions: no clear sign', () => {
    expect(suggestRulesetFromDdbFields({ ...base, FeaturesTraits1: '* Savage Attacker\nReroll damage.' }).ruleset).toBeNull();
  });

  it('the Weapon Mastery class feature means 2024', () => {
    const s = suggestRulesetFromDdbFields({ ...base, FeaturesTraits1: '* Weapon Mastery • Fighter 1\nChoose three weapons.' });
    expect(s.ruleset).toBe('2024');
  });

  it('a 2024 source label means 2024', () => {
    const s = suggestRulesetFromDdbFields({ ...base, FeaturesTraits1: "* Second Wind • Player's Handbook (2024)\nBonus action." });
    expect(s.ruleset).toBe('2024');
  });

  it('the racial trait "Ability Score Increase" means 2014', () => {
    const s = suggestRulesetFromDdbFields({ ...base, FeaturesTraits1: '* Ability Score Increase • Elf\nDex +2.' });
    expect(s.ruleset).toBe('2014');
  });

  it('an explicit edition field decides', () => {
    expect(suggestRulesetFromDdbFields({ ...base, Edition: '2024' }).ruleset).toBe('2024');
    expect(suggestRulesetFromDdbFields({ ...base, ruleset: '2014' }).ruleset).toBe('2014');
  });

  it('signs for both editions disagree: no clear sign', () => {
    const s = suggestRulesetFromDdbFields({ ...base, FeaturesTraits1: '* Ability Score Increase • Elf\nDex +2.', FeaturesTraits2: '* Weapon Mastery • Fighter 1\nThree weapons.' });
    expect(s.ruleset).toBeNull();
    expect(s.reason).toMatch(/disagree/);
  });

  it('a "Species" field or an older book alone is only a weak sign: no clear sign', () => {
    const species = suggestRulesetFromDdbFields({ CharacterName: 'X', Species: 'Elf' });
    expect(species.ruleset).toBeNull();
    expect(species.reason).toMatch(/weak/);
    const legacy = suggestRulesetFromDdbFields({ ...base, FeaturesTraits1: "* Fey Ancestry • Player's Handbook\nText." });
    expect(legacy.ruleset).toBeNull();
  });

  it('a 2024 sign beats a weak older-book label (2024 sheets can use older books)', () => {
    const s = suggestRulesetFromDdbFields({ ...base, FeaturesTraits1: "* Fey Ancestry • Xanathar's Guide\nText.\n* Weapon Mastery • Fighter 1\nThree weapons." });
    expect(s.ruleset).toBe('2024');
  });

  it('nothing to go on: no clear sign', () => {
    expect(suggestRulesetFromDdbFields(base).ruleset).toBeNull();
    expect(suggestRulesetFromDdbFields({}).ruleset).toBeNull();
  });

  it('ordinary words in other fields are not read as a mastery', () => {
    expect(suggestRulesetFromDdbFields({ ...base, Backstory: 'He would push, sap and slow his foes.' }).ruleset).toBeNull();
  });

  it('detects 2024 features in FeaturesTraits10+, Actions10+, and FeaturesAndTraits fields', () => {
    expect(
      suggestRulesetFromDdbFields({ ...base, FeaturesTraits10: '* Weapon Mastery • Fighter 1\nThree weapons.' }).ruleset
    ).toBe('2024');
    expect(
      suggestRulesetFromDdbFields({ ...base, FeaturesAndTraits1: '* Weapon Mastery • Fighter 1\nThree weapons.' }).ruleset
    ).toBe('2024');
    expect(
      suggestRulesetFromDdbFields({ ...base, Actions12: '* Weapon Mastery • Fighter 1\nThree weapons.' }).ruleset
    ).toBe('2024');
  });
});

describe('suggestRulesetFromCharacterJson', () => {
  it('reads an edition / rules field', () => {
    expect(suggestRulesetFromCharacterJson({ name: 'A', edition: '5.5e' }).ruleset).toBe('2024');
    expect(suggestRulesetFromCharacterJson({ name: 'A', rules: '2014 rules' }).ruleset).toBe('2014');
  });

  it('items that are all one edition count, a mastery alone does not', () => {
    const items = [{ ruleset: '2024' }, { ruleset: '2024' }];
    expect(suggestRulesetFromCharacterJson({ name: 'A', items }).ruleset).toBe('2024');
    expect(suggestRulesetFromCharacterJson({ name: 'A', items: [{ ruleset: '2014' }, { ruleset: '2014' }] }).ruleset).toBe('2014');
    expect(suggestRulesetFromCharacterJson({ name: 'A', items: [{ ruleset: '2024' }, { ruleset: '2014' }] }).ruleset).toBeNull();
    expect(suggestRulesetFromCharacterJson({ name: 'A', items: [{ name: 'Axe', weaponMastery: 'Cleave' }] }).ruleset).toBeNull();
  });

  it('a single item or nothing is no clear sign', () => {
    expect(suggestRulesetFromCharacterJson({ name: 'A', items: [{ ruleset: '2024' }] }).ruleset).toBeNull();
    expect(suggestRulesetFromCharacterJson({ name: 'A' }).ruleset).toBeNull();
  });
});

describe('helpers', () => {
  it('editionFromText', () => {
    expect(editionFromText('2024')).toBe('2024');
    expect(editionFromText(2014)).toBe('2014');
    expect(editionFromText('5e')).toBeNull();
    expect(editionFromText({})).toBeNull();
  });

  it('combineSuggestions gives one answer only when they agree', () => {
    const a = { ruleset: '2024' as const, reason: 'x.' };
    const b = { ruleset: null, reason: 'y.' };
    expect(combineSuggestions([a, a]).ruleset).toBe('2024');
    expect(combineSuggestions([a, b]).ruleset).toBeNull();
    expect(combineSuggestions([b, b]).ruleset).toBeNull();
    expect(combineSuggestions([]).ruleset).toBeNull();
  });
});
