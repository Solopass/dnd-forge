import { describe, expect, it } from 'vitest';
import { planActivityRoll } from '../activity-roll';
import { resolveConditionRollMode } from '../conditions';
import { cleanRollCard } from '../live-protocol';
import { causesOf, explainRollMode, handSources, modeWithExtraCauses, rollModeNotes, type ModeCauses } from '../roll-reasons';
import type { RollMode } from '../../types/core';

const modeWithExtraDisadvantage = (causes: ModeCauses, mode: RollMode) => modeWithExtraCauses(causes, mode, { advantage: [], disadvantage: ['Long Range'] });
import { computeCharacterSheet } from '../rules-math';
import { rollCardFromResult } from '../game-log';
import { evaluateDiceExpression } from '../dice';
import { SEED_CHARACTER } from '../../state/seed';
import type { ResolvedActivity } from '../../types/character';

const sheet = computeCharacterSheet(SEED_CHARACTER);
const attack: ResolvedActivity = {
  id: 'a1', name: 'Longsword', type: 'attack', actionEconomy: 'action', parentItemId: 'p', parentItemName: 'Longsword',
  concentration: false, computedAttackBonus: 5, computedSaveDc: null, computedDamage: '1d8',
};

describe('explainRollMode', () => {
  it('names a condition that gives disadvantage on a check', () => {
    const r = resolveConditionRollMode(['Poisoned'], 'check');
    expect(r.mode).toBe('disadvantage');
    expect(explainRollMode(r.sources, r.mode)).toEqual(['Disadvantage: Poisoned']);
  });
  it('a plain roll has no notes', () => {
    const r = resolveConditionRollMode([], 'check');
    expect(explainRollMode(r.sources, r.mode)).toEqual([]);
  });
  it('names the hand switch', () => {
    const r = resolveConditionRollMode([], 'save', 'wis', 'advantage');
    expect(explainRollMode(r.sources, r.mode)).toEqual(['Advantage: chosen by hand']);
    expect(explainRollMode(handSources('disadvantage'), 'disadvantage')).toEqual(['Disadvantage: chosen by hand']);
    expect(handSources('normal')).toEqual([]);
  });
  it('names both causes when they cancel out', () => {
    const r = resolveConditionRollMode(['Poisoned'], 'check', undefined, 'advantage');
    expect(r.mode).toBe('normal');
    expect(explainRollMode(r.sources, r.mode)).toEqual([
      'Advantage: chosen by hand',
      'Disadvantage: Poisoned',
      'Cancel out: rolled normally',
    ]);
  });
  it('lists several causes of one direction on one line, once each', () => {
    const c = causesOf([
      { kind: 'disadvantage', cause: 'Poisoned' },
      { kind: 'disadvantage', cause: 'Prone' },
      { kind: 'disadvantage', cause: 'Poisoned' },
    ]);
    expect(rollModeNotes(c, 'disadvantage')).toEqual(['Disadvantage: Poisoned, Prone']);
  });
  it('save causes only apply to the right ability', () => {
    expect(resolveConditionRollMode(['Restrained'], 'save', 'dex').sources).toHaveLength(1);
    expect(resolveConditionRollMode(['Restrained'], 'save', 'str').sources).toHaveLength(0);
  });
});

describe('attack plans', () => {
  it('Poisoned attack names the condition on the card notes; the mode is unchanged', () => {
    const plan = planActivityRoll(sheet, attack, { conditions: ['Poisoned'] });
    expect(plan.attackMode).toBe('disadvantage');
    expect(plan.attackNotes).toContain('Disadvantage: Poisoned');
    expect(plan.attackNotes.some((n) => n.startsWith('DIS:'))).toBe(false);
  });
  it('flanking (advantage rule) is named as a cause', () => {
    const plan = planActivityRoll(sheet, attack, { flanking: true, flankingRule: 'advantage' });
    expect(plan.attackMode).toBe('advantage');
    expect(plan.attackNotes).toContain('Advantage: Flanking');
    expect(plan.attackNotes).not.toContain('Flanking (advantage)');
  });
  it('flanking against Poisoned cancels out and says so', () => {
    const plan = planActivityRoll(sheet, attack, { flanking: true, flankingRule: 'advantage', conditions: ['Poisoned'] });
    expect(plan.attackMode).toBe('normal');
    expect(plan.attackNotes).toEqual(expect.arrayContaining(['Advantage: Flanking', 'Disadvantage: Poisoned', 'Cancel out: rolled normally']));
  });
  it('the +2 flanking rule keeps its own note and adds no advantage cause', () => {
    const plan = planActivityRoll(sheet, attack, { flanking: true, flankingRule: 'plus2' });
    expect(plan.attackNotes).toContain('Flanking +2');
    expect(plan.attackModeCauses).toEqual({ advantage: [], disadvantage: [] });
  });
});

describe('flanking never turns a cancelled roll into advantage (any advantage + any disadvantage = normal)', () => {
  it('hand advantage + Poisoned (cancelled) + flanking stays normal', () => {
    const plan = planActivityRoll(sheet, attack, { mode: 'advantage', conditions: ['Poisoned'], flanking: true, flankingRule: 'advantage' });
    expect(plan.attackMode).toBe('normal');
  });
  it('Invisible + Poisoned (cancelled) + flanking stays normal; Invisible + flanking is advantage', () => {
    expect(planActivityRoll(sheet, attack, { conditions: ['Invisible', 'Poisoned'], flanking: true, flankingRule: 'advantage' }).attackMode).toBe('normal');
    expect(planActivityRoll(sheet, attack, { conditions: ['Invisible'], flanking: true, flankingRule: 'advantage' }).attackMode).toBe('advantage');
  });
  it('cover / long range on an already cancelled roll stays normal', () => {
    const cancelled = causesOf([{ kind: 'advantage', cause: 'Invisible' }, { kind: 'disadvantage', cause: 'Poisoned' }]);
    expect(modeWithExtraDisadvantage(cancelled, 'normal')).toBe('normal');
    expect(modeWithExtraDisadvantage(causesOf([{ kind: 'advantage', cause: 'Invisible' }]), 'advantage')).toBe('normal');
    expect(modeWithExtraDisadvantage(causesOf([]), 'normal')).toBe('disadvantage');
    expect(modeWithExtraDisadvantage(causesOf([{ kind: 'disadvantage', cause: 'Poisoned' }]), 'disadvantage')).toBe('disadvantage');
    // a mode that came without causes counts as one cause
    expect(modeWithExtraDisadvantage({ advantage: [], disadvantage: [] }, 'advantage')).toBe('normal');
  });
});

describe('cards on the wire', () => {
  it('reason notes ride in the existing notes field and survive cleaning', () => {
    const card = rollCardFromResult('STR Check', evaluateDiceExpression('1d20+2', 'disadvantage'), ['Disadvantage: Poisoned']);
    expect(cleanRollCard(JSON.parse(JSON.stringify(card)))?.notes).toEqual(['Disadvantage: Poisoned']);
  });
  it('an old card without notes still reads, and an over-long note is refused', () => {
    expect(cleanRollCard({ label: 'x', mode: 'normal', total: 3 })).toEqual({ label: 'x', mode: 'normal', total: 3 });
    expect(cleanRollCard({ label: 'x', mode: 'normal', total: 3, notes: ['y'.repeat(500)] })).toBeNull();
  });
});
