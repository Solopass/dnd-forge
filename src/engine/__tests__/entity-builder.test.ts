import { describe, expect, it } from 'vitest';
import {
  averageFormula,
  blankItemDraft,
  blankMonsterAction,
  blankMonsterDraft,
  blankSpellDraft,
  draftToEntity,
  entityToDraft,
  formatSaves,
  monsterDraftStats,
  proficiencyBonusForCr,
  suggestCr,
  type BuilderDraft,
  type MonsterDraft,
} from '../entity-builder';
import { sanitizeEntity } from '../import-normalize';
import type { CompendiumEntity } from '../../types/compendium';

const NOW = 1_700_000_000_000;

function build(d: BuilderDraft): CompendiumEntity {
  const res = draftToEntity(d, { now: NOW });
  if (!res.ok) throw new Error(JSON.stringify(res.errors));
  return res.entity;
}

function sampleMonster(): MonsterDraft {
  return {
    ...blankMonsterDraft(),
    name: 'Cinder Hound',
    size: 'large',
    creatureType: 'monstrosity',
    alignment: 'unaligned',
    ac: '14',
    hp: '6d10+12',
    speeds: 'walk 40 ft.',
    abilities: { str: '16', dex: '14', con: '14', int: '3', wis: '12', cha: '6' },
    saveProfs: ['dex'],
    skills: 'Perception +4',
    resistances: 'cold, fire',
    cr: '2',
    traits: [{ key: 't1', name: 'Keen Smell', text: 'Advantage on Perception checks that rely on smell.' }],
    actions: [
      { ...blankMonsterAction('multiattack'), key: 'a1', name: 'Multiattack', text: 'The hound makes two bite attacks.' },
      { ...blankMonsterAction('attack'), key: 'a2', name: 'Bite', toHit: '5', reach: '5 ft.', damage: '2d6+3', damageType: 'piercing', text: 'Plus 2 (1d4) fire damage.' },
      { ...blankMonsterAction('save'), key: 'a3', name: 'Ember Breath', saveDc: '12', saveAbility: 'dex', damage: '3d6', damageType: 'fire', halfOnSave: true },
    ],
  };
}

describe('averageFormula', () => {
  it('rounds down like a stat block', () => {
    expect(averageFormula('8d8+16')).toBe(52);
    expect(averageFormula('2d6 + 4')).toBe(11);
    expect(averageFormula('2d8+4')).toBe(13);
    expect(averageFormula('45')).toBe(45);
    expect(averageFormula('3d8')).toBe(13);
    expect(averageFormula('lots')).toBeNull();
    expect(averageFormula('')).toBeNull();
  });
});

describe('proficiencyBonusForCr', () => {
  it('steps every four CRs', () => {
    expect([0, 4, 5, 8, 9, 12, 13, 17, 21, 25, 29, 30].map((c) => proficiencyBonusForCr(c))).toEqual([2, 2, 3, 3, 4, 4, 5, 6, 7, 8, 9, 9]);
    expect(proficiencyBonusForCr('1/4')).toBe(2);
  });
});

describe('suggestCr (rough estimate)', () => {
  // SRD 5.1 stat lines: [name, true CR, ac, hp, attack, damage per round]. Allow a window around the real CR.
  const known: Array<[string, number, number, number, number, number]> = [
    ['Goblin', 0.25, 15, 7, 4, 5.5],
    ['Ogre', 2, 11, 59, 6, 13],
    ['Troll', 5, 15, 84, 7, 29],
    ['Young Red Dragon', 10, 18, 178, 10, 43],
    ['Adult Red Dragon', 17, 19, 256, 14, 60],
  ];
  const toNum = (cr: string) => (cr.includes('/') ? 1 / Number(cr.split('/')[1]) : Number(cr));
  for (const [name, cr, ac, hp, attackBonus, dpr] of known) {
    it(`${name} lands near CR ${cr}`, () => {
      const s = suggestCr({ ac, hp, attackBonus, dpr });
      const got = toNum(s.cr);
      const tolerance = cr <= 1 ? 0.5 : cr <= 5 ? 2 : cr * 0.3;
      expect(Math.abs(got - cr)).toBeLessThanOrEqual(tolerance);
      expect(s.roughEstimate).toBe(true);
    });
  }
  it('gets stronger as the numbers go up', () => {
    const weak = toNum(suggestCr({ ac: 12, hp: 20, dpr: 5, attackBonus: 3 }).cr);
    const strong = toNum(suggestCr({ ac: 18, hp: 200, dpr: 60, attackBonus: 12 }).cr);
    expect(strong).toBeGreaterThan(weak);
  });
  it('reports xp and proficiency for the suggestion', () => {
    const s = suggestCr({ ac: 15, hp: 84, dpr: 29, attackBonus: 7 });
    expect(s.xp).toBeGreaterThan(0);
    expect(s.proficiencyBonus).toBe(proficiencyBonusForCr(s.cr));
  });
  it('reads the stat line off a monster draft', () => {
    const stats = monsterDraftStats(sampleMonster());
    expect(stats).toMatchObject({ ac: 14, hp: 45, attackBonus: 5, saveDc: 12 });
    expect(stats!.dpr).toBeGreaterThan(0);
  });
});

