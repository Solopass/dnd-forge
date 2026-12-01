import { describe, expect, it } from 'vitest';
import {
  buildItemCards,
  buildMonsterCards,
  buildSheetModel,
  buildSpellCards,
  CARD_BODY_LIMIT,
  cardsPerPage,
  cardTextSize,
  paginate,
  pickSpellsForCards,
  splitCardText,
} from '../print-model';
import { computeCharacterSheet } from '../rules-math';
import { SEED_CHARACTER, SEED_ENCOUNTER } from '../../state/seed';
import type { CompendiumEntity } from '../../types/compendium';

function spell(over: Partial<CompendiumEntity> = {}): CompendiumEntity {
  return {
    id: 'sp1',
    name: 'Test Bolt',
    source: 'Test',
    ruleset: '2014',
    category: 'spell',
    spellLevel: 1,
    castingTime: '1 action',
    range: '60 feet',
    components: 'V, S',
    duration: 'Instantaneous',
    classes: ['wizard'],
    activities: [{ id: 'a', name: 'Bolt', type: 'attack', actionEconomy: 'action', damageFormula: '2d6', damageType: 'fire' }],
    entries: ['A short spell text.'],
    ...over,
  };
}

describe('splitCardText', () => {
  it('keeps short text on one card', () => {
    expect(splitCardText('Short text.')).toEqual(['Short text.']);
  });

  it('splits long text into chunks within the limit, on sentence boundaries', () => {
    const sentence = 'This sentence is about forty characters.';
    const text = Array.from({ length: 40 }, () => sentence).join(' ');
    const chunks = splitCardText(text);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(CARD_BODY_LIMIT);
      expect(c.endsWith('.')).toBe(true);
    }
    expect(chunks.join(' ')).toBe(text);
  });

  it('breaks a single huge word run at the limit', () => {
    const chunks = splitCardText('x'.repeat(CARD_BODY_LIMIT * 2 + 5));
    expect(chunks.length).toBe(3);
    expect(chunks.every((c) => c.length <= CARD_BODY_LIMIT)).toBe(true);
  });

  it('picks smaller text for longer bodies', () => {
    expect(cardTextSize(50)).toBe('lg');
    expect(cardTextSize(300)).toBe('md');
    expect(cardTextSize(500)).toBe('sm');
  });
});

describe('cards', () => {
  it('a long spell continues on a second card without repeating the stat block', () => {
    const long = Array.from({ length: 50 }, () => 'The target takes damage and must make a save.').join(' ');
    const cards = buildSpellCards([spell({ entries: [long] })]);
    expect(cards.length).toBeGreaterThan(1);
    expect(cards[0]!.continued).toBe(false);
    expect(cards[0]!.stats.length).toBeGreaterThan(0);
    expect(cards[1]!.continued).toBe(true);
    expect(cards[1]!.title).toBe('Test Bolt (cont.)');
    expect(cards[1]!.stats).toEqual([]);
    expect(cards[0]!.footer).toContain(`1/${cards.length}`);
  });

  it('spell card shows level, casting stats and damage', () => {
    const [card] = buildSpellCards([spell()]);
    expect(card!.subtitle).toBe('1st-level spell');
    expect(card!.stats.map((s) => s.label)).toEqual(['Casting time', 'Range', 'Components', 'Duration', 'Damage']);
    expect(card!.stats.find((s) => s.label === 'Damage')!.value).toBe('2d6 fire');
  });

  it('cantrips are labelled as such; item cards carry weight and attunement', () => {
    expect(buildSpellCards([spell({ spellLevel: 0 })])[0]!.subtitle).toBe('Cantrip');
    const [item] = buildItemCards([
      { ...spell({ id: 'i1', name: 'Ring', category: 'gear', activities: [], entries: ['Shiny.'] }), weight: 0.1, requiresAttunement: true },
    ]);
    expect(item!.stats).toEqual([
      { label: 'Weight', value: '0.1 lb' },
      { label: 'Attunement', value: 'Required' },
    ]);
  });

  it('monster cards skip player characters', () => {
    const cards = buildMonsterCards(SEED_ENCOUNTER.combatants);
    const nonPc = SEED_ENCOUNTER.combatants.filter((c) => c.kind !== 'pc');
    expect(cards.filter((c) => !c.continued).length).toBe(nonPc.length);
  });

  it('paginates by card size', () => {
    expect(cardsPerPage('poker')).toBe(9);
    expect(cardsPerPage('large')).toBe(4);
    expect(paginate([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});

describe('buildSheetModel', () => {
  const sheet = computeCharacterSheet(SEED_CHARACTER);

  it('reflects the resolved sheet values', () => {
    const model = buildSheetModel(SEED_CHARACTER, sheet, { includeUnprepared: false });
    expect(model.name).toBe(SEED_CHARACTER.name);
    expect(model.abilities.map((a) => a.key)).toEqual(['str', 'dex', 'con', 'int', 'wis', 'cha']);
    expect(model.abilities[0]!.score).toBe(sheet.abilities.str.score.final);
    expect(model.vitals.find((v) => v.label === 'Armor Class')!.value).toBe(String(sheet.ac.final));
    expect(model.skills.length).toBe(Object.keys(sheet.skills).length);
    expect(model.currency.map((c) => c.label)).toEqual(['CP', 'SP', 'EP', 'GP', 'PP']);
  });

  it('lists only prepared spells unless asked for all', () => {
    const wizard = {
      ...SEED_CHARACTER,
      items: [
        ...SEED_CHARACTER.items,
        spell({ id: 'a1', name: 'Prepared One', prepared: true }),
        spell({ id: 'a2', name: 'Unprepared One', prepared: false }),
      ],
    };
    const resolved = computeCharacterSheet(wizard);
    const names = (include: boolean) =>
      buildSheetModel(wizard, resolved, { includeUnprepared: include }).spellcasting!.levels.flatMap((l) =>
        l.spells.map((s) => s.name)
      );
    expect(names(false)).toContain('Prepared One');
    expect(names(false)).not.toContain('Unprepared One');
    expect(names(true)).toContain('Unprepared One');
    expect(pickSpellsForCards(wizard, false).map((s) => s.name)).not.toContain('Unprepared One');
  });
});
