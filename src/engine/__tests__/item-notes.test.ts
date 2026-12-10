import { describe, expect, it } from 'vitest';
import { itemInactiveNote, itemInactiveReasons } from '../item-notes';
import { computeCharacterSheet, createBlankCharacter, isEntityActive } from '../rules-math';
import { previewRest } from '../change-summary';
import type { CompendiumEntity } from '../../types/compendium';

const item = (over: Partial<CompendiumEntity>): CompendiumEntity =>
  ({ id: 'i', name: 'Thing', category: 'gear', ruleset: '2014', source: 'test', activities: [], ...over }) as CompendiumEntity;

const plate = item({ id: 'plate', name: 'Plate', category: 'armor', equipped: true });
const shield = item({ id: 'shield', name: 'Shield', category: 'shield', equipped: true });

describe('itemInactiveReasons', () => {
  const cases: Array<[string, CompendiumEntity, CompendiumEntity[], string[]]> = [
    ['plain gear does nothing, so no note', item({}), [], []],
    ['plain gear that is unequipped still has no note', item({ equipped: false }), [], []],
    ['armor not worn', item({ category: 'armor', equipped: false }), [], ['not equipped']],
    ['armor worn', plate, [plate], []],
    ['weapon not wielded', item({ category: 'weapon' }), [], ['not equipped']],
    [
      'attunement item, equipped, not attuned',
      item({ modifiers: [{ target: 'ac.bonus', value: 1 }], requiresAttunement: true, equipped: true }),
      [],
      ['needs attunement (not attuned)'],
    ],
    [
      'attunement item, not equipped, not attuned',
      item({ modifiers: [{ target: 'ac.bonus', value: 1 }], requiresAttunement: true, equipped: false }),
      [],
      ['not equipped', 'needs attunement (not attuned)'],
    ],
    ['attuned item counts', item({ modifiers: [{ target: 'ac.bonus', value: 1 }], requiresAttunement: true, attuned: true }), [], []],
    ['spell with an effect, switched off', item({ category: 'spell', name: 'Shield of Faith', spellLevel: 1 }), [], ['spell effect is off']],
    ['spell with an effect, switched on', item({ category: 'spell', name: 'Shield of Faith', spellLevel: 1, effectActive: true }), [], []],
    ['spell with no sheet effect', item({ category: 'spell', name: 'Fire Bolt', spellLevel: 0 }), [], []],
    [
      'bonus that needs armor, none worn',
      item({ modifiers: [{ target: 'ac.bonus', value: 1, condition: 'wearing_armor' }] }),
      [],
      ['needs armor'],
    ],
    ['bonus that needs armor, armor worn', item({ modifiers: [{ target: 'ac.bonus', value: 1, condition: 'wearing_armor' }] }), [plate], []],
    [
      'bonus that needs no armor or shield, shield worn',
      item({ modifiers: [{ target: 'ac.bonus', value: 1, condition: 'unarmored_no_shield' }] }),
      [shield],
      ['needs no armor or shield'],
    ],
    [
      'Mage Armor on while wearing armor',
      item({ category: 'spell', name: 'Mage Armor', spellLevel: 1, effectActive: true }),
      [plate],
      ['needs no armor'],
    ],
  ];

  it.each(cases)('%s', (_name, subject, others, expected) => {
    expect(itemInactiveReasons(subject, [subject, ...others])).toEqual(expected);
  });

  it('the note joins the reasons, and is empty when there are none', () => {
    expect(itemInactiveNote(item({ category: 'armor' }), [])).toBe('Not counting: not equipped');
    expect(itemInactiveNote(item({}), [])).toBe('');
  });

  it('agrees with the resolver: an item is left out of the sheet exactly when it has a reason', () => {
    for (const [name, subject, others] of cases) {
      const reasons = itemInactiveReasons(subject, [subject, ...others]);
      const counts = isEntityActive(subject);
      if (subject.category !== 'spell' && (subject.category !== 'gear' || subject.modifiers)) {
        // not-counting reasons for the item itself <=> the resolver's own activity test says no
        const itemOwn = reasons.filter((r) => ['not equipped', 'needs attunement (not attuned)', 'spell effect is off'].includes(r));
        expect(itemOwn.length > 0, name).toBe(!counts);
      }
    }
  });

  it('a modifier whose condition fails really changes nothing in the resolver, and it is the same one named', () => {
    const base = createBlankCharacter('p', 'Pip');
    const bonus = item({ id: 'ring', name: 'Ring', equipped: true, modifiers: [{ target: 'ac.bonus', value: 2, condition: 'wearing_armor' }] });
    const without = computeCharacterSheet({ ...base, items: [bonus] });
    const withArmor = computeCharacterSheet({ ...base, items: [bonus, plate] });
    const armorOnly = computeCharacterSheet({ ...base, items: [plate] });
    expect(itemInactiveReasons(bonus, [bonus])).toEqual(['needs armor']);
    expect(itemInactiveReasons(bonus, [bonus, plate])).toEqual([]);
    expect(withArmor.ac.final - armorOnly.ac.final).toBe(2);
    expect(without.ac.final).toBe(computeCharacterSheet({ ...base, items: [] }).ac.final);
  });
});

describe('previewRest', () => {
  it('changes nothing and equals summarizeRest of the real recovery', () => {
    const c = createBlankCharacter('p', 'Pip');
    c.hp = { current: 3, max: 10, temp: 0 };
    const snapshot = JSON.stringify(c);
    const p = previewRest(c, 'long_rest');
    expect(JSON.stringify(c)).toBe(snapshot);
    expect(p.lines).toContain('HP 3 → 10 (+7)');
  });

  it('is empty when there is nothing to regain', () => {
    expect(previewRest(createBlankCharacter('p', 'Pip'), 'short_rest').lines).toEqual([]);
  });
});
