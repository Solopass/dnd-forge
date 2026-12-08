import { describe, expect, it } from 'vitest';
import type { ClassLevel } from '../../types/character';
import { choiceSlotsUpToLevel } from '../class-choices';
import { getClassDefinition, syncClassResourcePools } from '../classes';
import { syncSpellSlotPools } from '../rules-math';
import { computeSpellLimits } from '../spell-limits';
import { SRD_CLASS_TABLES } from './fixtures/srd-class-tables';
import features14 from '../../custom-content/features/srd-2014-features.json';

/**
 * The app's class numbers, checked against the SRD 5.1 / 5.2 class tables in `fixtures/srd-class-tables.ts`
 * (written by `bun run srd:class-tables`). A new or changed number goes in the code; the fixture is never edited by hand.
 */
type Srd = '2014' | '2024';
const RULESETS: Srd[] = ['2014', '2024'];
const CLASSES = Object.keys(SRD_CLASS_TABLES['2014']!);
const NO_MODS = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 };
const SCORES = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
const title = (c: string) => c.charAt(0).toUpperCase() + c.slice(1);

function classLevel(cls: string, level: number): ClassLevel {
  const def = getClassDefinition(title(cls))!;
  return { className: def.className, level, hitDie: def.hitDie, casterProgression: def.casterProgression };
}
const col = (ruleset: Srd, cls: string, key: string): readonly number[] | undefined => SRD_CLASS_TABLES[ruleset]![cls]![key];
/** "Unlimited" is 9999 in the source and 99 in the app. */
const cap = (n: number) => (n >= 99 ? 99 : n);

/** Runs `actual(level)` for levels 1-20 and lists the levels that differ from the SRD column. */
function diff(label: string, want: readonly number[] | undefined, actual: (level: number) => number): string[] {
  if (!want) return [];
  const got = want.map((_, i) => actual(i + 1));
  return got.every((g, i) => cap(g) === cap(want[i]!)) ? [] : [`${label}: app ${got.map(cap).join(',')} / SRD ${want.map(cap).join(',')}`];
}

/** pool id -> SRD column name per ruleset (only pools the app has and the SRD gives as a table column). */
const POOLS: Array<{ cls: string; pool: string; '2014'?: string; '2024'?: string }> = [
  { cls: 'barbarian', pool: 'auto_class_rage', '2014': 'rage_count', '2024': 'rage_count' },
  { cls: 'cleric', pool: 'auto_class_channel_divinity', '2014': 'channel_divinity_charges', '2024': 'channel_divinity_charges' },
  { cls: 'paladin', pool: 'auto_class_channel_divinity', '2024': 'channel_divinity_charges' },
  { cls: 'druid', pool: 'auto_class_wild_shape', '2024': 'wild_shape_uses' },
  { cls: 'fighter', pool: 'auto_class_action_surge', '2014': 'action_surges' },
  { cls: 'fighter', pool: 'auto_class_second_wind', '2024': 'second_wind_uses' },
  { cls: 'monk', pool: 'auto_class_ki', '2014': 'ki_points', '2024': 'focus_points' },
  { cls: 'sorcerer', pool: 'auto_class_sorcery_points', '2014': 'sorcery_points', '2024': 'sorcery_points' },
];

/**
 * Known error in the source data: the 5e-bits 2014 `metamagic_known` column gives the fourth option at level 16.
 * The SRD 5.1 text says "You gain another one at 10th and 17th level" (checked below against the built-in feature
 * text), so level 16 is corrected to 3 here. If the source is fixed, the last test fails and this can go.
 */
function metamagicColumn(ruleset: Srd): readonly number[] | undefined {
  const raw = col(ruleset, 'sorcerer', 'metamagic_known');
  if (ruleset !== '2014' || !raw) return raw;
  return raw.map((n, i) => (i === 15 ? 3 : n));
}

describe('known source errors', () => {
  it('2014 Metamagic: the SRD text says 10th and 17th level; the source column is one level early at 16', () => {
    const metamagic = (features14 as Array<{ name: string; entries: unknown[] }>).filter((f) => f.name === 'Metamagic');
    expect(metamagic.length).toBeGreaterThan(0);
    for (const f of metamagic) expect(f.entries.filter((e) => typeof e === 'string').join(' ')).toContain('You gain another one at 10th and 17th level');
    expect(col('2014', 'sorcerer', 'metamagic_known')?.slice(14, 17)).toEqual([3, 4, 4]);
  });
});

