// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { setupStore, useFreshDatabase, type StoreHook } from '../storeHarness';
import { featOptions, featSlotAt, featLevelsFor } from '../../../engine/feats';
import { featChoicesMissing, sanitizeFeatChoices } from '../../../engine/feat-choices';
import { buildSheetModel } from '../../../engine/print-model';
import { buildClassIndex, buildPackSpellListIndex, spellListClassSet, spellOnClassList } from '../../../engine/classes';
import { CLASS_NAME, CLASS_POOL, SUBCLASS_NAME, SUBCLASS_POOL, packEntityId } from '../fixtures/everything-pack';
import { createStormcaller, installEverythingPack, lastCard, packEntity, sheetActivity } from './helpers';

// The everything pack on the character sheet: a pack class, its gear, spells, pools and class button.
useFreshDatabase();
afterEach(() => vi.unstubAllGlobals());

const GEAR = ['gust-bow', 'cloud-mail', 'wind-buckler', 'ring-of-still-air', 'sure-footing', 'thunder-lash', 'static-field', 'spark-flick', 'mending-breeze', 'fog-step'].map(packEntityId);

const sheet = (h: StoreHook) => h.result.current.resolvedSheet;
const pool = (h: StoreHook, id: string) => h.result.current.rawChar.resources.find((r) => r.id === id);
const itemNames = (h: StoreHook) => h.result.current.rawChar.items.map((i) => i.name);
const itemIdOf = (h: StoreHook, name: string) => h.result.current.rawChar.items.find((i) => i.name === name)!.id;

