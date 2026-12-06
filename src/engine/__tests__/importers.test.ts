// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseCustomContentJson } from '../custom-content-loader';
import { getClassDefinition } from '../classes';
import { parseHomebrewMarkdownBlock } from '../statblock-parser';
import { extractStatblocksFromText, summarizeExtraction } from '../statblock-extractor';
import { adapt5eToolsPayload } from '../five-tools-adapter';
import {
  parseFree5eFeatMarkdown,
  parseFree5eMarkdownAuto,
  parseFree5eMarkdownBatch,
} from '../free5e-parser';
import { buildCharacterFromDdbFields } from '../ddb-pdf-importer';
import { runImportPipeline } from '../import-pipeline';
import { buildCampaignPackExport, fetchCampaignPackFromGitHub } from '../campaign-repo-sync';
import { createDefaultCampaign } from '../dm-tools';
import { planEntityImport } from '../import-preview';
import { normalizeFormula } from '../import-normalize';
import { db, exportFullBundle, importBackupBundle, upsertCompendiumEntities } from '../../storage/db';
import type { CompendiumEntity } from '../../types/compendium';

const ent = (id: string, name: string, extra: Partial<CompendiumEntity> = {}): CompendiumEntity => ({
  id, name, source: 'Test Book', ruleset: '2014', category: 'gear', activities: [], entries: ['x'], ...extra,
});

describe('a. app JSON + batch JSON', () => {
  const batch = JSON.stringify([
    { id: 'b-1', name: 'Synthetic Blade', category: 'weapon', source: 'Test Book', ruleset: '2014', activities: [], entries: ['Sharp.'] },
    { id: 'b-2', name: 'Test Noble', category: 'background', source: 'Test Book', entries: ['Rich.'] },
    { id: 'b-3', name: 'No Meta Beast', category: 'monster', entries: ['x'] },
    { id: 'b-4', category: 'gear' },
    { id: 'b-5', name: 'Odd Thing', category: 'vehicle' },
    {
      id: 'c-1', name: 'Test Hero', ruleset: '2014', level: 2, species: 'Human', background: 'Noble',
      classes: [{ name: 'Fighter', subclass: 'Champion', level: 2, hitDie: 'd10' }],
      abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 8 },
      hp: { current: 20, max: 20, temp: 0 }, ac: 16, speed: 30, proficiencyBonus: 2,
      savingThrows: ['str', 'con'], skills: ['athletics', 'bogus'],
      resourcePools: [{ id: 'ki', name: 'Ki', current: 2, max: 2, resetOn: 'short' }],
      equipment: ['b-1', 'missing-id'], features: [], spells: [],
    },
    { name: 'Broken Hero', abilities: { str: 10 }, classes: [] },
  ]);

  it('accepts or rejects every entry with a reason, and converts the simple character shape', () => {
    const r = parseCustomContentJson(batch, () => undefined, getClassDefinition);
    expect(r.entities.map((e) => e.id)).toEqual(['b-1', 'b-2']);
    expect(r.rejected.map((x) => x.name)).toEqual(['No Meta Beast', 'entry 4', 'Odd Thing', 'Broken Hero']);
    expect(r.rejected[0]!.reason).toMatch(/monsterMeta/);
    expect(r.rejected[2]!.reason).toMatch(/unknown category/);
    expect(r.rejected[3]!.reason).toMatch(/missing abilities|missing classes/);
    const hero = r.characters[0]!;
    expect(hero.baseAbilities.str).toBe(16);
    expect(hero.classes[0]).toMatchObject({ className: 'Fighter', subclassName: 'Champion', hitDie: 10 });
    expect(hero.items.map((i) => i.id)).toEqual(['b-1']);
    expect(hero.skillProficiencies.athletics).toBe(1);
    expect(hero.resources[0]).toMatchObject({ id: 'ki', recovery: 'short_rest' });
    expect(r.warnings.join(' ')).toMatch(/missing-id.*not found/);
    expect(r.warnings.join(' ')).toMatch(/bogus/);
  });
});

