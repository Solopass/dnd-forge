import { describe, expect, it } from 'vitest';
import type { CompendiumEntity } from '../../types/compendium';
import { buildQualityReport, findCrossPackClashes, looksOcrDamaged, REPORT_ROW_CAP, scoreEntity } from '../content-quality';
import { GAP_CODES, findGapRows } from '../pack-gaps';
import { sanitizeEntity } from '../import-normalize';

function ent(over: Partial<CompendiumEntity> & { name: string; category: CompendiumEntity['category'] }): CompendiumEntity {
  return { id: over.id ?? `t-${over.name}`, source: 'Test', ruleset: '2014', activities: [], entries: ['Some text.'], imageUrl: 'https://example.com/a.png', ...over };
}
const codes = (e: CompendiumEntity) => scoreEntity(e).issues.map((i) => i.code);

const goodSpell = ent({
  name: 'Fine Bolt',
  category: 'spell',
  spellLevel: 1,
  classes: ['Wizard'],
  components: 'V, S',
  range: '60 feet',
  duration: 'Instantaneous',
  castingTime: '1 action',
  activities: [{ id: 'a', name: 'Cast', type: 'attack', actionEconomy: 'action', damageFormula: '2d6', damageType: 'force' }],
});

describe('scoreEntity', () => {
  it('gives a complete spell 100 and no issues', () => {
    expect(scoreEntity(goodSpell)).toEqual({ score: 100, issues: [] });
  });

  it('flags missing spell fields, no activity and bad dice', () => {
    const bad = ent({ name: 'Thin Spell', category: 'spell', entries: [], activities: [{ id: 'a', name: 'Hit', type: 'attack', actionEconomy: 'action', damageFormula: '1d8 + 3' }] });
    const c = codes(bad);
    for (const code of ['spell-no-level', 'spell-no-classes', 'spell-no-components', 'spell-no-range', 'spell-no-duration', 'no-description', 'bad-dice']) expect(c).toContain(code);
    expect(codes({ ...bad, activities: [] })).toContain('spell-no-activity');
    expect(scoreEntity(bad).score).toBeLessThan(50);
  });

  it('checks monsters for stats and actions', () => {
    expect(codes(ent({ name: 'Blob', category: 'monster', entries: [] }))).toEqual(expect.arrayContaining(['monster-no-stats', 'monster-no-actions']));
    const m = ent({ name: 'Rat', category: 'monster', monsterMeta: { ac: 12, hp: 5, dexModifier: 2 } });
    const c = codes(m);
    expect(c).toEqual(expect.arrayContaining(['monster-no-cr', 'monster-no-speed', 'monster-no-size']));
    expect(c).not.toContain('monster-no-stats');
  });

  it('checks weapons, armor and gear', () => {
    expect(codes(ent({ name: 'Stick', category: 'weapon' }))).toEqual(expect.arrayContaining(['weapon-no-damage', 'item-no-weight']));
    expect(codes(ent({ name: 'Plate', category: 'armor', weight: 65 }))).toContain('armor-no-ac');
    expect(codes(ent({ name: 'Plate', category: 'armor', weight: 65, acFormula: { base: 18, dexCap: 0 } }))).toEqual([]);
    expect(codes(ent({ name: 'Rope', category: 'gear' }))).toEqual(['item-no-weight']);
  });

  it('flags leftover tags, missing image and OCR-looking names with low severity', () => {
    const e = ent({ name: 'AjarNette', category: 'feature', entries: ['A {@b bold} claim {@filter x|y}.'], imageUrl: undefined });
    const issues = scoreEntity(e).issues;
    expect(issues.map((i) => i.code)).toEqual(expect.arrayContaining(['leftover-tags', 'no-image', 'name-ocr']));
    expect(issues.find((i) => i.code === 'name-ocr')?.severity).toBe('low');
    expect(codes(ent({ name: 'Fireball', category: 'feature', entries: ['Deal {@damage 8d6} fire.'] }))).toEqual([]);
    expect(looksOcrDamaged('McDonald Blade')).toBe(false);
    expect(looksOcrDamaged('Sw0rd of Light')).toBe(true);
  });
});

