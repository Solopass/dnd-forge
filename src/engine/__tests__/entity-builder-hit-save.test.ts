import { describe, expect, it } from 'vitest';
import { blankHitSave, blankMonsterAction, blankMonsterDraft, draftToEntity, entityToDraft, type MonsterActionDraft, type MonsterDraft } from '../entity-builder';
import { affectsOf } from '../creature-types';
import { inflictsOf } from '../save-conditions';
import { groupExactDuplicates } from '../compendium-dedupe';
import { loadCustomRepoEntities } from '../custom-content-loader';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';
import type { CompendiumEntity } from '../../types/compendium';

const monsters = (await loadCustomRepoEntities()).filter((e) => e.category === 'monster');
const find = (name: string, ruleset: string): CompendiumEntity => monsters.find((e) => e.name === name && e.ruleset === ruleset)!;

function build(draft: MonsterDraft): CompendiumEntity {
  const r = draftToEntity(draft, { now: 1 });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.entity;
}
const copyOf = (e: CompendiumEntity) => entityToDraft(e, { copy: true }) as MonsterDraft;
const withAttack = (patch: Partial<MonsterActionDraft>): MonsterDraft => ({
  ...blankMonsterDraft(),
  name: 'Test',
  actions: [{ ...blankMonsterAction('attack'), name: 'Bite', ...patch }],
});

describe('copying a built-in monster', () => {
  it('works for the 2014 Giant Spider: its web deals no damage, its bite forces a save', () => {
    const draft = copyOf(find('Giant Spider', '2014'));
    const copy = build(draft);
    const web = copy.activities.find((a) => a.name.startsWith('Web'))!;
    expect(web.type).toBe('attack');
    expect(web.damageFormula).toBeUndefined();
    expect(web.description).toMatch(/Hit: The target is restrained/);
    expect(web.description!.match(/Hit:/g)).toHaveLength(1);
    const bite = copy.activities.find((a) => a.name === 'Bite')!;
    expect(bite.hitSave).toEqual({ ability: 'con', dc: 11, damageFormula: '2d8', damageType: 'poison', onSuccess: 'half' });
    expect(bite.description!.match(/saving throw/g)).toHaveLength(1);
    expect(draft.actions.find((a) => a.name === 'Bite')!.text).toMatch(/^If the poison damage reduces/);
    expect(build(entityToDraft(copy) as MonsterDraft)).toEqual(copy);
  });

  it('keeps every attack of every built-in monster, says nothing twice, and is stable on a second edit', () => {
    const problems: string[] = [];
    for (const e of monsters) {
      const r = draftToEntity(copyOf(e), { now: 1 });
      if (!r.ok) {
        const attackErrors = Object.entries(r.errors).filter(([k]) => /\.(damage|toHit|hitSave.*)$/.test(k));
        if (attackErrors.length) problems.push(`${e.ruleset} ${e.name}: ${JSON.stringify(attackErrors)}`);
        continue;
      }
      const before = e.activities.filter((a) => a.type === 'attack');
      const after = r.entity.activities.filter((a) => a.type === 'attack');
      before.forEach((a, i) => {
        const b = after[i]!;
        if (b.damageFormula !== a.damageFormula || JSON.stringify(b.hitSave) !== JSON.stringify(a.hitSave)) problems.push(`${e.ruleset} ${e.name} ${a.name}: numbers changed`);
        if ((b.description?.match(/Hit:/g) ?? []).length > 1) problems.push(`${e.ruleset} ${e.name} ${a.name}: said twice: ${b.description}`);
      });
      const again = draftToEntity(entityToDraft(r.entity)!, { now: 1 });
      if (!again.ok || JSON.stringify(again.entity.activities) !== JSON.stringify(r.entity.activities)) problems.push(`${e.ruleset} ${e.name}: changes on a second edit`);
    }
    expect(problems).toEqual([]);
  });

  it('reads the hand-made "0 restrained" damage as an effect without damage', () => {
    const spider = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).find((e) => e.id === 'srd-beast-giant-spider')!;
    const web = build(copyOf(spider)).activities.find((a) => a.name.startsWith('Web'))!;
    expect(web.damageFormula).toBeUndefined();
    expect(web.description).toMatch(/Hit: The target is restrained\.$/);
  });

  it('turns ", and the target ..." into its own sentence and keeps a save worded differently', () => {
    const toad = copyOf(find('Giant Toad', '2014')).actions.find((a) => a.name === 'Bite')!;
    expect(toad.text).toMatch(/^The target is grappled/);
    const quasit = build(copyOf(find('Quasit', '2014'))).activities.find((a) => a.hitSave)!;
    expect(quasit.description).toContain('become poisoned for 1 minute');
    expect(quasit.description!.match(/DC 10 Constitution saving throw/g)).toHaveLength(1);
  });
});

