import { describe, expect, it } from 'vitest';
import { SEED_CHARACTER } from '../../state/seed';
import type { RawCharacterState } from '../../types/character';
import { applyFeat, countFeatsToChoose, featChoiceSummary, featChoicesMissing, removeFeatChoices, retroactiveConHp, sanitizeFeatChoices } from '../feat-choices';
import { sanitizeEntity } from '../import-normalize';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';
import { SRD_FEAT_DATA } from '../srd-feat-data';

const sheet = (over: Partial<RawCharacterState> = {}): RawCharacterState => ({
  ...structuredClone(SEED_CHARACTER),
  classes: [{ className: 'Fighter', level: 6, hitDie: 10, casterProgression: 'none' }],
  baseAbilities: { str: 14, dex: 12, con: 13, int: 10, wis: 10, cha: 8 },
  bonusAbilities: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
  saveProficiencies: [],
  skillProficiencies: { ...SEED_CHARACTER.skillProficiencies, stealth: 0, athletics: 1, arcana: 0 },
  hp: { current: 40, max: 50, temp: 0 },
  structuredProficiencies: { armor: [], weapons: [], tools: [], languages: [] },
  featChoices: undefined,
  ...over,
});

const grappler = SRD_FEAT_DATA['srd24-feat-grappler']!;
const asi = SRD_FEAT_DATA['srd24-feat-ability-score-improvement']!;
const boon = SRD_FEAT_DATA['srd24-feat-boon-of-fate']!;
const skilled = SRD_FEAT_DATA['srd24-feat-skilled']!;

describe('applyFeat / removeFeatChoices', () => {
  it('a +1 feat raises the chosen ability and removal puts it back', () => {
    const { char, lines } = applyFeat(sheet(), grappler, 'g1', { abilities: ['dex'] });
    expect(char.bonusAbilities.dex).toBe(1);
    expect(lines.join()).toContain('+1 DEX');
    expect(char.featChoices?.g1?.applied?.abilities).toEqual({ dex: 1 });
    const back = removeFeatChoices(char, 'g1').char;
    expect(back.bonusAbilities.dex).toBe(0);
    expect(back.featChoices).toBeUndefined();
  });
  it('ignores an ability the feat does not offer', () => {
    expect(applyFeat(sheet(), grappler, 'g1', { abilities: ['cha'] }).char.bonusAbilities.cha).toBe(0);
  });
  it('stops at the cap: 20 for the ASI feat, 30 for a boon', () => {
    const at20 = sheet({ baseAbilities: { str: 19, dex: 12, con: 13, int: 10, wis: 10, cha: 8 } });
    expect(applyFeat(at20, asi, 'a', { abilities: ['str', 'str'] }).char.bonusAbilities.str).toBe(1);
    const at29 = sheet({ baseAbilities: { str: 29, dex: 12, con: 13, int: 10, wis: 10, cha: 8 } });
    expect(applyFeat(at29, boon, 'b', { abilities: ['str'] }).char.bonusAbilities.str).toBe(1);
    const at30 = sheet({ baseAbilities: { str: 30, dex: 12, con: 13, int: 10, wis: 10, cha: 8 } });
    const r = applyFeat(at30, boon, 'b', { abilities: ['str'] }).char;
    expect(r.bonusAbilities.str).toBe(0);
    expect(removeFeatChoices(r, 'b').char.bonusAbilities.str).toBe(0);
  });
  it('+2 on one ability and +1/+1 on two both work; a third point is ignored', () => {
    expect(applyFeat(sheet(), asi, 'a', { abilities: ['str', 'str'] }).char.bonusAbilities.str).toBe(2);
    const two = applyFeat(sheet(), asi, 'a', { abilities: ['str', 'dex', 'con'] }).char;
    expect([two.bonusAbilities.str, two.bonusAbilities.dex, two.bonusAbilities.con]).toEqual([1, 1, 0]);
  });
  it('a CON change moves max HP by the modifier change on every level, and removal takes it back', () => {
    const base = sheet();
    expect(retroactiveConHp(base, 1)).toBe(6); // 13 -> 14: +1 modifier x 6 levels
    const { char } = applyFeat(base, asi, 'a', { abilities: ['con'] });
    expect(char.hp).toMatchObject({ max: 56, current: 46 });
    expect(char.featChoices?.a?.applied?.hp).toBe(6);
    const back = removeFeatChoices(char, 'a').char;
    expect(back.hp).toMatchObject({ max: 50, current: 40 });
  });
  it('skills: grants new ones, keeps owned ones out of the record, removal only undoes what it added', () => {
    const { char } = applyFeat(sheet(), skilled, 's', { skills: ['stealth', 'athletics', 'arcana'] });
    expect(char.skillProficiencies.stealth).toBe(1);
    expect(char.skillProficiencies.arcana).toBe(1);
    expect(char.featChoices?.s?.applied?.skills).toEqual(['stealth', 'arcana']);
    const back = removeFeatChoices(char, 's').char;
    expect(back.skillProficiencies.stealth).toBe(0);
    expect(back.skillProficiencies.athletics).toBe(1);
  });
  it('expertise, saves and tools round trip', () => {
    const feat = { type: 'general' as const, grants: { expertise: { choose: 1 }, saves: { choose: 1 }, tools: { choose: 1 } } };
    const { char } = applyFeat(sheet(), feat, 'x', { expertise: ['athletics'], saves: ['wis'], tools: ['Thieves\' Tools'] });
    expect(char.skillProficiencies.athletics).toBe(2);
    expect(char.saveProficiencies).toContain('wis');
    expect(char.structuredProficiencies?.tools).toEqual(["Thieves' Tools"]);
    const back = removeFeatChoices(char, 'x').char;
    expect(back.skillProficiencies.athletics).toBe(1);
    expect(back.saveProficiencies).not.toContain('wis');
    expect(back.structuredProficiencies?.tools).toEqual([]);
  });
  it('a repeatable feat taken twice keeps two records', () => {
    const one = applyFeat(sheet(), asi, 'a', { abilities: ['str', 'str'] }).char;
    const two = applyFeat(one, asi, 'a#2', { abilities: ['dex', 'dex'] }).char;
    expect(two.bonusAbilities).toMatchObject({ str: 2, dex: 2 });
    expect(Object.keys(two.featChoices ?? {})).toEqual(['a', 'a#2']);
    expect(removeFeatChoices(two, 'a').char.bonusAbilities).toMatchObject({ str: 0, dex: 2 });
  });
  it('a feat without choices changes nothing', () => {
    const s = sheet();
    expect(applyFeat(s, SRD_FEAT_DATA['srd24-feat-alert']!, 'al', {}).char).toBe(s);
  });
});

