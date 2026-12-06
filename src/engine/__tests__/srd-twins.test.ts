import { describe, expect, it } from 'vitest';
import type { Activity, CompendiumEntity } from '../../types/compendium';
import { exactKey } from '../compendium-dedupe';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';
import spells14 from '../../custom-content/spells/srd-2014-spells.json';
import spells24 from '../../custom-content/spells/srd-2024-spells.json';
import equipment14 from '../../custom-content/items/srd-2014-equipment.json';
import equipment24 from '../../custom-content/items/srd-2024-equipment.json';

/**
 * The hand-made `srd-*` spells, weapons, armor and shields fold with a built-in JSON copy of the same
 * name, category and ruleset (see `exactKey`). The folding shows one of the two, so they must agree.
 */
const json = [spells14, spells24, equipment14, equipment24].flatMap((rows) => rows as unknown as CompendiumEntity[]);
const handMade = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).filter((e) => ['spell', 'weapon', 'armor', 'shield'].includes(e.category));

const jsonByKey = new Map<string, CompendiumEntity[]>();
for (const e of json) {
  const k = exactKey(e);
  jsonByKey.set(k, [...(jsonByKey.get(k) ?? []), e]);
}
const twins = handMade.flatMap((h) => (jsonByKey.get(exactKey(h)) ?? []).map((j) => ({ h, j })));

const compact = (f: string | undefined): string | undefined => (f === undefined || f === '' ? undefined : f.replace(/\s+/g, '').toLowerCase());
/** The first activity that carries damage or healing. */
const damageActivity = (e: CompendiumEntity): Activity | undefined => e.activities.find((a) => !!a.damageFormula);
const dicePart = (f: string | undefined): string | undefined => compact(f)?.split('+@')[0];
const typeOf = (a: Activity | undefined): string | undefined => (a?.type === 'heal' && a.damageType === 'healing' ? undefined : compact(a?.damageType));

/** Hand-made ids whose copies differ on purpose, with the reason. Keep this list short. */
const KNOWN_SPELL_DIFFERENCES: Record<string, string> = {
  // One damage type per activity: the hand-made copy adds both 20d6 halves, the JSON copy lists the fire half.
  'srd-spell-meteor-swarm': 'fire and bludgeoning halves cannot share one damage type',
  'srd-spell-hunters-mark': 'the extra damage takes the weapon\'s type; the hand-made copy guesses piercing, the JSON copy names none',
  'srd-spl-sleep': 'the dice are a hit point pool, not damage; the hand-made copy marks that with the type "sleephp"',
};

describe('hand-made SRD entries and their JSON twins agree', () => {
  it('finds twins to compare', () => {
    const kinds = new Set(twins.map((t) => t.h.category));
    expect([...kinds].sort()).toEqual(['armor', 'shield', 'spell', 'weapon']);
    expect(twins.length).toBeGreaterThan(30);
  });

  it('spells: damage dice, damage type and upcast dice', () => {
    const diffs: string[] = [];
    for (const { h, j } of twins.filter((t) => t.h.category === 'spell' && !KNOWN_SPELL_DIFFERENCES[t.h.id])) {
      const a = damageActivity(h);
      const b = damageActivity(j);
      // Only compare when both copies deal damage or heal. A copy with no damage activity at all is
      // incomplete, not different; a "heal" activity on a damage spell is a known JSON typing bug
      // that this test does not judge (it is listed in the srd-data-fix report as heal-type-damage).
      if (!a || !b || (a.type === 'heal') !== (b.type === 'heal')) continue;
      const row = (x: Activity | undefined) => [compact(x?.damageFormula), typeOf(x), compact(x?.upcastDicePerLevel)];
      if (JSON.stringify(row(a)) !== JSON.stringify(row(b))) diffs.push(`${h.id} vs ${j.id}: ${JSON.stringify(row(a))} / ${JSON.stringify(row(b))}`);
    }
    expect(diffs).toEqual([]);
  });

  it('every hand-made 2024 weapon folds with its JSON copy (no "Dagger (Nick)" style names) and agrees on mastery', () => {
    const lonely = handMade.filter((h) => h.category === 'weapon' && h.ruleset === '2024' && !jsonByKey.has(exactKey(h))).map((h) => h.name);
    expect(lonely).toEqual([]);
    const mastery = twins
      .filter((t) => t.h.category === 'weapon' && t.h.ruleset === '2024' && t.h.weaponMastery !== t.j.weaponMastery)
      .map((t) => `${t.h.name}: ${t.h.weaponMastery} / ${t.j.weaponMastery}`);
    expect(mastery).toEqual([]);
  });

  it('weapons: dice, damage type and weapon data', () => {
    const diffs: string[] = [];
    for (const { h, j } of twins.filter((t) => t.h.category === 'weapon')) {
      const a = damageActivity(h);
      const b = damageActivity(j);
      const row = (x: Activity | undefined, e: CompendiumEntity) => [dicePart(x?.damageFormula), compact(x?.damageType), e.weapon ?? null, e.weaponMastery ?? null];
      if (JSON.stringify(row(a, h)) !== JSON.stringify(row(b, j))) diffs.push(`${h.id} vs ${j.id}: ${JSON.stringify(row(a, h))} / ${JSON.stringify(row(b, j))}`);
    }
    expect(diffs).toEqual([]);
  });

  it('armor and shields: AC rule', () => {
    const diffs: string[] = [];
    for (const { h, j } of twins.filter((t) => t.h.category === 'armor' || t.h.category === 'shield')) {
      const row = (e: CompendiumEntity) => [e.acFormula ?? null, e.acFlatBonus ?? null];
      if (JSON.stringify(row(h)) !== JSON.stringify(row(j))) diffs.push(`${h.id} vs ${j.id}: ${JSON.stringify(row(h))} / ${JSON.stringify(row(j))}`);
    }
    expect(diffs).toEqual([]);
  });
});
