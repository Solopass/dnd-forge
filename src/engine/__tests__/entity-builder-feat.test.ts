import { describe, expect, it } from 'vitest';
import { blankFeatDraft, blankFeatureDraft, draftToEntity, entityToDraft, type FeatureDraft } from '../entity-builder';

const feat = (patch: Partial<FeatureDraft['feat']>, more: Partial<FeatureDraft> = {}): FeatureDraft => ({
  ...blankFeatureDraft(),
  name: 'Storm Tempered',
  category: 'feat',
  description: 'You are hard to move.',
  feat: { ...blankFeatDraft(), ...patch },
  ...more,
});

describe('builder: feats keep their rules', () => {
  it('builds type, prerequisite, repeatable, ability points and skill picks', () => {
    const res = draftToEntity(feat({ type: 'general', prerequisite: 'Level 4+, Strength or Dexterity 13', repeatable: true, abilityPoints: '1', abilityFrom: ['str', 'dex'], skillsChoose: '2' }), { now: 1 });
    if (!res.ok) throw new Error(JSON.stringify(res.errors));
    expect(res.entity.feat).toMatchObject({
      type: 'general',
      repeatable: true,
      prerequisite: { level: 4, abilities: { anyOf: [{ ability: 'str', min: 13 }, { ability: 'dex', min: 13 }] } },
      abilityIncrease: { points: 1, from: ['str', 'dex'] },
      grants: { skills: { choose: 2 } },
    });
  });
  it('round trips and keeps data the form has no field for', () => {
    const res = draftToEntity(feat({ abilityPoints: '1', abilityFrom: ['con'] }), { now: 1 });
    if (!res.ok) throw new Error('not ok');
    const withSpells = { ...res.entity, feat: { ...res.entity.feat!, grants: { ...res.entity.feat!.grants, spells: { lists: ['wizard'], cantrips: 1, level1: 0, abilityFrom: ['int' as const] } } } };
    const draft = entityToDraft(withSpells);
    if (!draft || draft.kind !== 'feature') throw new Error('no draft');
    expect(draft.feat).toMatchObject({ abilityPoints: '1', abilityFrom: ['con'] });
    const again = draftToEntity(draft, { now: 2 });
    if (!again.ok) throw new Error('not ok');
    expect(again.entity.feat?.grants?.spells).toMatchObject({ lists: ['wizard'] });
    expect(again.entity.feat?.abilityIncrease).toMatchObject({ points: 1, from: ['con'] });
  });
  it('reports bad numbers and missing abilities on the field', () => {
    const bad = draftToEntity(feat({ abilityPoints: '9', abilityFrom: ['str'], skillsChoose: 'x' }), { now: 1 });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(Object.keys(bad.errors)).toEqual(expect.arrayContaining(['feat.abilityPoints', 'feat.skillsChoose']));
    const none = draftToEntity(feat({ abilityPoints: '1', abilityFrom: [] }), { now: 1 });
    if (!none.ok) expect(none.errors['feat.abilityFrom']).toBeTruthy();
    else throw new Error('expected an error');
  });
  it('a class feature has no feat data', () => {
    const res = draftToEntity(feat({ prerequisite: 'Level 4+' }, { category: 'feature' }), { now: 1 });
    if (!res.ok) throw new Error('not ok');
    expect(res.entity.feat).toBeUndefined();
  });
});
