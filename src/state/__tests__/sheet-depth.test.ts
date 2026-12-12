// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { act } from '@testing-library/react';
import { computeCharacterSheet } from '../../engine/rules-math';
import { setupStore, useFreshDatabase } from './storeHarness';

useFreshDatabase();

describe('level-up class choices', () => {
  it('adds the picked fighting style and doubles a chosen proficient skill', async () => {
    const h = await setupStore();
    const style = h.result.current.compendium.find((e) => e.name === 'Fighting Style: Defense' && e.ruleset === '2014')!;
    expect(style).toBeTruthy();
    expect(h.result.current.rawChar.skillProficiencies.history).toBe(1);
    act(() =>
      h.result.current.applyLevelUpPlan({
        className: 'Fighter',
        hitDie: 10,
        casterProgression: 'none',
        hpGain: 6,
        choiceEntityIds: [style.id],
        expertiseSkills: ['history', 'arcana'],
      })
    );
    const raw = h.result.current.rawChar;
    expect(raw.classes.find((c) => c.className === 'Fighter')?.level).toBe(1);
    expect(raw.items.some((i) => i.id === style.id)).toBe(true);
    expect(raw.skillProficiencies.history).toBe(2);
    // the ledger names the class for the new expertise, and does not credit a skill that was already expertise
    const exp = raw.proficiencySources!.filter((e) => e.grants === 'expertise');
    expect(exp).toEqual([expect.objectContaining({ type: 'skill', target: 'history', kind: 'class', label: 'Fighter', level: 10 })]);
    // arcana was already expertise: stays 2; a non-proficient skill is never promoted
    expect(raw.skillProficiencies.arcana).toBe(2);
    act(() =>
      h.result.current.applyLevelUpPlan({
        className: 'Fighter', hitDie: 10, casterProgression: 'none', hpGain: 6, expertiseSkills: ['athletics'],
      })
    );
    expect(h.result.current.rawChar.skillProficiencies.athletics).toBe(0);
  });
});

describe('proficiency ledger on level-up', () => {
  it('a multiclass level with expertise is recorded under the class that gave it, and the numbers do not depend on it', async () => {
    const h = await setupStore();
    act(() => h.result.current.applyLevelUpPlan({ className: 'Rogue', hitDie: 8, casterProgression: 'none', hpGain: 5, expertiseSkills: ['history'] }));
    const raw = h.result.current.rawChar;
    expect(raw.proficiencySources).toContainEqual(expect.objectContaining({ target: 'history', grants: 'expertise', label: 'Rogue' }));
    expect(raw.skillProficiencies.history).toBe(2);
    const { proficiencySources: _p, ...without } = raw;
    expect(computeCharacterSheet(raw).skills.history.final).toBe(computeCharacterSheet(without).skills.history.final);
  });
});

describe('companions on the sheet', () => {
  it('adds a creature from the compendium, tracks its hit points, and rolls make cards', async () => {
    const h = await setupStore();
    const wolf = h.result.current.compendium.find((e) => e.category === 'monster' && e.monsterMeta && e.activities.some((a) => a.attackBonusFormula));
    expect(wolf).toBeTruthy();
    act(() => h.result.current.addCompanion({ kind: 'companion', monsterId: wolf!.id, name: 'Rex' }));
    const comp = h.result.current.rawChar.companions![0]!;
    expect(comp.node.name).toBe('Rex');
    expect(comp.node.hp.max).toBe(wolf!.monsterMeta!.hp);

    act(() => h.result.current.adjustCompanionHp(comp.id, -3));
    expect(h.result.current.rawChar.companions![0]!.node.hp.current).toBe(wolf!.monsterMeta!.hp - 3);

    const attack = comp.node.actions!.find((a) => a.attackBonusFormula)!;
    act(() => h.result.current.triggerCombatantActivity('Rex', attack));
    const rolled = h.result.current.consoleLines.filter((l) => l.text.includes('Rex'));
    expect(rolled.some((l) => l.card && l.visibility !== 'dm_hidden')).toBe(true);
  });

  it('adds a custom creature, drops it into the encounter once, and removes it', async () => {
    const h = await setupStore();
    act(() => h.result.current.addCompanion({ kind: 'familiar', name: 'Pip', ac: 12, hp: 1 }));
    const comp = h.result.current.rawChar.companions![0]!;
    act(() => h.result.current.addCompanionToEncounter(comp.id));
    act(() => h.result.current.addCompanionToEncounter(comp.id));
    const inEnc = h.result.current.encounter.combatants.filter((c) => c.id.startsWith(`${comp.id}-enc-`));
    expect(inEnc).toHaveLength(1);
    expect(inEnc[0]!.ownerId).toBe(h.result.current.rawChar.id);
    act(() => h.result.current.removeCompanion(comp.id));
    expect(h.result.current.rawChar.companions).toBeUndefined();
  });

  it('refuses a creature without a statblock', async () => {
    const h = await setupStore();
    const spell = h.result.current.compendium.find((e) => e.category === 'spell')!;
    act(() => h.result.current.addCompanion({ kind: 'summon', monsterId: spell.id }));
    expect(h.result.current.rawChar.companions).toBeUndefined();
  });
});

describe('description details', () => {
  it('saves appearance and other fields through updateDetails and clears them again', async () => {
    const h = await setupStore();
    act(() => h.result.current.updateDetails({ appearance: 'Silver braid, ink-stained fingers.', age: '41' }));
    expect(h.result.current.rawChar.details?.appearance).toBe('Silver braid, ink-stained fingers.');
    expect(h.result.current.rawChar.details?.age).toBe('41');
    act(() => h.result.current.updateDetails({ appearance: undefined }));
    expect(h.result.current.rawChar.details?.appearance).toBeUndefined();
    expect(h.result.current.rawChar.details?.age).toBe('41');
  });
});
