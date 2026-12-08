// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { setupStore, useFreshDatabase, logTexts, type StoreHook } from './storeHarness';
import type { ResolvedActivity } from '../../types/character';

// Character Manager > Import JSON, and the sheet rules an imported character must get like a built one.
useFreshDatabase();

const base = { ruleset: '2014', species: 'Human', background: 'Acolyte', abilities: { str: 10, dex: 14, con: 14, int: 8, wis: 16, cha: 10 }, hp: { current: 9, max: 9, temp: 0 } };
const importJson = async (h: StoreHook, payload: unknown, name = 'hero.json') => {
  let ok = false;
  await act(async () => {
    ok = await h.result.current.importCharacterJsonText(typeof payload === 'string' ? payload : JSON.stringify(payload), name);
  });
  return ok;
};
const pool = (h: StoreHook, id: string) => h.result.current.rawChar.resources.find((r) => r.id === id);
const activity = (h: StoreHook, name: string) =>
  Object.values(h.result.current.resolvedSheet.actionsByEconomy)
    .flat()
    .find((a: ResolvedActivity) => a.name === name)!;

describe('Import JSON (Character Manager)', () => {
  it('a file that is not a character is refused with the reason in the log', async () => {
    const h = await setupStore();
    const before = h.result.current.characterList.length;
    expect(await importJson(h, '{oops', 'bad.json')).toBe(false);
    expect(await importJson(h, { foo: 1 }, 'other.json')).toBe(false);
    expect(h.result.current.characterList).toHaveLength(before);
    const log = logTexts(h).join('\n');
    expect(log).toMatch(/bad\.json: not valid JSON/);
    expect(log).toMatch(/other\.json: missing name and classes/);
  });

  it('gear and spells listed by id or by name arrive, what is unknown is named, and slots and hit dice are there at once', async () => {
    const h = await setupStore();
    const ok = await importJson(h, {
      ...base,
      name: 'Imported Cleric',
      classes: [{ name: 'Cleric', level: 3, hitDie: 'd8' }],
      savingThrows: ['wis', 'cha'],
      skills: ['insight'],
      equipment: ['srd-arm-scale-mail', 'Shield', 'A Thing That Does Not Exist'],
      features: [],
      spells: ['Sacred Flame', 'srd14-spl-cure-wounds'],
    });
    expect(ok).toBe(true);
    const raw = h.result.current.rawChar;
    expect(raw.name).toBe('Imported Cleric');
    expect(raw.items.map((i) => i.name).sort()).toEqual(['Cure Wounds', 'Sacred Flame', 'Scale Mail', 'Shield']);
    expect(logTexts(h).join('\n')).toMatch(/Imported Cleric: equipment "A Thing That Does Not Exist" was not found/);
    // no edit yet: the pools are already there
    expect(pool(h, 'spell_slot_1')).toMatchObject({ max: 4, current: 4 });
    expect(pool(h, 'spell_slot_2')).toMatchObject({ max: 2, current: 2 });
    expect(pool(h, 'hit_dice')).toMatchObject({ max: 3, current: 3 });
    expect(pool(h, 'auto_class_channel_divinity') ?? raw.resources.find((r) => /channel divinity/i.test(r.name))).toBeTruthy();
    // scale mail 14 + Dex 2, shield 2
    expect(h.result.current.resolvedSheet.ac.final).toBe(18);
    expect(h.result.current.resolvedSheet.spellcasting.saveDc.final).toBe(8 + 2 + 3);
  });

  it('an imported Monk and Barbarian get Unarmored Defense; a file that sets its own AC keeps it', async () => {
    const h = await setupStore();
    await importJson(h, { ...base, name: 'Imported Monk', classes: [{ name: 'Monk', level: 1, hitDie: 'd8' }] });
    // 10 + Dex 2 + Wis 3
    expect(h.result.current.resolvedSheet.ac.final).toBe(15);
    expect(h.result.current.rawChar.items.filter((i) => /unarmored defense/i.test(i.name))).toHaveLength(1);

    await importJson(h, { ...base, name: 'Imported Barbarian', classes: [{ name: 'Barbarian', level: 1, hitDie: 'd12' }] });
    // 10 + Dex 2 + Con 2
    expect(h.result.current.resolvedSheet.ac.final).toBe(14);

    await importJson(h, { ...base, name: 'Fixed AC Monk', ac: 18, classes: [{ name: 'Monk', level: 1, hitDie: 'd8' }] });
    expect(h.result.current.resolvedSheet.ac.final).toBe(18);
  });
});