describe('an attack in the builder', () => {
  it('needs damage, a forced save or a text', () => {
    const none = draftToEntity(withAttack({ damage: '' }));
    expect(none.ok ? {} : none.errors).toHaveProperty(['actions.0.damage']);
    const text = build(withAttack({ damage: '', damageType: 'slashing', text: 'The target is restrained.' })).activities[0]!;
    expect(text.description).toMatch(/Hit: The target is restrained\.$/);
    expect(text.damageType).toBeUndefined();
    const save = build(withAttack({ damage: '', hitSave: { ...blankHitSave(), enabled: true } })).activities[0]!;
    expect(save.hitSave?.damageFormula).toBe('2d6');
    const bad = draftToEntity(withAttack({ damage: 'lots', text: 'x' }));
    expect(bad.ok ? {} : bad.errors).toHaveProperty(['actions.0.damage']);
  });

  it('writes the forced save into the data and the text', () => {
    const on = { enabled: true, ability: 'wis', dc: '13', damage: '3d6', damageType: 'Psychic', onSuccess: 'none' } as const;
    const bite = build(withAttack({ hitSave: on })).activities[0]!;
    expect(bite.hitSave).toEqual({ ability: 'wis', dc: 13, damageFormula: '3d6', damageType: 'psychic', onSuccess: 'none' });
    expect(bite.description).toContain('The target must succeed on a DC 13 Wisdom saving throw or take 10 (3d6) psychic damage.');
    expect(build(withAttack({ hitSave: { ...on, enabled: false } })).activities[0]!.hitSave).toBeUndefined();
  });

  it('names the wrong field of a forced save', () => {
    const r = draftToEntity(withAttack({ hitSave: { enabled: true, ability: 'con', dc: '99', damage: '', damageType: 'sadness', onSuccess: 'half' } }));
    expect(Object.keys(r.ok ? {} : r.errors).sort()).toEqual(['actions.0.hitSave.damage', 'actions.0.hitSave.damageType', 'actions.0.hitSave.dc']);
  });
});

describe('a copy keeps what the fight reads', () => {
  const handMade = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).filter((e) => e.category === 'monster' && e.monsterMeta);

  it('every built-in monster: creature type, condition immunities, and the conditions and limits of its actions', () => {
    const lost: string[] = [];
    const same = (what: string, a: unknown, b: unknown) => {
      if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) lost.push(`${what}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`);
    };
    for (const m of [...monsters, ...handMade]) {
      const copy = build(copyOf(m));
      const name = `${m.name} (${m.ruleset})`;
      same(`${name} type`, m.monsterMeta!.creatureType, copy.monsterMeta!.creatureType);
      for (const k of ['resistances', 'immunities', 'vulnerabilities', 'senses', 'speeds', 'skills'] as const) same(`${name} ${k}`, m.monsterMeta![k]?.length ? m.monsterMeta![k] : undefined, copy.monsterMeta![k]?.length ? copy.monsterMeta![k] : undefined);
      same(`${name} condition immunities`, m.monsterMeta!.conditionImmunities?.length ? m.monsterMeta!.conditionImmunities : undefined, copy.monsterMeta!.conditionImmunities);
      m.activities.forEach((a, i) => {
        same(`${name} ${a.name} inflicts`, inflictsOf(a), inflictsOf(copy.activities[i]!));
        same(`${name} ${a.name} affects`, affectsOf(a), affectsOf(copy.activities[i]!));
      });
    }
    expect(monsters.length).toBeGreaterThan(600);
    expect(lost).toEqual([]);
  });

  it('what the form says goes into the data', () => {
    const e = build({ ...blankMonsterDraft(), name: 'Bone Pile', creatureType: 'Undead', conditionImmunities: 'Poisoned, charmed' });
    expect(e.monsterMeta!.creatureType).toBe('undead');
    expect(e.monsterMeta!.conditionImmunities!.map((x) => x.toLowerCase())).toEqual(['poisoned', 'charmed']);
    expect((entityToDraft(e) as MonsterDraft).creatureType).toBe('undead');
  });

  it('conditions stored as data ride along until the text is edited', () => {
    const inflicts = { conditions: ['Prone'] };
    const base = build(withAttack({ damage: '1d4', text: 'It sways.' }));
    const pack = { ...base, activities: [{ ...base.activities[0]!, inflicts, affects: { not: ['undead'] } }] };
    const draft = copyOf(pack);
    expect(build(draft).activities[0]).toMatchObject({ inflicts, affects: { not: ['undead'] } });
    const edited = build({ ...draft, actions: [{ ...draft.actions[0]!, text: 'It hums.' }] }).activities[0]!;
    expect(edited.inflicts).toBeUndefined();
    expect(edited.affects).toBeUndefined();
  });
});

it('the version of a monster the app shows has the conditions of its full SRD text', () => {
  const hand = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).filter((e) => e.category === 'monster');
  const conditionsOf = (e: CompendiumEntity) => e.activities.flatMap((a) => inflictsOf(a)?.conditions ?? []).sort();
  // the app's database hands out the hand-made ones first, so the order must not decide
  const groups = [[...monsters, ...hand], [...hand, ...monsters]].map((list) => groupExactDuplicates(list));
  for (const g of groups.flat()) expect(g.folded.filter((f) => conditionsOf(f).length > conditionsOf(g.winner).length).map((f) => f.id), g.winner.id).toEqual([]);
  const winners = groups.map((list) => list.map((g) => g.winner.id).sort());
  expect(winners[0]).toEqual(winners[1]);
  expect(winners[0]).toEqual(expect.arrayContaining(['srd14-mob-ghoul', 'srd14-mob-wolf', 'srd14-mob-skeleton']));
});

it('a hand-made monster and its full SRD copy agree on AC, hit points and DEX', () => {
  const hand = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).filter((e) => e.category === 'monster');
  const numbers = (e: CompendiumEntity) => [e.monsterMeta!.ac, e.monsterMeta!.hp, e.monsterMeta!.dexModifier];
  for (const g of groupExactDuplicates([...monsters, ...hand])) for (const f of g.folded) expect(numbers(f), g.winner.name).toEqual(numbers(g.winner));
});
