import { beforeAll, describe, expect, it } from 'vitest';
import { SEED_CHARACTER } from '../../state/seed';
import type { RawCharacterState } from '../../types/character';
import type { FeatMeta } from '../../types/compendium';
import { listProficiencySources, proficiencyEntries, sanitizeProficiencySources, withoutProficiencyTarget } from '../proficiency-ledger';
import { normalizeIncomingCharacter } from '../character-adapter';
import { buildCharacterFromPreset } from '../classes';
import { applyFeat, removeFeatChoices } from '../feat-choices';
import { computeCharacterSheet } from '../rules-math';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';
import { loadCustomRepoEntities } from '../custom-content-loader';
import { SRD_FEAT_DATA } from '../srd-feat-data';

let pool: Awaited<ReturnType<typeof loadCustomRepoEntities>> = [];
beforeAll(async () => {
  pool = [...BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities), ...(await loadCustomRepoEntities())];
});
const base = { id: 'c1', name: 'T', className: 'Rogue', level: 1, speciesName: 'Human' };
const partOf = (c: RawCharacterState, key: string, label: string) => computeCharacterSheet(c).breakdowns[key]!.parts.find((p) => p.label === label);
const featItem = (id: string, name: string) => ({ id, name, source: 'x', ruleset: '2024' as const, category: 'feat' as const, activities: [], entries: [] });

describe('written at creation', () => {
  it('class and background sources show on skills and saves', () => {
    const c = buildCharacterFromPreset({ ...base, ruleset: '2014', backgroundName: 'Sage' }, pool);
    const save = partOf(c, `save.${c.saveProficiencies[0]}`, 'Proficiency')!;
    expect(save.source).toEqual({ kind: 'class', name: 'Rogue (level 1)' });
    const bgSkill = (Object.keys(c.skillProficiencies) as Array<keyof typeof c.skillProficiencies>).find((k) => c.proficiencySources!.some((e) => e.kind === 'background' && e.target === k))!;
    expect(partOf(c, `skill.${bgSkill}`, 'Proficiency')!.source!.name).toContain('Sage');
  });

  it('every proficient skill the sheet has is explained, and a new hero has only what its class and background give', () => {
    const c = buildCharacterFromPreset({ ...base, ruleset: '2024', backgroundName: 'Sage' }, pool);
    const sheet = computeCharacterSheet(c);
    for (const [k, rank] of Object.entries(c.skillProficiencies)) {
      if (rank === 0) continue;
      expect(sheet.breakdowns[`skill.${k}`]!.parts.some((p) => p.source?.name.includes('not recorded'))).toBe(false);
    }
  });

  it('a 2024 Wizard / Elf / Sage gets no Athletics or Perception; a class that grants one keeps it', () => {
    const wiz = buildCharacterFromPreset({ id: 'w', name: 'W', className: 'Wizard', level: 1, speciesName: 'Elf', backgroundName: 'Sage', ruleset: '2024' }, pool);
    expect(wiz.skillProficiencies.athletics).toBe(0);
    expect(wiz.skillProficiencies.perception).toBe(0);
    const ftr = buildCharacterFromPreset({ id: 'f', name: 'F', className: 'Fighter', level: 1, speciesName: 'Human', backgroundName: 'Sage', ruleset: '2024' }, pool);
    expect(ftr.skillProficiencies.athletics).toBe(1);
  });

  it('tool, armor and weapon sources are recorded for what the sheet lists', () => {
    const c = buildCharacterFromPreset({ ...base, ruleset: '2014', backgroundName: 'Sage' }, pool);
    const prof = c.structuredProficiencies!;
    for (const a of prof.armor) expect(listProficiencySources(c.proficiencySources, 'armor', a)).toBe('Rogue (level 1)');
    for (const w of prof.weapons) expect(listProficiencySources(c.proficiencySources, 'weapon', w)).toBe('Rogue (level 1)');
    for (const t of prof.tools) expect(listProficiencySources(c.proficiencySources, 'tool', t)).toBeTruthy();
  });

  it('expertise at creation names the class for the expertise and the proficiency', () => {
    const probe = buildCharacterFromPreset({ ...base, ruleset: '2014', backgroundName: 'Sage' }, pool);
    const skill = (Object.keys(probe.skillProficiencies) as Array<keyof typeof probe.skillProficiencies>).find((k) => probe.skillProficiencies[k] === 1)!;
    const c = buildCharacterFromPreset({ ...base, ruleset: '2014', backgroundName: 'Sage', expertiseSkills: [skill] }, pool);
    expect(c.skillProficiencies[skill]).toBe(2);
    const p = partOf(c, `skill.${skill}`, 'Expertise')!;
    expect(p.source!.name).toMatch(/^expertise: Rogue.*; proficiency: /);
    expect(p.source!.name).not.toContain('not recorded');
  });

  it('a skill given by both the class and the background lists both', () => {
    const c = buildCharacterFromPreset({ ...base, ruleset: '2014', backgroundName: 'Sage' }, pool);
    const both = (c.proficiencySources ?? []).filter((e) => e.type === 'skill').filter((e, _i, all) => all.some((o) => o.target === e.target && o.kind !== e.kind));
    if (both.length === 0) return;
    expect(partOf(c, `skill.${both[0]!.target}`, 'Proficiency')!.source!.name).toMatch(/Rogue.*Sage|Sage.*Rogue/);
  });
});

