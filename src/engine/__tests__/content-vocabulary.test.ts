import { describe, expect, it } from 'vitest';
import type { CompendiumEntity } from '../../types/compendium';
import {
  ABILITY_MIN_TARGET_PATTERN,
  FORMULA_TOKENS,
  MODIFIER_CONDITIONS,
  MODIFIER_TARGETS,
  isBuiltinPoolId,
  isKnownDamageType,
  isKnownModifierCondition,
  isKnownModifierTarget,
  RIDER_FORMULA_TOKENS,
  RIDER_MODES,
  RIDER_TARGETS,
  isRiderTarget,
  unknownFormulaTokens,
} from '../content-vocabulary';
import { computeCharacterSheet, createBlankCharacter, resolveFormulaVariables } from '../rules-math';

const MODS = { str: 3, dex: 2, con: 1, int: 0, wis: -1, cha: 4 };

describe('formula tokens', () => {
  it('replaces every token in FORMULA_TOKENS, keeping the prefix rule', () => {
    const out = resolveFormulaVariables('@prof+@mod+@spell+@spell_dc+@spell_atk+@lvl+@str+@dex+@con+@int+@wis+@cha', MODS, 3, 'str', 4, 7);
    // prof 3, mod(str) 3, spell 4, dc 8+3+4=15, atk 3+4=7, lvl 7, abilities (sign-normalized: +-1 -> -1)
    expect(out).toBe('3+3+4+15+7+7+3+2+1+0-1+4');
    expect(out).not.toContain('@');
  });

  it('@cantripd10 is @cantrip followed by d10', () => {
    expect(resolveFormulaVariables('@cantripd10', MODS, 3, undefined, 0, 5)).toBe('2d10');
    expect(resolveFormulaVariables('@CANTRIPd8', MODS, 3, undefined, 0, 1)).toBe('1d8');
  });

  it('resolves tiered @cantrip(t1|t2|t3|t4) expressions by character level', () => {
    expect(resolveFormulaVariables('@cantrip(1d8|1d10|1d12|2d6)', MODS, 2, undefined, 0, 1)).toBe('1d8');
    expect(resolveFormulaVariables('@cantrip(1d8|1d10|1d12|2d6)', MODS, 3, undefined, 0, 5)).toBe('1d10');
    expect(resolveFormulaVariables('@cantrip(1d8|1d10|1d12|2d6)', MODS, 4, undefined, 0, 11)).toBe('1d12');
    expect(resolveFormulaVariables('@cantrip(1d8|1d10|1d12|2d6)', MODS, 6, undefined, 0, 17)).toBe('2d6');
    expect(resolveFormulaVariables('@cantrip(0|1d6|2d6|3d6)', MODS, 2, undefined, 0, 4)).toBe('0');
    expect(resolveFormulaVariables('@cantrip(0|1d6|2d6|3d6)', MODS, 3, undefined, 0, 5)).toBe('1d6');
    expect(resolveFormulaVariables('@cantrip(0|1d6|2d6|3d6)', MODS, 4, undefined, 0, 11)).toBe('2d6');
    expect(resolveFormulaVariables('@cantrip(0|1d6|2d6|3d6)', MODS, 6, undefined, 0, 17)).toBe('3d6');
    expect(unknownFormulaTokens('@cantrip(1d8|1d10|1d12|2d6)')).toEqual([]);
  });

  it('does not touch {@roll tags', () => {
    expect(resolveFormulaVariables('{@dice 1d6} @prof', MODS, 2, undefined, 0, 1)).toBe('{@dice 1d6} 2');
  });

  it('lists every token once and keeps @spell_dc / @spell_atk before @spell', () => {
    expect(new Set(FORMULA_TOKENS).size).toBe(FORMULA_TOKENS.length);
    const spell = FORMULA_TOKENS.indexOf('@spell');
    expect(FORMULA_TOKENS.indexOf('@spell_dc')).toBeLessThan(spell);
    expect(FORMULA_TOKENS.indexOf('@spell_atk')).toBeLessThan(spell);
  });

  it('unknownFormulaTokens uses the same prefix rule as the resolver', () => {
    expect(unknownFormulaTokens('1d8+@mod+@prof')).toEqual([]);
    expect(unknownFormulaTokens('@cantripd10')).toEqual([]);
    expect(unknownFormulaTokens('{@dice 1d6}')).toEqual([]);
    expect(unknownFormulaTokens('1d8+@modd')).toEqual([]); // starts with @mod, so the resolver replaces it
    expect(unknownFormulaTokens('1d8+@strength+@fooo')).toEqual(['@fooo']);
    expect(unknownFormulaTokens('@bonus')).toEqual(['@bonus']);
  });
});

describe('rider vocabulary', () => {
  it('knows the rider targets, modes and the @scale token (which the sheet resolver does not replace)', () => {
    for (const t of RIDER_TARGETS) expect(isRiderTarget(t)).toBe(true);
    expect(isRiderTarget('save')).toBe(false);
    expect([...RIDER_MODES]).toEqual(['toggle', 'spend']);
    expect([...RIDER_FORMULA_TOKENS]).toEqual(['@scale']);
    expect(FORMULA_TOKENS as readonly string[]).not.toContain('@scale');
  });
});

