import { describe, expect, it } from 'vitest';
import { computeFixedMaxHp } from '../classes';
import { SRD_FEAT_DATA, hasToughFeat } from '../srd-feat-data';
import { fixFeats } from '../srd-data-fix';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';
import { isFeatType } from '../content-vocabulary';
import type { CompendiumEntity } from '../../types/compendium';
import feats2014 from '../../custom-content/features/srd-2014-feats.json';
import feats2024 from '../../custom-content/features/srd-2024-feats.json';

const json = [...(feats2014 as unknown as CompendiumEntity[]), ...(feats2024 as unknown as CompendiumEntity[])];

describe('SRD_FEAT_DATA', () => {
  it('has a row for every SRD JSON feat, and the JSON carries exactly that row (srd:fix was run)', () => {
    expect(json).toHaveLength(18);
    for (const e of json) {
      expect(SRD_FEAT_DATA[e.id], e.id).toBeTruthy();
      expect(e.feat, e.id).toEqual(SRD_FEAT_DATA[e.id]);
    }
    expect(fixFeats(json).report.changed).toEqual({});
    expect(fixFeats(json).report.unparsed).toEqual([]);
  });

  it('every row has a known type and every hand-made feat reads its row', () => {
    for (const [id, row] of Object.entries(SRD_FEAT_DATA)) expect(isFeatType(row.type), id).toBe(true);
    const handMade = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).filter((e) => e.category === 'feat' && SRD_FEAT_DATA[e.id]);
    expect(handMade.map((e) => e.id).sort()).toEqual(
      Object.keys(SRD_FEAT_DATA).filter((id) => !json.some((j) => j.id === id)).sort()
    );
    for (const e of handMade) expect(e.feat, e.id).toEqual(SRD_FEAT_DATA[e.id]);
  });

  it('every number in a prerequisite appears in the prerequisite text printed with it', () => {
    const numbers = (s: string) => (s.match(/\d+/g) ?? []).map(Number);
    for (const [id, row] of Object.entries(SRD_FEAT_DATA)) {
      const pre = row.prerequisite;
      if (!pre) continue;
      expect(pre.text, id).toBeTruthy();
      const inText = new Set(numbers(pre.text ?? ''));
      if (pre.level !== undefined) expect(inText.has(pre.level), `${id} level ${pre.level}`).toBe(true);
      for (const a of pre.abilities?.anyOf ?? []) {
        expect(inText.has(a.min), `${id} ${a.ability} ${a.min}`).toBe(true);
        const label = { str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma' }[a.ability];
        expect((pre.text ?? '').toLowerCase(), id).toContain(label);
      }
      // nothing in the text that the data leaves out
      const dataNumbers = new Set([pre.level, ...(pre.abilities?.anyOf.map((a) => a.min) ?? [])].filter((n): n is number => n !== undefined));
      for (const n of inText) expect(dataNumbers.has(n), `${id} text number ${n}`).toBe(true);
    }
  });

  it('the Epic Boons all need level 19 and the SRD text names the 30 cap (so the later ability data will match)', () => {
    const boons = json.filter((e) => e.feat?.type === 'epic_boon');
    expect(boons).toHaveLength(7);
    for (const b of boons) {
      expect(b.feat?.prerequisite?.level).toBe(19);
      expect(b.entries.join(' ')).toContain('maximum of 30');
    }
    const grappler = json.find((e) => e.id === 'srd24-feat-grappler')!;
    expect(grappler.entries.join(' ')).toContain('maximum of 20');
  });

  it('repeatable matches the SRD text: Magic Initiate, Skilled and the ASI feat', () => {
    const repeatable = Object.entries(SRD_FEAT_DATA).filter(([, r]) => r.repeatable).map(([id]) => id).sort();
    expect(repeatable).toEqual(['srd24-feat-ability-score-improvement', 'srd24-feat-magic-initiate', 'srd24-feat-skilled']);
  });
});

describe('Tough by id', () => {
  it('is found by the hand-made id and its repeat copies, not by a name that contains "tough"', () => {
    expect(hasToughFeat([{ id: 'srd-feat-tough' }])).toBe(true);
    expect(hasToughFeat([{ id: 'srd-feat-tough#2' }])).toBe(true);
    expect(hasToughFeat([{ id: 'srd-feat-toughness-fake' }])).toBe(false);
    expect(hasToughFeat(undefined)).toBe(false);
  });
});

describe('Tough HP', () => {
  const classes = [{ className: 'Fighter', level: 5, hitDie: 10 as const, casterProgression: 'none' as const }];
  const tough = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).find((e) => e.id === 'srd-feat-tough')!;
  const plain = computeFixedMaxHp(classes, 14, []);

  it('adds 2 HP per level for the hand-made Tough feat (and its repeat copy only once)', () => {
    expect(computeFixedMaxHp(classes, 14, [tough])).toBe(plain + 10);
    expect(computeFixedMaxHp(classes, 14, [tough, { ...tough, id: 'srd-feat-tough#2' }])).toBe(plain + 10);
  });

  it('no longer reacts to a name that merely contains "tough"', () => {
    const species = { ...tough, id: 'srd-species-dwarf-toughness', name: 'Dwarven Toughness', category: 'feature' as const };
    expect(computeFixedMaxHp(classes, 14, [species])).toBe(plain);
  });
});