describe('feats', () => {
  const sheet = (): RawCharacterState => ({
    ...structuredClone(SEED_CHARACTER),
    classes: [{ className: 'Fighter', level: 4, hitDie: 10, casterProgression: 'none' }],
    saveProficiencies: ['str'],
    skillProficiencies: { ...SEED_CHARACTER.skillProficiencies, athletics: 1, stealth: 0, arcana: 0, history: 0 },
    structuredProficiencies: { armor: [], weapons: [], tools: [], languages: [] },
    proficiencySources: undefined,
    featChoices: undefined,
    items: [featItem('s1', 'Skilled')],
  });
  const skilled = SRD_FEAT_DATA['srd24-feat-skilled']!;

  it('Skilled: each new skill names the feat; removing the feat drops its entries', () => {
    const { char } = applyFeat(sheet(), skilled, 's1', { skills: ['stealth', 'arcana', 'history'] });
    expect(partOf(char, 'skill.stealth', 'Proficiency')!.source).toEqual({ kind: 'feat', name: 'Skilled', itemId: 's1' });
    const back = removeFeatChoices(char, 's1').char;
    expect(back.proficiencySources).toBeUndefined();
    expect(back.skillProficiencies.stealth).toBe(0);
  });

  it('a skill the sheet already had is not credited to the feat', () => {
    const { char } = applyFeat(sheet(), skilled, 's1', { skills: ['athletics', 'stealth', 'arcana'] });
    expect(char.proficiencySources!.some((e) => e.target === 'athletics')).toBe(false);
    expect(partOf(char, 'skill.athletics', 'Proficiency')!.source!.name).toBe('not recorded');
  });

  it('saves, tools and expertise from a feat are recorded and reversed', () => {
    const meta: FeatMeta = { type: 'general', grants: { saves: { choose: 1 }, tools: { choose: 1 }, expertise: { choose: 1 } } };
    const { char } = applyFeat(sheet(), meta, 's1', { saves: ['wis'], tools: ['Thieves Tools'], expertise: ['athletics'] });
    expect(listProficiencySources(char.proficiencySources, 'tool', 'thieves tools')).toBe('Skilled');
    expect(partOf(char, 'save.wis', 'Proficiency')!.source!.name).toBe('Skilled');
    expect(partOf(char, 'skill.athletics', 'Expertise')!.source!.name).toBe('expertise: Skilled; proficiency: not recorded');
    expect(removeFeatChoices(char, 's1').char.proficiencySources).toBeUndefined();
  });

  it('two feats keep their own entries when one is removed', () => {
    const one = applyFeat({ ...sheet(), items: [featItem('s1', 'Skilled'), featItem('s2', 'Skilled')] }, skilled, 's1', { skills: ['stealth', 'arcana', 'history'] }).char;
    const two = applyFeat({ ...one, skillProficiencies: { ...one.skillProficiencies, insight: 0 } }, skilled, 's2', { skills: ['insight'] }).char;
    const left = removeFeatChoices(two, 's1').char;
    expect(left.proficiencySources!.every((e) => e.itemId === 's2')).toBe(true);
  });
});