describe.each(RULESETS)('SRD class tables, ruleset %s', (ruleset) => {
  it('the fixture has every column this test reads', () => {
    for (const p of POOLS) if (p[ruleset]) expect(col(ruleset, p.cls, p[ruleset]!), `${p.cls}.${p[ruleset]}`).toBeDefined();
    expect(col(ruleset, 'warlock', 'pact_slots')).toBeDefined();
    expect(col(ruleset, 'wizard', 'spell_slots_level_9')).toBeDefined();
    expect(col(ruleset, 'warlock', ruleset === '2014' ? 'invocations_known' : 'eldritch_invocations')).toBeDefined();
  });

  it('cantrips, spells known (2014) and prepared spells (2024)', () => {
    const out: string[] = [];
    for (const cls of CLASSES) {
      const limits = (lv: number) => computeSpellLimits([classLevel(cls, lv)], NO_MODS, ruleset);
      out.push(...diff(`${cls} cantrips`, col(ruleset, cls, 'cantrips_known'), (lv) => limits(lv).maxCantrips ?? 0));
      if (ruleset === '2014') out.push(...diff(`${cls} spells known`, col(ruleset, cls, 'spells_known'), (lv) => limits(lv).maxKnown ?? 0));
      else out.push(...diff(`${cls} prepared`, col(ruleset, cls, 'prepared_spells'), (lv) => limits(lv).maxPrepared ?? 0));
    }
    expect(out).toEqual([]);
  });

  it('eldritch invocations and metamagic counts', () => {
    const count = (cls: string, kind: string, lv: number) => choiceSlotsUpToLevel(title(cls), lv, ruleset).find((s) => s.kind === kind)?.count ?? 0;
    const out = [
      ...diff('warlock invocations', col(ruleset, 'warlock', ruleset === '2014' ? 'invocations_known' : 'eldritch_invocations'), (lv) => count('warlock', 'invocation', lv)),
      ...diff('sorcerer metamagic', metamagicColumn(ruleset), (lv) => count('sorcerer', 'metamagic', lv)),
    ];
    expect(out).toEqual([]);
  });

  it('class resource uses (rages, Channel Divinity, Wild Shape, Second Wind, Action Surge, ki / focus, sorcery points)', () => {
    const out: string[] = [];
    for (const p of POOLS) {
      const key = p[ruleset];
      if (!key) continue;
      out.push(...diff(`${p.cls} ${p.pool}`, col(ruleset, p.cls, key), (lv) => syncClassResourcePools([classLevel(p.cls, lv)], [], SCORES, [], ruleset).find((r) => r.id === p.pool)?.max ?? 0));
    }
    expect(out).toEqual([]);
  });

  it('spell slots per level, and Pact Magic slots and slot level', () => {
    const out: string[] = [];
    for (const cls of CLASSES) {
      const pools = (lv: number) => syncSpellSlotPools([classLevel(cls, lv)], [], ruleset);
      if (cls === 'warlock') {
        const pact = (lv: number) => pools(lv).find((r) => r.id === 'pact_slot');
        out.push(...diff('warlock pact slots', col(ruleset, cls, 'pact_slots'), (lv) => pact(lv)?.max ?? 0));
        out.push(...diff('warlock pact slot level', col(ruleset, cls, 'pact_slot_level'), (lv) => Number(/Lvl (\d)/.exec(pact(lv)?.name ?? '')?.[1] ?? 0)));
        continue;
      }
      for (let s = 1; s <= 9; s++) {
        out.push(...diff(`${cls} level ${s} slots`, col(ruleset, cls, `spell_slots_level_${s}`), (lv) => pools(lv).find((r) => r.id === `spell_slot_${s}`)?.max ?? 0));
      }
    }
    expect(out).toEqual([]);
  });
});

describe('half casters when multiclassing', () => {
  it('2014 rounds half levels down, 2024 rounds them up', () => {
    const classes = [classLevel('paladin', 3), classLevel('wizard', 1)];
    const slots = (ruleset: Srd) => syncSpellSlotPools(classes, [], ruleset).filter((r) => r.id.startsWith('spell_slot_')).map((r) => r.max);
    expect(slots('2014')).toEqual([3]); // caster level 2
    expect(slots('2024')).toEqual([4, 2]); // caster level 3
  });
  it('spent uses stay spent when the maximum grows; the added use is there at once', () => {
    const before = syncClassResourcePools([classLevel('cleric', 6)], [], SCORES, [], '2014').map((r) => (r.id === 'auto_class_channel_divinity' ? { ...r, current: 1 } : r));
    const after = syncClassResourcePools([classLevel('cleric', 6)], before, SCORES, [], '2024').find((r) => r.id === 'auto_class_channel_divinity');
    expect(after).toMatchObject({ current: 2, max: 3 });
  });
});
