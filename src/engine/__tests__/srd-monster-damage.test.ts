import { describe, expect, it } from 'vitest';
import monsters14 from '../../custom-content/monsters/srd-2014-monsters.json';
import monsters24 from '../../custom-content/monsters/srd-2024-monsters.json';
import type { CombatantNode } from '../../types/combat';
import type { Activity, CompendiumEntity } from '../../types/compendium';
import { draftToEntity, entityToDraft } from '../entity-builder';
import { fixMonsterDamage, joinDamageParts, parseAttackDamage } from '../srd-data-fix';
import { resolveTargetAttack, splitDamageFormula } from '../target-combat';

const all = [...monsters14, ...monsters24] as unknown as CompendiumEntity[];
const attack = (list: unknown, monster: string, name: string): Activity =>
  (list as CompendiumEntity[]).find((e) => e.name === monster)!.activities!.find((a) => a.name === name)!;
const read = (text: string) => parseAttackDamage(text).parts.map((p) => `${p.formula} ${p.type}`);

describe('parseAttackDamage: the wordings of the SRD files', () => {
  it.each([
    ['Hit: 17 (2d10 + 6) piercing damage plus 3 (1d6) fire damage.', ['2d10+6 piercing', '1d6 fire']],
    ['Hit: 13 (2d6 + 6) Slashing damage plus 3 (1d6) Fire damage.', ['2d6+6 slashing', '1d6 fire']],
    ['Hit: 1 piercing damage plus 7 (3d4) poison damage.', ['1 piercing', '3d4 poison']],
    ['Hit: 3 (1d4 + 1) Slashing damage plus 1 Necrotic damage.', ['1d4+1 slashing', '1 necrotic']],
    ['Hit: 17 (2d10 + 6) bludgeoning damage plus 17 (2d10 + 6) slashing damage. The target is grappled.', ['2d10+6 bludgeoning', '2d10+6 slashing']],
    ['Hit: 7 (1d8 + 3) bludgeoning damage, or 8 (1d10 + 3) bludgeoning damage if used with two hands to make a melee attack, plus 3 (1d6) fire damage.', ['1d8+3 bludgeoning', '1d6 fire']],
    ['Hit: 7 (1d8 + 3) Piercing damage—or 12 (2d8 + 3) Piercing damage if the target is Grappled by the mimic—plus 4 (1d8) Acid damage.', ['1d8+3 piercing', '1d8 acid']],
    ['Hit: 10 (1d12 + 4) slashing damage plus 7 (2d6) poison damage, and the target must make a DC 11 Constitution saving throw.', ['1d12+4 slashing', '2d6 poison']],
  ])('%s', (text, want) => {
    expect(read(text)).toEqual(want);
  });

  it.each([
    'Hit: 7 (1d10 + 2) piercing damage, and the target must make a DC 11 Constitution saving throw, taking 10 (3d6) poison damage on a failed save.',
    'Hit: 7 (1d8 + 3) slashing damage, or 8 (1d10 + 3) slashing damage if used with two hands.',
    'Hit: 5 (1d6 + 2) Slashing damage, plus 2 (1d4) Slashing damage if the attack roll had Advantage.',
    'Hit: 12 (2d6 + 5) slashing damage plus 3 (1d6) lightning or thunder damage (djinni’s choice).',
    'Hit: 6 (1d4 + 4) Slashing damage plus 7 (2d6) damage of the type chosen for the Draconic Origin trait.',
    'Hit: 5 (1d4 + 3) piercing damage, and the stirge attaches. While attached, the target takes 5 (1d4 + 3) piercing damage.',
  ])('takes only the first damage of "%s"', (text) => {
    expect(read(text)).toHaveLength(1);
  });

  it('writes the parts so splitDamageFormula gives each its own type back', () => {
    const cases: Array<[string, string[]]> = [
      ['2d10+6+1d6', ['2d10+6', '1d6']],
      ['1+3d4', ['1', '3d4']],
      ['1+1d4+1', ['1', '1d4+1']],
      ['2d10+6+2d10+6', ['2d10+6', '2d10+6']],
    ];
    for (const [formula, parts] of cases) expect(splitDamageFormula(formula, ['a', 'b'])).toEqual(parts);
    expect(joinDamageParts([{ formula: '1d4+1', type: 'slashing' }, { formula: '1', type: 'necrotic' }])).toEqual({ damageFormula: '1+1d4+1', damageType: 'necrotic + slashing' });
    expect(joinDamageParts([{ formula: '1d6', type: 'piercing' }, { formula: '1d6+2', type: 'fire' }])).toBeUndefined();
  });
});

