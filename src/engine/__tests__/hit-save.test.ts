import { describe, expect, it } from 'vitest';
import type { CombatantNode } from '../../types/combat';
import type { Activity, CompendiumEntity, HitSave } from '../../types/compendium';
import { cleanHitSave, hitSaveText, rollHitSaveLine } from '../hit-save';
import { resolveTargetAttack } from '../target-combat';
import { fixHitSaves, parseHitSave } from '../srd-data-fix';
import { sanitizeEntity } from '../import-normalize';
import { parseLiveTableMessage } from '../live-protocol';
import { draftToEntity, entityToDraft } from '../entity-builder';
import { sanitizeCompanions } from '../companions';
import { isVocabularyNote } from '../content-vocabulary';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';
import monsters2014 from '../../custom-content/monsters/srd-2014-monsters.json';
import monsters2024 from '../../custom-content/monsters/srd-2024-monsters.json';

const SAVE: HitSave = { ability: 'con', dc: 11, damageFormula: '2d8', damageType: 'poison', onSuccess: 'half' };

describe('parseHitSave: the wordings of the SRD files', () => {
  it.each([
    ['Hit: 7 (1d8 + 3) piercing damage, and the target must make a DC 11 Constitution saving throw, taking 9 (2d8) poison damage on a failed save, or half as much damage on a successful one.', SAVE],
    ['Hit: The target must make a DC 15 Constitution saving throw, taking 45 (10d8) poison damage on a failed save, or half as much damage on a successful one.', { ...SAVE, dc: 15, damageFormula: '10d8' }],
    ['Hit: 1 piercing damage, and the target must make on a DC 11 Constitution saving throw, taking 10 (3d6) poison damage on a failed save, or half as much damage on a successful one.', { ...SAVE, damageFormula: '3d6' }],
    ['Hit: 4 piercing damage, and the target must succeed on a DC 9 Constitution saving throw or take 2 (1d4) poison damage.', { ...SAVE, dc: 9, damageFormula: '1d4', onSuccess: 'none' }],
    ['Hit: 4 piercing damage, and the target must succeed on a DC 10 Constitution saving throw or take 5 (2d4) poison damage and become poisoned for 1 minute.', { ...SAVE, dc: 10, damageFormula: '2d4', onSuccess: 'none' }],
  ])('%s', (text, want) => {
    expect(parseHitSave(text)).toEqual(want);
  });

  it.each([
    'Hit: 8 (1d10 + 3) slashing damage. If the target is a creature, it must succeed on a DC 12 Constitution saving throw or lose 5 (1d10) hit points at the start of each of its turns.',
    'Hit: 5 piercing damage. If the target is a creature, it must succeed on a DC 12 Constitution saving throw against disease or become poisoned until the disease is cured.',
    'Hit: 10 piercing damage. The target must succeed on a DC 21 Constitution saving throw or become poisoned. While poisoned, it takes 21 (6d6) poison damage at the start of each of its turns.',
    'Hit: 7 necrotic damage. The target must succeed on a DC 13 Constitution saving throw or its hit point maximum is reduced by an amount equal to the damage taken.',
    'Melee Weapon Attack: +5 to hit. Hit: 7 (1d8 + 3) piercing damage.',
  ])('is not damage of the hit: %s', (text) => {
    expect(parseHitSave(text)).toBeNull();
  });
});

