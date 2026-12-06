import { describe, expect, it } from 'vitest';
import type { RawCharacterState } from '../../types/character';
import type { CompendiumEntity } from '../../types/compendium';
import { normalizeIncomingCharacter } from '../character-adapter';
import { buildCharacterFromPreset, buildClassIndex, getClassDefinition, listClassDefinitions } from '../classes';
import { planActivityRoll } from '../activity-roll';
import { parsePackManifest } from '../pack-manifest';
import { computeCharacterSheet, createBlankCharacter } from '../rules-math';

function character(patch: Partial<RawCharacterState>, items: CompendiumEntity[]): RawCharacterState {
  return { ...createBlankCharacter('w', 'W'), ...patch, items };
}

function weapon(name: string, data: CompendiumEntity['weapon'], extra: Partial<CompendiumEntity> = {}): CompendiumEntity {
  return {
    id: `w-${name}`, name, source: 'Test', ruleset: '2014', category: 'weapon', equipped: true, entries: [], weapon: data,
    activities: [{ id: `a-${name}`, name, type: 'attack', actionEconomy: 'action', attackAbility: 'str', attackBonusFormula: '@mod+@prof', damageFormula: '1d8+@mod', damageType: 'slashing' }],
    ...extra,
  };
}

const ring = (target: string, value: number): CompendiumEntity => ({
  id: `r-${target}`, name: 'Ring', source: 'Test', ruleset: '2014', category: 'gear', entries: [], activities: [], modifiers: [{ target, value }],
});

const firstAction = (raw: RawCharacterState) => computeCharacterSheet(raw).actionsByEconomy.action[0]!;

describe('weapon data drives the resolver', () => {
  it('ranged comes from item.weapon, not the name', () => {
    const wand = weapon('Zap Stick', { kind: 'simple', ranged: true, properties: [] });
    const a = firstAction(character({}, [wand, ring('attack.ranged', 2)]));
    const plain = firstAction(character({}, [wand]));
    expect(a.weaponRanged).toBe(true);
    expect(a.computedAttackBonus).toBe(plain.computedAttackBonus! + 2);
  });

  it('a weapon with data that says melee ignores a ranged-sounding name', () => {
    const club = weapon('Longbow Club', { kind: 'simple', ranged: false, properties: [] });
    const a = firstAction(character({}, [club, ring('attack.ranged', 2)]));
    expect(a.weaponRanged).toBe(false);
    expect(a.computedAttackBonus).toBe(firstAction(character({}, [club])).computedAttackBonus);
  });

  it('entries without weapon data keep the old name and text guesses', () => {
    const bow = weapon('Shortbow', undefined);
    const a = firstAction(character({}, [bow, ring('attack.ranged', 2)]));
    expect(a.weaponRanged).toBeUndefined();
    expect(a.computedAttackBonus).toBe(firstAction(character({}, [bow])).computedAttackBonus! + 2);
  });

  it('two-handed comes from properties: no one-handed melee damage bonus', () => {
    const one = weapon('Sword', { kind: 'martial', ranged: false, properties: [] });
    const two = weapon('Maul', { kind: 'martial', ranged: false, properties: ['heavy', 'two-handed'] });
    const withBonus = (w: CompendiumEntity) => firstAction(character({}, [w, ring('damage.melee', 2)])).computedDamage;
    const without = (w: CompendiumEntity) => firstAction(character({}, [w])).computedDamage;
    expect(withBonus(one)).not.toBe(without(one));
    expect(withBonus(two)).toBe(without(two));
  });

  it('finesse uses the better of STR and DEX and records it on the activity', () => {
    const rapier = weapon('Rapier', { kind: 'martial', ranged: false, properties: ['finesse'] });
    const dexy = firstAction(character({ baseAbilities: { str: 10, dex: 16, con: 10, int: 10, wis: 10, cha: 10 } }, [rapier]));
    expect(dexy.attackAbility).toBe('dex');
    expect(dexy.computedAttackBonus).toBe(3 + 2); // dex +3, prof +2
    expect(dexy.computedDamage).toContain('3');
    const strong = firstAction(character({ baseAbilities: { str: 16, dex: 12, con: 10, int: 10, wis: 10, cha: 10 } }, [rapier]));
    expect(strong.attackAbility).toBe('str');
    expect(strong.computedAttackBonus).toBe(3 + 2);
    const plain = weapon('Sword', { kind: 'martial', ranged: false, properties: [] });
    const notFinesse = firstAction(character({ baseAbilities: { str: 10, dex: 16, con: 10, int: 10, wis: 10, cha: 10 } }, [plain]));
    expect(notFinesse.attackAbility).toBe('str');
    expect(notFinesse.computedAttackBonus).toBe(0 + 2);
  });

  it('a targeted attack takes its ability modifier from the chosen ability', () => {
    const rapier = weapon('Rapier', { kind: 'martial', ranged: false, properties: ['finesse'] });
    const raw = character({ baseAbilities: { str: 10, dex: 18, con: 10, int: 10, wis: 10, cha: 10 } }, [rapier]);
    const plan = planActivityRoll(computeCharacterSheet(raw), firstAction(raw), { targeted: true });
    expect(plan.targetAttack?.abilityMod).toBe(4);
  });

  it('weaponRanged decides melee vs ranged in the activity roll (rage only applies to melee)', () => {
    const wand = weapon('Zap Stick', { kind: 'simple', ranged: true, properties: [] });
    const club = weapon('Longbow Club', { kind: 'simple', ranged: false, properties: [] });
    const rage = (w: CompendiumEntity) => {
      const raw = character({}, [w]);
      return planActivityRoll(computeCharacterSheet(raw), firstAction(raw), { rage: true, classes: [{ className: 'Barbarian', level: 5 }] }).isMeleeWeaponAttack;
    };
    expect(rage(wand)).toBe(false);
    expect(rage(club)).toBe(true);
  });

  it('shows versatile damage', () => {
    const sword = weapon('Longsword', { kind: 'martial', ranged: false, properties: ['versatile'], versatileDamage: '1d10' });
    const a = firstAction(character({}, [sword]));
    expect(a.versatileDamage).toBe('1d10');
    expect(a.resolvedDescription).toContain('Versatile (two hands): 1d10');
  });
});

