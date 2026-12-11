import { describe, expect, it } from 'vitest';
import { previewBothRests, restPreviewRows, summarizeLevelUp, summarizeRest } from '../change-summary';
import { applyRestRecovery, createBlankCharacter } from '../rules-math';
import { withSyncedPools } from '../classes';
import type { RawCharacterState } from '../../types/character';
import type { CompendiumEntity } from '../../types/compendium';

function hurtCaster(): RawCharacterState {
  const c = createBlankCharacter('pc-1', 'Brenna');
  c.hp = { current: 4, max: 18, temp: 0 };
  c.exhaustion = 2;
  c.deathSaves = { successes: 1, failures: 2 };
  c.resources = [
    { id: 'auto_class_second_wind', name: 'Second Wind', current: 0, max: 1, recovery: 'short_rest', isAutoClassPool: true },
    { id: 'slot_1', name: 'Spell Slots (1st)', current: 1, max: 4, recovery: 'long_rest', isAutoSpellSlot: true },
    { id: 'slot_2', name: 'Spell Slots (2nd)', current: 2, max: 2, recovery: 'long_rest', isAutoSpellSlot: true },
    { id: 'pact', name: 'Pact Magic', current: 0, max: 2, recovery: 'short_rest', isAutoSpellSlot: true },
  ];
  c.items = [{ id: 'sp-mage-armor', name: 'Mage Armor', category: 'spell', effectActive: true } as unknown as CompendiumEntity];
  return c;
}

describe('summarizeRest', () => {
  it('lists what a long rest gave back', () => {
    const before = hurtCaster();
    const s = summarizeRest(before, applyRestRecovery(before, 'long_rest'), 'long_rest');
    expect(s.lines).toEqual([
      'HP 4 → 18 (+14)',
      'Second Wind 0 → 1',
      'Spell Slots (1st) 1 → 4',
      'Pact Magic 0 → 2',
      'Exhaustion 2 → 1',
      'Ended: Mage Armor',
      'Death saves cleared',
    ]);
    expect(s.headline).toBe('Long rest: +14 HP, 5 spell slots back, 1 pool refilled, exhaustion -1, Mage Armor ended.');
  });

  it('a short rest gives back short-rest pools and pact slots only', () => {
    const before = hurtCaster();
    const s = summarizeRest(before, applyRestRecovery(before, 'short_rest'), 'short_rest');
    expect(s.lines).toEqual(['Second Wind 0 → 1', 'Pact Magic 0 → 2', 'Death saves cleared']);
    expect(s.headline).toBe('Short rest: 2 spell slots back, 1 pool refilled.');
  });

  it('says so when there was nothing to regain', () => {
    const fresh = createBlankCharacter('pc-2', 'Pip');
    const s = summarizeRest(fresh, applyRestRecovery(fresh, 'long_rest'), 'long_rest');
    expect(s).toEqual({ headline: 'Long rest: nothing to regain.', lines: [] });
  });
});

describe('summarizeLevelUp', () => {
  it('names the level, HP, ability scores, new features and spells, bigger pools and expertise', () => {
    const before = createBlankCharacter('pc-1', 'Brenna');
    before.classes = [{ className: 'Fighter', level: 4, hitDie: 10, casterProgression: 'none' }];
    before.hp = { current: 30, max: 36, temp: 0 };
    before.resources = [{ id: 'ki', name: 'Ki', current: 2, max: 4, recovery: 'short_rest' }];
    const after: RawCharacterState = {
      ...before,
      classes: [{ className: 'Fighter', level: 5, hitDie: 10, casterProgression: 'none', subclassName: 'Champion' }],
      hp: { current: 38, max: 44, temp: 0 },
      bonusAbilities: { ...before.bonusAbilities, str: 2 },
      skillProficiencies: { ...before.skillProficiencies, athletics: 2 },
      resources: [
        { id: 'ki', name: 'Ki', current: 3, max: 5, recovery: 'short_rest' },
        { id: 'surge', name: 'Action Surge', current: 1, max: 1, recovery: 'short_rest' },
      ],
      items: [
        { id: 'f-extra', name: 'Extra Attack', category: 'feature' } as unknown as CompendiumEntity,
        { id: 's-shield', name: 'Shield', category: 'spell' } as unknown as CompendiumEntity,
      ],
    };
    const s = summarizeLevelUp(before, after);
    expect(s.lines).toEqual([
      'Fighter 4 → 5',
      'Subclass: Champion',
      'Max HP 36 → 44 (+8)',
      'Ability scores: STR +2',
      'New features: Extra Attack',
      'New spells: Shield',
      'Ki 4 → 5',
      'New: Action Surge (1)',
      'Expertise: athletics',
    ]);
    expect(s.headline).toBe('Brenna: Fighter 5 (+8 HP, STR +2, Extra Attack, 1 new spell).');
  });

  it('a new class and the spell slots it brings (pools synced)', () => {
    const before = withSyncedPools(createBlankCharacter('pc-1', 'Brenna'));
    const after = withSyncedPools({
      ...before,
      classes: [...before.classes, { className: 'Wizard', level: 1, hitDie: 6, casterProgression: 'full' }],
      hp: { ...before.hp, max: before.hp.max + 4 },
    });
    const s = summarizeLevelUp(before, after);
    expect(s.lines[0]).toBe('New class: Wizard 1');
    expect(s.lines.some((l) => /^New: .*1st.*\(2\)$/i.test(l))).toBe(true);
    expect(s.headline).toBe('Brenna: Wizard 1 (+4 HP).');
  });
});

describe('restPreviewRows', () => {
  it('lists only the rests that would restore something', () => {
    const full = createBlankCharacter('p', 'Pip');
    expect(restPreviewRows(previewBothRests(full))).toEqual([]);
    const hurt = createBlankCharacter('q', 'Q');
    hurt.hp = { current: 2, max: 9, temp: 0 };
    const rows = restPreviewRows(previewBothRests(hurt));
    expect(rows.map((r) => r.label)).toEqual(['Long']);
    expect(rows[0]?.text).toContain('HP 2 → 9');
  });
});
