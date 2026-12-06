import { describe, expect, it } from 'vitest';
import type { CompendiumEntity } from '../../types/compendium';
import { scoreEntity } from '../content-quality';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';
import equipment14 from '../../custom-content/items/srd-2014-equipment.json';
import equipment24 from '../../custom-content/items/srd-2024-equipment.json';
import magic14 from '../../custom-content/items/srd-2014-magic-items.json';
import magic24 from '../../custom-content/items/srd-2024-magic-items.json';
import spells14 from '../../custom-content/spells/srd-2014-spells.json';
import spells24 from '../../custom-content/spells/srd-2024-spells.json';

/**
 * The built-in JSON skips `sanitizeEntity` (`normalizeCustomEntity`), so this test is the only guard
 * for built-in data: the content-contract quality codes must report nothing, except for the reviewed
 * leftovers below that `scripts/srd-data-fix.ts` cannot read from the text.
 */
const CODES = ['unknown-modifier-target', 'unknown-formula-token', 'damage-no-type', 'cantrip-no-scaling', 'heal-no-mod', 'spell-no-upcast', 'weapon-no-properties', 'activity-type-mismatch'];

/** id -> codes that are allowed, with the reason (one line each). */
const ALLOWED: ReadonlyArray<{ ids: string[]; code: string; reason: string }> = [
  {
    code: 'cantrip-no-scaling',
    ids: ['srd14-spl-eldritch-blast', 'srd24-spl-eldritch-blast', 'srd24-spl-shillelagh', 'srd24-spl-true-strike'],
    reason: 'Eldritch Blast adds beams (not dice); Shillelagh changes the weapon die; True Strike adds a separate extra-damage die.',
  },
  {
    code: 'damage-no-type',
    ids: [
      'srd14-spl-alter-self', 'srd24-spl-alter-self', 'srd14-spl-enlarge-reduce', 'srd24-spl-enlarge-reduce',
      'srd14-spl-fire-shield', 'srd14-spl-forbiddance', 'srd24-spl-forbiddance', 'srd14-spl-glyph-of-warding', 'srd24-spl-glyph-of-warding',
      'srd24-spl-chromatic-orb', 'srd24-spl-conjure-elemental', 'srd24-spl-conjure-minor-elementals', 'srd24-spl-dragon-s-breath', 'srd24-spl-sorcerous-burst',
      'srd24-spl-delayed-blast-fireball',
    ],
    reason: 'The damage type is the caster\'s choice, one of several, or the wielded weapon\'s type, so no single type fits the activity.',
  },
  {
    code: 'damage-no-type',
    ids: ['srd14-spl-animate-objects', 'srd14-spl-hunter-s-mark', 'srd24-spl-giant-insect', 'srd24-spl-summon-dragon'],
    reason: 'The extra damage is the weapon\'s type (Hunter\'s Mark) or the animated or summoned creature\'s own attacks, not one type the spell names.',
  },
  {
    code: 'activity-type-mismatch',
    ids: [
      'srd14-spl-prismatic-wall', 'srd14-spl-wall-of-ice', 'srd24-spl-conjure-animals', 'srd24-spl-enlarge-reduce', 'srd24-spl-prismatic-spray',
      'srd24-spl-prismatic-wall', 'srd24-spl-storm-of-vengeance', 'srd24-spl-symbol', 'srd24-spl-wall-of-ice',
    ],
    reason: 'The text names several different saving throws (or a side-effect save), so one save type and ability would be a guess; srd-data-fix reports them and leaves them alone.',
  },
  {
    code: 'spell-no-upcast',
    ids: ['srd14-spl-flame-blade', 'srd14-spl-spiritual-weapon', 'srd14-spl-wall-of-ice', 'srd24-spl-animate-objects'],
    reason: 'The damage grows per two slot levels, or by a different amount for each of two damage kinds or creature sizes: not one dice-per-level value.',
  },
  {
    code: 'spell-no-upcast',
    ids: ['srd24-spl-find-steed', 'srd24-spl-giant-insect', 'srd24-spl-summon-dragon'],
    reason: 'A higher slot scales the summoned creature\'s stat block; the dice in its text are the creature\'s attacks.',
  },
];

const entries: CompendiumEntity[] = [
  ...[equipment14, equipment24, magic14, magic24, spells14, spells24].flatMap((rows) => rows as unknown as CompendiumEntity[]),
  ...BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities),
];

describe('built-in SRD content has none of the content-contract quality issues', () => {
  it('scores every entry', () => {
    expect(entries.length).toBeGreaterThan(1500);
  });

  it('reports zero issues outside the allow-list', () => {
    const allowed = new Set(ALLOWED.flatMap((a) => a.ids.map((id) => `${id}|${a.code}`)));
    const found: string[] = [];
    for (const e of entries) {
      for (const issue of scoreEntity(e).issues) {
        if (CODES.includes(issue.code) && !allowed.has(`${e.id}|${issue.code}`)) found.push(`${e.id}|${issue.code}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('the allow-list has no stale entries', () => {
    const live = new Set<string>();
    for (const e of entries) for (const issue of scoreEntity(e).issues) live.add(`${e.id}|${issue.code}`);
    const stale = ALLOWED.flatMap((a) => a.ids.map((id) => `${id}|${a.code}`)).filter((k) => !live.has(k));
    expect(stale).toEqual([]);
  });
});