describe('spellcasting ability as data', () => {
  const burst = (): CompendiumEntity => ({
    id: 's-burst', name: 'Burst', source: 'Test', ruleset: '2014', category: 'spell', spellLevel: 1, entries: [],
    activities: [{ id: 's-burst-a', name: 'Burst', type: 'save', actionEconomy: 'action', saveAbility: 'dex', saveDcFormula: '@spell_dc' }],
  });
  const abilities = { str: 10, dex: 10, con: 10, int: 18, wis: 14, cha: 8 };
  const dc = (classes: RawCharacterState['classes']) =>
    firstAction(character({ classes, baseAbilities: abilities }, [burst()])).computedSaveDc;

  it('a declared ability wins over the class-name list', () => {
    // Tidecaller is unknown to the name list: INT is the best of INT/WIS/CHA there, WIS wins when declared
    const undeclared = dc([{ className: 'Tidecaller', level: 1, hitDie: 8, casterProgression: 'full' }]);
    const declared = dc([{ className: 'Tidecaller', level: 1, hitDie: 8, casterProgression: 'full', spellcastingAbility: 'wis' }]);
    expect(undeclared).toBe(8 + 2 + 4);
    expect(declared).toBe(8 + 2 + 2);
    // a declared ability beats the name too
    expect(dc([{ className: 'Wizard', level: 1, hitDie: 6, casterProgression: 'full', spellcastingAbility: 'cha' }])).toBe(8 + 2 - 1);
  });

  it('sheets without the field still use the class name', () => {
    expect(dc([{ className: 'Wizard', level: 1, hitDie: 6, casterProgression: 'full' }])).toBe(8 + 2 + 4);
    expect(dc([{ className: 'Cleric', level: 1, hitDie: 8, casterProgression: 'full' }])).toBe(8 + 2 + 2);
  });

  it('the first class that declares an ability wins', () => {
    expect(
      dc([
        { className: 'Fighter', level: 3, hitDie: 10, casterProgression: 'none' },
        { className: 'Cleric', level: 1, hitDie: 8, casterProgression: 'full', spellcastingAbility: 'wis' },
      ])
    ).toBe(8 + 2 + 2);
  });

  it('a multiclass caster keeps the INT > WIS > CHA priority when only one class is stamped (level-up)', () => {
    const wizCleric = (clericStamp?: 'wis') => dc([
      { className: 'Wizard', level: 2, hitDie: 6, casterProgression: 'full' },
      { className: 'Cleric', level: 2, hitDie: 8, casterProgression: 'full', ...(clericStamp ? { spellcastingAbility: clericStamp } : {}) },
    ]);
    expect(wizCleric()).toBe(8 + 2 + 4);
    expect(wizCleric('wis')).toBe(8 + 2 + 4);
    // order does not matter: Paladin first still casts with INT
    expect(dc([
      { className: 'Paladin', level: 2, hitDie: 10, casterProgression: 'half', spellcastingAbility: 'cha' },
      { className: 'Wizard', level: 1, hitDie: 6, casterProgression: 'full', spellcastingAbility: 'int' },
    ])).toBe(8 + 2 + 4);
  });

  it('built-in casters declare their ability', () => {
    const expected: Record<string, string> = {
      Artificer: 'int', Wizard: 'int', Cleric: 'wis', Druid: 'wis', Ranger: 'wis', Bard: 'cha', Paladin: 'cha', Sorcerer: 'cha', Warlock: 'cha',
    };
    for (const [name, ability] of Object.entries(expected)) expect(getClassDefinition(name)?.spellcastingAbility).toBe(ability);
    expect(getClassDefinition('Fighter')?.spellcastingAbility).toBeUndefined();
    expect(getClassDefinition('Wodewose', buildClassIndex([]))?.spellcastingAbility).toBe('wis');
  });

  it('new characters get the ability stamped on the class level', () => {
    const wizard = listClassDefinitions().find((c) => c.className === 'Wizard')!;
    expect(wizard.spellcastingAbility).toBe('int');
    const char = buildCharacterFromPreset({ ruleset: '2014', className: 'Wizard', level: 1, name: 'Stamp' } as Parameters<typeof buildCharacterFromPreset>[0]);
    expect(char.classes[0]?.spellcastingAbility).toBe('int');
  });

  it('pack classes declare it; a bad value is reported', () => {
    const manifest = { format: 'dnd-forge-pack@1', id: 'synth', name: 'S', version: '1.0.0', content: ['c/*.json'] };
    const ok = parsePackManifest({ ...manifest, classes: [{ name: 'Seer', hitDie: 8, casterProgression: 'full', spellcastingAbility: 'wis' }] });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.manifest.classes?.[0]?.spellcastingAbility).toBe('wis');
    const bad = parsePackManifest({ ...manifest, classes: [{ name: 'Seer', hitDie: 8, spellcastingAbility: 'luck' }] });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.join('\n')).toContain('"spellcastingAbility"');
  });

  it('survives the character import rebuild', () => {
    const raw = {
      ...structuredClone(createBlankCharacter('x', 'X')),
      classes: [{ className: 'Seer', level: 2, hitDie: 8, casterProgression: 'full', spellcastingAbility: 'wis' }],
    };
    const res = normalizeIncomingCharacter(raw as unknown as Record<string, unknown>);
    expect(res.character?.classes[0]?.spellcastingAbility).toBe('wis');
    // a lookup that knows the class fills it in when the incoming data lacks it
    const bare = { ...raw, classes: [{ className: 'Seer', level: 2, hitDie: 8, casterProgression: 'full' }] };
    const filled = normalizeIncomingCharacter(bare as unknown as Record<string, unknown>, undefined, () => ({ hitDie: 8, casterProgression: 'full', spellcastingAbility: 'cha' }));
    expect(filled.character?.classes[0]?.spellcastingAbility).toBe('cha');
  });
});

