import { describe, expect, it } from 'vitest';
import { buildCharacterFromPreset, buildClassIndex, getClassDefinition } from '../classes';
import { baseFeatId, checkFeatPrerequisite, featLevelsFor, featOptions, featSlotAt, uniqueFeatSheetId } from '../feats';
import { sourceTierOf } from '../compendium-dedupe';
import { BUILTIN_CONTENT_PACKS, RETIRED_BUILTIN_IDS } from '../srd-packs';
import type { RawCharacterState } from '../../types/character';
import type { CompendiumEntity } from '../../types/compendium';
import type { Ruleset } from '../../types/core';
import type { InstalledPack } from '../../types/pack';
import features2014 from '../../custom-content/features/srd-2014-features.json';
import feats2014 from '../../custom-content/features/srd-2014-feats.json';
import feats2024 from '../../custom-content/features/srd-2024-feats.json';

const pool: CompendiumEntity[] = [
  ...BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities),
  ...(features2014 as unknown as CompendiumEntity[]),
  ...(feats2014 as unknown as CompendiumEntity[]),
  ...(feats2024 as unknown as CompendiumEntity[]),
];
const byName = (name: string, ruleset: Ruleset) => pool.find((e) => e.name === name && e.ruleset === ruleset && e.category === 'feat')!;

const sheet = (className: string, level: number, ruleset: Ruleset, abilities: Partial<RawCharacterState['baseAbilities']> = {}): RawCharacterState => {
  const c = buildCharacterFromPreset({ id: 'c', name: 'T', className, level, speciesName: 'Human', backgroundName: 'Soldier', ruleset });
  c.baseAbilities = { ...c.baseAbilities, ...abilities };
  c.bonusAbilities = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 };
  return c;
};

describe('featLevelsFor', () => {
  it('uses the class data: Fighter 6 and 14, Rogue 10, everyone else the default', () => {
    expect(featLevelsFor('Fighter', '2014')).toEqual([4, 6, 8, 12, 14, 16, 19]);
    expect(featLevelsFor('Rogue', '2024')).toEqual([4, 8, 10, 12, 16, 19]);
    expect(featLevelsFor('Wizard', '2014')).toEqual([4, 8, 12, 16, 19]);
    expect(featLevelsFor('Not A Class', '2014')).toEqual([4, 8, 12, 16, 19]);
  });

  it('reads a pack class (its own featLevels, or the default)', () => {
    const pack = (classes: InstalledPack['classes']): InstalledPack => ({
      id: 'p', name: 'p', version: '1', repo: 'a/b', ref: '', installedAt: '', classes,
    });
    const index = buildClassIndex([pack([
      { name: 'Quickblade', hitDie: 8, featLevels: [3, 7, 11] },
      { name: 'Plainblade', hitDie: 8 },
    ])]);
    expect(getClassDefinition('Quickblade', index)?.featLevels).toEqual([3, 7, 11]);
    expect(featLevelsFor('Quickblade', '2014', index)).toEqual([3, 7, 11]);
    expect(featLevelsFor('Plainblade', '2024', index)).toEqual([4, 8, 12, 16, 19]);
  });

  it('the slot is an Epic Boon at level 19 in 2024 only, and null between slots', () => {
    expect(featSlotAt('Wizard', 19, '2024')).toBe('epic_boon');
    expect(featSlotAt('Wizard', 19, '2014')).toBe('asi');
    expect(featSlotAt('Fighter', 6, '2024')).toBe('asi');
    expect(featSlotAt('Fighter', 19, '2024')).toBe('epic_boon');
    expect(featSlotAt('Wizard', 5, '2014')).toBeNull();
    expect(featSlotAt('Rogue', 10, '2014')).toBe('asi');
    expect(featSlotAt('Wizard', 10, '2014')).toBeNull();
  });
});