describe('b. Markdown paste', () => {
  it('SRD-style monster statblock: AC, HP, CR, DEX, attack and save activities', () => {
    const md = `**Test Wraith**
*Medium undead, neutral evil*
**Armor Class** 13
**Hit Points** 45 (6d8 + 18)
**Speed** 0 ft., fly 60 ft.
STR DEX CON INT WIS CHA
6 (-2) 16 (+3) 16 (+3) 12 (+1) 14 (+2) 15 (+2)
**Challenge** 5 (1,800 XP)
***Life Drain.*** *Melee Weapon Attack:* +6 to hit, reach 5 ft., one creature. *Hit:* 21 (4d8 + 3) necrotic damage.
***Wail.*** Each creature within 30 feet must succeed on a DC 13 Wisdom saving throw or be frightened.`;
    const { data, confidence } = parseHomebrewMarkdownBlock(md);
    expect(data.category).toBe('monster');
    expect(data.name).toBe('Test Wraith');
    expect(data.monsterMeta).toMatchObject({ ac: 13, hp: 45, dexModifier: 3, cr: '5', size: 'medium' });
    const drain = data.activities.find((a) => a.name === 'Life Drain')!;
    expect(drain).toMatchObject({ type: 'attack', attackBonusFormula: '+6', damageFormula: '4d8 + 3', damageType: 'necrotic' });
    expect(data.activities.find((a) => a.name === 'Wail')).toMatchObject({ type: 'save', saveAbility: 'wis', saveDcFormula: '13' });
    expect(confidence).toBe('high');
    expect(parseHomebrewMarkdownBlock(md).data.id).toBe(data.id); // same text, same id: re-pasting replaces
  });

  it('spell: level, fields, save, damage and the slot it costs', () => {
    const md = `### Test Flare
*3rd-level evocation*
**Casting Time:** 1 action
**Range:** 60 feet
**Components:** V, S
**Duration:** Concentration, up to 1 minute
Each creature in a 10-foot sphere must make a Dexterity saving throw. A target takes 6d6 fire damage on a failed save.`;
    const { data } = parseHomebrewMarkdownBlock(md);
    expect(data).toMatchObject({ category: 'spell', spellLevel: 3, range: '60 feet', concentration: true });
    expect(data.activities[0]).toMatchObject({
      type: 'save', saveAbility: 'dex', damageFormula: '6d6', damageType: 'fire',
      resourceCost: { poolId: 'spell_slot_3', amount: 1 },
    });
  });

  it('items: weapon damage and armor AC (armor is not a monster)', () => {
    const w = parseHomebrewMarkdownBlock('### Test Blade\nType: weapon\nDamage: 1d8 slashing\nA finesse blade.').data;
    expect(w.category).toBe('weapon');
    expect(w.activities[0]).toMatchObject({ type: 'attack', damageFormula: '1d8 + @dex', damageType: 'slashing' });
    const a = parseHomebrewMarkdownBlock('### Test Mail\nType: armor\nAC: 14 + Dex (max 2)\nHeavy-ish.').data;
    expect(a.category).toBe('armor');
    expect(a.monsterMeta).toBeUndefined();
    expect(a.acFormula).toEqual({ base: 14, dexCap: 2 });
  });

  it('a statblock under a spell or feat folder hint is still read as a monster, not by the Free5e reader', () => {
    const md = `**Test Wraith**
*Medium undead, neutral evil*
**Armor Class** 13
**Hit Points** 45 (6d8 + 18)
**Speed** 0 ft., fly 60 ft.
STR DEX CON INT WIS CHA
6 (-2) 16 (+3) 16 (+3) 12 (+1) 14 (+2) 15 (+2)
**Challenge** 5 (1,800 XP)
***Life Drain.*** *Melee Weapon Attack:* +6 to hit, reach 5 ft., one creature. *Hit:* 21 (4d8 + 3) necrotic damage.`;
    for (const categoryHint of ['spell', 'feat'] as const) {
      const res = runImportPipeline(md, { name: 'wraith.md', categoryHint });
      expect(res.format).toBe('homebrew-markdown');
      expect(res.rejected).toEqual([]);
      expect(res.accepted.map((e) => e.category)).toEqual(['monster']);
      expect(res.accepted[0]?.monsterMeta).toMatchObject({ ac: 13, hp: 45 });
    }
  });
});

