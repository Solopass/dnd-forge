import { describe, expect, it } from 'vitest';
import { SEED_CHARACTER } from '../../state/seed';
import type { RawCharacterState } from '../../types/character';
import type { CompendiumEntity } from '../../types/compendium';
import type { AbilityKey } from '../../types/core';
import { computeCharacterSheet } from '../rules-math';
import { breakdownText } from '../stat-breakdown';

const ABILITIES: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

const item = (over: Partial<CompendiumEntity> & { name: string; category: CompendiumEntity['category'] }): CompendiumEntity => ({
  id: `t-${over.name}`, source: 'Test', ruleset: '2014', activities: [], entries: [], equipped: true, ...over,
});

const sheetOf = (over: Partial<RawCharacterState> = {}): RawCharacterState => ({
  ...structuredClone(SEED_CHARACTER),
  classes: [{ className: 'Fighter', level: 5, hitDie: 10, casterProgression: 'none' }],
  baseAbilities: { str: 12, dex: 16, con: 14, int: 10, wis: 14, cha: 8 },
  bonusAbilities: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
  saveProficiencies: ['str', 'con'],
  skillProficiencies: { ...SEED_CHARACTER.skillProficiencies, perception: 2, stealth: 1, arcana: 0.5, athletics: 0 },
  items: [],
  overrides: {},
  exhaustion: 0,
  wildShapeForm: undefined,
  abilityBonusSources: undefined,
  ...over,
});

function expectAll(raw: RawCharacterState) {
  const sheet = computeCharacterSheet(raw);
  for (const [key, b] of Object.entries(sheet.breakdowns)) {
    expect(b!.parts.reduce((n, p) => n + p.applied, 0), key).toBe(b!.total);
  }
  const bd = sheet.breakdowns;
  for (const a of ABILITIES) {
    expect(bd[`save.${a}`]!.total, `save.${a}`).toBe(sheet.abilities[a].save.final);
    expect(bd[`check.${a}`]!.total, `check.${a}`).toBe(sheet.abilities[a].modifier + (raw.ruleset === '2024' ? -2 * raw.exhaustion : 0));
  }
  for (const [k, v] of Object.entries(sheet.skills)) expect(bd[`skill.${k}`]!.total, k).toBe(v.final);
  expect(bd['passive.perception']!.total).toBe(sheet.passivePerception);
  expect(bd['passive.investigation']!.total).toBe(sheet.passiveInvestigation);
  expect(bd['passive.insight']!.total).toBe(sheet.passiveInsight);
  expect(bd.initiative!.total).toBe(sheet.initiative.final);
  expect(bd.speed!.total).toBe(sheet.speed.final);
  expect(bd.prof!.total).toBe(sheet.proficiencyBonus.final);
  expect(bd.crit!.total).toBe(sheet.critThreshold);
  if (sheet.spellcasting.primaryAbility) {
    expect(bd['spell.dc']!.total).toBe(sheet.spellcasting.saveDc.final);
    expect(bd['spell.attack']!.total).toBe(sheet.spellcasting.attackBonus.final);
  }
  for (const row of sheet.spellcasting.dcByAbility) expect(bd[`spell.dc.${row.ability}`]!.total).toBe(row.dc);
  return sheet;
}