describe('checkFeatPrerequisite', () => {
  it('a feat with no prerequisite always passes', () => {
    expect(checkFeatPrerequisite(sheet('Fighter', 3, '2014'), byName('Tough', '2014'))).toEqual({ ok: true, reasons: [] });
    expect(checkFeatPrerequisite(sheet('Fighter', 3, '2014'), { feat: undefined })).toEqual({ ok: true, reasons: [] });
  });

  it('2014 Grappler needs STR 13', () => {
    const grappler = byName('Grappler', '2014');
    expect(checkFeatPrerequisite(sheet('Fighter', 4, '2014', { str: 10 }), grappler)).toEqual({ ok: false, reasons: ['Needs STR 13'] });
    expect(checkFeatPrerequisite(sheet('Fighter', 4, '2014', { str: 13 }), grappler).ok).toBe(true);
  });

  it('2024 Grappler needs level 4 and STR or DEX 13 (either one)', () => {
    const grappler = byName('Grappler', '2024');
    const weak = checkFeatPrerequisite(sheet('Wizard', 3, '2024', { str: 8, dex: 12 }), grappler);
    expect(weak.ok).toBe(false);
    expect(weak.reasons).toEqual(['Needs level 4', 'Needs STR or DEX 13']);
    expect(checkFeatPrerequisite(sheet('Wizard', 3, '2024', { str: 8, dex: 14 }), grappler, { totalLevel: 4 }).ok).toBe(true);
    expect(checkFeatPrerequisite(sheet('Wizard', 4, '2024', { str: 14, dex: 8 }), grappler).ok).toBe(true);
  });

  it('the level to test can be the level being reached', () => {
    const boon = byName('Boon of Fate', '2024');
    expect(checkFeatPrerequisite(sheet('Wizard', 18, '2024'), boon).ok).toBe(false);
    expect(checkFeatPrerequisite(sheet('Wizard', 18, '2024'), boon, { totalLevel: 19 }).ok).toBe(true);
  });

  it('War Caster needs a spellcasting class', () => {
    const warCaster = byName('War Caster', '2014');
    expect(checkFeatPrerequisite(sheet('Fighter', 4, '2014'), warCaster)).toEqual({ ok: false, reasons: ['Needs the ability to cast a spell'] });
    expect(checkFeatPrerequisite(sheet('Wizard', 4, '2014'), warCaster).ok).toBe(true);
  });

  it('armor and weapon training prerequisites read the class lists and err on yes when there is no list', () => {
    const heavy: Pick<CompendiumEntity, 'feat'> = { feat: { type: 'general', prerequisite: { proficiency: 'heavy_armor' } } };
    const martial: Pick<CompendiumEntity, 'feat'> = { feat: { type: 'general', prerequisite: { proficiency: 'martial_weapons' } } };
    expect(checkFeatPrerequisite(sheet('Wizard', 4, '2014'), heavy).ok).toBe(false);
    expect(checkFeatPrerequisite(sheet('Fighter', 4, '2014'), heavy).ok).toBe(true);
    expect(checkFeatPrerequisite(sheet('Wizard', 4, '2014'), martial).ok).toBe(false);
    expect(checkFeatPrerequisite(sheet('Fighter', 4, '2014'), martial).ok).toBe(true);
    const unknownClass = sheet('Fighter', 4, '2014');
    unknownClass.classes = [{ ...unknownClass.classes[0]!, className: 'Mystery' }];
    expect(checkFeatPrerequisite(unknownClass, heavy).ok).toBe(true);
  });
});

describe('featOptions', () => {
  const names = (c: RawCharacterState, level: number, slot: 'asi' | 'epic_boon' = 'asi', rulesetOnly = true) =>
    featOptions(pool, c, { totalLevel: level, slot, rulesetOnly }).map((o) => o.entity.name);

  it('lists feats only: no class features, invocations, metamagic, fighting styles or the ASI feat', () => {
    const list = featOptions(pool, sheet('Fighter', 3, '2014'), { totalLevel: 4, slot: 'asi' });
    expect(list.length).toBeGreaterThan(5);
    for (const { entity } of list) {
      expect(entity.category).toBe('feat');
      expect(entity.feat?.type).not.toBe('fighting_style');
      expect(entity.name).not.toMatch(/^(Rage|Sneak Attack|Second Wind|Action Surge|Metamagic:|Invocation:|Fighting Style|Ability Score Improvement)/);
    }
    const n = list.map((o) => o.entity.name);
    for (const feature of ['Rage', 'Sneak Attack', 'Second Wind', 'Divine Smite', 'Metamagic: Quickened Spell']) expect(n).not.toContain(feature);
    expect(n).toContain('Tough');
    expect(n).toContain('Grappler');
  });

  it('every built-in entry with category feat is a real feat, never a class feature', () => {
    const feats = pool.filter((e) => e.category === 'feat');
    const featureNames = ['Rage', 'Sneak Attack', 'Second Wind', 'Action Surge', 'Lay on Hands', 'Divine Smite', 'Wild Shape', 'Bardic Inspiration', 'Channel Divinity', 'Flurry of Blows', 'Cunning Action'];
    for (const n of featureNames) {
      expect(feats.filter((e) => e.name === n), n).toEqual([]);
      expect(pool.some((e) => e.name === n && e.category === 'feature'), n).toBe(true);
    }
    expect(feats.some((e) => /^(Metamagic|Invocation):/.test(e.name))).toBe(false);
  });

  it('shows one copy per name, the sheet ruleset first, and only the sheet ruleset by default', () => {
    const n14 = names(sheet('Fighter', 3, '2014'), 4);
    expect(n14.filter((x) => x === 'Alert')).toHaveLength(1);
    const alert14 = featOptions(pool, sheet('Fighter', 3, '2014'), { totalLevel: 4, slot: 'asi' }).find((o) => o.entity.name === 'Alert')!;
    expect(alert14.entity.ruleset).toBe('2014');
    expect(names(sheet('Fighter', 3, '2014'), 4)).not.toContain('Magic Initiate'); // 2024 only
    expect(names(sheet('Fighter', 3, '2014'), 4, 'asi', false)).toContain('Magic Initiate');
  });

  it('removes feats the sheet already has, but keeps repeatable ones', () => {
    const c = sheet('Fighter', 7, '2024');
    expect(names(c, 8)).toContain('Skilled');
    c.items.push(structuredClone(byName('Skilled', '2024')), structuredClone(byName('Grappler', '2024')));
    const after = names(c, 8);
    expect(after).toContain('Skilled'); // repeatable
    expect(after).not.toContain('Grappler');
    // a second copy under a repeat id still counts as owned
    c.items.push({ ...structuredClone(byName('Savage Attacker', '2024')), id: `${byName('Savage Attacker', '2024').id}#2` });
    expect(names(c, 8)).not.toContain('Savage Attacker');
  });

  it('keeps feats with an unmet prerequisite but flags them with the reason; unmet sort after met', () => {
    const list = featOptions(pool, sheet('Fighter', 3, '2014', { str: 10 }), { totalLevel: 4, slot: 'asi' });
    const grappler = list.find((o) => o.entity.name === 'Grappler')!;
    expect(grappler.check).toEqual({ ok: false, reasons: ['Needs STR 13'] });
    const firstUnmet = list.findIndex((o) => !o.check.ok);
    expect(list.slice(firstUnmet).every((o) => !o.check.ok)).toBe(true);
  });

  it('2024 at the Epic Boon slot lists the boons first; below level 19 boons are flagged', () => {
    const c = sheet('Wizard', 18, '2024');
    const list = featOptions(pool, c, { totalLevel: 19, slot: 'epic_boon' });
    const boons = list.filter((o) => o.entity.feat?.type === 'epic_boon');
    expect(boons).toHaveLength(7);
    expect(list.slice(0, 7).map((o) => o.entity.feat?.type)).toEqual(Array(7).fill('epic_boon'));
    expect(boons.every((o) => o.check.ok)).toBe(true);
    const early = featOptions(pool, sheet('Wizard', 15, '2024'), { totalLevel: 16, slot: 'asi' });
    expect(early.filter((o) => o.entity.feat?.type === 'epic_boon').every((o) => !o.check.ok)).toBe(true);
    expect(early[0]!.entity.feat?.type).not.toBe('epic_boon');
  });
});