describe('cross-pack clashes', () => {
  const srd = [ent({ name: 'Fireball', category: 'spell', source: 'SRD 5.1', id: 'srd-fireball' }), ent({ name: "Tasha's Hideous Laughter", category: 'spell', id: 'srd-laughter' })];
  it('finds exact and near matches against another set, ignoring other categories', () => {
    const mine = [
      ent({ name: 'fireball', category: 'spell', id: 'p-fb' }),
      ent({ name: 'Hideous Laughter', category: 'spell', id: 'p-hl' }),
      ent({ name: 'Fireball', category: 'gear', id: 'p-gear' }),
      ent({ name: 'Unique Thing', category: 'spell', id: 'p-u' }),
    ];
    const clashes = findCrossPackClashes(mine, srd);
    expect(clashes.map((c) => `${c.kind}:${c.entity.id}->${c.other.id}`).sort()).toEqual(['exact:p-fb->srd-fireball', 'near:p-hl->srd-laughter']);
  });
});

describe('buildQualityReport', () => {
  const entities = [
    goodSpell,
    ent({ name: 'Thin Spell', category: 'spell', entries: [], id: 'b', packFile: 'spells/b.json' }),
    ent({ name: 'Plate|Mail', category: 'armor', id: 'c', packFile: 'items/c.json' }),
    ent({ name: 'Fireball', category: 'spell', id: 'd', spellLevel: 3, packFile: 'spells/d.json' }),
  ];
  const against = [ent({ name: 'Fireball', category: 'spell', id: 'srd-fb', source: 'SRD 5.1' })];

  it('is deterministic regardless of input order and lists worst entries first', () => {
    const a = buildQualityReport({ packName: 'Synthetic', entities, against });
    const b = buildQualityReport({ packName: 'Synthetic', entities: [...entities].reverse(), against });
    expect(a).toBe(b);
    expect(a).toContain('# Content quality report: Synthetic');
    expect(a).toContain('- Entries: 4');
    expect(a).toContain('1 exact name match(es), 0 near duplicate(s)');
    expect(a).toContain(String.raw`Plate\|Mail`);
    const rows = a.split('\n').filter((l) => /^\| \d+ \|/.test(l));
    const scores = rows.map((l) => Number(l.split('|')[1]));
    expect(scores).toEqual([...scores].sort((x, y) => x - y));
    expect(a.indexOf('Fine Bolt')).toBeGreaterThan(a.indexOf('Thin Spell'));
  });

  it('caps the entry table', () => {
    const many = Array.from({ length: REPORT_ROW_CAP + 5 }, (_, i) => ent({ name: `Thing ${String(i).padStart(3, '0')}`, category: 'gear', id: `g${i}` }));
    const md = buildQualityReport({ packName: 'Big', entities: many });
    expect(md.split('\n').filter((l) => /^\| \d+ \|/.test(l))).toHaveLength(REPORT_ROW_CAP);
    expect(md).toContain('...and 5 more');
  });
});