describe('the built-in monsters', () => {
  const json = [...monsters2014, ...monsters2024] as unknown as CompendiumEntity[];
  const attacks = (list: CompendiumEntity[]) => list.flatMap((m) => m.activities.filter((a) => a.type === 'attack').map((a) => ({ monster: m.name, a })));

  it('carry the save on every attack whose text has one of the wordings', () => {
    let withSave = 0;
    for (const { monster, a } of attacks(json)) {
      const text = a.description ?? '';
      const worded = /target must (?:make(?: on)? a DC \d+ \w+ saving throw, taking|succeed on a DC \d+ \w+ saving throw or take) \d+ \(/.test(text);
      if (worded) expect(a.hitSave, `${monster} ${a.name}`).toBeDefined();
      if (a.hitSave) {
        withSave++;
        expect(cleanHitSave(a.hitSave)).toEqual({ value: a.hitSave });
        // the save's damage is not also part of the hit
        expect(a.damageType ?? '').not.toContain(a.hitSave.damageType);
      }
    }
    expect(withSave).toBe(20);
  });

  it('are already filled: a second pass changes nothing', () => {
    expect(fixHitSaves(json).report.changed).toEqual({});
  });

  it('the hand-made spider, imp and wyvern agree with their JSON twins', () => {
    const handMade = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities);
    for (const name of ['Giant Spider', 'Imp', 'Wyvern']) {
      const twin = handMade.find((e) => e.name === name && e.activities.some((a) => a.hitSave))!;
      const mine = twin.activities.find((a) => a.hitSave)!;
      const theirs = (monsters2014 as unknown as CompendiumEntity[]).find((e) => e.name === name)!.activities.find((a) => a.hitSave)!;
      expect(mine.hitSave).toEqual(theirs.hitSave);
      expect([mine.damageFormula, mine.damageType]).toEqual([theirs.damageFormula, theirs.damageType]);
    }
  });
});

describe('a targeted hit with a forced save', () => {
  const bite: Activity = { id: 'b', name: 'Bite', type: 'attack', actionEconomy: 'action', attackBonusFormula: '5', damageFormula: '1d8+3', damageType: 'piercing', hitSave: SAVE };
  const target = (over: Partial<CombatantNode> = {}) => ({ id: 't', name: 'T', kind: 'monster', ac: 12, dexModifier: 0, hp: { current: 40, max: 40, temp: 0 }, conditions: [], ...over }) as CombatantNode;
  /** Attack total and crit as given, 7 weapon damage, the save d20 total as given, 9 poison. */
  const dice = (save: number, attack = 18, crit = false) => {
    const rolled: string[] = [];
    const roll = (expr: string) => {
      rolled.push(expr);
      if (rolled.length === 1) return { total: attack, isCrit: crit, isFumble: false };
      const total = expr.startsWith('1d20') ? save : expr === '2d8' ? 9 : 7;
      return { total, isCrit: false, isFumble: false };
    };
    return { roll, rolled };
  };
  const hit = (d: ReturnType<typeof dice>, t = target(), bonus?: number) => resolveTargetAttack(bite, t, 'normal', 5, d.roll, undefined, 3, 'standard', '', 20, undefined, bonus);

  it('a failed save adds all of it, one HP change and one concentration DC on the total', () => {
    const o = hit(dice(10), target({ hp: { current: 40, max: 40, temp: 0 } }));
    expect(o).toMatchObject({ appliedDamage: 16, nextHp: 24, concentrationDc: 10, hitSave: { roll: 10, dc: 11, passed: false, appliedDamage: 9, damageType: 'poison' } });
  });

  it('a passed save halves, or cancels when the text gives nothing on a success', () => {
    expect(hit(dice(11)).hitSave).toMatchObject({ passed: true, appliedDamage: 4 });
    const none = resolveTargetAttack({ ...bite, hitSave: { ...SAVE, onSuccess: 'none' } }, target(), 'normal', 5, dice(11).roll);
    expect(none).toMatchObject({ appliedDamage: 7, hitSave: { passed: true, appliedDamage: 0 } });
  });

  it('a miss never rolls the save', () => {
    const d = dice(1, 3);
    const o = hit(d);
    expect(o.hit).toBe(false);
    expect(o.hitSave).toBeUndefined();
    expect(d.rolled).toHaveLength(1);
  });

  it('a critical hit doubles the weapon dice and not the save dice', () => {
    const d = dice(1, 25, true);
    hit(d);
    expect(d.rolled).toEqual(['1d20+5', '2d8+3', '1d20+0', '2d8']);
  });

  it('defences apply to this damage by its own type', () => {
    expect(hit(dice(1), target({ monsterMeta: { ac: 12, hp: 40, dexModifier: 0, immunities: ['poison'] } }))).toMatchObject({ appliedDamage: 7, hitSave: { appliedDamage: 0, defenseNote: 'Immune (poison)' } });
    expect(hit(dice(1), target({ monsterMeta: { ac: 12, hp: 40, dexModifier: 0, resistances: ['piercing'] } }))).toMatchObject({ appliedDamage: 12, hitSave: { appliedDamage: 9 } });
    expect(hit(dice(1), target({ monsterMeta: { ac: 12, hp: 40, dexModifier: 0, vulnerabilities: ['poison'] } }))).toMatchObject({ appliedDamage: 25 });
  });

  it('uses the same save bonus targeted saves do', () => {
    const d = dice(1);
    hit(d, target({ monsterMeta: { ac: 12, hp: 40, dexModifier: 0, saves: 'Con +4' } }));
    expect(d.rolled[2]).toBe('1d20+4');
    const own = dice(1);
    hit(own, target(), 6);
    expect(own.rolled[2]).toBe('1d20+6');
  });

  it('reads as one short line on a stat block', () => {
    expect(hitSaveText(SAVE)).toBe('DC 11 CON save: 2d8 poison, half on a success');
  });

  it('shows the DC and both results on their own line when there is no target', () => {
    expect(rollHitSaveLine(SAVE, () => 0.5)).toBe('On a hit, CON save DC 11: 10 poison (2d8) on a fail, 5 on a success');
  });
});