describe('short rest dialog: spend hit dice and finish in one click', () => {
  it('the healing stays and the dice are spent', async () => {
    const h = await setupStore();
    act(() => h.result.current.adjustHp(-30));
    const hp = h.result.current.rawChar.hp.current;
    const dice = pool(h, 'hit_dice')!.current;
    expect(dice).toBeGreaterThan(0);
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    // what the dialog's button does
    act(() => {
      h.result.current.spendHitDiceBulk(1);
      h.result.current.takeRest('short_rest');
    });
    expect(h.result.current.rawChar.hp.current).toBeGreaterThan(hp);
    expect(pool(h, 'hit_dice')!.current).toBe(dice - 1);
    const pc = h.result.current.encounter.combatants.find((c) => c.id === h.result.current.rawChar.id);
    if (pc) expect(pc.hp.current).toBe(h.result.current.rawChar.hp.current);
  });
});

describe('multiclass casters: starting spells use their own class ability', () => {
  it('a Cleric who takes a Wizard level keeps Wisdom for Sacred Flame; a Wizard cantrip uses Intelligence', async () => {
    const h = await setupStore();
    await act(async () => {
      await h.result.current.createCharacterFromPreset({
        name: 'Cleric Then Wizard', className: 'Cleric', level: 1, speciesName: 'Human', backgroundName: 'Acolyte', ruleset: '2014',
        baseAbilities: { str: 10, dex: 12, con: 12, int: 8, wis: 16, cha: 10 },
      });
    });
    const wis = h.result.current.resolvedSheet.abilities.wis.modifier;
    const int = h.result.current.resolvedSheet.abilities.int.modifier;
    expect(wis).toBeGreaterThan(int);
    const dcBefore = activity(h, 'Sacred Flame').computedSaveDc;
    expect(dcBefore).toBe(8 + 2 + wis);

    act(() => h.result.current.applyLevelUpPlan({ className: 'Wizard', hitDie: 6, casterProgression: 'full', spellcastingAbility: 'int', hpGain: 4, bonusEntityIds: ['srd-spell-fire-bolt'] }));
    expect(h.result.current.rawChar.classes.map((c) => c.className)).toEqual(['Cleric', 'Wizard']);
    expect(activity(h, 'Sacred Flame').computedSaveDc).toBe(dcBefore);
    expect(activity(h, 'Fire Bolt').computedAttackBonus).toBe(2 + int);
  });
});

describe('a new level hands out its hit die and spell slot at once', () => {
  it('spent dice and slots stay spent, the new ones are usable without a long rest', async () => {
    const h = await setupStore();
    await act(async () => {
      await h.result.current.createCharacterFromPreset({
        name: 'Wizard Then Cleric', className: 'Wizard', level: 1, speciesName: 'Human', backgroundName: 'Sage', ruleset: '2014',
        baseAbilities: { str: 8, dex: 12, con: 12, int: 16, wis: 14, cha: 10 },
      });
    });
    // spend everything: 1 hit die, both level 1 slots
    act(() => h.result.current.adjustResourcePool('hit_dice', -1));
    act(() => h.result.current.adjustResourcePool('spell_slot_1', -2));
    expect(pool(h, 'hit_dice')!.current).toBe(0);
    expect(pool(h, 'spell_slot_1')!.current).toBe(0);

    act(() => h.result.current.applyLevelUpPlan({ className: 'Cleric', hitDie: 8, casterProgression: 'full', spellcastingAbility: 'wis', hpGain: 5 }));
    expect(pool(h, 'hit_dice')).toMatchObject({ current: 1, max: 2 });
    expect(pool(h, 'spell_slot_1')).toMatchObject({ current: 1, max: 3 });
  });
});

describe('new character without a typed name', () => {
  it('is named "<Species> <Class>" and the console says so; a typed name gets no such line', async () => {
    const h = await setupStore();
    await act(async () => {
      await h.result.current.createCharacterFromPreset({
        name: 'Half-Orc Barbarian', className: 'Barbarian', level: 1, speciesName: 'Half-Orc', backgroundName: 'Outlander', ruleset: '2024',
        baseAbilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
      });
    });
    expect(logTexts(h).join('\n')).toMatch(/No name was typed, so the character was named "Half-Orc Barbarian"/);
    await act(async () => {
      await h.result.current.createCharacterFromPreset({
        name: 'Grog', className: 'Barbarian', level: 1, speciesName: 'Half-Orc', backgroundName: 'Outlander', ruleset: '2024',
        baseAbilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
      });
    });
    expect(logTexts(h).join('\n').match(/No name was typed/g)?.length).toBe(1);
  });
});
