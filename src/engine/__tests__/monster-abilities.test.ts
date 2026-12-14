// Monster ability scores and saving throws: the readers, the built-in data, and the saves they give.
import { describe, expect, it } from 'vitest';
import m2014 from '../../custom-content/monsters/srd-2014-monsters.json';
import m2024 from '../../custom-content/monsters/srd-2024-monsters.json';
import type { AbilityKey } from '../../types/core';
import type { CompendiumEntity } from '../../types/compendium';
import { abilityScoresFromText, cleanAbilityScores, monsterSaveBonus, savesFromRaw, withScoresFromText } from '../monster-abilities';
import { proficiencyBonusForCr } from '../entity-builder';
import { sanitizeEntity } from '../import-normalize';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';

const KEYS: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const json: Record<string, CompendiumEntity[]> = { '2014': m2014 as unknown as CompendiumEntity[], '2024': m2024 as unknown as CompendiumEntity[] };
const hand = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).filter((e) => e.category === 'monster');
const bonuses = (e: CompendiumEntity) => KEYS.map((k) => monsterSaveBonus(e.monsterMeta, k, e.monsterMeta!.dexModifier));

describe('built-in monsters', () => {
  it.each(Object.entries(json))('%s: six scores each, in step with the Dexterity modifier and the proficiency bonus', (_year, list) => {
    for (const e of list) {
      const meta = e.monsterMeta!;
      expect(Object.keys(meta.abilities ?? {}), e.name).toEqual(KEYS);
      expect(Math.floor((meta.abilities!.dex! - 10) / 2), e.name).toBe(meta.dexModifier);
      for (const [, key, value] of (meta.saves ?? '').matchAll(/(\w+) ([+-]\d+)/g)) {
        const score = meta.abilities![key!.toLowerCase() as AbilityKey]!;
        expect(Number(value), `${e.name} ${key}`).toBe(Math.floor((score - 10) / 2) + proficiencyBonusForCr(meta.cr!));
      }
    }
  });

  it('hand-made ones have the numbers of their JSON copy', () => {
    expect(hand.filter((e) => !e.monsterMeta?.abilities).map((e) => e.name)).toEqual([]);
    for (const e of hand) {
      const twin = json['2014']!.find((x) => x.name === e.name);
      if (twin) expect(bonuses(e), e.name).toEqual(bonuses(twin));
    }
  });

  // read off the printed stat blocks: STR, DEX, CON, INT, WIS, CHA
  it.each([
    ['2014', 'Ancient Red Dragon', [10, 7, 16, 4, 9, 13]],
    ['2014', 'Lich', [0, 3, 10, 12, 9, 3]],
    ['2014', 'Goblin', [-1, 2, 0, 0, -1, -1]],
    ['2014', 'Ogre', [4, -1, 3, -3, -2, -2]],
    ['2014', 'Adult Black Dragon', [6, 7, 10, 2, 6, 8]],
    ['2024', 'Young White Dragon', [4, 3, 4, -2, 3, 1]],
  ])('%s %s saves as printed', (year, name, expected) => {
    expect(bonuses(json[year]!.find((e) => e.name === name)!)).toEqual(expected);
  });
});

describe('one save bonus', () => {
  it('takes the listed save, then the score, then the old fallback', () => {
    const meta = { abilities: { con: 18, dex: 8 }, saves: 'Constitution +9, Wis −1' };
    expect(monsterSaveBonus(meta, 'con')).toBe(9);
    expect(monsterSaveBonus(meta, 'wis')).toBe(-1);
    expect(monsterSaveBonus(meta, 'dex', 3)).toBe(-1);
    expect(monsterSaveBonus(meta, 'str')).toBe(0);
    expect(monsterSaveBonus(undefined, 'dex', 3)).toBe(3);
    expect(monsterSaveBonus(undefined, 'cha', 3)).toBe(0);
  });
});

describe('reading scores', () => {
  const scores = { str: 15, dex: 14, con: 11, int: 1, wis: 10, cha: 3 };
  it.each([
    'STR 15 (+2) DEX 14 (+2) CON 11 (+0) INT 1 (-5) WIS 10 (+0) CHA 3 (-4)',
    '15 (+2) 14 (+2) 11 (+0) 1 (−5) 10 (+0) 3 (−4)',
    '| 15 (+2) | 14 (+2) | 11 (+0) | 1 (-5) | 10 (+0) | 3 (-4) |',
  ])('from "%s"', (line) => {
    expect(abilityScoresFromText(['A spider.', line])).toEqual(scores);
  });

  it('never from a sentence, or a row whose modifiers do not fit', () => {
    expect(abilityScoresFromText(['Hit 15 (+2) and 14 (+2) and 11 (+0) and 1 (-5) and 10 (+0) and 3 (-4)'])).toBeUndefined();
    expect(abilityScoresFromText(['15 (+9) 14 (+2) 11 (+0) 1 (-5) 10 (+0) 3 (-4)'])).toBeUndefined();
  });

  it('keeps usable numbers only', () => {
    expect(cleanAbilityScores({ strength: 15, dex: '14', con: 99, int: 1.5, wis: 'x' })).toEqual({ str: 15, dex: 14 });
    expect(cleanAbilityScores([1, 2])).toBeUndefined();
  });

  it('saves from other tools', () => {
    expect(savesFromRaw({ save: { con: '+6', dex: '+3' } })).toBe('Dex +3, Con +6');
    expect(savesFromRaw({ proficiencies: [{ value: 8, proficiency: { index: 'saving-throw-int' } }, { value: 10, proficiency: { index: 'skill-perception' } }] })).toBe('Int +8');
    expect(savesFromRaw({ wisdom_save: 4, strength_save: null })).toBe('Wis +4');
    expect(savesFromRaw({})).toBeUndefined();
  });

  it('through the importer, and for homebrew saved before the field existed', () => {
    const raw = { name: 'Old Spider', category: 'monster', entries: ['Beast', 'STR 15 (+2) DEX 14 (+2) CON 11 (+0) INT 1 (-5) WIS 10 (+0) CHA 3 (-4)'], monsterMeta: { ac: 12, hp: 9, dexModifier: 2, cr: '1' } };
    const res = sanitizeEntity(raw, { defaultRuleset: 'homebrew', sourceLabel: 'Homebrew' });
    if (!res.ok) throw new Error(res.reason);
    expect(res.entity.monsterMeta!.abilities).toEqual(scores);
    const { abilities: _gone, ...meta } = res.entity.monsterMeta!;
    const old = { ...res.entity, monsterMeta: meta };
    expect(withScoresFromText([old])[0]!.monsterMeta!.abilities).toEqual(scores);
    const same = [res.entity];
    expect(withScoresFromText(same)).toBe(same);
  });
});