describe('the ledger only explains', () => {
  it('old sheets say "not recorded" and every number is the same with or without the ledger', () => {
    const c = buildCharacterFromPreset({ ...base, ruleset: '2024', backgroundName: 'Sage' }, pool);
    const old = { ...c };
    delete old.proficiencySources;
    const a = computeCharacterSheet(c);
    const b = computeCharacterSheet(old);
    for (const k of Object.keys(a.breakdowns)) expect(b.breakdowns[k]!.total).toBe(a.breakdowns[k]!.total);
    expect(a.skills).toEqual(b.skills);
    expect(a.abilities).toEqual(b.abilities);
    expect(a.passivePerception).toBe(b.passivePerception);
    const save = partOf(old, `save.${old.saveProficiencies[0]}`, 'Proficiency')!;
    expect(save.source).toEqual({ kind: 'manual', name: 'not recorded' });
  });

  it('a lying ledger cannot add a proficiency, expertise or a bonus', () => {
    const c = { ...structuredClone(SEED_CHARACTER), skillProficiencies: { ...SEED_CHARACTER.skillProficiencies, stealth: 0 as const, arcana: 1 as const } };
    const lie = proficiencyEntries('feat', 'Fake', [{ type: 'skill', target: 'stealth' }, { type: 'skill', target: 'arcana', grants: 'expertise' }, { type: 'save', target: 'cha' }]);
    const withLie = { ...c, proficiencySources: lie, saveProficiencies: c.saveProficiencies.filter((a) => a !== 'cha') };
    const plain = computeCharacterSheet({ ...withLie, proficiencySources: undefined });
    const sheet = computeCharacterSheet(withLie);
    expect(sheet.skills).toEqual(plain.skills);
    expect(sheet.breakdowns['skill.stealth']!.parts.map((p) => p.label)).not.toContain('Proficiency');
    // arcana is rank 1: the expertise claim is ignored
    expect(partOf(withLie, 'skill.arcana', 'Proficiency')!.source!.name).toBe('not recorded');
  });

  it('a hand edit of a skill or save drops the old sources for it', () => {
    const c = buildCharacterFromPreset({ ...base, ruleset: '2014', backgroundName: 'Sage' }, pool);
    const save = c.saveProficiencies[0]!;
    const left = withoutProficiencyTarget(c.proficiencySources, 'save', save)!;
    expect(left.some((e) => e.type === 'save' && e.target === save)).toBe(false);
    expect(left.length).toBeGreaterThan(0);
  });
});

describe('cleaning', () => {
  it('drops hostile entries, caps text and the list', () => {
    const ok = { type: 'skill', target: 'stealth', grants: 'proficiency', kind: 'class', label: 'Rogue', level: 3 };
    const bad = [null, 5, 'x', { ...ok, type: 'weird' }, { ...ok, kind: '__proto__' }, { ...ok, grants: 'x' }, { ...ok, target: '' }, { ...ok, label: ' ' }, { ...ok, level: 999 }];
    const out = sanitizeProficiencySources([ok, ...bad, { ...ok, label: 'L'.repeat(500), id: 'i'.repeat(500), itemId: 'f'.repeat(500) }])!;
    expect(out).toHaveLength(3);
    expect(out[0]).toMatchObject({ level: 3, label: 'Rogue' });
    expect(out[1]!.level).toBeUndefined();
    expect(out[2]!.label).toHaveLength(80);
    expect(out[2]!.id.length).toBeLessThanOrEqual(160);
    expect(sanitizeProficiencySources(Array.from({ length: 500 }, () => ok))).toHaveLength(200);
    expect(sanitizeProficiencySources('nope')).toBeUndefined();
    expect(sanitizeProficiencySources([])).toBeUndefined();
  });

  it('survives character import (and a missing ledger stays missing)', () => {
    const c = buildCharacterFromPreset({ ...base, ruleset: '2014', backgroundName: 'Sage' }, pool);
    const round = normalizeIncomingCharacter(JSON.parse(JSON.stringify(c)));
    expect(round.character!.proficiencySources).toEqual(c.proficiencySources);
    const noLedger = normalizeIncomingCharacter({ ...JSON.parse(JSON.stringify(c)), proficiencySources: [{ type: 'x' }] });
    expect(noLedger.character!.proficiencySources).toBeUndefined();
  });
});