describe('everything pack: a level 3 pack-class character', () => {
  it('has the class hit points, slots, pools, granted features and Charisma spell numbers', async () => {
    const h = await setupStore();
    await installEverythingPack(h);
    await createStormcaller(h, GEAR);
    const raw = h.result.current.rawChar;
    const s = sheet(h);

    expect(raw.classes).toMatchObject([{ className: CLASS_NAME, level: 3, hitDie: 8, casterProgression: 'full', subclassName: SUBCLASS_NAME }]);
    // d8 class: 8 at level 1, then 5 a level, plus the Constitution modifier each level
    expect(raw.hp.max).toBe(8 + 5 + 5 + 3 * s.abilities.con.modifier);
    expect(pool(h, 'spell_slot_1')).toMatchObject({ max: 4, current: 4 });
    expect(pool(h, 'spell_slot_2')).toMatchObject({ max: 2, current: 2 });
    expect(pool(h, 'spell_slot_3')?.max ?? 0).toBe(0);
    expect(pool(h, CLASS_POOL)).toMatchObject({ name: 'Storm Charge', max: 2, current: 2, recovery: 'short_rest' });
    expect(pool(h, SUBCLASS_POOL)).toMatchObject({ name: 'Gale Eye', max: 1, recovery: 'long_rest' });

    // class grants for levels 1-3, the subclass grant, the class starting weapon
    for (const name of ['Wind Sense', 'Charged Strike', 'Gale Fury', 'Calm Center', 'Squall Blade']) expect(itemNames(h), name).toContain(name);

    const prof = s.proficiencyBonus.final;
    const cha = s.abilities.cha.modifier;
    expect(prof).toBe(2);
    expect(cha).toBeGreaterThan(s.abilities.wis.modifier);
    expect(s.spellcasting.primaryAbility).toBe('cha');
    expect(s.spellcasting.saveDc.final).toBe(8 + prof + cha);
    expect(s.spellcasting.attackBonus.final).toBe(prof + cha);
    // class saves
    expect(s.abilities.cha.save.final - s.abilities.cha.modifier).toBeGreaterThanOrEqual(prof);
    expect(s.abilities.dex.save.final - s.abilities.dex.modifier).toBeGreaterThanOrEqual(prof);

    // the Level-Up spell list offers a spell by its own `classes` and one that is only in pack.json `spellLists`
    const classSet = spellListClassSet(raw.classes.map((c) => c.className), buildClassIndex(h.result.current.packs));
    expect([...classSet]).toEqual(['stormcaller']);
    const index = buildPackSpellListIndex(h.result.current.packs);
    expect(spellOnClassList(packEntity(h, 'Thunder Lash'), classSet, index)).toBe(true);
    expect(spellOnClassList(packEntity(h, 'Fog Step'), classSet, index)).toBe(true);
    expect(spellOnClassList({ name: 'Not On Any List', classes: ['Wizard'] }, classSet, index)).toBe(false);
  });

  it('armor, shield, an attuned ring and a feat change AC, saves and initiative; spells resolve with the class numbers', async () => {
    const h = await setupStore();
    await installEverythingPack(h);
    await createStormcaller(h, GEAR);
    const dex = sheet(h).abilities.dex.modifier;
    const cha = sheet(h).abilities.cha.modifier;
    const prof = sheet(h).proficiencyBonus.final;
    const ring = () => h.result.current.rawChar.items.find((i) => i.name === 'Ring of Still Air')!;

    for (const name of ['Cloud Mail', 'Wind Buckler']) {
      if (!h.result.current.rawChar.items.find((i) => i.name === name)!.equipped) act(() => h.result.current.toggleItemEquipped(itemIdOf(h, name)));
    }
    if (!ring().equipped) act(() => h.result.current.toggleItemEquipped(ring().id));
    if (!ring().attuned) act(() => h.result.current.toggleItemAttuned(ring().id));
    expect(ring()).toMatchObject({ equipped: true, attuned: true });

    // Cloud Mail 14 + Dex (max 2), Wind Buckler +2, ring +1
    expect(sheet(h).ac.final).toBe(14 + Math.min(dex, 2) + 2 + 1);
    // the AC card names the pack armor and shield, and its parts add up to the AC
    const acParts = sheet(h).breakdowns.ac!.parts;
    expect(acParts.map((p) => p.label)).toEqual(expect.arrayContaining(['Cloud Mail', 'DEX', 'Wind Buckler']));
    expect(acParts.find((p) => p.label === 'Cloud Mail')!.source).toMatchObject({ kind: 'item', itemId: itemIdOf(h, 'Cloud Mail') });
    expect(acParts.reduce((n, p) => n + p.applied, 0)).toBe(sheet(h).ac.final);
    // the ring adds 1 to every save: Wisdom is not a class save
    expect(sheet(h).abilities.wis.save.final).toBe(sheet(h).abilities.wis.modifier + 1);
    expect(sheet(h).abilities.cha.save.final).toBe(cha + prof + 1);
    // Sure Footing
    expect(sheet(h).initiative.final).toBe(dex + 1);

    // taking the ring off takes its bonus away
    act(() => h.result.current.toggleItemEquipped(ring().id));
    expect(sheet(h).ac.final).toBe(14 + Math.min(dex, 2) + 2);
    expect(sheet(h).abilities.wis.save.final).toBe(sheet(h).abilities.wis.modifier);

    expect(sheetActivity(h, 'Thunder Lash')).toMatchObject({ computedAttackBonus: prof + cha, computedDamage: '3d8', damageType: 'thunder' });
    expect(sheetActivity(h, 'Static Field')).toMatchObject({ computedSaveDc: 8 + prof + cha, computedDamage: '3d6' });
    expect(sheetActivity(h, 'Spark Flick')).toMatchObject({ computedAttackBonus: prof + cha, computedDamage: '1d8' });
    expect(sheetActivity(h, 'Mending Breeze').computedDamage).toBe(`1d8+${cha}`);
  });

  it('weapons use the right ability and keep proficiency; the class button adds its dice to melee attacks only', async () => {
    const h = await setupStore();
    await installEverythingPack(h);
    await createStormcaller(h, GEAR);
    const s = sheet(h);
    const prof = s.proficiencyBonus.final;
    const best = Math.max(s.abilities.str.modifier, s.abilities.dex.modifier);
    expect(s.abilities.dex.modifier).toBeGreaterThan(s.abilities.str.modifier);

    const blade = sheetActivity(h, 'Squall Blade');
    expect(blade).toMatchObject({ computedAttackBonus: best + prof, computedDamage: `1d8+${best}`, weaponRanged: false });
    expect(blade.notProficient ?? false).toBe(false);
    expect(blade.weaponProperties).toEqual(['finesse', 'versatile']);
    const bow = sheetActivity(h, 'Gust Bow');
    expect(bow).toMatchObject({ computedAttackBonus: s.abilities.dex.modifier + prof, weaponRanged: true });

    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    act(() => h.result.current.triggerActivity(sheetActivity(h, 'Squall Blade')));
    expect(lastCard(h, 'Squall Blade Attack')?.card?.damage?.[0]?.formula).not.toContain('1d6');

    act(() => h.result.current.toggleRider(packEntityId('gale-fury')));
    expect(h.result.current.activeRiders[packEntityId('gale-fury')]).toBe(true);
    act(() => h.result.current.triggerActivity(sheetActivity(h, 'Squall Blade')));
    const card = lastCard(h, 'Squall Blade Attack')!;
    expect(card.text).toContain('Gale Fury +1d6');
    expect(card.card?.damage?.[0]).toMatchObject({ type: 'slashing' });
    expect(card.card?.damage?.[0]?.formula).toContain('1d6');
    act(() => h.result.current.triggerActivity(sheetActivity(h, 'Gust Bow')));
    const bowCard = lastCard(h, 'Gust Bow Attack')!;
    expect(bowCard.text).not.toContain('Gale Fury');
    expect(bowCard.card?.damage?.[0]?.formula).not.toContain('+1d6');
  });

  it('a feature spends the class pool and is refused at 0; a rest gives it back; level 4 raises the pool and the slots', async () => {
    const h = await setupStore();
    await installEverythingPack(h);
    await createStormcaller(h, GEAR);
    vi.spyOn(Math, 'random').mockReturnValue(0.5);

    act(() => h.result.current.triggerActivity(sheetActivity(h, 'Charged Strike')));
    expect(pool(h, CLASS_POOL)!.current).toBe(1);
    act(() => h.result.current.triggerActivity(sheetActivity(h, 'Charged Strike')));
    expect(pool(h, CLASS_POOL)!.current).toBe(0);
    act(() => h.result.current.triggerActivity(sheetActivity(h, 'Charged Strike')));
    expect(pool(h, CLASS_POOL)!.current).toBe(0);
    // the console is newest first
    expect(h.result.current.consoleLines[0]).toMatchObject({ tone: 'warn' });
    expect(h.result.current.consoleLines[0]!.text).toContain('Charged Strike');

    act(() => h.result.current.takeRest('short_rest'));
    expect(pool(h, CLASS_POOL)!.current).toBe(2);

    const hpBefore = h.result.current.rawChar.hp.max;
    act(() => h.result.current.applyLevelUpPlan({ className: CLASS_NAME, hitDie: 8, casterProgression: 'full', spellcastingAbility: 'cha', hpGain: 6 }));
    expect(h.result.current.rawChar.classes[0]).toMatchObject({ level: 4, subclassName: SUBCLASS_NAME });
    expect(h.result.current.rawChar.hp.max).toBe(hpBefore + 6);
    expect(pool(h, CLASS_POOL)!.max).toBe(3);
    expect(pool(h, 'spell_slot_1')!.max).toBe(4);
    expect(pool(h, 'spell_slot_2')!.max).toBe(3);
    expect(sheet(h).spellcasting.primaryAbility).toBe('cha');
  });

  it('Level-Up offers the pack feat only when its prerequisite holds, and a repeatable feat can be taken twice', async () => {
    const h = await setupStore();
    await installEverythingPack(h);
    await createStormcaller(h, GEAR);
    const index = buildClassIndex(h.result.current.packs);
    // a pack class without `featLevels` gets the default slots
    expect(featLevelsFor(CLASS_NAME, '2014', index)).toEqual([4, 8, 12, 16, 19]);
    expect(featSlotAt(CLASS_NAME, 4, '2014', index)).toBe('asi');
    const raw = h.result.current.rawChar;
    const pool = h.result.current.compendium;

    const options = featOptions(pool, raw, { totalLevel: 4, slot: 'asi' });
    const names = options.map((o) => o.entity.name);
    expect(names).toContain('Gale Adept');
    // class features of the pack (Gale Fury) and fighting styles are not feats
    expect(names).not.toContain('Gale Fury');
    expect(names).not.toContain('Rage');
    expect(options.find((o) => o.entity.name === 'Gale Adept')!.check).toEqual({ ok: true, reasons: [] });
    // at level 3 the level prerequisite is unmet but the feat is still listed
    const early = featOptions(pool, raw, { totalLevel: 3, slot: 'asi' }).find((o) => o.entity.name === 'Gale Adept')!;
    expect(early.check).toEqual({ ok: false, reasons: ['Needs level 4'] });
    // a weak DEX build is flagged with the ability reason
    const weak = featOptions(pool, { ...raw, baseAbilities: { ...raw.baseAbilities, dex: 8 } }, { totalLevel: 4, slot: 'asi' }).find((o) => o.entity.name === 'Gale Adept')!;
    expect(weak.check.reasons).toEqual(['Needs DEX 13']);

    const adept = packEntity(h, 'Gale Adept');
    const take = () =>
      act(() => h.result.current.applyLevelUpPlan({ className: CLASS_NAME, hitDie: 8, casterProgression: 'full', hpGain: 5, bonusEntityIds: [adept.id] }));
    take();
    take();
    const copies = h.result.current.rawChar.items.filter((i) => i.name === 'Gale Adept');
    expect(copies.map((c) => c.id)).toEqual([adept.id, `${adept.id}#2`]);
    // still offered while repeatable; Sure Footing (not repeatable) is gone once owned
    const after = featOptions(pool, h.result.current.rawChar, { totalLevel: 6, slot: 'asi' }).map((o) => o.entity.name);
    expect(after).toContain('Gale Adept');
    expect(after).not.toContain('Sure Footing');
  });

  it('feat choices: a Level-Up pick lands on the sheet, is recorded, travels with a shared sheet and print, and goes back with the feat', async () => {
    const h = await setupStore();
    await installEverythingPack(h);
    await createStormcaller(h, GEAR);
    const adept = packEntity(h, 'Gale Adept');
    const before = h.result.current.rawChar;
    act(() =>
      h.result.current.applyLevelUpPlan({
        className: CLASS_NAME,
        hitDie: 8,
        casterProgression: 'full',
        hpGain: 5,
        bonusEntityIds: [adept.id],
        featPick: { entityId: adept.id, choices: { abilities: ['wis'], skills: ['stealth'] } },
      })
    );
    const raw = h.result.current.rawChar;
    expect(raw.bonusAbilities.wis).toBe(before.bonusAbilities.wis + 1);
    expect(raw.skillProficiencies.stealth).toBe(1);
    expect(raw.featChoices?.[adept.id]).toMatchObject({ abilities: ['wis'], skills: ['stealth'], applied: { abilities: { wis: 1 } } });

    // the shared / imported copy keeps the record; print shows it
    const received = sanitizeFeatChoices(JSON.parse(JSON.stringify(raw.featChoices)));
    expect(received).toEqual(raw.featChoices);
    expect(buildSheetModel(raw, sheet(h), { includeUnprepared: false }).features.find((f) => f.name.startsWith('Gale Adept'))!.name).toBe('Gale Adept (+1 WIS; stealth)');

    // taking it again records the second copy separately; removing the first puts back only its points
    act(() =>
      h.result.current.applyLevelUpPlan({
        className: CLASS_NAME,
        hitDie: 8,
        casterProgression: 'full',
        hpGain: 5,
        bonusEntityIds: [adept.id],
        featPick: { entityId: adept.id, choices: { abilities: ['dex'] } },
      })
    );
    expect(Object.keys(h.result.current.rawChar.featChoices ?? {})).toEqual([adept.id, `${adept.id}#2`]);
    act(() => h.result.current.removeSheetItem(adept.id));
    const after = h.result.current.rawChar;
    expect(after.bonusAbilities.wis).toBe(before.bonusAbilities.wis);
    expect(after.bonusAbilities.dex).toBe(before.bonusAbilities.dex + 1);
    expect(after.skillProficiencies.stealth).toBe(before.skillProficiencies.stealth);
    expect(Object.keys(after.featChoices ?? {})).toEqual([`${adept.id}#2`]);
  });

  it('feat choices: a feat added from the Compendium is set up afterwards with chooseFeat, and a later change replaces the earlier choice', async () => {
    const h = await setupStore();
    await installEverythingPack(h);
    await createStormcaller(h, GEAR);
    const adept = packEntity(h, 'Gale Adept');
    const dex0 = h.result.current.rawChar.bonusAbilities.dex;
    let newId: string | undefined;
    act(() => {
      newId = h.result.current.addCompendiumItemToSheet(adept);
    });
    expect(newId).toBeTruthy();
    expect(featChoicesMissing(adept.feat, h.result.current.rawChar.featChoices?.[newId!])).toEqual(['abilities', 'skills']);
    act(() => h.result.current.chooseFeat(newId!, { abilities: ['dex'], skills: ['acrobatics'] }));
    expect(h.result.current.rawChar.bonusAbilities.dex).toBe(dex0 + 1);
    act(() => h.result.current.chooseFeat(newId!, { abilities: ['wis'], skills: ['acrobatics'] }));
    expect(h.result.current.rawChar.bonusAbilities.dex).toBe(dex0);
    expect(featChoicesMissing(adept.feat, h.result.current.rawChar.featChoices?.[newId!])).toEqual([]);
  });

  it('the pack character opens with every reference resolved and the class numbers', async () => {
    const h = await setupStore();
    await installEverythingPack(h);
    const vael = h.result.current.characterList.find((c) => c.name === 'Vael')!;
    expect(vael.items.map((i) => i.name).sort()).toEqual(['Cloud Mail', 'Gale Adept', 'Gale Fury', 'Ring of Still Air', 'Spark Flick', 'Squall Blade', 'Thunder Lash']);
    expect(vael.items.every((i) => i.packId === 'everything')).toBe(true);
    await act(async () => {
      await h.result.current.switchCharacter(vael.id);
    });
    expect(h.result.current.rawChar.name).toBe('Vael');
    const s = sheet(h);
    expect(s.spellcasting.primaryAbility).toBe('cha');
    expect(s.spellcasting.saveDc.final).toBe(8 + 2 + 3);
    expect(sheetActivity(h, 'Thunder Lash').computedAttackBonus).toBe(5);
    expect(sheetActivity(h, 'Squall Blade').computedAttackBonus).toBe(2 + 2);
    expect(pool(h, 'spell_slot_1')?.max).toBe(4);
    expect(pool(h, 'spell_slot_2')?.max).toBe(2);
    expect(pool(h, CLASS_POOL)?.max).toBe(2);
    // the feature entry with `choices` took its picks: +1 WIS and Stealth, recorded so removing the feat reverses them
    const raw = h.result.current.rawChar;
    const adept = raw.items.find((i) => i.name === 'Gale Adept')!;
    expect(raw.bonusAbilities.wis).toBe(1);
    expect(raw.skillProficiencies.stealth).toBe(1);
    expect(raw.featChoices?.[adept.id]).toMatchObject({ abilities: ['wis'], skills: ['stealth'] });
    act(() => h.result.current.removeSheetItem(adept.id));
    expect(h.result.current.rawChar.bonusAbilities.wis).toBe(0);
    expect(h.result.current.rawChar.skillProficiencies.stealth).toBe(0);
  });
});