describe('vocabulary helpers', () => {
  it('knows the modifier targets, the ability minimums and the conditions', () => {
    for (const t of MODIFIER_TARGETS) expect(isKnownModifierTarget(t)).toBe(true);
    expect(isKnownModifierTarget('ability.str.min')).toBe(true);
    expect(isKnownModifierTarget('ability.luck.min')).toBe(false);
    expect(isKnownModifierTarget('ac.bonuss')).toBe(false);
    for (const c of MODIFIER_CONDITIONS) expect(isKnownModifierCondition(c)).toBe(true);
    expect(isKnownModifierCondition('sometimes')).toBe(false);
  });
  it('knows damage types and built-in pool ids', () => {
    expect(isKnownDamageType('Fire')).toBe(true);
    expect(isKnownDamageType('healing')).toBe(true);
    expect(isKnownDamageType('hot')).toBe(false);
    expect(isBuiltinPoolId('spell_slot_3')).toBe(true);
    expect(isBuiltinPoolId('spell_slot_10')).toBe(false);
    expect(isBuiltinPoolId('pact_slot')).toBe(true);
    expect(isBuiltinPoolId('auto_class_rage')).toBe(true);
    expect(isBuiltinPoolId('my_pool')).toBe(false);
  });
});

// ---- drift test: every target in MODIFIER_TARGETS must change the resolved sheet

const sword: CompendiumEntity = {
  id: 'fx-sword', name: 'Fixture Sword', source: 'Test', ruleset: '2014', category: 'weapon', entries: [],
  equipped: true, weapon: { kind: 'martial', ranged: false, properties: [] },
  activities: [{ id: 'fx-sword-a', name: 'Slash', type: 'attack', actionEconomy: 'action', attackAbility: 'str', attackBonusFormula: '@mod+@prof', damageFormula: '1d8+@mod', damageType: 'slashing' }],
};
const bow: CompendiumEntity = {
  id: 'fx-bow', name: 'Fixture Bow', source: 'Test', ruleset: '2014', category: 'weapon', entries: [],
  equipped: true, weapon: { kind: 'martial', ranged: true, properties: ['ammunition'] },
  activities: [{ id: 'fx-bow-a', name: 'Shoot', type: 'attack', actionEconomy: 'action', attackAbility: 'dex', attackBonusFormula: '@mod+@prof', damageFormula: '1d8+@mod', damageType: 'piercing' }],
};
const spellAttack: CompendiumEntity = {
  id: 'fx-spell-atk', name: 'Fixture Bolt', source: 'Test', ruleset: '2014', category: 'spell', spellLevel: 0, entries: [],
  activities: [{ id: 'fx-spell-atk-a', name: 'Bolt', type: 'attack', actionEconomy: 'action', attackBonusFormula: '@spell_atk', damageFormula: '@cantripd10', damageType: 'fire' }],
};
const spellSave: CompendiumEntity = {
  id: 'fx-spell-save', name: 'Fixture Burst', source: 'Test', ruleset: '2014', category: 'spell', spellLevel: 0, entries: [],
  activities: [{ id: 'fx-spell-save-a', name: 'Burst', type: 'save', actionEconomy: 'action', saveAbility: 'dex', saveDcFormula: '@spell_dc', damageFormula: '1d6', damageType: 'fire' }],
};

function sheetWith(extra?: CompendiumEntity) {
  const raw = createBlankCharacter('drift', 'Drift');
  raw.classes = [{ className: 'Wizard', level: 5, hitDie: 6, casterProgression: 'full' }];
  raw.items = [sword, bow, spellAttack, spellSave, ...(extra ? [extra] : [])];
  return computeCharacterSheet(raw);
}

function ring(target: string, value: number, condition?: string): CompendiumEntity {
  return {
    id: `fx-ring-${target}`, name: 'Fixture Ring', source: 'Test', ruleset: '2014', category: 'gear', entries: [], activities: [],
    modifiers: [{ target, value, ...(condition ? { condition } : {}) }],
  };
}

describe('modifier target vocabulary matches the resolver', () => {
  const baseline = JSON.stringify(sheetWith());

  // hp.perLevel is not a resolver number: it moves the maximum HP when the item is added or removed (hp-bonus.test.ts)
  it.each(MODIFIER_TARGETS.filter((t) => t !== 'hp.perLevel').map((t) => [t]))('%s changes the sheet', (target) => {
    // crit.threshold takes the lowest value, so 19 is needed to beat the default of 20; ac.min is a floor, so it must be above the AC
    const value = target === 'crit.threshold' ? 19 : target === 'speed.walk' ? 10 : target === 'ac.min' ? 18 : 2;
    expect(JSON.stringify(sheetWith(ring(target, value)))).not.toBe(baseline);
  });

  it('ability.<key>.min changes the sheet', () => {
    const t = 'ability.str.min';
    expect(ABILITY_MIN_TARGET_PATTERN.test(t)).toBe(true);
    expect(JSON.stringify(sheetWith(ring(t, 25)))).not.toBe(baseline);
  });

  it('a target outside the vocabulary changes nothing', () => {
    expect(JSON.stringify(sheetWith(ring('ac.bonuss', 5)))).toBe(baseline);
  });

  it('conditions in the vocabulary are honored (wearing_armor needs armor)', () => {
    const noArmor = JSON.stringify(sheetWith(ring('ac.bonus', 2, 'wearing_armor')));
    expect(noArmor).toBe(baseline);
    expect(JSON.stringify(sheetWith(ring('ac.bonus', 2, 'unarmored_no_shield')))).not.toBe(baseline);
  });
});
