import { describe, expect, it } from 'vitest';
import { BUILTIN_POOL_IDS, DAMAGE_TYPES, FEAT_PROFICIENCIES, FEAT_TYPES, FORMULA_TOKENS, MODIFIER_CONDITIONS, MODIFIER_TARGETS, RIDER_FORMULA_TOKENS, RIDER_MODES, RIDER_TARGETS, WEAPON_PROPERTIES } from '../content-vocabulary';

const guides = import.meta.glob<string>('/docs/PACK_GUIDE.md', { query: '?raw', import: 'default', eager: true });
const guide = Object.values(guides)[0] ?? '';
const section = guide.slice(guide.indexOf('## Fields and allowed values'), guide.indexOf('## Finding and filling gaps'));

describe('PACK_GUIDE "Fields and allowed values" lists the content vocabulary', () => {
  it('has the section', () => {
    expect(section.length).toBeGreaterThan(500);
  });
  it.each([
    ['formula tokens', FORMULA_TOKENS],
    ['modifier targets', MODIFIER_TARGETS],
    ['modifier conditions', MODIFIER_CONDITIONS],
    ['damage types', DAMAGE_TYPES],
    ['weapon properties', WEAPON_PROPERTIES],
    ['built-in pool ids', BUILTIN_POOL_IDS],
    ['rider targets', RIDER_TARGETS],
    ['rider modes', RIDER_MODES],
    ['rider formula tokens', RIDER_FORMULA_TOKENS],
    ['feat types', FEAT_TYPES],
    ['feat prerequisite proficiencies', FEAT_PROFICIENCIES],
  ] as const)('names every one of the %s', (_label, values) => {
    for (const v of values) expect(section, v).toContain(`\`${v}\``);
  });
  it('names the ability minimum pattern, spell slots and the pact slot', () => {
    expect(section).toContain('ability.<key>.min');
    expect(section).toContain('spell_slot_1');
    expect(section).toContain('pact_slot');
  });
});