describe('c. 5e.tools JSON and backup', () => {
  it('maps a 5etools-shaped spell (damage, save, slot, class list) and monster', () => {
    const { entities, skipped } = adapt5eToolsPayload({
      spell: [{
        name: 'Test Bolt', source: 'PHB', level: 2, time: [{ number: 1, unit: 'action' }],
        range: { type: 'point', distance: { type: 'feet', amount: 60 } },
        components: { v: true, s: true }, duration: [{ type: 'instant' }],
        savingThrow: ['dexterity'],
        entries: ['A target takes {@damage 4d6} fire damage on a failed save.'],
        classes: { fromClassList: [{ name: 'Wizard', source: 'PHB' }] },
      }, { name: 'Test Mend', level: 1, entries: ['The target regains {@dice 2d8} hit points.'] }, 5],
      monster: [{
        name: 'Test Imp', source: 'XMM', ac: [{ ac: 13 }], hp: { average: 22 }, dex: 16, cr: '1', size: ['T'],
        action: [{ name: 'Sting', entries: ['{@atk mw} {@hit 5} to hit, 5 ft. Hit: {@damage 1d4+3} piercing.'] }],
      }],
    });
    expect(skipped).toBe(1);
    const bolt = entities.find((e) => e.name === 'Test Bolt')!;
    expect(bolt).toMatchObject({ spellLevel: 2, castingTime: '1 action', range: '60 feet', components: 'V, S', classes: ['Wizard'] });
    expect(bolt.activities[0]).toMatchObject({ type: 'save', saveAbility: 'dex', damageFormula: '4d6', resourceCost: { poolId: 'spell_slot_2', amount: 1 } });
    expect(entities.find((e) => e.name === 'Test Mend')!.activities[0]).toMatchObject({ type: 'heal', damageFormula: '2d8' });
    const imp = entities.find((e) => e.name === 'Test Imp')!;
    expect(imp.ruleset).toBe('2024');
    expect(imp.monsterMeta).toMatchObject({ ac: 13, hp: 22, dexModifier: 3, cr: '1', size: 'tiny' });
    expect(imp.activities[0]).toMatchObject({ type: 'attack', attackBonusFormula: '+5', damageFormula: '1d4+3' });
  });

  beforeEach(async () => {
    await db.delete();
    await db.open();
  });
  afterEach(() => vi.restoreAllMocks());

  it('backup round trip: export -> wipe -> import gives identical data', async () => {
    await upsertCompendiumEntities([ent('rt-1', 'Round Trip', { entries: ['a', 'b'], spellLevel: 1 })]);
    await db.characters.put({ id: 'rt-c', name: 'Rounder', ruleset: '2014' } as never);
    await db.dupDecisions.put({ id: 'a|b', memberIds: ['a', 'b'], action: 'keep-both', decidedAt: 'x' });
    const first = await exportFullBundle();
    await db.delete();
    await db.open();
    const res = await importBackupBundle(JSON.parse(JSON.stringify(first)), 'merge');
    expect(res.importedEntities).toBe(1);
    const second = await exportFullBundle();
    expect({ ...second, exportedAt: '' }).toEqual({ ...first, exportedAt: '' });
  });
});

const SPELL = `#### Test Mend
[_metadata_:spell_name]:- "Test Mend"
[_metadata_:spell_level]:- "2"
[_metadata_:casting_time_amount]:- "1"
[_metadata_:casting_time_unit]:- "action"
[_metadata_:range]:- "Touch"

A creature you touch regains 2d8 hit points.
`;
const FEAT = `### Test Sturdy

You gain 2 extra hit points per level.
`;
const WEAPONS = `| Name | Cost | Damage | Weight | Properties |
|---|---|---|---|---|
| **Melee Weapons** | | | | |
| Test Rapier | 25 gp | 1d8 piercing | 2 lb. | Finesse |
| **Ranged Weapons** | | | | |
| Test Bow | 50 gp | 1d6 piercing | 2 lb. | Ammunition |
`;
const ARMOR = `| Armor | Cost | Armor Class (AC) | Strength | Stealth |
|---|---|---|---|---|
| Test Scale | 50 gp | 14 + Dex modifier (max 2) | — | Disadvantage |
| Test Plate | 1500 gp | 18 | Str 15 | Disadvantage |
| Test Shield | 10 gp | +2 | — | — |
`;