describe('featChoicesMissing / summary / sanitize', () => {
  it('reports what is not chosen yet', () => {
    expect(featChoicesMissing(asi, undefined)).toEqual(['abilities']);
    expect(featChoicesMissing(asi, { abilities: ['str'] })).toEqual(['abilities']);
    expect(featChoicesMissing(asi, { abilities: ['str', 'str'] })).toEqual([]);
    expect(featChoicesMissing(SRD_FEAT_DATA['srd24-feat-alert'], undefined)).toEqual([]);
    expect(featChoicesMissing(skilled, { skills: ['stealth'] })).toEqual(['skills']);
  });
  it('summarises for the sheet and print', () => {
    expect(featChoiceSummary({ abilities: ['str'] })).toBe('+1 STR');
    expect(featChoiceSummary({ abilities: ['str', 'str'], skills: ['stealth'] })).toBe('+2 STR; stealth');
    expect(featChoiceSummary(undefined)).toBe('');
  });
  it('cleans a received featChoices record', () => {
    const clean = sanitizeFeatChoices({ g: { abilities: ['dex', 'zzz'], skills: ['stealth', 5], applied: { abilities: { dex: 1, bad: 2 }, hp: 3 } }, bad: 'x' });
    expect(clean).toEqual({ g: { abilities: ['dex'], skills: ['stealth'], applied: { abilities: { dex: 1 }, hp: 3 } } });
    expect(sanitizeFeatChoices(5)).toBeUndefined();
  });
});