describe('formatSaves', () => {
  it('adds the proficiency bonus for the CR', () => {
    expect(formatSaves({ str: '10', dex: '14', con: '10', int: '10', wis: '12', cha: '10' }, ['dex', 'wis'], '5')).toBe('Dex +5, Wis +4');
  });
});

describe('draftToEntity', () => {
  it('builds a clean monster entity', () => {
    const e = build(sampleMonster());
    expect(e.id).toBe(`hb-cinder-hound-${NOW.toString(36)}`);
    expect(e.source).toBe('Homebrew');
    expect(e.ruleset).toBe('homebrew');
    expect(e.category).toBe('monster');
    expect(e.monsterMeta).toMatchObject({ ac: 14, hp: 45, dexModifier: 2, cr: '2', size: 'large', saves: 'Dex +4' });
    expect(e.monsterMeta?.traits?.[0]).toBe('Keen Smell: Advantage on Perception checks that rely on smell.');
    expect(e.activities.map((a) => a.type)).toEqual(['utility', 'attack', 'save']);
    expect(e.activities[1]).toMatchObject({ attackBonusFormula: '5', damageFormula: '2d6+3', damageType: 'piercing' });
    expect(e.activities[1]!.description).toContain('Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) piercing damage.');
    expect(e.activities[2]).toMatchObject({ saveAbility: 'dex', saveDcFormula: '12', damageFormula: '3d6' });
  });

  it('gives the same output as running the entity through the importer', () => {
    const e = build(sampleMonster());
    const again = sanitizeEntity(e, { defaultRuleset: 'homebrew' });
    expect(again.ok && again.entity).toEqual(e);
    expect(again.ok && again.notes).toEqual([]);
  });

  it('builds spells and items that survive the importer unchanged', () => {
    const spell = build({
      ...blankSpellDraft(), name: 'Ash Lance', level: '2', school: 'Evocation', effect: 'save', saveAbility: 'dex',
      damage: '4d6', damageType: 'fire', upcast: '1d6', classes: ['Wizard'], concentration: true,
      description: 'A lance of ash.\nIt burns.',
    });
    expect(spell.spellLevel).toBe(2);
    expect(spell.activities[0]).toMatchObject({ type: 'save', resourceCost: { poolId: 'spell_slot_2', amount: 1 }, upcastDicePerLevel: '1d6' });
    const item = build({ ...blankItemDraft(), name: 'Sun Blade', category: 'weapon', damage: '1d8', damageType: 'radiant', magicBonus: '2', rarity: 'rare', attunement: true, weight: '3' });
    expect(item.activities[0]).toMatchObject({ attackBonusFormula: '@mod+@prof+2', damageFormula: '1d8+@mod+2' });
    expect(item.requiresAttunement).toBe(true);
    for (const e of [spell, item]) {
      const again = sanitizeEntity(e, { defaultRuleset: 'homebrew' });
      expect(again.ok && again.entity).toEqual(e);
    }
  });

  it('builds armor and shields', () => {
    const armor = build({ ...blankItemDraft(), name: 'Ash Plate', category: 'armor', armorBase: '17', armorKind: 'heavy' });
    expect(armor.acFormula).toEqual({ base: 17, dexCap: 0 });
    const light = build({ ...blankItemDraft(), name: 'Ash Leather', category: 'armor', armorBase: '11', armorKind: 'light' });
    expect(light.acFormula).toEqual({ base: 11, dexCap: null });
    expect(build({ ...blankItemDraft(), name: 'Ash Shield', category: 'shield' }).acFlatBonus).toBe(2);
  });
});