describe('breakdown sums: the d20 numbers', () => {
  it('a plain fighter: saves, skills, passives, initiative, speed, proficiency, crit', () => {
    const sheet = expectAll(sheetOf());
    expect(breakdownText(sheet.breakdowns['save.str']!)).toBe('STR 1, Proficiency +3 = 4');
    expect(breakdownText(sheet.breakdowns['skill.perception']!)).toBe('WIS 2, Expertise +6 = 8');
    expect(sheet.breakdowns['skill.perception']!.parts[1]!.detail).toBe('proficiency bonus × 2');
    expect(breakdownText(sheet.breakdowns['passive.perception']!)).toBe('Passive base 10, WIS +2, Expertise +6 = 18');
    expect(sheet.breakdowns.prof!.parts[0]).toMatchObject({ label: 'Level table', value: 3, detail: 'level 5' });
    expect(sheet.breakdowns.crit!.note).toBe('Crits on 20');
    expect(sheet.abilities.str.save.modifiers).toEqual([{ id: 'save-prof-str', source: 'Proficiency', value: 3 }]);
  });

  it('half proficiency rounds down and keeps the skill-prof id', () => {
    const sheet = expectAll(sheetOf());
    expect(sheet.skills.arcana.modifiers).toEqual([{ id: 'skill-prof-arcana', source: 'Half-Proficiency', value: 1 }]);
  });

  it('item bonuses are one part per item: save.all, check.all, initiative with @prof, speed', () => {
    const ring = item({ name: 'Ring of Protection', category: 'gear', modifiers: [{ target: 'save.all', value: 1 }] });
    const cloak = item({ name: 'Cloak of Skill', category: 'gear', modifiers: [{ target: 'check.all', value: 1 }] });
    const charm = item({ name: 'Charm of Skill', category: 'gear', modifiers: [{ target: 'check.all', value: 2 }] });
    const alert = item({ name: 'Alert', category: 'feat', modifiers: [{ target: 'initiative', value: 0, formula: '@prof' }] });
    const boots = item({ name: 'Boots of Speed', category: 'gear', modifiers: [{ target: 'speed.walk', value: 10 }] });
    const sheet = expectAll(sheetOf({ items: [ring, cloak, charm, alert, boots] }));
    expect(sheet.breakdowns['save.dex']!.parts.map((p) => p.label)).toEqual(['DEX', 'Ring of Protection']);
    const stealth = sheet.breakdowns['skill.stealth']!.parts;
    expect(stealth.filter((p) => p.modId === 'check-all-items').map((p) => p.label)).toEqual(['Cloak of Skill', 'Charm of Skill']);
    // the old lumped modifier is still one line
    expect(sheet.skills.stealth.modifiers.find((m) => m.id === 'check-all-items')).toEqual({ id: 'check-all-items', source: 'Items & Features', value: 3 });
    expect(sheet.breakdowns.initiative!.parts[1]).toMatchObject({ label: 'Alert', value: 3, detail: 'proficiency bonus', source: { kind: 'item', itemId: alert.id } });
    expect(sheet.initiative.final).toBe(3 + 3);
    expect(sheet.speed.final).toBe(40);
    expect(sheet.breakdowns.speed!.parts.map((p) => p.label)).toEqual(['Walking speed', 'Boots of Speed']);
  });

  it('2024 exhaustion shows on checks, saves, skills and speed; 2014 halves speed', () => {
    const s24 = expectAll(sheetOf({ ruleset: '2024', exhaustion: 2 }));
    expect(s24.breakdowns['save.con']!.parts.at(-1)).toMatchObject({ label: 'Exhaustion (2)', value: -4 });
    expect(s24.breakdowns['check.str']!.parts.at(-1)).toMatchObject({ value: -4 });
    expect(s24.breakdowns['skill.stealth']!.parts.at(-1)).toMatchObject({ value: -4 });
    expect(s24.speed.final).toBe(20);
    const s14 = expectAll(sheetOf({ ruleset: '2014', exhaustion: 2 }));
    expect(s14.speed.final).toBe(15);
    expect(s14.breakdowns.speed!.parts.some((p) => p.detail === 'speed halved')).toBe(true);
  });

  it('speed floors at 0 and Wild Shape replaces it', () => {
    const slow = expectAll(sheetOf({ ruleset: '2024', exhaustion: 8 }));
    expect(slow.speed.final).toBe(0);
    expect(slow.speed.modifiers.some((m) => m.id === 'speed-floor')).toBe(false);
    expect(slow.breakdowns.speed!.parts.at(-1)).toMatchObject({ label: 'Speed cannot be negative', kind: 'min' });
    const ws = expectAll(sheetOf({ wildShapeForm: { name: 'Wolf', ac: 13, speed: 40, attacks: [] } as unknown as RawCharacterState['wildShapeForm'] }));
    expect(ws.breakdowns.speed!.parts[0]).toMatchObject({ label: 'Wild Shape: Wolf', value: 40 });
  });

  it('overrides keep the sums', () => {
    const sheet = expectAll(sheetOf({ overrides: { proficiencyBonus: 5, initiative: 9, speed: 50, saves: { str: 11 }, skills: { stealth: 15 } } }));
    expect(sheet.proficiencyBonus.final).toBe(5);
    expect(sheet.breakdowns['skill.stealth']!.parts.at(-1)).toMatchObject({ kind: 'override', value: 15 });
    expect(sheet.breakdowns['passive.perception']!.total).toBe(sheet.passivePerception);
  });

  it('crit range: Champion, an item threshold that is not lower stays listed but ignored', () => {
    const champ = [{ className: 'Fighter', subclassName: 'Champion', level: 5, hitDie: 10 as const, casterProgression: 'none' as const }];
    const sword = item({ name: 'Keen Blade', category: 'weapon', modifiers: [{ target: 'crit.threshold', value: 19 }] });
    const sheet = expectAll(sheetOf({ classes: champ, items: [sword] }));
    expect(sheet.critThreshold).toBe(19);
    const parts = sheet.breakdowns.crit!.parts;
    expect(parts.map((p) => p.label)).toEqual(['Natural 20', 'Improved Critical', 'Keen Blade']);
    expect(parts[2]!.ignored).toBeTruthy();
    expect(sheet.breakdowns.crit!.note).toBe('Crits on 19-20');
    const keenOnly = expectAll(sheetOf({ items: [sword] }));
    expect(keenOnly.breakdowns.crit!.parts[1]).toMatchObject({ label: 'Keen Blade', value: -1, applied: -1 });
  });

  it('spell DC and attack: 8, proficiency, the casting ability with its class, items, exhaustion; one card per ability on a multiclass', () => {
    const wand = item({ name: 'Wand of the War Mage', category: 'gear', modifiers: [{ target: 'spell.attack', value: 1 }, { target: 'spell.dc', value: 2 }] });
    const classes = [
      { className: 'Wizard', level: 3, hitDie: 6 as const, casterProgression: 'full' as const },
      { className: 'Cleric', level: 2, hitDie: 8 as const, casterProgression: 'full' as const },
    ];
    const sheet = expectAll(sheetOf({ classes, items: [wand], ruleset: '2024', exhaustion: 1 }));
    const dc = sheet.breakdowns['spell.dc']!;
    expect(dc.parts.map((p) => p.label)).toEqual(['Base', 'Proficiency bonus', 'INT', 'Exhaustion (1)', 'Wand of the War Mage']);
    expect(dc.parts[2]!.detail).toBe('Wizard');
    expect(sheet.spellcasting.saveDc.modifiers).toEqual([
      { id: 'exhaustion-2024', source: 'Exhaustion (1)', value: -2 },
      { id: 'spell-dc-item', source: 'Items & Features', value: 2 },
    ]);
    expect(sheet.spellcasting.dcByAbility.map((r) => r.ability).sort()).toEqual(['int', 'wis']);
    expect(sheet.breakdowns['spell.dc.wis']!.parts[2]).toMatchObject({ label: 'WIS', detail: 'Cleric' });
    expect(sheet.breakdowns['spell.attack']!.parts.map((p) => p.label)).toEqual(['Proficiency bonus', 'INT', 'Exhaustion (1)', 'Wand of the War Mage']);
  });

  it('a non-caster has no spell cards; an override is a part', () => {
    expect(computeCharacterSheet(sheetOf()).breakdowns['spell.dc']).toBeUndefined();
    const wiz = [{ className: 'Wizard', level: 3, hitDie: 6 as const, casterProgression: 'full' as const }];
    const sheet = expectAll(sheetOf({ classes: wiz, overrides: { spellSaveDc: 20 } }));
    expect(sheet.breakdowns['spell.dc']!.parts.at(-1)).toMatchObject({ kind: 'override', value: 20 });
    expect(sheet.spellcasting.saveDc.final).toBe(20);
  });
});