describe('repeat ids', () => {
  it('numbers the second and third copy', () => {
    expect(uniqueFeatSheetId('feat-x', ['a', 'b'])).toBe('feat-x');
    expect(uniqueFeatSheetId('feat-x', ['feat-x'])).toBe('feat-x#2');
    expect(uniqueFeatSheetId('feat-x', ['feat-x', 'feat-x#2'])).toBe('feat-x#3');
    expect(baseFeatId('feat-x#3')).toBe('feat-x');
    expect(baseFeatId('feat-x')).toBe('feat-x');
    expect(baseFeatId('feat-x#a')).toBe('feat-x#a');
  });
});

describe('hand-made feat labels', () => {
  it('the retired 2024 twins are gone from the built-ins and listed for deletion from old databases', () => {
    for (const id of RETIRED_BUILTIN_IDS) expect(pool.some((e) => e.id === id), id).toBe(false);
    expect(RETIRED_BUILTIN_IDS).toHaveLength(3);
  });

  it('rank like the SRD, not as the user\'s own content', () => {
    const tough = pool.find((e) => e.id === 'srd-feat-tough')!;
    expect(tough).toMatchObject({ name: 'Tough', source: 'Hand-made (not SRD)', ruleset: '2014', category: 'feat' });
    expect(sourceTierOf(tough)).toBe('srd2014');
    expect(sourceTierOf({ ...tough, id: 'no-prefix-id' })).toBe('srd2014');
    for (const id of ['srd-feat-war-caster', 'srd-feat-lucky', 'srd-feat-alert']) expect(pool.find((e) => e.id === id)).toMatchObject({ source: 'Hand-made (not SRD)', ruleset: '2014', category: 'feat' });
    for (const id of ['srd24-origin-musician', 'srd24-origin-healer']) expect(pool.find((e) => e.id === id)).toMatchObject({ source: 'Hand-made (not SRD)', ruleset: '2024', category: 'feat' });
    expect(pool.some((e) => e.name.endsWith('(Feat)') || e.name.endsWith('(2024 Origin)'))).toBe(false);
  });

  it('the hand-made fighting styles are 2014 SRD 5.1, with Two-Weapon Fighting as text', () => {
    for (const id of ['srd-style-defense', 'srd-style-archery', 'srd-style-dueling', 'srd-style-gwf', 'srd-style-protection', 'srd-style-two-weapon-fighting']) {
      expect(pool.find((e) => e.id === id), id).toMatchObject({ source: 'SRD 5.1', ruleset: '2014', feat: { type: 'fighting_style' } });
    }
    expect(pool.find((e) => e.id === 'srd-style-two-weapon-fighting')!.modifiers).toBeUndefined();
  });
});
