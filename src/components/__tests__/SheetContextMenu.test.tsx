// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ContextMenuProvider } from '../ContextMenuProvider';
import { SkillsBlock } from '../sheet/SkillsBlock';
import { AbilitiesBlock } from '../sheet/AbilitiesBlock';
import { RestBlock } from '../sheet/RestBlock';
import { InventoryHub } from '../InventoryHub';
import { SEED_CHARACTER } from '../../state/seed';
import { computeCharacterSheet } from '../../engine/rules-math';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SHEET = computeCharacterSheet(SEED_CHARACTER);

describe('Sheet block context menus', () => {
  it('rolls a skill check from SkillsBlock right-click menu', () => {
    const onRollCheck = vi.fn();
    render(
      <ContextMenuProvider>
        <SkillsBlock sheet={SHEET} onRollCheck={onRollCheck} />
      </ContextMenuProvider>
    );

    const athletics = screen.getByText('Athletics').closest('.skill-row')!;
    fireEvent.contextMenu(athletics, { clientX: 40, clientY: 40 });
    fireEvent.click(screen.getByRole('menuitem', { name: /Roll Athletics/ }));
    expect(onRollCheck).toHaveBeenCalledTimes(1);
    expect(onRollCheck.mock.calls[0]?.[0]?.skill).toBe('athletics');
  });

  it('rolls a saving throw from AbilitiesBlock right-click menu', () => {
    const onRollCheck = vi.fn();
    render(
      <ContextMenuProvider>
        <AbilitiesBlock sheet={SHEET} onRollCheck={onRollCheck} />
      </ContextMenuProvider>
    );

    const dexRow = screen.getByText('DEX').closest('.ability-matrix-row')!;
    fireEvent.contextMenu(dexRow, { clientX: 40, clientY: 40 });
    fireEvent.click(screen.getByRole('menuitem', { name: /Roll DEX save/ }));
    expect(onRollCheck).toHaveBeenCalledTimes(1);
    expect(onRollCheck.mock.calls[0]?.[0]?.kind).toBe('save');
    expect(onRollCheck.mock.calls[0]?.[0]?.ability).toBe('dex');
  });

  it('triggers Long Rest and Spend Hit Die from RestBlock right-click menu', () => {
    const onTakeRest = vi.fn();
    const onSpendHitDie = vi.fn();
    render(
      <ContextMenuProvider>
        <RestBlock onTakeRest={onTakeRest} onSpendHitDie={onSpendHitDie} />
      </ContextMenuProvider>
    );

    const bar = document.querySelector('.rest-btn-row')!;
    fireEvent.contextMenu(bar, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Take Long Rest' }));
    expect(onTakeRest).toHaveBeenCalledWith('long_rest');

    fireEvent.contextMenu(bar, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Spend Hit Die' }));
    expect(onSpendHitDie).toHaveBeenCalledTimes(1);
  });

  it('equips and adjusts quantity from InventoryHub right-click menu', () => {
    const item = SEED_CHARACTER.items.find((i) => i.category === 'weapon' || i.category === 'gear')!;
    const onToggleEquipped = vi.fn();
    const onUpdateQuantity = vi.fn();
    render(
      <ContextMenuProvider>
        <InventoryHub
          mode="personal"
          characterName={SEED_CHARACTER.name}
          attunementCount={0}
          campaign={null}
          items={[item]}
          onToggleEquipped={onToggleEquipped}
          onToggleAttuned={() => {}}
          onUpdateQuantity={onUpdateQuantity}
          onUpdateCurrency={() => {}}
          defaultViewMode="list"
        />
      </ContextMenuProvider>
    );

    const row = screen.getByText(item.name).closest('.forge-list-row')!;
    fireEvent.contextMenu(row, { clientX: 50, clientY: 50 });
    fireEvent.click(screen.getByRole('menuitem', { name: '+1' }));
    expect(onUpdateQuantity).toHaveBeenCalledWith(item.id, 1);

    fireEvent.click(screen.getByRole('menuitem', { name: item.equipped ? 'Unequip' : 'Equip' }));
    expect(onToggleEquipped).toHaveBeenCalledWith(item.id);
  });
});
