import { describe, expect, it } from 'vitest';
import { buildCharacterFromDdbFields } from '../ddb-pdf-importer';
import { parseCharacterJson } from '../character-json';
import { runImportPipeline } from '../import-pipeline';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';
import type { CompendiumEntity } from '../../types/compendium';

// Synthetic sheet: a level 1 Paladin with a weapon that exists in both editions and a spell.
const fields = {
  CharacterName: 'Synth Paladin',
  ClassLevel: 'Paladin 1',
  Race: 'Human',
  STR: '16', DEX: '10', CON: '14', INT: '8', WIS: '10', CHA: '14',
  MaxHP: '12',
  'Wpn Name': 'Greatsword',
  'Wpn1 AtkBonus': '+5',
  'Wpn1 Damage': '2d6+3 slashing',
  'Spells 1014': 'Cure Wounds',
  'Eq Name0': 'Torch',
};

// a stand-in for the built-in 2024 SRD copy of the spell (the importer is handed these by the store)
const handMadeCure = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).find((e) => e.category === 'spell' && e.name === 'Cure Wounds')!;
const cure2024: CompendiumEntity = { ...structuredClone(handMadeCure), id: 'synth-cure-wounds-2024', ruleset: '2024', source: 'SRD 5.2', entries: ['Synthetic 2024 text.'] };

describe('D&D Beyond fields imported as 2014 or 2024', () => {
  it('2014: 2014 weapon entry, 2014 spell, no slots for a level 1 Paladin', () => {
    const { character } = buildCharacterFromDdbFields(fields, 'x', '2014', [cure2024]);
    expect(character.ruleset).toBe('2014');
    const sword = character.items.find((i) => i.category === 'weapon');
    expect(sword?.ruleset).toBe('2014');
    expect(sword?.weaponMastery).toBeUndefined();
    expect(character.items.find((i) => i.category === 'spell')?.entries.join(' ')).not.toContain('Synthetic 2024');
    expect(character.resources.filter((r) => r.isAutoSpellSlot)).toHaveLength(0);
  });

  it('2024: 2024 weapon entry with its mastery, the 2024 spell, level 1 slots', () => {
    const { character } = buildCharacterFromDdbFields(fields, 'x', '2024', [cure2024]);
    expect(character.ruleset).toBe('2024');
    const sword = character.items.find((i) => i.category === 'weapon');
    expect(sword?.ruleset).toBe('2024');
    expect(sword?.weaponMastery).toBe('Graze');
    expect(character.items.find((i) => i.category === 'spell')?.entries.join(' ')).toContain('Synthetic 2024');
    expect(character.resources.some((r) => r.isAutoSpellSlot && r.id === 'spell_slot_1' && r.max > 0)).toBe(true);
  });

  it('things the SRD does not know are stamped with the chosen edition, not always 2014', () => {
    const odd = { ...fields, 'Wpn Name': 'Moonblade', 'Spells 1014': 'Zorbo Beam' };
    for (const r of ['2014', '2024'] as const) {
      const { character } = buildCharacterFromDdbFields(odd, 'x', r);
      expect(character.items.filter((i) => i.category === 'weapon' || i.category === 'spell').map((i) => i.ruleset)).toEqual([r, r]);
    }
  });

  it('with no edition passed it is 2014 as before', () => {
    expect(buildCharacterFromDdbFields(fields).character.ruleset).toBe('2014');
  });
});

describe('character JSON: named or unnamed ruleset', () => {
  const body = { name: 'J', classes: [{ className: 'Fighter', level: 1, hitDie: 10 }], abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, hp: { current: 5, max: 5 } };

  it('a named ruleset is used as it is and counts as named', () => {
    for (const ruleset of ['2014', '2024', 'homebrew']) {
      const r = parseCharacterJson(JSON.stringify({ ...body, ruleset }), { fallbackRuleset: '2024' });
      expect(r.ok && r.character.ruleset).toBe(ruleset);
      expect(r.ok && r.rulesetNamed).toBe(true);
    }
  });

  it('a missing or bad ruleset is unnamed and takes the answer; 2014 without one', () => {
    for (const ruleset of [undefined, '2020', 5, null, '']) {
      const text = JSON.stringify({ ...body, ruleset });
      const none = parseCharacterJson(text);
      expect(none.ok && none.character.ruleset).toBe('2014');
      expect(none.ok && none.rulesetNamed).toBe(false);
      const asked = parseCharacterJson(text, { fallbackRuleset: '2024' });
      expect(asked.ok && asked.character.ruleset).toBe('2024');
    }
  });

  it('the suggestion rides along when the file names nothing', () => {
    const r = parseCharacterJson(JSON.stringify({ ...body, edition: '2024' }));
    expect(r.ok && r.suggestion?.ruleset).toBe('2024');
  });
});

describe('pipeline: several characters', () => {
  const mk = (name: string, ruleset?: string) => ({
    name, classes: [{ className: 'Fighter', level: 1, hitDie: 10 }], abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, hp: { current: 5, max: 5 },
    ...(ruleset ? { ruleset } : {}),
  });
  const text = JSON.stringify([mk('A'), mk('B'), mk('C', '2014'), mk('D', '2024')]);

  it('reports the unnamed ones once each and gives them the one answer; named ones keep theirs', () => {
    const asked = runImportPipeline(text, { name: 'party.json', characterRuleset: '2024' });
    expect(asked.unnamedRuleset).toHaveLength(2);
    expect(Object.fromEntries(asked.characters.map((c) => [c.name, c.ruleset]))).toEqual({ A: '2024', B: '2024', C: '2014', D: '2024' });
    const plain = runImportPipeline(text, { name: 'party.json' });
    expect(plain.characters.map((c) => c.ruleset)).toEqual(['2014', '2014', '2014', '2024']);
  });

  it('a file where every character names its rules has nothing to ask', () => {
    const all = runImportPipeline(JSON.stringify([mk('C', '2014'), mk('D', '2024')]), { name: 'party.json' });
    expect(all.unnamedRuleset).toBeUndefined();
  });
});