describe('hitSave from outside data', () => {
  const entity = (hitSave: unknown) => ({ id: 'x', name: 'X', category: 'monster', ruleset: '2014', source: 'Homebrew', entries: [], monsterMeta: { ac: 10, hp: 5, dexModifier: 0 }, activities: [{ id: 'a', name: 'Bite', type: 'attack', actionEconomy: 'action', damageFormula: '1d6', hitSave }] });

  it.each([
    ['an unknown damage type', { ...SAVE, damageType: 'sadness' }],
    ['a token in the dice', { ...SAVE, damageFormula: '1d8+@mod' }],
    ['no DC', { ...SAVE, dc: 0 }],
    ['an unknown ability', { ...SAVE, ability: 'luck' }],
    ['an unknown result on success', { ...SAVE, onSuccess: 'quarter' }],
  ])('drops %s with a note and keeps the attack', (_name, hitSave) => {
    const res = sanitizeEntity(entity(hitSave));
    expect(res.ok && res.entity.activities[0]).toMatchObject({ name: 'Bite', damageFormula: '1d6' });
    expect(res.ok ? res.entity.activities[0]?.hitSave : 'refused').toBeUndefined();
    expect(res.ok && res.notes.some((n) => n.includes('hitSave'))).toBe(true);
  });

  it('counts an unknown damage type as a vocabulary error', () => {
    const res = sanitizeEntity(entity({ ...SAVE, damageType: 'sadness' }));
    expect(res.ok && res.notes.some(isVocabularyNote)).toBe(true);
  });

  it('is kept by import, companions and the Homebrew Builder', () => {
    const res = sanitizeEntity(entity(SAVE));
    if (!res.ok) throw new Error(res.reason);
    const clean = res.entity;
    expect(clean.activities[0]?.hitSave).toEqual(SAVE);
    const companion = sanitizeCompanions([{ id: 'c', node: { name: 'C', ac: 10, hp: { current: 5, max: 5 }, actions: clean.activities } }]);
    expect(companion?.[0]?.node.actions?.[0]?.hitSave).toEqual(SAVE);
    const wasp = (monsters2014 as unknown as CompendiumEntity[]).find((e) => e.name === 'Giant Wasp')!;
    const built = draftToEntity(entityToDraft(wasp, { copy: true })!);
    expect(built.ok && built.entity.activities.find((a) => a.name === 'Sting')?.hitSave).toEqual(wasp.activities[0]!.hitSave);
  });

  it('a player’s attack carries a good one, loses a bad one and always arrives', () => {
    const send = (hitSave: unknown) =>
      parseLiveTableMessage({ type: 'target_attack', senderId: 's', senderName: 'P', attackerName: 'P', targetIds: ['t'], activity: { id: 'a', name: 'Bite', type: 'attack', hitSave } });
    expect(send(SAVE)).toMatchObject({ activity: { hitSave: SAVE } });
    const bad = send({ ...SAVE, damageFormula: '999999d999999 ' + 'x'.repeat(100) });
    expect(bad).toMatchObject({ type: 'target_attack', activity: { name: 'Bite' } });
    expect((bad as { activity: Activity }).activity.hitSave).toBeUndefined();
  });
});
