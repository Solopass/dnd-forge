import { describe, expect, it } from 'vitest';
import { blankFeatureDraft, blankRiderDraft, blankSpellDraft, draftToEntity, entityToDraft, type FeatureDraft, type RiderDraft } from '../entity-builder';
import { BUILTIN_RIDERS, ridersFor } from '../class-riders';
import { createBlankCharacter } from '../rules-math';

const rider = (patch: Partial<RiderDraft>): RiderDraft => ({ ...blankRiderDraft(), enabled: true, ...patch });
const feature = (patch: Partial<FeatureDraft>): FeatureDraft => ({ ...blankFeatureDraft(), name: 'Storm Fury', description: 'Lightning crackles on your weapon.', ...patch });

describe('homebrew builder: class button (rider)', () => {
  it('a feature with a class button builds a rider and gives a sheet button', () => {
    const res = draftToEntity(feature({ rider: rider({ damageBonus: '1D6', damageType: 'Lightning', oncePerTurn: true }) }), { now: 1 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.entity.category).toBe('feature');
    expect(res.entity.rider).toEqual({ id: res.entity.id, label: 'Storm Fury', mode: 'toggle', appliesTo: ['melee_weapon_attack'], damageBonus: '1d6', damageType: 'lightning', oncePerTurn: true });
    const c = createBlankCharacter('pc', 'Test');
    c.items = [res.entity];
    expect(ridersFor(c).map((r) => [r.label, r.valueText])).toEqual([['Storm Fury', '+1d6']]);
  });

  it('with the section off there is no rider, and its fields are not checked', () => {
    const res = draftToEntity(feature({ rider: { ...blankRiderDraft(), damageBonus: 'lots' } }), { now: 1 });
    expect(res.ok && res.entity.rider).toBeFalsy();
  });

  it('field errors: no target, no bonus, bad dice, too many dice, unknown damage type', () => {
    const errs = (r: Partial<RiderDraft>) => {
      const res = draftToEntity(feature({ rider: rider(r) }));
      return res.ok ? {} : res.errors;
    };
    expect(errs({ appliesTo: [], damageBonus: '1d6' })).toHaveProperty(['rider.appliesTo']);
    expect(errs({})).toHaveProperty(['rider.damageBonus']);
    expect(errs({ attackBonus: 'lots' })).toHaveProperty(['rider.attackBonus']);
    expect(errs({ damageBonus: '500d6' })).toHaveProperty(['rider.damageBonus']);
    expect(errs({ damageBonus: '1d6', damageType: 'sparkly' })).toHaveProperty(['rider.damageType']);
    expect(draftToEntity(feature({ name: ' ' })).ok).toBe(false);
  });

  it('round trip: entity -> draft -> entity keeps the rider; a feat stays a feat', () => {
    const first = draftToEntity(feature({ category: 'feat', rider: rider({ label: 'Fury', appliesTo: ['spell_attack', 'ranged_weapon_attack'], attackBonus: '1d4' }) }), { now: 1 });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const draft = entityToDraft(first.entity);
    expect(draft?.kind).toBe('feature');
    const second = draftToEntity(draft!);
    expect(second.ok && second.entity).toEqual(first.entity);
  });

  it('a spell can carry a class button too', () => {
    const res = draftToEntity({ ...blankSpellDraft(), name: 'Marking Curse', rider: rider({ appliesTo: ['any_attack'], damageBonus: '1d6', damageType: 'necrotic' }) }, { now: 1 });
    expect(res.ok && res.entity.rider).toMatchObject({ label: 'Marking Curse', appliesTo: ['any_attack'], damageBonus: '1d6' });
    const back = res.ok ? entityToDraft(res.entity) : null;
    expect(back?.kind === 'spell' && back.rider).toMatchObject({ enabled: true, damageBonus: '1d6', damageType: 'necrotic' });
  });

  it('a rider the form cannot edit (level scaling) is kept whole; a copy takes the new entry id', () => {
    const rage = BUILTIN_RIDERS.find((r) => r.rider.id === 'rage')!.rider;
    const source = { id: 'x-rage', name: 'Rage', source: 'test', ruleset: '2014' as const, category: 'feature' as const, entries: ['Synthetic.'], activities: [], rider: rage };
    const draft = entityToDraft(source, { copy: true });
    expect(draft?.kind === 'feature' && draft.rider.kept?.scale).toEqual(rage.scale);
    const res = draftToEntity(draft!, { now: 1 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.entity.rider).toEqual({ ...rage, id: res.entity.id });
    expect(res.entity.id).not.toBe('x-rage');
  });
});