describe('content contract codes', () => {
  const withActivity = (over: Partial<CompendiumEntity>, act: Partial<CompendiumEntity['activities'][number]> = {}) =>
    ent({ ...goodSpell, name: 'Probe', id: 'probe', ...over, activities: [{ id: 'a', name: 'Cast', type: 'attack', actionEconomy: 'action', damageFormula: '2d6', damageType: 'fire', ...act }] });

  it('flags a modifier target or condition the sheet does not read', () => {
    const ring = ent({ name: 'Ring', category: 'gear', modifiers: [{ target: 'ac.bonuss', value: 1 }] });
    expect(codes(ring)).toContain('unknown-modifier-target');
    const cond = ent({ name: 'Ring', category: 'gear', modifiers: [{ target: 'ac.bonus', value: 1, condition: 'at_night' }] });
    expect(codes(cond)).toContain('unknown-modifier-target');
    const ok = ent({ name: 'Ring', category: 'gear', weight: 1, modifiers: [{ target: 'ac.bonus', value: 1, condition: 'wearing_armor' }, { target: 'ability.str.min', value: 19 }] });
    expect(codes(ok)).not.toContain('unknown-modifier-target');
  });

  it('flags an @token the resolver would not replace, but not @cantripd10', () => {
    expect(codes(withActivity({}, { damageFormula: '1d8+@bonus' }))).toContain('unknown-formula-token');
    expect(codes(withActivity({ spellLevel: 0 }, { damageFormula: '@cantripd10' }))).not.toContain('unknown-formula-token');
    expect(codes(withActivity({}, { damageFormula: '2d6+@mod' }))).not.toContain('unknown-formula-token');
  });

  it('flags damage with no damage type on spells and weapons, but not heals or choice-type spells', () => {
    expect(codes(withActivity({}, { damageType: undefined }))).toContain('damage-no-type');
    expect(codes(withActivity({}, { type: 'heal', damageType: undefined }))).not.toContain('damage-no-type');
    expect(codes(ent({ name: 'Axe', category: 'weapon', weight: 1, activities: [{ id: 'a', name: 'Hit', type: 'attack', actionEconomy: 'action', damageFormula: '1d8' }] }))).toContain('damage-no-type');
    expect(codes(withActivity({ entries: ['On a hit, the target takes 1d8 damage of a type you choose: Acid, Cold, or Fire.'] }, { damageType: undefined }))).not.toContain('damage-no-type');
    expect(codes(withActivity({ entries: ['It can be Force damage or the weapon\'s normal damage type.'] }, { damageType: undefined }))).not.toContain('damage-no-type');
  });

  it('flags a cantrip whose text scales but whose formula does not', () => {
    const text = ['The damage increases by 1d10 when you reach 5th level (2d10), 11th level (3d10) and 17th level (4d10).'];
    expect(codes(withActivity({ spellLevel: 0, entries: text }, { damageFormula: '1d10' }))).toContain('cantrip-no-scaling');
    expect(codes(withActivity({ spellLevel: 0, entries: text }, { damageFormula: '@cantripd10' }))).not.toContain('cantrip-no-scaling');
    expect(codes(withActivity({ spellLevel: 0, entries: ['A spark.'] }, { damageFormula: '1d10' }))).not.toContain('cantrip-no-scaling');
  });

  it('flags a heal that leaves out the spellcasting modifier mentioned in the text', () => {
    const text = ['A creature regains 1d8 + your spellcasting ability modifier hit points.'];
    expect(codes(withActivity({ entries: text }, { type: 'heal', damageType: 'healing', damageFormula: '1d8' }))).toContain('heal-no-mod');
    expect(codes(withActivity({ entries: text }, { type: 'heal', damageType: 'healing', damageFormula: '1d8+@spell' }))).not.toContain('heal-no-mod');
    expect(codes(withActivity({ entries: ['Regains 70 hit points.'] }, { type: 'heal', damageType: 'healing', damageFormula: '70' }))).not.toContain('heal-no-mod');
  });

  it('flags a spell whose higher-level text adds dice but has no upcast rule', () => {
    const text = ['A bolt.', 'At Higher Levels. When you cast this spell using a spell slot of 2nd level or higher, the damage increases by 1d6 for each slot level above 1st.'];
    expect(codes(withActivity({ entries: text }))).toContain('spell-no-upcast');
    expect(codes(withActivity({ entries: text }, { upcastDicePerLevel: '1d6' }))).not.toContain('spell-no-upcast');
    expect(codes(withActivity({ entries: ['At Higher Levels. The duration grows to 1 hour.'] }))).not.toContain('spell-no-upcast');
  });

  it('flags a weapon without weapon data, and accepts one with it', () => {
    const axe = { name: 'Axe', category: 'weapon' as const, weight: 1, activities: [{ id: 'a', name: 'Hit', type: 'attack' as const, actionEconomy: 'action' as const, damageFormula: '1d8', damageType: 'slashing' }] };
    expect(codes(ent(axe))).toContain('weapon-no-properties');
    expect(codes(ent({ ...axe, weapon: { kind: 'simple', ranged: false, properties: [] } }))).not.toContain('weapon-no-properties');
    expect(scoreEntity(ent(axe)).issues.find((i) => i.code === 'weapon-no-properties')?.severity).toBe('low');
  });

  it('flags an activity type that contradicts the spell text', () => {
    const spellWith = (entries: string[], activity: Partial<NonNullable<CompendiumEntity['activities']>[number]>) =>
      ent({ ...goodSpell, entries, activities: [{ id: 'a', name: 'Cast', type: 'utility', actionEconomy: 'action', ...activity }] });
    const ball = spellWith(['Each creature makes a Dexterity saving throw, taking 8d6 fire damage on a failure.'], { damageFormula: '8d6', damageType: 'fire' });
    const ray = spellWith(['Make a ranged spell attack. On a hit the target takes 2d6 fire damage.'], { damageFormula: '2d6', damageType: 'fire' });
    const fakeHeal = spellWith(['The target takes 4d8 force damage.'], { type: 'heal', damageFormula: '4d8' });
    expect(codes(ball)).toContain('activity-type-mismatch');
    expect(codes(ray)).toContain('activity-type-mismatch');
    expect(codes(fakeHeal)).toContain('activity-type-mismatch');
    expect(codes(spellWith([ball.entries[0]!], { type: 'save', saveAbility: 'dex', damageFormula: '8d6', damageType: 'fire' }))).not.toContain('activity-type-mismatch');
    // dice that are not damage, and a real heal, are fine
    expect(codes(spellWith(['You gain advantage. Subtract 1d4 from the roll. A target makes a Wisdom saving throw.'], { damageFormula: '1d4' }))).not.toContain('activity-type-mismatch');
    expect(codes(spellWith(['A creature regains hit points equal to 2d8.'], { type: 'heal', damageFormula: '2d8', damageType: 'healing' }))).not.toContain('activity-type-mismatch');
  });

  it('the new codes are gap codes, so they reach content:gaps and the Gaps tab', () => {
    for (const code of ['unknown-modifier-target', 'unknown-formula-token', 'damage-no-type', 'cantrip-no-scaling', 'heal-no-mod', 'spell-no-upcast', 'weapon-no-properties', 'activity-type-mismatch']) {
      expect(GAP_CODES).toContain(code);
    }
    const rows = findGapRows([ent({ name: 'Ring', category: 'gear', modifiers: [{ target: 'ac.bonuss', value: 1 }] })]);
    expect(rows.map((r) => r.code)).toContain('unknown-modifier-target');
  });

  it('never fails content:validate: the codes are quality issues, not import rejections', () => {
    const ring = { name: 'Ring', category: 'gear', modifiers: [{ target: 'ac.bonuss', value: 1 }] };
    const res = sanitizeEntity(ring);
    expect(res.ok).toBe(true);
  });
});

describe('feat quality codes', () => {
  const feat = (feat?: CompendiumEntity['feat']): CompendiumEntity => ({ id: 'f', name: 'F', source: 'Test', ruleset: '2024', category: 'feat', entries: ['Text.'], activities: [], ...(feat ? { feat } : {}) });
  it('flags a feat with no data and a text-only prerequisite', () => {
    expect(scoreEntity(feat()).issues.map((i) => i.code)).toContain('feat-no-type');
    expect(scoreEntity(feat({ type: 'general', prerequisite: { text: 'Dwarf' } })).issues.map((i) => i.code)).toContain('feat-prereq-text-only');
    const clean = scoreEntity(feat({ type: 'general', prerequisite: { level: 4, text: 'Level 4+' } })).issues.map((i) => i.code);
    expect(clean).not.toContain('feat-no-type');
    expect(clean).not.toContain('feat-prereq-text-only');
  });
});