describe('entityToDraft round trip', () => {
  it('monster -> entity -> draft -> entity is stable', () => {
    const first = build(sampleMonster());
    const draft = entityToDraft(first)!;
    expect(draft.kind).toBe('monster');
    const second = build(draft);
    expect(second).toEqual(first);
    const m = draft as MonsterDraft;
    expect(m.hp).toBe('6d10+12');
    expect(m.abilities.str).toBe('16');
    expect(m.saveProfs).toEqual(['dex']);
    expect(m.actions.find((a) => a.kind === 'attack')?.text).toBe('Plus 2 (1d4) fire damage.');
  });

  it('spell and item round trips are stable', () => {
    const spell = build({ ...blankSpellDraft(), name: 'Ash Lance', level: '2', effect: 'attack', damage: '2d8', damageType: 'fire', upcast: '1d8', upcastStep: '2', classes: ['Wizard'], description: 'A lance.' });
    expect(spell.activities[0]?.upcastStep).toBe(2);
    expect(build(entityToDraft(spell)!)).toEqual(spell);
    const choiceSpell = build({ ...blankSpellDraft(), name: 'Prismatic Dart', level: '1', effect: 'attack', damage: '3d6', damageTypeOptions: ['acid', 'cold', 'fire'], classes: ['Wizard'], description: 'Choose an element.' });
    expect(choiceSpell.activities[0]?.damageTypeOptions).toEqual(['acid', 'cold', 'fire']);
    expect(choiceSpell.activities[0]?.damageType).toBeUndefined();
    expect(build(entityToDraft(choiceSpell)!)).toEqual(choiceSpell);
    const item = build({ ...blankItemDraft(), name: 'Ember Wand', category: 'gear', rarity: 'uncommon', attunement: true, charges: '7', cost: '500 gp', description: 'Spend a charge.' });
    expect(build(entityToDraft(item)!)).toEqual(item);
  });

  it('rejects invalid upcastStep values', () => {
    const zero = draftToEntity({ ...blankSpellDraft(), name: 'Test', level: '2', effect: 'attack', damage: '1d6', upcast: '1d6', upcastStep: '0' });
    expect(zero.ok).toBe(false);
    if (!zero.ok) expect(zero.errors.upcastStep).toBeTruthy();
    const bad = draftToEntity({ ...blankSpellDraft(), name: 'Test', level: '2', effect: 'attack', damage: '1d6', upcast: '1d6', upcastStep: 'two' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.upcastStep).toBeTruthy();
  });

  it('weapon fields are carried and round trip', () => {
    const bow = build({
      ...blankItemDraft(), name: 'Ash Bow', category: 'weapon', weaponKind: 'martial', weaponRanged: true,
      weaponProperties: ['ammunition', 'two-handed'], rangeNormal: '80', rangeLong: '320', weaponAbility: 'dex', damageType: 'piercing',
    });
    expect(bow.weapon).toEqual({ kind: 'martial', ranged: true, properties: ['ammunition', 'two-handed'], range: { normal: 80, long: 320 } });
    expect(build(entityToDraft(bow)!)).toEqual(bow);
    const sword = build({ ...blankItemDraft(), name: 'Oak Sword', category: 'weapon', weaponProperties: ['finesse'], versatileDamage: '1d10' });
    expect(sword.weapon).toEqual({ kind: 'simple', ranged: false, properties: ['finesse', 'versatile'], versatileDamage: '1d10' });
    expect(build(entityToDraft(sword)!)).toEqual(sword);
    const armor = build({ ...blankItemDraft(), name: 'Hide Coat', category: 'armor' });
    expect(armor.weapon).toBeUndefined();
  });

  it('rejects a bad weapon range or versatile damage', () => {
    const bad = draftToEntity({ ...blankItemDraft(), name: 'X', rangeNormal: '80', rangeLong: '40', versatileDamage: 'lots' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(Object.keys(bad.errors)).toEqual(expect.arrayContaining(['rangeNormal', 'versatileDamage']));
  });

  it('opens a plain SRD-like monster (no builder lines) as a draft', () => {
    const srd: CompendiumEntity = {
      id: 'srd-x', name: 'Wolf', source: 'SRD 5.1', ruleset: '2014', category: 'monster', entries: ['Wolf'],
      monsterMeta: { ac: 13, hp: 11, dexModifier: 2, cr: '0.25', size: 'medium', traits: ['Pack Tactics: Advantage near allies.'] },
      activities: [{ id: 'a', name: 'Bite', type: 'attack', actionEconomy: 'action', attackBonusFormula: '4', damageFormula: '2d4+2', damageType: 'piercing', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage.' }],
    };
    const d = entityToDraft(srd, { copy: true }) as MonsterDraft;
    expect(d.id).toBeUndefined();
    expect(d.name).toBe('Wolf (copy)');
    expect(d.cr).toBe('1/4');
    expect(d.abilities.dex).toBe('14');
    expect(d.hp).toBe('11');
    expect(d.actions[0]).toMatchObject({ kind: 'attack', toHit: '4', reach: '5 ft.', ranged: false, text: '' });
    const e = build(d);
    expect(e.name).toBe('Wolf (copy)');
    expect(e.id).toMatch(/^hb-wolf-copy-/);
    expect(e.source).toBe('Homebrew');
  });

  it('keeps the id when editing in place', () => {
    const e = build({ ...blankItemDraft(), name: 'Rope Staff', category: 'gear' });
    expect(build(entityToDraft(e)!).id).toBe(e.id);
  });

  it('returns null for categories the builders do not cover', () => {
    expect(entityToDraft({ id: 'b', name: 'Soldier', source: 's', ruleset: '2014', category: 'background', entries: [], activities: [] })).toBeNull();
  });
});

describe('invalid drafts give field errors', () => {
  it('monster', () => {
    const d = sampleMonster();
    d.name = ' ';
    d.ac = 'high';
    d.hp = 'lots';
    d.abilities.str = '99';
    d.cr = '77';
    d.actions[1]!.toHit = 'x';
    d.actions[1]!.damage = 'big';
    d.actions[2]!.saveDc = '';
    d.actions[0]!.text = '';
    d.traits[0]!.name = '';
    const res = draftToEntity(d);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(Object.keys(res.errors).sort()).toEqual([
      'abilities.str', 'ac', 'actions.0.text', 'actions.1.damage', 'actions.1.toHit', 'actions.2.saveDc', 'cr', 'hp', 'name', 'traits.0.name',
    ]);
  });

  it('spell and item', () => {
    const s = draftToEntity({ ...blankSpellDraft(), name: '', level: '12', effect: 'heal', damage: '' });
    expect(s.ok === false && Object.keys(s.errors).sort()).toEqual(['damage', 'level', 'name']);
    const i = draftToEntity({ ...blankItemDraft(), name: 'x', category: 'weapon', damage: '', magicBonus: '5', weight: '-1', charges: '0' });
    expect(i.ok === false && Object.keys(i.errors).sort()).toEqual(['charges', 'damage', 'magicBonus', 'weight']);
    const a = draftToEntity({ ...blankItemDraft(), name: 'x', category: 'armor', armorBase: '' });
    expect(a.ok === false && a.errors.armorBase).toBeTruthy();
  });
});

describe('long text survives', () => {
  it('keeps a trait longer than 100 characters whole', () => {
    const d = sampleMonster();
    const text = 'A long description. '.repeat(15).trim();
    d.traits = [{ key: 't', name: 'Wordy', text }];
    expect(build(d).monsterMeta?.traits?.[0]).toBe(`Wordy: ${text}`);
  });
});

describe('older homebrew weapons without weapon data', () => {
  it('keeps a bow ranged when edited and saved again', () => {
    const bow = {
      id: 'hb-old-longbow', name: 'Old Longbow', source: 'Homebrew', ruleset: '2014' as const, category: 'weapon' as const, entries: [],
      activities: [{ id: 'a', name: 'Old Longbow', type: 'attack' as const, actionEconomy: 'action' as const, attackAbility: 'dex' as const, attackBonusFormula: '@mod+@prof', damageFormula: '1d8+@mod', damageType: 'piercing' }],
    };
    const draft = entityToDraft(bow);
    expect(draft && draft.kind === 'item' && draft.weaponRanged).toBe(true);
    const club = { ...bow, id: 'hb-club', name: 'Old Club', activities: [{ ...bow.activities[0]!, name: 'Old Club' }] };
    const d2 = entityToDraft(club);
    expect(d2 && d2.kind === 'item' && d2.weaponRanged).toBe(false);
  });
});
