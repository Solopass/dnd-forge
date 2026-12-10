import { describe, expect, it } from 'vitest';
import spells14 from '../../custom-content/spells/srd-2014-spells.json';
import spells24 from '../../custom-content/spells/srd-2024-spells.json';
import { buildCharacterFromPreset } from '../classes';
import { applyRestRecovery, computeCharacterSheet } from '../rules-math';
import { breakdownText } from '../stat-breakdown';
import { activeSpellEffectNotes, describeSpellEffect, spellEffectOf, SRD_SPELL_EFFECTS } from '../spell-effects';
import type { CompendiumEntity } from '../../types/compendium';
import type { RawCharacterState } from '../../types/character';

type Row = { name: string; entries?: unknown };
const textOf = (rows: Row[], name: string) => JSON.stringify(rows.find((r) => r.name === name)?.entries ?? '');

const spell = (name: string, extra: Partial<CompendiumEntity> = {}): CompendiumEntity => ({
  id: `t-${name}`, name, source: 'SRD 5.1', ruleset: '2014', category: 'spell', spellLevel: 1, activities: [], entries: [], ...extra,
});

function wizard(items: CompendiumEntity[]): RawCharacterState {
  const base = buildCharacterFromPreset({ id: 'w', name: 'W', className: 'Wizard', level: 3, speciesName: 'Human', backgroundName: 'Sage', ruleset: '2014' });
  return { ...base, items: [...base.items.filter((i) => i.category !== 'armor' && i.category !== 'shield'), ...items] };
}

describe('SRD spell effects agree with the spell text', () => {
  it('each number is the one in the SRD spell', () => {
    expect(textOf(spells14 as Row[], 'Shield of Faith')).toContain('+2 bonus to AC');
    expect(textOf(spells24 as Row[], 'Shield of Faith')).toContain('+2 bonus to AC');
    expect(textOf(spells14 as Row[], 'Shield')).toContain('+5 bonus to AC');
    expect(textOf(spells24 as Row[], 'Shield')).toContain('+5 bonus to AC');
    expect(textOf(spells14 as Row[], 'Haste')).toContain('+2 bonus to AC');
    expect(textOf(spells14 as Row[], 'Mage Armor')).toContain('base AC becomes 13 + its Dexterity modifier');
    expect(textOf(spells24 as Row[], 'Mage Armor')).toContain('base AC becomes 13 plus its Dexterity modifier');
    expect(textOf(spells14 as Row[], 'Barkskin')).toContain("AC can't be less than 16");
    expect(textOf(spells24 as Row[], 'Barkskin')).toContain('Armor Class of 17');
    expect(Object.keys(SRD_SPELL_EFFECTS).sort()).toEqual(['barkskin', 'haste', 'magearmor', 'shield', 'shieldoffaith']);
  });

  it('describes an effect in a few words', () => {
    expect(describeSpellEffect(spellEffectOf(spell('Shield of Faith'))!)).toBe('+2 AC');
    expect(describeSpellEffect(spellEffectOf(spell('Mage Armor'))!)).toBe('AC 13 + DEX (no armor)');
    expect(describeSpellEffect(spellEffectOf(spell('Barkskin', { ruleset: '2024' }))!)).toBe('AC at least 17');
    expect(spellEffectOf(spell('Fire Bolt'))).toBeUndefined();
  });
});

describe('a spell effect changes AC only while it is switched on', () => {
  it('Shield of Faith: +2, named in the AC breakdown, off again after a long rest', () => {
    const off = computeCharacterSheet(wizard([spell('Shield of Faith')]));
    const raw = wizard([spell('Shield of Faith', { effectActive: true })]);
    const on = computeCharacterSheet(raw);
    expect(on.ac.final).toBe(off.ac.final + 2);
    expect(on.ac.modifiers).toContainEqual(expect.objectContaining({ source: 'Shield of Faith', value: 2 }));
    expect(off.ac.modifiers.some((m) => m.source === 'Shield of Faith')).toBe(false);
    // the note next to the AC readout and the tooltip sum
    expect(activeSpellEffectNotes(raw.items)).toEqual(['Shield of Faith +2 AC']);
    expect(activeSpellEffectNotes(wizard([spell('Shield of Faith')]).items)).toEqual([]);
    expect(breakdownText(on.breakdowns.ac!)).toBe(`Unarmored 10, DEX +${on.ac.base - 10}, Shield of Faith +2 = ${on.ac.final}`);
    // an unprepared spell that is on you still counts (it was cast earlier)
    expect(computeCharacterSheet(wizard([spell('Shield of Faith', { effectActive: true, prepared: false })])).ac.final).toBe(on.ac.final);
    expect(computeCharacterSheet(applyRestRecovery(raw, 'short_rest')).ac.final).toBe(on.ac.final);
    expect(computeCharacterSheet(applyRestRecovery(raw, 'long_rest')).ac.final).toBe(off.ac.final);
  });

  it('Mage Armor: base 13 + DEX, shown as the AC formula', () => {
    const on = computeCharacterSheet(wizard([spell('Mage Armor', { effectActive: true })]));
    expect(on.ac.base).toBe(13 + on.abilities.dex.modifier);
    expect(on.ac.activeFormulaSource).toBe('Mage Armor');
  });

  it('Barkskin: tops AC up to 16 and says so; adds nothing when AC is already higher', () => {
    const on = computeCharacterSheet(wizard([spell('Barkskin', { effectActive: true })]));
    expect(on.ac.final).toBe(16);
    expect(on.ac.modifiers.some((m) => m.source === 'Barkskin: AC at least 16')).toBe(true);
    const both = computeCharacterSheet(
      wizard([spell('Barkskin', { effectActive: true }), spell('Mage Armor', { effectActive: true }), spell('Shield', { effectActive: true }), spell('Shield of Faith', { effectActive: true })])
    );
    expect(both.ac.final).toBe(13 + both.abilities.dex.modifier + 5 + 2);
    expect(both.ac.modifiers.some((m) => m.id === 'ac-floor')).toBe(false);
  });

  it("a pack spell's own modifiers work the same way, and never count just because it is prepared", () => {
    const stone = spell('Stone Hide', { modifiers: [{ target: 'ac.bonus', value: 1 }] });
    const off = computeCharacterSheet(wizard([stone]));
    const on = computeCharacterSheet(wizard([{ ...stone, effectActive: true }]));
    expect(on.ac.final).toBe(off.ac.final + 1);
    expect(off.ac.modifiers.some((m) => m.source === 'Stone Hide')).toBe(false);
  });
});