describe('feat data', () => {
  it('SRD rows match the text: ASI +2/+1+1 to 20, Grappler STR/DEX to 20, boons to 30 (Irresistible Offense STR/DEX, Spell Recall INT/WIS/CHA)', () => {
    expect(asi.abilityIncrease).toMatchObject({ points: 2, maxPerAbility: 2, cap: 20 });
    expect(grappler.abilityIncrease).toMatchObject({ points: 1, from: ['str', 'dex'], cap: 20 });
    expect(SRD_FEAT_DATA['srd24-feat-boon-of-irresistible-offense']!.abilityIncrease).toMatchObject({ from: ['str', 'dex'], cap: 30 });
    expect(SRD_FEAT_DATA['srd24-feat-boon-of-spell-recall']!.abilityIncrease).toMatchObject({ from: ['int', 'wis', 'cha'], cap: 30 });
    expect(skilled.grants?.skills?.choose).toBe(3);
    const e = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities);
    expect(e.length).toBeGreaterThan(0);
  });
  it('sanitizeEntity keeps abilityIncrease and grants and drops bad ones with a note', () => {
    const ok = sanitizeEntity({ id: 'p:f', name: 'F', category: 'feat', feat: { type: 'general', abilityIncrease: { points: 1, from: ['dex', 'wis'], cap: 20 }, grants: { skills: { choose: 2, from: ['stealth', 'nope'] }, saves: { choose: 1 } } } } as never, 'test' as never) as { entity?: { feat?: { abilityIncrease?: unknown; grants?: { skills?: { from?: string[] } } } } };
    expect(ok.entity?.feat?.abilityIncrease).toMatchObject({ points: 1, from: ['dex', 'wis'], maxPerAbility: 1, cap: 20 });
    expect(ok.entity?.feat?.grants?.skills?.from).toEqual(['stealth']);
    const bad = sanitizeEntity({ id: 'p:g', name: 'G', category: 'feat', feat: { type: 'general', abilityIncrease: { points: 0, from: [] }, grants: { skills: { choose: 99 } } } } as never, 'test' as never) as { entity?: { feat?: Record<string, unknown> }; notes?: string[] };
    expect(bad.entity?.feat?.abilityIncrease).toBeUndefined();
    expect(bad.entity?.feat?.grants).toBeUndefined();
  });
});

describe('granted spells helpers', () => {
  it('lists the class lists other copies of a feat already took', async () => {
    const { takenSpellLists } = await import('../feat-choices');
    const c = sheet({
      items: [
        { id: 'mi', name: 'Magic Initiate', category: 'feat' },
        { id: 'mi#2', name: 'Magic Initiate', category: 'feat' },
        { id: 'x', name: 'Other', category: 'feat' },
      ] as never,
      featChoices: { mi: { spellList: 'wizard' }, 'mi#2': { spellList: 'cleric' }, x: { spellList: 'druid' } },
    });
    expect(takenSpellLists(c, 'Magic Initiate')).toEqual(['wizard', 'cleric']);
    expect(takenSpellLists(c, 'Magic Initiate', 'mi#2')).toEqual(['wizard']);
  });
  it('missing choices include the spell list, ability and counts', () => {
    const mi = SRD_FEAT_DATA['srd24-feat-magic-initiate']!;
    expect(featChoicesMissing(mi, undefined)).toEqual(['spells']);
    expect(featChoicesMissing(mi, { spellList: 'wizard', spellAbility: 'int', cantrips: ['a', 'b'], spells: ['c'] })).toEqual([]);
    expect(featChoicesMissing(mi, { spellList: 'wizard', spellAbility: 'int', cantrips: ['a'], spells: ['c'] })).toEqual(['spells']);
  });
});

describe('countFeatsToChoose', () => {
  it('counts feats that still ask for a choice, not feats that are answered or need none', () => {
    const items = [
      { id: 'a', category: 'feat', feat: asi },
      { id: 'b', category: 'feat', feat: asi },
      { id: 'c', category: 'feat', feat: SRD_FEAT_DATA['srd24-feat-alert'] },
      { id: 'd', category: 'feature', feat: asi },
    ] as never[];
    expect(countFeatsToChoose(items, undefined)).toBe(2);
    expect(countFeatsToChoose(items, { b: { abilities: ['str', 'str'] } })).toBe(1);
    expect(countFeatsToChoose([], undefined)).toBe(0);
  });
});

describe('sanitizeFeatChoices bounds', () => {
  it('keeps real feat bonuses and drops absurd ones', () => {
    const clean = sanitizeFeatChoices({ g: { applied: { abilities: { dex: 6, str: 7 }, hp: 200 } }, h: { applied: { hp: 201 } } });
    expect(clean?.g?.applied?.abilities).toEqual({ dex: 6 });
    expect(clean?.g?.applied?.hp).toBe(200);
    expect(clean?.h?.applied?.hp).toBeUndefined();
  });
});