describe('d. Free5e sync', () => {
  it('parses a spell (slot + healing), a feat, and the weapons / armor tables', () => {
    const spell = parseFree5eMarkdownAuto(SPELL, 'spell')!;
    expect(spell.activities[0]).toMatchObject({ type: 'heal', damageFormula: '2d8', resourceCost: { poolId: 'spell_slot_2', amount: 1 } });
    const feat = parseFree5eFeatMarkdown(FEAT)!;
    expect(feat).toMatchObject({ id: 'free5e-feat-test-sturdy', category: 'feat' });
    const w = parseFree5eMarkdownBatch(WEAPONS, 'weapon');
    expect(w.map((e) => [e.name, e.activities[0]!.attackAbility])).toEqual([['Test Rapier', 'dex'], ['Test Bow', 'dex']]);
    const a = parseFree5eMarkdownBatch(ARMOR, 'armor');
    expect(a.map((e) => e.category)).toEqual(['armor', 'armor', 'shield']);
    expect(a[0]!.acFormula).toEqual({ base: 14, dexCap: 2 });
    expect(a[1]!.acFormula).toEqual({ base: 18, dexCap: 0 });
  });

  it('g. sync through mocked GitHub responses (tree + raw files), no network', async () => {
    const base = 'en-US/Characters_Codex/';
    const files: Record<string, string> = {
      [`${base}06_Spellcasting/Spell_Descriptions/T/Test_Mend.md`]: SPELL,
      [`${base}06_Spellcasting/Spell_Descriptions/T/_T.md`]: '### T\n\n[Test Mend](./Test_Mend.md)\n',
      [`${base}03_Creating_a_Character/Feats/Feats/Test_Sturdy.md`]: FEAT,
      [`${base}03_Creating_a_Character/Equipment/Weapons_table.md`]: WEAPONS,
      [`${base}03_Creating_a_Character/Equipment/Armor_table.md`]: ARMOR,
    };
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(String(url));
      if (String(url).includes('git/trees')) {
        return new Response(JSON.stringify({ tree: Object.keys(files).map((path) => ({ path, type: 'blob' })) }), { status: 200 });
      }
      const path = String(url).replace('https://raw.githubusercontent.com/Solopass/free5e/main/', '');
      return path in files ? new Response(files[path]!, { status: 200 }) : new Response('no', { status: 404 });
    });
    const res = await fetchCampaignPackFromGitHub({ owner: 'Solopass', repo: 'free5e', branch: 'main' });
    vi.unstubAllGlobals();
    expect(res.entities.map((e) => e.name).sort()).toEqual(
      ['Test Bow', 'Test Mend', 'Test Plate', 'Test Rapier', 'Test Scale', 'Test Shield', 'Test Sturdy']
    );
    expect(res.entities.every((e) => e.source === 'Free5e (Solopass/free5e)')).toBe(true);
    expect(calls.every((c) => c.startsWith('https://'))).toBe(true);
  });

  it('push pack: payload builder keeps manifest refs and adds the custom entities (no push)', () => {
    const campaign = createDefaultCampaign();
    const text = buildCampaignPackExport(campaign, [ent('p-1', 'Pushed Thing')], {
      name: 'Old', entities: ['monsters/a.json', { path: 'x.json' }, { id: 'inline' }], characters: ['chars/a.json'],
    } as never);
    const m = JSON.parse(text) as { name: string; entities: unknown[]; characters: string[]; entries: unknown[] };
    expect(m.name).toBe(campaign.name);
    expect(m.entities).toHaveLength(3); // 2 preserved refs + 1 custom entity
    expect(m.entities[0]).toBe('monsters/a.json');
    expect((m.entities[2] as { id: string }).id).toBe('p-1');
    expect(m.characters).toEqual(['chars/a.json']);
  });
});

