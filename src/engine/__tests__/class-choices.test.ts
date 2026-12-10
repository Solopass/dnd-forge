import { describe, expect, it } from 'vitest';
import {
  choiceOptionKey,
  choiceOptions,
  choiceSlotsForLevel,
  choiceSlotsUpToLevel,
  expertiseOptions,
} from '../class-choices';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';
import { CompendiumEntity } from '../../types/compendium';
import features2014 from '../../custom-content/features/srd-2014-features.json';
import feats2024 from '../../custom-content/features/srd-2024-feats.json';

const pool: CompendiumEntity[] = [
  ...BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities),
  ...(features2014 as unknown as CompendiumEntity[]),
  ...(feats2024 as unknown as CompendiumEntity[]),
];

const countAt = (cls: string, lvl: number, rs: '2014' | '2024', kind: string) =>
  choiceSlotsForLevel(cls, lvl, rs).find((s) => s.kind === kind)?.count ?? 0;

describe('class choice slots', () => {
  it('gives fighting styles at the right levels', () => {
    expect(countAt('Fighter', 1, '2014', 'fighting-style')).toBe(1);
    expect(countAt('Fighter', 2, '2014', 'fighting-style')).toBe(0);
    expect(countAt('Paladin', 2, '2024', 'fighting-style')).toBe(1);
    expect(countAt('Ranger', 2, '2014', 'fighting-style')).toBe(1);
    expect(countAt('Wizard', 2, '2014', 'fighting-style')).toBe(0);
  });

  it('metamagic follows the ruleset: 2014 is 2/1/1, 2024 is 2/2/2', () => {
    expect([3, 10, 17].map((l) => countAt('Sorcerer', l, '2014', 'metamagic'))).toEqual([2, 1, 1]);
    expect(countAt('Sorcerer', 2, '2014', 'metamagic')).toBe(0);
    expect([2, 10, 17].map((l) => countAt('Sorcerer', l, '2024', 'metamagic'))).toEqual([2, 2, 2]);
    expect(choiceSlotsUpToLevel('Sorcerer', 20, '2014').find((s) => s.kind === 'metamagic')?.count).toBe(4);
    expect(choiceSlotsUpToLevel('Sorcerer', 20, '2024').find((s) => s.kind === 'metamagic')?.count).toBe(6);
  });

  it('warlock invocations: 2014 totals 2..8, 2024 totals 1..10', () => {
    const total = (lvl: number, rs: '2014' | '2024') =>
      choiceSlotsUpToLevel('Warlock', lvl, rs).find((s) => s.kind === 'invocation')?.count ?? 0;
    expect([1, 2, 5, 7, 9, 12, 15, 18].map((l) => total(l, '2014'))).toEqual([0, 2, 3, 4, 5, 6, 7, 8]);
    expect([1, 2, 5, 7, 9, 12, 15, 18].map((l) => total(l, '2024'))).toEqual([1, 3, 5, 6, 7, 8, 9, 10]);
  });

  it('expertise: rogue 1/6, bard 3/10 (2014) or 2/9 (2024), ranger 2 and 9 (2024 only)', () => {
    expect(countAt('Rogue', 1, '2014', 'expertise')).toBe(2);
    expect(countAt('Rogue', 6, '2024', 'expertise')).toBe(2);
    expect(countAt('Bard', 3, '2014', 'expertise')).toBe(2);
    expect(countAt('Bard', 2, '2014', 'expertise')).toBe(0);
    expect(countAt('Bard', 2, '2024', 'expertise')).toBe(2);
    expect(countAt('Ranger', 9, '2024', 'expertise')).toBe(2);
    expect(countAt('Ranger', 2, '2024', 'expertise')).toBe(1);
    expect(countAt('Ranger', 2, '2014', 'expertise')).toBe(0);
    expect(countAt('Ranger', 9, '2014', 'expertise')).toBe(0);
  });

  it('classes without choices return nothing', () => {
    expect(choiceSlotsForLevel('Barbarian', 3, '2024')).toEqual([]);
    expect(choiceSlotsForLevel('Unknown', 1, '2014')).toEqual([]);
  });
});

describe('class choice options', () => {
  it('finds fighting styles from SRD features and the 2024 style feats, one per style', () => {
    const opts = choiceOptions('fighting-style', pool, { items: [], ruleset: '2024' });
    const names = opts.map((o) => o.name);
    expect(names.some((n) => /Defense/.test(n))).toBe(true);
    expect(names.some((n) => /Two-Weapon Fighting/.test(n))).toBe(true);
    const keys = opts.map((o) => choiceOptionKey('fighting-style', o));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('prefers the copy matching the sheet ruleset and hides owned options', () => {
    const own = pool.find((e) => e.id === 'srd-style-defense')!;
    const opts = choiceOptions('fighting-style', pool, { items: [own], ruleset: '2014' });
    expect(opts.some((o) => choiceOptionKey('fighting-style', o) === 'defense')).toBe(false);
    const archery2014 = choiceOptions('fighting-style', pool, { items: [], ruleset: '2014' }).find(
      (o) => choiceOptionKey('fighting-style', o) === 'archery'
    );
    expect(archery2014?.ruleset).toBe('2014');
  });

  it('reads fighting styles from feat data: a feat typed fighting_style is an option under its plain name', () => {
    const style = { id: 'p:blade-dancer', name: 'Blade Dancer', source: 'Pack', ruleset: '2024', category: 'feat', feat: { type: 'fighting_style' }, activities: [], entries: [] } as CompendiumEntity;
    const general = { ...style, id: 'p:lucky-ish', name: 'Lucky-ish', feat: { type: 'general' } } as CompendiumEntity;
    expect(choiceOptionKey('fighting-style', style)).toBe('bladedancer');
    expect(choiceOptionKey('fighting-style', general)).toBeNull();
    // the SRD 5.2 feats carry the data, no id table needed
    const archery = pool.find((e) => e.id === 'srd24-feat-archery')!;
    expect(choiceOptionKey('fighting-style', archery)).toBe('archery');
    // the name prefix still works for entries without feat data
    expect(choiceOptionKey('fighting-style', { id: 'x', name: 'Fighting Style: Dueling', category: 'feature' })).toBe('dueling');
    const opts = choiceOptions('fighting-style', [...pool, style], { items: [], ruleset: '2024' });
    expect(opts.map((o) => o.id)).toContain('p:blade-dancer');
  });

  it('on a 2014 sheet the hand-made style with rules data wins over the text-only SRD copy', () => {
    const opts = choiceOptions('fighting-style', pool, { items: [], ruleset: '2014' });
    const defense = opts.find((o) => choiceOptionKey('fighting-style', o) === 'defense')!;
    expect(defense.ruleset).toBe('2014');
    expect(defense.modifiers?.length).toBeGreaterThan(0);
  });

  it('finds metamagic and invocations (builtin and SRD 5.1 JSON, deduped by name)', () => {
    const meta = choiceOptions('metamagic', pool, { items: [], ruleset: '2014' });
    expect(meta.length).toBeGreaterThanOrEqual(8);
    const inv = choiceOptions('invocation', pool, { items: [], ruleset: '2014' });
    expect(inv.length).toBeGreaterThan(20);
    const keys = inv.map((o) => choiceOptionKey('invocation', o));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('expertise options are proficient, not-yet-doubled skills', () => {
    const prof = { athletics: 1, stealth: 2, arcana: 0, insight: 0.5, perception: 1 } as never;
    expect(expertiseOptions(prof)).toEqual(['athletics', 'perception']);
  });
});
