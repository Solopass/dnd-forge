// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InventoryHub } from '../InventoryHub';
import { RestBlock } from '../sheet/RestBlock';
import { ShortRestModal } from '../ShortRestModal';
import { previewBothRests } from '../../engine/change-summary';
import { computeCharacterSheet, createBlankCharacter } from '../../engine/rules-math';
import type { CompendiumEntity } from '../../types/compendium';

afterEach(cleanup);

// jsdom has no <dialog>.showModal
HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
  this.setAttribute('open', '');
};

const noop = vi.fn();

describe('Rest preview', () => {
  it('RestBlock shows only the rests that would restore something, and no preview box when neither would', () => {
    const hurt = createBlankCharacter('p', 'Pip');
    hurt.hp = { current: 2, max: 9, temp: 0 };
    const { rerender } = render(<RestBlock onTakeRest={noop} onSpendHitDie={noop} restPreview={previewBothRests(hurt)} />);
    expect(screen.getByText(/HP 2 → 9 \(\+7\)/)).toBeTruthy();
    expect(screen.queryByText(/Nothing to restore/)).toBeNull(); // the short rest gives no HP: no line for it
    expect(screen.queryByText('Short:')).toBeNull();

    rerender(<RestBlock onTakeRest={noop} onSpendHitDie={noop} restPreview={previewBothRests(createBlankCharacter('q', 'Q'))} />);
    expect(screen.queryByTestId('rest-preview')).toBeNull();
    expect(screen.queryByText(/Nothing to restore/)).toBeNull();
  });

  it('RestBlock without a preview shows only the buttons', () => {
    render(<RestBlock onTakeRest={noop} onSpendHitDie={noop} />);
    expect(screen.queryByTestId('rest-preview')).toBeNull();
    expect(screen.getByRole('button', { name: 'Short Rest' })).toBeTruthy();
  });

  it('the Short Rest dialog shows the preview before confirming', () => {
    const c = createBlankCharacter('p', 'Pip');
    c.resources = [{ id: 'sw', name: 'Second Wind', current: 0, max: 1, recovery: 'short_rest' }];
    const preview = previewBothRests(c).short;
    render(
      <ShortRestModal
        isOpen
        onClose={noop}
        sheet={computeCharacterSheet(c)}
        classes={c.classes}
        onSpendHitDice={noop}
        onCompleteShortRest={noop}
        restPreview={preview}
      />
    );
    expect(screen.getByTestId('short-rest-preview').textContent).toBe('Will restore: Second Wind 0 → 1');
  });
});

describe('Why an item does nothing', () => {
  const mk = (over: Partial<CompendiumEntity>): CompendiumEntity =>
    ({ id: 'x', name: 'Thing', category: 'gear', ruleset: '2014', source: 't', activities: [], ...over }) as CompendiumEntity;

  it('InventoryHub notes unworn armor and unattuned items, and stays quiet for plain gear', () => {
    const items = [
      mk({ id: 'a', name: 'Chain Mail', category: 'armor', equipped: false }),
      mk({ id: 'b', name: 'Ring of Protection', modifiers: [{ target: 'ac.bonus', value: 1 }], requiresAttunement: true, equipped: true }),
      mk({ id: 'c', name: 'Rope' }),
    ];
    render(
      <InventoryHub
        mode="personal"
        characterName="Pip"
        items={items}
        attunementCount={0}
        campaign={null}
        onToggleEquipped={noop}
        onToggleAttuned={noop}
        onUpdateQuantity={noop}
        defaultViewMode="list"
      />
    );
    const notes = screen.getAllByTestId('item-inactive-note').map((n) => n.textContent);
    expect(notes).toEqual(['Not counting: not equipped', 'Not counting: needs attunement (not attuned)']);
  });
});
