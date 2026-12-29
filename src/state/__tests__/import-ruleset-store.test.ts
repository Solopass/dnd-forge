// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { act } from '@testing-library/react';
import { setupStore, useFreshDatabase, type StoreHook } from './storeHarness';
import { exportFullBundle } from '../../storage/db';

// The 2014 / 2024 choice in the import preview. Synthetic data only.
useFreshDatabase();

const body = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  classes: [{ className: 'Paladin', level: 1, hitDie: 10, casterProgression: 'half' }],
  abilities: { str: 16, dex: 10, con: 14, int: 8, wis: 10, cha: 14 },
  hp: { current: 12, max: 12 },
  ...extra,
});
const importJson = async (h: StoreHook, payload: unknown) => {
  await act(async () => {
    await h.result.current.importCharacterJsonText(JSON.stringify(payload), 'hero.json');
  });
};
const confirm = async (h: StoreHook) => {
  await act(async () => {
    await h.result.current.confirmPendingImport();
  });
};
const pick = (h: StoreHook, r: '2014' | '2024') => act(() => h.result.current.chooseImportRuleset(r));
const hasSlots = (h: StoreHook) => h.result.current.rawChar.resources.some((p) => p.isAutoSpellSlot && p.id === 'spell_slot_1');

describe('import preview: 2014 / 2024 choice', () => {
  it('a file that names its rules imports at once, no question', async () => {
    const h = await setupStore();
    await importJson(h, body('Named', { ruleset: '2024' }));
    expect(h.result.current.pendingImport).toBeNull();
    expect(h.result.current.rawChar.name).toBe('Named');
    expect(h.result.current.rawChar.ruleset).toBe('2024');
  });

  it('no clear sign: nothing is picked, Import waits, a pick unlocks it and decides slots', async () => {
    const h = await setupStore();
    const before = h.result.current.characterList.length;
    await importJson(h, body('Unsure'));
    const choice = h.result.current.pendingImport?.rulesetChoice;
    expect(choice).toMatchObject({ suggested: null, selected: null, characters: 1 });
    await confirm(h);
    expect(h.result.current.pendingImport).not.toBeNull();
    expect(h.result.current.characterList).toHaveLength(before);

    pick(h, '2014');
    expect(h.result.current.pendingImport?.rulesetChoice?.selected).toBe('2014');
    pick(h, '2024');
    expect(h.result.current.pendingImport?.rulesetChoice?.selected).toBe('2024');
    await confirm(h);
    expect(h.result.current.pendingImport).toBeNull();
    expect(h.result.current.rawChar.ruleset).toBe('2024');
    expect(hasSlots(h)).toBe(true);
  });

  it('the same file as 2014: a level 1 Paladin has no slots', async () => {
    const h = await setupStore();
    await importJson(h, body('Old'));
    pick(h, '2014');
    await confirm(h);
    expect(h.result.current.rawChar.ruleset).toBe('2014');
    expect(hasSlots(h)).toBe(false);
  });

  it('a clear sign preselects its answer and says why', async () => {
    const h = await setupStore();
    await importJson(h, body('Hinted', { edition: '2024' }));
    const choice = h.result.current.pendingImport?.rulesetChoice;
    expect(choice).toMatchObject({ suggested: '2024', selected: '2024' });
    expect(choice?.reason).toMatch(/edition/);
    await confirm(h);
    expect(h.result.current.rawChar.ruleset).toBe('2024');
  });

  it('a bad ruleset value is treated as no ruleset: asked, not silently 2014', async () => {
    const h = await setupStore();
    await importJson(h, body('Odd', { ruleset: '2020' }));
    expect(h.result.current.pendingImport?.rulesetChoice?.selected).toBeNull();
  });

  it('cancel saves nothing', async () => {
    const h = await setupStore();
    const before = h.result.current.characterList.length;
    await importJson(h, body('Nope'));
    pick(h, '2024');
    act(() => h.result.current.cancelPendingImport());
    expect(h.result.current.pendingImport).toBeNull();
    expect(h.result.current.characterList).toHaveLength(before);
  });

  it('a D&D Beyond sheet: one pick redoes the matching from the fields already read', async () => {
    const h = await setupStore();
    act(() =>
      h.result.current.importDdbFields(
        { CharacterName: 'Synth', ClassLevel: 'Paladin 1', Race: 'Human', STR: '16', MaxHP: '12', 'Wpn Name': 'Greatsword', 'Wpn Notes 1': 'Martial, Heavy' },
        'synth.pdf'
      )
    );
    expect(h.result.current.pendingImport?.rulesetChoice).toMatchObject({ selected: null });
    pick(h, '2024');
    expect(h.result.current.pendingImport?.plan.summary).toBeTruthy();
    await confirm(h);
    const sheet = h.result.current.rawChar;
    expect(sheet.ruleset).toBe('2024');
    expect(sheet.items.find((i) => i.name === 'Greatsword')?.weaponMastery).toBe('Graze');
    expect(hasSlots(h)).toBe(true);
  });

  it('a D&D Beyond sheet with the Weapon Mastery feature starts on 2024', async () => {
    const h = await setupStore();
    act(() => h.result.current.importDdbFields({ CharacterName: 'Synth', ClassLevel: 'Fighter 1', 'Wpn Name': 'Greatsword', FeaturesTraits1: '* Weapon Mastery • Fighter 1\nThree weapons.' }, 'x.pdf'));
    expect(h.result.current.pendingImport?.rulesetChoice).toMatchObject({ suggested: '2024', selected: '2024' });
  });

  it('a file with several characters needs one pick for the ones that name no rules', async () => {
    const h = await setupStore();
    await act(async () => {
      await h.result.current.importJsonFilePayload(JSON.stringify([body('A'), body('B'), body('C', { ruleset: '2014' })]), 'party.json');
    });
    expect(h.result.current.pendingImport?.rulesetChoice).toMatchObject({ selected: null, characters: 2 });
    pick(h, '2024');
    await confirm(h);
    const byName = Object.fromEntries(h.result.current.characterList.map((c) => [c.name, c.ruleset]));
    expect(byName).toMatchObject({ A: '2024', B: '2024', C: '2014' });
  });

  it('a backup bundle and a file that names every rules get no question', async () => {
    const h = await setupStore();
    const bundle = await exportFullBundle();
    await act(async () => {
      await h.result.current.importJsonFilePayload(JSON.stringify(bundle), 'backup.json');
    });
    expect(h.result.current.pendingImport).not.toBeNull();
    expect(h.result.current.pendingImport?.rulesetChoice).toBeUndefined();
    act(() => h.result.current.cancelPendingImport());
    await act(async () => {
      await h.result.current.importJsonFilePayload(JSON.stringify([body('E', { ruleset: '2024' })]), 'one.json');
    });
    expect(h.result.current.pendingImport?.rulesetChoice).toBeUndefined();
  });

  it('a D&D Beyond sheet matches custom content already in the compendium', async () => {
    const h = await setupStore();
    await act(async () => {
      await h.result.current.createHomebrewEntity({
        id: 'my-pack:hail-of-thorns',
        packId: 'my-pack',
        name: 'Hail of Thorns',
        source: 'My Homebrew Pack',
        ruleset: '2014',
        category: 'spell',
        spellLevel: 1,
        concentration: true,
        castingTime: '1 bonus action',
        duration: 'Concentration, up to 1 minute',
        activities: [
          {
            id: 'act-hail-store',
            name: 'Cast Hail of Thorns',
            type: 'save',
            actionEconomy: 'bonus_action',
            saveAbility: 'dex',
            saveDcFormula: '8+@prof+@spell',
            damageFormula: '1d10',
            damageType: 'piercing',
            description: 'Custom thorn volley.',
          },
        ],
        entries: ['Custom thorn volley.'],
      }, false);
    });
    act(() =>
      h.result.current.importDdbFields(
        {
          CharacterName: 'Xillian',
          ClassLevel: 'Ranger 4',
          spellHeader1: '=== 1st Level ===',
          spellName1: 'Hail of Thorns',
          spellCastingTime1: '1BA',
          spellDuration1: 'Concentration, up to 1 minute',
        },
        'xillian.pdf'
      )
    );
    pick(h, '2014');
    await confirm(h);
    const hail = h.result.current.rawChar.items.find((i) => i.name === 'Hail of Thorns');
    expect(hail?.activities[0]?.damageFormula).toBe('1d10');
    expect(hail?.activities[0]?.actionEconomy).toBe('bonus_action');
    expect(hail?.concentration).toBe(true);
    expect(hail?.entries.some((e) => e.includes('Custom thorn volley.'))).toBe(true);
  });
});