describe('shields and Unarmored Defense', () => {
  const shield: CompendiumEntity = { id: 'sh', name: 'Shield', source: 'Test', ruleset: '2014', category: 'shield', equipped: true, entries: [], activities: [], acFlatBonus: 2 };
  const ud = (id: string, extraAbility: 'wis' | 'con', requiresNoShield?: boolean): CompendiumEntity => ({
    id, name: 'Unarmored Defense', source: 'Test', ruleset: '2014', category: 'feat', equipped: true, entries: [], activities: [],
    acFormula: { base: 10, dexCap: null, extraAbility, requiresUnarmored: true, ...(requiresNoShield ? { requiresNoShield } : {}) },
  });
  const ac = (items: CompendiumEntity[]) =>
    computeCharacterSheet(character({ baseAbilities: { str: 10, dex: 16, con: 14, int: 10, wis: 16, cha: 10 } }, items)).ac.final;

  it('a Monk loses Unarmored Defense with a shield (flag or old feature id)', () => {
    expect(ac([ud('monk-ud', 'wis', true)])).toBe(16);
    expect(ac([ud('monk-ud', 'wis', true), shield])).toBe(10 + 3 + 2);
    expect(ac([ud('feat-unarmored-monk', 'wis'), shield])).toBe(10 + 3 + 2);
  });

  it('a Barbarian keeps it with a shield', () => {
    expect(ac([ud('feat-unarmored-barbarian', 'con'), shield])).toBe(10 + 3 + 2 + 2);
  });

  it('new Monks get the flag', () => {
    const raw = buildCharacterFromPreset({ name: 'M', className: 'Monk', level: 1, ruleset: '2014' } as Parameters<typeof buildCharacterFromPreset>[0]);
    const feat = raw.items.find((i) => i.id === 'feat-unarmored-monk');
    expect(feat?.acFormula?.requiresNoShield).toBe(true);
  });
});