describe('the built-in monsters', () => {
  it('lose no second damage their attack text says every hit deals', () => {
    const missing: string[] = [];
    for (const m of all) {
      for (const a of m.activities ?? []) {
        const text = a.description ?? '';
        if (a.type !== 'attack' || !text.includes('Hit:')) continue;
        for (const [, dice, flat, type] of text.slice(text.indexOf('Hit:')).matchAll(/\bplus (?:\d+ \((\d+d\d+)[^)]*\)|(\d+)) (\w+) damage(?! if)/gi)) {
          const amount = dice ?? flat!;
          const parts = splitDamageFormula(a.damageFormula ?? '', (a.damageType ?? '').split(' + ')) ?? [];
          const at = (a.damageType ?? '').split(' + ').indexOf(type!.toLowerCase());
          if (at < 0 || !parts[at]?.startsWith(amount)) missing.push(`${m.id} ${a.name}: ${amount} ${type}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('are already fixed: a second pass changes nothing', () => {
    const { entities, report } = fixMonsterDamage(all);
    expect(report.changed).toEqual({});
    expect(entities).toEqual(all);
  });

  it('fills the data from the text and leaves a hand-changed formula alone', () => {
    const text = 'Hit: 17 (2d10 + 6) piercing damage plus 3 (1d6) fire damage.';
    const monster = (damageFormula: string): CompendiumEntity =>
      ({ id: 'm', name: 'M', category: 'monster', activities: [{ id: 'a', name: 'Bite', type: 'attack', description: text, damageFormula, damageType: 'piercing' }] }) as unknown as CompendiumEntity;
    expect(fixMonsterDamage([monster('2d10+6')]).entities[0]!.activities![0]).toMatchObject({ damageFormula: '2d10+6+1d6', damageType: 'piercing + fire' });
    const custom = fixMonsterDamage([monster('4d4')]);
    expect(custom.entities[0]!.activities![0]!.damageFormula).toBe('4d4');
    expect(custom.report.unparsed.map((u) => u.code)).toEqual(['monster-damage-mismatch']);
  });

  it('halve only the second type on a hit against a target that resists it', () => {
    const bite = attack(monsters14, 'Young Red Dragon', 'Bite');
    const hero = { id: 'h', name: 'Hero', ac: 10, hp: { current: 100, max: 100, temp: 0 } } as unknown as CombatantNode;
    // every d20 hits; 2d10+6 comes up 16, 1d6 comes up 5
    const roller = (expr: string) => ({ total: expr.startsWith('1d20') ? 25 : expr === '2d10+6' ? 16 : expr === '1d6' ? 5 : 0, isCrit: false, isFumble: false });
    const hit = resolveTargetAttack(bite, hero, 'normal', 10, roller, undefined, 0, 'standard', '', 20, { resistances: ['fire'] });
    expect(hit).toMatchObject({ rawDamage: 21, appliedDamage: 18, nextHp: 82 });
  });

  it('keeps both types when a monster is copied in the Homebrew Builder', () => {
    for (const [monster, name] of [['Young Red Dragon', 'Bite'], ['Behir', 'Constrict'], ['Flying Snake', 'Bite']] as const) {
      const source = (monsters14 as unknown as CompendiumEntity[]).find((e) => e.name === monster)!;
      const built = draftToEntity(entityToDraft(source, { copy: true })!);
      if (!built.ok) throw new Error(JSON.stringify(built.errors));
      const before = attack(monsters14, monster, name);
      const after = built.entity.activities!.find((a) => a.name === name)!;
      expect([after.damageFormula?.replace(/\s/g, ''), after.damageType]).toEqual([before.damageFormula, before.damageType]);
    }
  });
});
