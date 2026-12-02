import { describe, expect, it } from 'vitest';
import { applySrdItemEffects, SRD_ITEM_EFFECTS, srdItemEffectFor } from '../srd-item-modifiers';
import { computeCharacterSheet, createBlankCharacter } from '../rules-math';
import { CompendiumEntity } from '../../types/compendium';
import items2014 from '../../custom-content/items/srd-2014-magic-items.json';
import items2024 from '../../custom-content/items/srd-2024-magic-items.json';

const all = [...(items2014 as unknown as CompendiumEntity[]), ...(items2024 as unknown as CompendiumEntity[])];
const byId = new Map(all.map((e) => [e.id, e]));

describe('SRD item effects match the item text', () => {
  it('every keyed item exists in the SRD JSON and its text states the number we use', () => {
    let checked = 0;
    for (const [key, effect] of Object.entries(SRD_ITEM_EFFECTS)) {
      const ids = [`srd14-mi-gear-${key}`, `srd24-mi-gear-${key}`].filter((id) => byId.has(id));
      expect(ids.length, key).toBeGreaterThan(0);
      for (const id of ids) {
        const text = byId.get(id)!.entries.join(' ');
        for (const mod of effect.modifiers) {
          const m = /^ability\.\w+\.min$/.test(mod.target);
          expect(text.includes(m ? ' ' + mod.value : '+' + mod.value), id + ' ' + mod.target).toBe(true);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('applySrdItemEffects fills modifiers and attunement, and leaves other items alone', () => {
    const ring = applySrdItemEffects(byId.get('srd14-mi-gear-ring-of-protection')!);
    expect(ring.modifiers).toEqual([
      { target: 'ac.bonus', value: 1 },
      { target: 'save.all', value: 1 },
    ]);
    expect(ring.requiresAttunement).toBe(true);
    const bag = byId.get('srd14-mi-gear-bag-of-holding')!;
    expect(applySrdItemEffects(bag)).toBe(bag);
    expect(srdItemEffectFor('srd24-mi-gear-wand-of-the-war-mage-2')?.modifiers[0]?.value).toBe(2);
    expect(srdItemEffectFor('custom-thing')).toBeUndefined();
  });
});

function worn(id: string): CompendiumEntity {
  return { ...applySrdItemEffects(byId.get(id)!), equipped: true, attuned: true };
}

describe('resolver: SRD item effects', () => {
  it('Gauntlets of Ogre Power set STR to 19 only when it helps', () => {
    const pc = createBlankCharacter('c', 'Hero');
    pc.baseAbilities.str = 10;
    pc.items = [worn('srd14-mi-gear-gauntlets-of-ogre-power')];
    const low = computeCharacterSheet(pc);
    expect(low.abilities.str.score.final).toBe(19);
    expect(low.abilities.str.modifier).toBe(4);
    expect(low.abilities.str.score.modifiers.some((m) => m.source === 'Gauntlets of Ogre Power')).toBe(true);
    pc.baseAbilities.str = 20;
    expect(computeCharacterSheet(pc).abilities.str.score.final).toBe(20);
  });

  it('the highest belt wins and counts the +ASI bonus already on the score', () => {
    const pc = createBlankCharacter('c', 'Hero');
    pc.baseAbilities.str = 12;
    pc.bonusAbilities.str = 2;
    pc.items = [worn('srd14-mi-gear-belt-of-hill-giant-strength'), worn('srd14-mi-gear-belt-of-fire-giant-strength')];
    expect(computeCharacterSheet(pc).abilities.str.score.final).toBe(25);
  });

  it('an unattuned item does nothing', () => {
    const pc = createBlankCharacter('c', 'Hero');
    pc.baseAbilities.con = 10;
    pc.items = [{ ...worn('srd14-mi-gear-amulet-of-health'), attuned: false }];
    expect(computeCharacterSheet(pc).abilities.con.score.final).toBe(10);
    pc.items = [worn('srd14-mi-gear-amulet-of-health')];
    expect(computeCharacterSheet(pc).abilities.con.score.final).toBe(19);
  });

  it('Stone of Good Luck adds +1 to skill checks and saves', () => {
    const pc = createBlankCharacter('c', 'Hero');
    const before = computeCharacterSheet(pc);
    pc.items = [worn('srd24-mi-gear-stone-of-good-luck-luckstone')];
    const after = computeCharacterSheet(pc);
    expect(after.skills.stealth.final).toBe(before.skills.stealth.final + 1);
    expect(after.abilities.wis.save.final).toBe(before.abilities.wis.save.final + 1);
    expect(after.passivePerception).toBe(before.passivePerception + 1);
  });

  it('Cloak of Protection and Wand of the War Mage', () => {
    const pc = createBlankCharacter('c', 'Hero');
    pc.classes = [{ className: 'Wizard', level: 1, hitDie: 6, casterProgression: 'full' }];
    const before = computeCharacterSheet(pc);
    pc.items = [worn('srd14-mi-gear-cloak-of-protection'), worn('srd24-mi-gear-wand-of-the-war-mage-3')];
    const after = computeCharacterSheet(pc);
    expect(after.ac.final).toBe(before.ac.final + 1);
    expect(after.abilities.dex.save.final).toBe(before.abilities.dex.save.final + 1);
  });

  it('spell.dc raises the sheet spell save DC and spell save activities', () => {
    const pc = createBlankCharacter('c', 'Hero');
    pc.classes = [{ className: 'Warlock', level: 3, hitDie: 8, casterProgression: 'pact' }];
    pc.baseAbilities.cha = 16;
    const spell: CompendiumEntity = {
      id: 's', name: 'Hold', source: 'SRD', ruleset: '2014', category: 'spell', spellLevel: 1, prepared: true,
      activities: [{ id: 'a', name: 'Hold', type: 'save', actionEconomy: 'action', saveAbility: 'wis', saveDcFormula: '@spell_dc' }],
      entries: [],
    };
    pc.items = [spell];
    const base = computeCharacterSheet(pc);
    pc.items = [
      spell,
      { id: 'rod', name: 'Test Rod', source: 'x', ruleset: '2014', category: 'gear', equipped: true, activities: [], entries: [], modifiers: [{ target: 'spell.dc', value: 1 }] },
    ];
    const withRod = computeCharacterSheet(pc);
    expect(withRod.spellcasting.saveDc.final).toBe(base.spellcasting.saveDc.final + 1);
    const act = withRod.actionsByEconomy.action.find((a) => a.name === 'Hold')!;
    const baseAct = base.actionsByEconomy.action.find((a) => a.name === 'Hold')!;
    expect(act.computedSaveDc).toBe((baseAct.computedSaveDc ?? 0) + 1);
  });
});