describe('e. D&D Beyond PDF (synthetic field data; needs a real DDB PDF to confirm)', () => {
  it('builds a character from form fields', () => {
    const { character, extractedFieldsCount } = buildCharacterFromDdbFields(
      { CharacterName: 'Synth Hero', Race: 'Elf', Background: 'Sage', MaxHP: '31', CurrentHP: '20', AC: '15', STR: '10', DEX: '16', CON: '12', INT: '14', WIS: '10', CHA: '8', 'Acrobatics Prof': 'Yes', 'STR Save Prof': 'Yes' },
      'fallback'
    );
    expect(extractedFieldsCount).toBeGreaterThan(5);
    expect(character).toMatchObject({ name: 'Synth Hero', species: 'Elf', background: 'Sage' });
    expect(character.hp).toMatchObject({ max: 31, current: 20 });
    expect(character.overrides.ac).toBe(15);
    expect(character.skillProficiencies.acrobatics).toBe(1);
    expect(character.saveProficiencies).toContain('str');
  });

  it('parses real 4-page D&D Beyond AcroForm field conventions (equipment, spells, profs, features, currency, attunement)', () => {
    const result = buildCharacterFromDdbFields({
      CharacterName: 'Xillian the Wise',
      ClassLevel: 'Ranger 4',
      Race: 'Half-Orc',
      Background: 'Outlander',
      STR: '16',
      'DEXmod ': '+2',
      CON: '14',
      INT: '10',
      WIS: '14',
      CHA: '8',
      HPMax: '36',
      HPCurrent: '36',
      StrProf: '•',
      DexProf: '•',
      AnimalProf: 'P',
      SleightofHandProf: 'P',
      AdditionalSenses: 'Darkvision 60 ft.',
      SIZE: 'Medium',
      Backstory: 'Raised in the northern wilds.',
      ProficienciesLang: '=== ARMOR ===\nLight Armor, Medium Armor, Shields\n=== WEAPONS ===\nSimple Weapons, Martial Weapons\n=== TOOLS ===\n=== LANGUAGES ===\nCommon, Draconic, Orc',
      'Wpn Name': 'Handaxe',
      'Wpn1 AtkBonus': '+5',
      'Wpn1 Damage': '1d6+3 Slashing',
      'Wpn Notes 1': 'Light, Thrown (Range 20/60)',
      'Wpn Name 2': 'Axe of Flood',
      'Wpn2 AtkBonus ': '+6',
      'Wpn2 Damage ': '1d8+4 Slashing',
      'Wpn Notes 2': 'Martial, Versatile, Vex',
      'Eq Name0': 'Scale Mail',
      'Eq Qty0': '1',
      'Eq Weight0': '45 lb.',
      'Eq Name1': 'Arrows',
      'Eq Qty1': '20',
      'Eq Name2': 'Handaxe',
      'Eq Qty2': '1',
      'Eq Weight2': '2 lb.',
      'Eq Name3': 'Steel Handaxe',
      'Eq Qty3': '2',
      'Attuned Name1': 'Axe of Flood',
      CP: '12',
      SP: '30',
      EP: '0',
      GP: '145',
      PP: '2',
      spellHeader0: '=== 1st LEVEL ===',
      spellName0: 'Create or Destroy Water',
      spellSource0: 'Axe of Flood',
      spellPrepared0: 'O',
      spellCastingTime0: '1 Action',
      spellRange0: '30 ft.',
      spellNotes0: '1 Charge, 30 ft. Cube, V/S/M',
      spellName1: 'Create or Destroy Water',
      spellSource1: 'Axe of Famine',
      spellPrepared1: 'O',
      spellName2: 'Ensnaring Strike',
      spellSource2: 'Ranger',
      spellPrepared2: 'O',
      spellSaveHit2: 'STR 12',
      spellName3: 'Custom Frost Bolt',
      spellSource3: 'Ranger',
      spellPrepared3: 'O',
      spellSaveHit3: 'Ranged +4',
      FeaturesTraits1: [
        '=== RANGER FEATURES ===',
        '* Ranger Archetype • PHB 92',
        '| Beast Master',
        '* Favored Enemy • PHB 91',
        'You have advantage on Survival checks to track favored enemies.',
        '=== FEATS ===',
        '* Lucky • PHB 167',
        '1 / Long Rest',
      ].join('\n'),
      Actions1: [
        '=== REACTIONS ===',
        '* Sentinel Attack • PHB 169',
        '1 Reaction — make a melee weapon attack.',
      ].join('\n'),
    });

    const c = result.character;
    expect(c.name).toBe('Xillian the Wise');
    expect(c.saveProficiencies).toEqual(expect.arrayContaining(['str', 'dex']));
    expect(c.skillProficiencies.animal_handling).toBe(1);
    expect(c.skillProficiencies.sleight_of_hand).toBe(1);
    expect(c.senses?.darkvision).toBe(60);
    expect(c.details?.size).toBe('Medium');
    expect(c.details?.backstory).toBe('Raised in the northern wilds.');
    expect(c.structuredProficiencies?.armor).toEqual(['Light Armor', 'Medium Armor', 'Shields']);
    expect(c.structuredProficiencies?.weapons).toEqual(['Simple Weapons', 'Martial Weapons']);
    expect(c.structuredProficiencies?.tools).toEqual([]);
    expect(c.structuredProficiencies?.languages).toEqual(['Common', 'Draconic', 'Orc']);
    expect(c.currency).toEqual({ cp: 12, sp: 30, ep: 0, gp: 145, pp: 2 });
    expect(c.classes[0]?.subclassName).toBe('Beast Master');

    const arrows = c.items.find((i) => i.name === 'Arrows');
    expect(arrows?.quantity).toBe(20);
    const handaxe = c.items.find((i) => i.name === 'Handaxe');
    expect(handaxe?.weight).toBe(2);
    const steelHandaxe = c.items.find((i) => i.name === 'Steel Handaxe');
    expect(steelHandaxe?.quantity).toBe(2);
    const axeOfFlood = c.items.find((i) => i.name === 'Axe of Flood');
    expect(axeOfFlood?.attuned).toBe(true);
    expect(axeOfFlood?.weaponMastery).toBe('Vex');

    const waterSpells = c.items.filter(
      (i) => i.category === 'spell' && i.name.toLowerCase().includes('create or destroy water')
    );
    expect(waterSpells).toHaveLength(2);
    expect(waterSpells[0]?.activities[0]?.resourceCost?.poolId).toBe('item-charge-axe-of-flood');
    expect(c.resources.find((r) => r.id === 'item-charge-axe-of-flood')?.max).toBe(1);

    const ensnaring = c.items.find((i) => i.name.toLowerCase().includes('ensnaring strike'));
    expect(ensnaring?.activities[0]?.type).toBe('save');
    expect(ensnaring?.activities[0]?.saveAbility).toBe('str');
    expect(ensnaring?.activities[0]?.saveDcFormula).toBe('8+@prof+@spell');

    const customBolt = c.items.find((i) => i.name === 'Custom Frost Bolt');
    expect(customBolt?.spellLevel).toBe(1);
    expect(customBolt?.activities[0]?.type).toBe('attack');
    expect(customBolt?.activities[0]?.resourceCost?.poolId).toBe('spell_slot_1');

    const lucky = c.items.find((i) => i.category === 'feat' && i.name === 'Lucky');
    expect(lucky).toBeDefined();
    expect(lucky?.activities[0]?.resourceCost?.poolId).toBe('ddb-pool-lucky');
    expect(c.resources.find((r) => r.id === 'ddb-pool-lucky')?.max).toBe(1);

    const sentinel = c.items.find((i) => i.name === 'Sentinel Attack');
    expect(sentinel?.activities[0]?.type).toBe('attack');
    expect(sentinel?.activities[0]?.actionEconomy).toBe('reaction');

    expect(c.items.some((i) => i.category === 'feature' && i.name === 'Favored Enemy')).toBe(true);
  });

  it('assigns spell levels accurately when spellHeader keys are grouped before spellName keys', () => {
    const res = buildCharacterFromDdbFields({
      CharacterName: 'Grouped Spells',
      ClassLevel: 'Wizard 3',
      spellHeader0: '=== CANTRIPS ===',
      spellHeader2: '=== 2nd LEVEL ===',
      spellName0: 'Custom Spark',
      spellSource0: 'Wizard',
      spellName2: 'Custom Frost Web',
      spellSource2: 'Wizard',
      spellSaveHit2: 'DEX 13',
    });
    const spark = res.character.items.find((i) => i.name === 'Custom Spark');
    const web = res.character.items.find((i) => i.name === 'Custom Frost Web');
    expect(spark?.spellLevel).toBe(0);
    expect(spark?.activities[0]?.resourceCost).toBeUndefined();
    expect(web?.spellLevel).toBe(2);
    expect(web?.activities[0]?.resourceCost?.poolId).toBe('spell_slot_2');
    expect(web?.activities[0]?.saveDcFormula).toBe('8+@prof+@spell');
  });

  it('parses spaced weapon damage strings and preserves cantrip spell levels across multiple cantrips', () => {
    const res = buildCharacterFromDdbFields({
      CharacterName: 'Spaced Damage Caster',
      ClassLevel: 'Wizard 3',
      'Wpn Name': 'Silvered Longsword',
      'Wpn1 AtkBonus': '+5',
      'Wpn1 Damage': '1d8 + 3 slashing',
      spellHeader0: '=== CANTRIPS ===',
      spellName0: 'Custom Spark One',
      spellSource0: 'Wizard',
      spellName1: 'Custom Spark Two',
      spellSource1: 'Wizard',
      spellHeader1: '=== 1st LEVEL ===',
      spellName2: 'Custom Bolt One',
      spellSource2: 'Wizard',
    });
    const sword = res.character.items.find((i) => i.name === 'Silvered Longsword');
    expect(sword?.activities[0]?.damageFormula).toBe('1d8+3');
    expect(sword?.activities[0]?.damageType).toBe('slashing');
    const spark1 = res.character.items.find((i) => i.name === 'Custom Spark One');
    const spark2 = res.character.items.find((i) => i.name === 'Custom Spark Two');
    const bolt1 = res.character.items.find((i) => i.name === 'Custom Bolt One');
    expect(spark1?.spellLevel).toBe(0);
    expect(spark2?.spellLevel).toBe(0);
    expect(bolt1?.spellLevel).toBe(1);
  });

  it('preserves @spell_dc and @spell_atk in normalizeFormula', () => {
    expect(normalizeFormula('@spell_dc')).toEqual({ kind: 'ok', value: '@spell_dc' });
    expect(normalizeFormula('1d20 + @spell_atk')).toEqual({ kind: 'ok', value: '1d20+@spell_atk' });
  });
});

