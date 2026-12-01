// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { buildSheetModel, buildSpellCards, makePrintRequest, paginate } from '../../../engine/print-model';
import { computeCharacterSheet } from '../../../engine/rules-math';
import { SEED_CHARACTER } from '../../../state/seed';
import type { CompendiumEntity } from '../../../types/compendium';
import { PrintCardPages } from '../PrintCards';
import { PrintCharacterSheet } from '../PrintCharacterSheet';
import { usePrintRouter } from '../usePrintRouter';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('PrintCharacterSheet', () => {
  it('renders the three sections with the character name and ability rows', () => {
    const raw = {
      ...SEED_CHARACTER,
      items: [
        ...SEED_CHARACTER.items,
        {
          id: 's1',
          name: 'Test Bolt',
          source: 'Test',
          ruleset: '2014',
          category: 'spell',
          spellLevel: 1,
          prepared: true,
          activities: [],
          entries: [],
        } as CompendiumEntity,
      ],
    };
    const model = buildSheetModel(raw, computeCharacterSheet(raw), { includeUnprepared: false });
    const { container } = render(<PrintCharacterSheet model={model} />);
    expect(container.querySelector('h1')!.textContent).toBe(raw.name);
    expect(container.querySelectorAll('section.print-page').length).toBe(3);
    const text = container.textContent ?? '';
    for (const label of ['Strength', 'Features and traits', 'Inventory', 'Spellcasting', 'Test Bolt']) {
      expect(text).toContain(label);
    }
  });
});

describe('PrintCardPages', () => {
  const longSpell: CompendiumEntity = {
    id: 'long',
    name: 'Long Spell',
    source: 'Test',
    ruleset: '2014',
    category: 'spell',
    spellLevel: 3,
    activities: [],
    entries: [Array.from({ length: 60 }, () => 'This effect lasts a while and does things.').join(' ')],
  };

  it('puts a long spell on two cards and lays out nine per poker page', () => {
    const cards = buildSpellCards([longSpell]);
    expect(cards.length).toBeGreaterThan(1);
    const { container } = render(<PrintCardPages pages={paginate(cards, 9)} size="poker" />);
    const titles = [...container.querySelectorAll('.print-card h3')].map((h) => h.textContent);
    expect(titles.slice(0, 2)).toEqual(['Long Spell', 'Long Spell (cont.)']);
    expect(container.querySelectorAll('.print-card-page').length).toBe(1);

    const many = Array.from({ length: 10 }, (_, i) => ({ ...cards[0]!, id: `c${i}` }));
    const r2 = render(<PrintCardPages pages={paginate(many, 9)} size="poker" />);
    expect(r2.container.querySelectorAll('.print-card-page').length).toBe(2);
  });

  it('says so when there is nothing to print', () => {
    const { container } = render(<PrintCardPages pages={[]} size="poker" />);
    expect(container.textContent).toContain('Nothing to print');
  });
});

describe('usePrintRouter', () => {
  it('opens the print dialog once laid out and clears the request on afterprint', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    const print = vi.fn();
    vi.stubGlobal('print', print);
    const { result } = renderHook(() => usePrintRouter());
    expect(result.current.printRequest).toBeNull();

    act(() => result.current.printDocument(makePrintRequest('sheet')));
    expect(result.current.printRequest?.kind).toBe('sheet');
    expect(print).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(print).toHaveBeenCalledTimes(1);

    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(result.current.printRequest).toBeNull();
  });
});
