// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { setupStore, useFreshDatabase } from './storeHarness';
import type { CompendiumEntity } from '../../types/compendium';

useFreshDatabase();
afterEach(() => vi.restoreAllMocks());

const initiate: CompendiumEntity = {
  id: 'test-feat-initiate',
  name: 'Test Initiate',
  source: 'Test',
  ruleset: '2014',
  category: 'feat',
  feat: {
    type: 'origin',
    repeatable: true,
    repeatKey: 'spellList',
    grants: { spells: { lists: ['wizard', 'sorcerer'], cantrips: 1, level1: 1, abilityFrom: ['int', 'cha'], freeCast: 'long_rest' } },
  },
  entries: ['Two spells.'],
  activities: [],
};

const slot1 = (h: Awaited<ReturnType<typeof setupStore>>) => h.result.current.rawChar.resources.find((r) => r.id === 'spell_slot_1')!;

describe('feat granted spells', () => {
  it('grants the picked spells with the chosen ability, a free cast that is spent before a slot, and leaves with the feat', async () => {
    const h = await setupStore();
    let featId: string | undefined;
    act(() => {
      featId = h.result.current.addCompendiumItemToSheet(initiate);
    });
    const names0 = h.result.current.rawChar.items.map((i) => i.name);
    act(() => h.result.current.chooseFeat(featId!, { spellList: 'wizard', spellAbility: 'cha', cantrips: ['srd14-spl-fire-bolt'], spells: ['srd14-spl-magic-missile'] }));

    const raw = h.result.current.rawChar;
    const granted = raw.items.filter((i) => i.grantedBy === featId);
    expect(granted.map((g) => g.name).sort()).toEqual(['Fire Bolt', 'Magic Missile']);
    expect(granted.every((g) => g.alwaysPrepared && g.castingAbility === 'cha')).toBe(true);
    const missile = granted.find((g) => g.name === 'Magic Missile')!;
    expect(missile.freeCast?.poolId).toBeTruthy();
    expect(raw.resources.find((r) => r.id === missile.freeCast!.poolId)).toMatchObject({ current: 1, max: 1, recovery: 'long_rest' });
    expect(granted.find((g) => g.name === 'Fire Bolt')!.freeCast).toBeUndefined();

    // the spell numbers use the chosen ability (CHA), not the class's
    const all = Object.values(h.result.current.resolvedSheet.actionsByEconomy).flat();
    const fireAct = all.find((a) => a.parentItemId === granted.find((g) => g.name === 'Fire Bolt')!.id)!;
    const sheet = h.result.current.resolvedSheet;
    expect(sheet.abilities.cha.modifier).not.toBe(sheet.abilities.int.modifier);
    expect(fireAct.computedAttackBonus).toBe(sheet.proficiencyBonus.final + sheet.abilities.cha.modifier);
    const act1 = all.find((a) => a.parentItemId === missile.id)!;
    expect(act1.freeCastPoolId).toBe(missile.freeCast!.poolId);

    // first cast: free, slot untouched; second cast: spends a slot
    const slotsBefore = slot1(h).current;
    act(() => h.result.current.triggerActivity(act1));
    expect(h.result.current.rawChar.resources.find((r) => r.id === missile.freeCast!.poolId)!.current).toBe(0);
    expect(slot1(h).current).toBe(slotsBefore);
    act(() => h.result.current.triggerActivity(act1));
    expect(slot1(h).current).toBe(slotsBefore - 1);
    // a long rest gives the free cast back
    act(() => h.result.current.takeRest('long_rest'));
    expect(h.result.current.rawChar.resources.find((r) => r.id === missile.freeCast!.poolId)!.current).toBe(1);

    // removing the feat takes the spells and the pool with it
    act(() => h.result.current.removeSheetItem(featId!));
    const after = h.result.current.rawChar;
    expect(after.items.map((i) => i.name)).toEqual(names0.filter((n) => n !== 'Test Initiate'));
    expect(after.resources.some((r) => r.id === missile.freeCast!.poolId)).toBe(false);
    expect(after.featChoices).toBeUndefined();
  });

  it('refuses a spell that is not on the chosen list or has the wrong level', async () => {
    const h = await setupStore();
    let featId: string | undefined;
    act(() => {
      featId = h.result.current.addCompendiumItemToSheet(initiate);
    });
    // Cure Wounds is not a wizard spell; Fire Bolt is a cantrip, not a level 1 spell
    act(() => h.result.current.chooseFeat(featId!, { spellList: 'wizard', spellAbility: 'int', cantrips: ['srd14-spl-fire-bolt'], spells: ['srd14-spl-cure-wounds'] }));
    const names = h.result.current.rawChar.items.filter((i) => i.grantedBy === featId).map((i) => i.name);
    expect(names).toEqual(['Fire Bolt']);
  });
});