describe('statblock extractor and import preview', () => {
  const BLOCK = `TEST GHOUL
Medium Undead
Armor Class 1 2
Hit Points 2 2 (5d8)
Speed 30 ft.
STR
1 3 (+1)
DEX
1 5 (+2)
CON
1 0 (+O)
I NT
7 (-2)
WIS
1 0 (+O)
CHA
6 (-2)
Challenge 1 (200 XP)
Stench. Creatures nearby are poisoned.
ACTIONS
Claws. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 9 (2d6 + 2) slashing damage.
NEXT HEADING IN CAPS`;
  it('reads OCR-noisy two-column statblocks and summarizes found vs clean', () => {
    const res = extractStatblocksFromText(`lore text\n${BLOCK}\n\nQ\nSECOND\nMedium Beast\nArmor Class 10\nHit Points 5 (1d8)\nSpeed 20 ft.`, { source: 'Synthetic' });
    expect(res).toHaveLength(2);
    const g = res[0]!.entity!;
    expect(g.name).toBe('Test Ghoul');
    expect(g.monsterMeta).toMatchObject({ ac: 12, hp: 22, dexModifier: 2, cr: '1', size: 'medium' });
    expect(g.activities[0]).toMatchObject({ name: 'Claws', attackBonusFormula: '+4', damageFormula: '2d6 + 2' });
    expect(summarizeExtraction(res)).toMatchObject({ found: 2, clean: 1 });
    expect(res[1]!.problems).toContain('challenge rating missing');
  });

  it('import preview counts new, exact and possible duplicates', () => {
    const existing = [ent('s1', 'Fireball', { category: 'spell', source: 'SRD 5.1', spellLevel: 3 })];
    const plan = planEntityImport(
      [
        ent('n1', 'Fresh Thing', { category: 'spell', spellLevel: 1 }),
        ent('n2', 'Fireball', { category: 'spell', spellLevel: 3 }),
        ent('n3', "Tasha's Fireball", { category: 'spell', spellLevel: 3 }),
      ],
      existing
    );
    expect(plan.summary).toBe('1 new, 1 exact duplicate (will fold into Test Book), 1 possible duplicate (review)');
  });
});
