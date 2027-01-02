// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InventoryHub } from '../InventoryHub';
import { InventoryGrid } from '../inventory/InventoryGrid';
import { ContextMenuProvider } from '../ContextMenuProvider';
import type { CompendiumEntity } from '../../types/compendium';
import type { CampaignRecord } from '../../types/campaign';

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const mkItem = (over: Partial<CompendiumEntity>): CompendiumEntity =>
  ({
    id: 'itm-1',
    name: 'Longsword',
    category: 'weapon',
    ruleset: '2014',
    source: 'PHB',
    weight: 3,
    quantity: 1,
    entries: ['A {@damage 1d8} versatile blade.'],
    activities: [
      { id: 'atk', name: 'Longsword', type: 'attack', actionEconomy: 'action', damageFormula: '1d8', damageType: 'slashing' },
    ],
    ...over,
  }) as CompendiumEntity;

describe('RuneScape-style InventoryGrid & HoverCard', () => {
  it('defaults to grid view, shows stack counts and status pips, and toggles to list view', () => {
    const onInspect = vi.fn();
    render(
      <ContextMenuProvider>
        <InventoryHub
          mode="personal"
          characterName="Pip"
          items={[
            mkItem({ id: 'w1', name: 'Longsword', equipped: true }),
            mkItem({ id: 'p1', name: 'Arrow', category: 'gear', quantity: 20, entries: ['Wooden shaft.'], activities: [] }),
          ]}
          attunementCount={0}
          campaign={null}
          onToggleEquipped={vi.fn()}
          onToggleAttuned={vi.fn()}
          onUpdateQuantity={vi.fn()}
          onInspectItem={onInspect}
          inspectedItemId="w1"
        />
      </ContextMenuProvider>
    );

    expect(screen.getByTestId('inv-grid-personal')).toBeTruthy();
    const swordSlot = screen.getByTestId('inv-slot-w1');
    const arrowSlot = screen.getByTestId('inv-slot-p1');
    expect(swordSlot.className).toContain('inv-grid-slot--equipped');
    expect(swordSlot.className).toContain('inv-grid-slot--inspected');
    expect(arrowSlot.textContent).toContain('×20');
    expect(swordSlot.textContent).not.toContain('×1');

    // Left-click opens inspector.
    fireEvent.click(arrowSlot);
    expect(onInspect).toHaveBeenCalledWith('p1');

    // Toggle to List and persist preference.
    fireEvent.click(screen.getByRole('button', { name: 'List' }));
    expect(screen.queryByTestId('inv-grid-personal')).toBeNull();
    expect(window.localStorage.getItem('dnd-forge:inventory-view')).toBe('list');
  });

  it('shows ItemHoverCard on focus with stats, modifiers, clean description, and dismisses on Escape', () => {
    render(
      <ContextMenuProvider>
        <InventoryHub
          mode="personal"
          characterName="Pip"
          items={[
            mkItem({
              id: 'w1',
              name: 'Sunblade',
              magicBonus: 2,
              container: 'Backpack',
              equipped: true,
              modifiers: [{ target: 'ac.bonus', value: 1 }],
            }),
          ]}
          attunementCount={0}
          campaign={null}
          onToggleEquipped={vi.fn()}
          onToggleAttuned={vi.fn()}
          onUpdateQuantity={vi.fn()}
          onInspectItem={vi.fn()}
        />
      </ContextMenuProvider>
    );

    const slot = screen.getByTestId('inv-slot-w1');
    fireEvent.focus(slot);

    const card = screen.getByTestId('inv-hover-card');
    expect(card.textContent).toContain('Sunblade');
    expect(card.textContent).toContain('+2');
    expect(card.textContent).toContain('Backpack');
    expect(card.textContent).toContain('1d8 slashing');
    expect(card.textContent).toContain('+1 ac bonus');
    expect(card.textContent).toContain('A 1d8 versatile blade.');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('inv-hover-card')).toBeNull();
  });

  it('supports search filtering and persistent sorting in the grid', () => {
    render(
      <ContextMenuProvider>
        <InventoryHub
          mode="personal"
          characterName="Pip"
          items={[
            mkItem({ id: 'a1', name: 'Anvil', category: 'gear', weight: 50, quantity: 1, entries: [], activities: [] }),
            mkItem({ id: 'b1', name: 'Rope', category: 'gear', weight: 10, quantity: 2, entries: [], activities: [] }),
            mkItem({ id: 'c1', name: 'Dagger', category: 'weapon', weight: 1, quantity: 5, entries: [], activities: [] }),
          ]}
          attunementCount={0}
          campaign={null}
          onToggleEquipped={vi.fn()}
          onToggleAttuned={vi.fn()}
          onUpdateQuantity={vi.fn()}
        />
      </ContextMenuProvider>
    );

    // Sort by Name puts Anvil, Dagger, Rope.
    fireEvent.change(screen.getByLabelText('Sort inventory'), { target: { value: 'name' } });
    expect(window.localStorage.getItem('dnd-forge:inventory-sort')).toBe('name');
    const slots = screen.getAllByRole('listitem');
    expect(slots[0]!.textContent).toContain('Anvil');
    expect(slots[1]!.textContent).toContain('Dagger');
    expect(slots[2]!.textContent).toContain('Rope');

    // Filter narrows to matching items and clear button restores all.
    fireEvent.change(screen.getByLabelText('Filter inventory'), { target: { value: 'dag' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByTestId('inv-slot-c1')).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Clear item filter'));
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('supports arrow-key navigation, Shift+Click equip, and E/A quick keys', () => {
    const onToggleEquipped = vi.fn();
    const onToggleAttuned = vi.fn();
    const onInspect = vi.fn();

    render(
      <ContextMenuProvider>
        <InventoryHub
          mode="personal"
          characterName="Pip"
          items={[
            mkItem({ id: 'w1', name: 'Ring of Protection', category: 'gear', requiresAttunement: true, entries: [], activities: [] }),
            mkItem({ id: 'w2', name: 'Shield', category: 'shield', entries: [], activities: [] }),
          ]}
          attunementCount={0}
          campaign={null}
          onToggleEquipped={onToggleEquipped}
          onToggleAttuned={onToggleAttuned}
          onUpdateQuantity={vi.fn()}
          onInspectItem={onInspect}
        />
      </ContextMenuProvider>
    );

    const slot1 = screen.getByTestId('inv-slot-w1');
    const slot2 = screen.getByTestId('inv-slot-w2');

    // Shift+Click toggles equip instead of inspecting.
    fireEvent.click(slot1, { shiftKey: true });
    expect(onToggleEquipped).toHaveBeenCalledWith('w1');
    expect(onInspect).not.toHaveBeenCalled();

    // E and A quick keys on focused slot.
    slot1.focus();
    fireEvent.keyDown(slot1, { key: 'a' });
    expect(onToggleAttuned).toHaveBeenCalledWith('w1');
    fireEvent.keyDown(slot1, { key: 'e' });
    expect(onToggleEquipped).toHaveBeenCalledTimes(2);

    // ArrowRight moves focus to the next slot; Home returns to first.
    fireEvent.keyDown(slot1, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(slot2);
    fireEvent.keyDown(slot2, { key: 'Home' });
    expect(document.activeElement).toBe(slot1);
  });

  it('supports dragging items onto container pills and the Party Shared tab', () => {
    const onUpdateContainer = vi.fn();
    const onDeposit = vi.fn();
    const campaign = { partyLootGp: 100, partyStash: [] } as unknown as CampaignRecord;

    render(
      <ContextMenuProvider>
        <InventoryHub
          mode="both"
          characterName="Pip"
          items={[mkItem({ id: 'w1', name: 'Rope', category: 'gear', container: '', entries: [], activities: [] })]}
          attunementCount={0}
          campaign={campaign}
          onToggleEquipped={vi.fn()}
          onToggleAttuned={vi.fn()}
          onUpdateQuantity={vi.fn()}
          onUpdateContainer={onUpdateContainer}
          onDepositToPartyStash={onDeposit}
        />
      </ContextMenuProvider>
    );

    const slot = screen.getByTestId('inv-slot-w1');
    const bagPill = screen.getByRole('button', { name: 'Bag of Holding' });
    const partyTab = screen.getByRole('button', { name: /Party Shared/ });

    fireEvent.dragStart(slot);
    fireEvent.dragOver(bagPill);
    fireEvent.drop(bagPill);
    expect(onUpdateContainer).toHaveBeenCalledWith('w1', 'Bag of Holding');

    fireEvent.dragStart(slot);
    fireEvent.dragOver(partyTab);
    fireEvent.drop(partyTab);
    expect(onDeposit).toHaveBeenCalledWith('w1');
  });

  it('includes Move to container pills in the grid right-click menu', () => {
    const onUpdateContainer = vi.fn();
    render(
      <ContextMenuProvider>
        <InventoryHub
          mode="personal"
          characterName="Pip"
          items={[mkItem({ id: 'w1', name: 'Rope', category: 'gear', container: '', entries: [], activities: [] })]}
          attunementCount={0}
          campaign={null}
          onToggleEquipped={vi.fn()}
          onToggleAttuned={vi.fn()}
          onUpdateQuantity={vi.fn()}
          onUpdateContainer={onUpdateContainer}
        />
      </ContextMenuProvider>
    );

    fireEvent.contextMenu(screen.getByTestId('inv-slot-w1'), { clientX: 40, clientY: 40 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Bag of Holding' }));
    expect(onUpdateContainer).toHaveBeenCalledWith('w1', 'Bag of Holding');
  });

  it('renders Party Shared stash as a grid with right-click Claim action and accurate hint', () => {
    const onClaim = vi.fn();
    const campaign = {
      partyLootGp: 250,
      partyStash: [
        mkItem({ id: 'st1', name: 'Potion of Healing', category: 'gear', quantity: 3, entries: ['Restores 2d4+2 HP.'], activities: [] }),
      ],
    } as unknown as CampaignRecord;

    render(
      <ContextMenuProvider>
        <InventoryHub
          mode="party"
          characterName="Pip"
          items={[]}
          attunementCount={0}
          campaign={campaign}
          onToggleEquipped={vi.fn()}
          onToggleAttuned={vi.fn()}
          onUpdateQuantity={vi.fn()}
          onClaimPartyStashItem={onClaim}
        />
      </ContextMenuProvider>
    );

    expect(screen.getByTestId('inv-grid-party')).toBeTruthy();
    const slot = screen.getByTestId('inv-slot-st1');
    expect(slot.textContent).toContain('×3');

    fireEvent.focus(slot);
    expect(screen.getByTestId('inv-hover-card').textContent).toContain('Click: Claim 1');

    fireEvent.contextMenu(slot, { clientX: 40, clientY: 40 });
    fireEvent.click(screen.getByRole('menuitem', { name: '1' }));
    expect(onClaim).toHaveBeenCalledWith('st1', 1);
  });

  it('keeps personal and party stash search filters independent and persists slot-to-slot reordering', () => {
    const campaign = {
      partyLootGp: 50,
      partyStash: [
        mkItem({ id: 'st1', name: 'Torch', category: 'gear', quantity: 2, entries: [], activities: [] }),
      ],
    } as unknown as CampaignRecord;

    render(
      <ContextMenuProvider>
        <InventoryHub
          mode="both"
          characterName="Pip"
          items={[
            mkItem({ id: 'a1', name: 'Rope', category: 'gear', entries: [], activities: [] }),
            mkItem({ id: 'b1', name: 'Crowbar', category: 'gear', entries: [], activities: [] }),
          ]}
          attunementCount={0}
          campaign={campaign}
          onToggleEquipped={vi.fn()}
          onToggleAttuned={vi.fn()}
          onUpdateQuantity={vi.fn()}
        />
      </ContextMenuProvider>
    );

    // Drag Crowbar onto Rope to reorder slots.
    const crowbar = screen.getByTestId('inv-slot-b1');
    const rope = screen.getByTestId('inv-slot-a1');
    fireEvent.dragStart(crowbar);
    fireEvent.dragOver(rope);
    fireEvent.drop(rope);
    const reordered = screen.getAllByRole('listitem');
    expect(reordered[0]!.textContent).toContain('Crowbar');
    expect(reordered[1]!.textContent).toContain('Rope');
    expect(window.localStorage.getItem('dnd-forge:inventory-order:pip')).toBe(JSON.stringify(['b1', 'a1']));

    // Filter personal bag, switch to Party Shared -> Torch should still be visible.
    fireEvent.change(screen.getByLabelText('Filter inventory'), { target: { value: 'crow' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: /Party Shared/ }));
    expect(screen.getByTestId('inv-slot-st1')).toBeTruthy();
    expect((screen.getByLabelText('Filter party stash') as HTMLInputElement).value).toBe('');
  });

  it('ignores Ctrl/Meta/Alt modifiers on E/A quick keys in InventoryGrid', () => {
    const onEquip = vi.fn();
    const onAttune = vi.fn();
    const ring = mkItem({
      id: 'ring1',
      name: 'Ring of Protection',
      category: 'gear',
      requiresAttunement: true,
      attuned: false,
      equipped: false,
      entries: [],
      activities: [],
    });

    render(
      <ContextMenuProvider>
        <InventoryGrid
          items={[ring]}
          emptyMessage="Empty"
          buildMenu={() => []}
          onQuickToggleEquipped={onEquip}
          onQuickToggleAttuned={onAttune}
        />
      </ContextMenuProvider>
    );

    const slot = screen.getByTestId('inv-slot-ring1');
    fireEvent.keyDown(slot, { key: 'e', ctrlKey: true });
    fireEvent.keyDown(slot, { key: 'a', metaKey: true });
    fireEvent.keyDown(slot, { key: 'e', altKey: true });
    expect(onEquip).not.toHaveBeenCalled();
    expect(onAttune).not.toHaveBeenCalled();

    fireEvent.keyDown(slot, { key: 'e' });
    fireEvent.keyDown(slot, { key: 'a' });
    expect(onEquip).toHaveBeenCalledWith(ring);
    expect(onAttune).toHaveBeenCalledWith(ring);
  });

  it('safely renders Party Shared list rows with missing/object entries and supports row-click inspect', () => {
    const onInspect = vi.fn();
    const onClaim = vi.fn();
    const campaign = {
      partyLootGp: 100,
      partyStash: [
        mkItem({ id: 'st-undef', name: 'Mystery Key', category: 'gear', entries: undefined as unknown as string[], activities: [] }),
        mkItem({ id: 'st-obj', name: 'Odd Scroll', category: 'gear', entries: [{ type: 'list', items: ['a'] } as unknown as string], activities: [] }),
      ],
    } as unknown as CampaignRecord;

    render(
      <ContextMenuProvider>
        <InventoryHub
          mode="party"
          characterName="Pip"
          items={[]}
          attunementCount={0}
          campaign={campaign}
          defaultViewMode="list"
          onToggleEquipped={vi.fn()}
          onToggleAttuned={vi.fn()}
          onUpdateQuantity={vi.fn()}
          onClaimPartyStashItem={onClaim}
          onInspectItem={onInspect}
        />
      </ContextMenuProvider>
    );

    const keyLabel = screen.getByText('Mystery Key');
    fireEvent.click(keyLabel);
    expect(onInspect).toHaveBeenCalledWith('st-undef');

    const claimBtn = screen.getByRole('button', { name: 'Claim Mystery Key from party stash' });
    fireEvent.click(claimBtn);
    expect(onClaim).toHaveBeenCalledWith('st-undef');
    expect(onInspect).toHaveBeenCalledTimes(1);
  });

  it('shows Sort: Custom indicator and Reset order button after reordering, and clears saved order on reset', () => {
    render(
      <ContextMenuProvider>
        <InventoryHub
          mode="personal"
          characterName="Pip"
          items={[
            mkItem({ id: 'a1', name: 'Rope', category: 'gear', entries: [], activities: [] }),
            mkItem({ id: 'b1', name: 'Crowbar', category: 'gear', entries: [], activities: [] }),
          ]}
          attunementCount={0}
          campaign={null}
          onToggleEquipped={vi.fn()}
          onToggleAttuned={vi.fn()}
          onUpdateQuantity={vi.fn()}
        />
      </ContextMenuProvider>
    );

    expect(screen.getByRole('option', { name: 'Sort: Default' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reset order' })).toBeNull();

    fireEvent.dragStart(screen.getByTestId('inv-slot-b1'));
    fireEvent.dragOver(screen.getByTestId('inv-slot-a1'));
    fireEvent.drop(screen.getByTestId('inv-slot-a1'));

    expect(screen.getByRole('option', { name: 'Sort: Custom' })).toBeTruthy();
    const resetBtn = screen.getByRole('button', { name: 'Reset order' });
    fireEvent.click(resetBtn);

    expect(screen.getByRole('option', { name: 'Sort: Default' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reset order' })).toBeNull();
    expect(window.localStorage.getItem('dnd-forge:inventory-order:pip')).toBeNull();
  });

  it('offers 1 / Half / All deposit pills in right-click menu for stacks > 1', () => {
    const onDeposit = vi.fn();
    render(
      <ContextMenuProvider>
        <InventoryHub
          mode="personal"
          characterName="Pip"
          items={[
            mkItem({ id: 'p5', name: 'Potion of Healing', category: 'gear', quantity: 5, entries: [], activities: [] }),
          ]}
          attunementCount={0}
          campaign={null}
          onToggleEquipped={vi.fn()}
          onToggleAttuned={vi.fn()}
          onUpdateQuantity={vi.fn()}
          onDepositToPartyStash={onDeposit}
        />
      </ContextMenuProvider>
    );

    fireEvent.contextMenu(screen.getByTestId('inv-slot-p5'), { clientX: 40, clientY: 40 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Half (2)' }));
    expect(onDeposit).toHaveBeenCalledWith('p5', 2);

    fireEvent.contextMenu(screen.getByTestId('inv-slot-p5'), { clientX: 40, clientY: 40 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'All (5)' }));
    expect(onDeposit).toHaveBeenCalledWith('p5', 5);
  });

  it('supports Custom split quantity prompt for depositing and claiming odd counts', () => {
    const onDeposit = vi.fn();
    const onClaim = vi.fn();
    const campaign = {
      partyLootGp: 50,
      partyStash: [
        mkItem({ id: 'arr-s', name: 'Arrows', category: 'gear', quantity: 10, entries: [], activities: [] }),
      ],
    } as unknown as CampaignRecord;

    render(
      <ContextMenuProvider>
        <InventoryHub
          mode="both"
          characterName="Pip"
          items={[
            mkItem({ id: 'arr-p', name: 'Arrows', category: 'gear', quantity: 20, entries: [], activities: [] }),
          ]}
          attunementCount={0}
          campaign={campaign}
          onToggleEquipped={vi.fn()}
          onToggleAttuned={vi.fn()}
          onUpdateQuantity={vi.fn()}
          onDepositToPartyStash={onDeposit}
          onClaimPartyStashItem={onClaim}
        />
      </ContextMenuProvider>
    );

    // Deposit custom count (3 of 20)
    fireEvent.contextMenu(screen.getByTestId('inv-slot-arr-p'), { clientX: 40, clientY: 40 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Custom…' }));
    const depositInput = screen.getByLabelText('Custom split quantity') as HTMLInputElement;
    fireEvent.change(depositInput, { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onDeposit).toHaveBeenCalledWith('arr-p', 3);
    expect(screen.queryByTestId('inv-split-prompt')).toBeNull();

    // Switch to Party Shared and claim Half (5) + Custom (4)
    fireEvent.click(screen.getByRole('button', { name: /Party Shared/ }));
    fireEvent.contextMenu(screen.getByTestId('inv-slot-arr-s'), { clientX: 40, clientY: 40 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Half (5)' }));
    expect(onClaim).toHaveBeenCalledWith('arr-s', 5);

    fireEvent.contextMenu(screen.getByTestId('inv-slot-arr-s'), { clientX: 40, clientY: 40 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Custom…' }));
    const claimInput = screen.getByLabelText('Custom split quantity') as HTMLInputElement;
    fireEvent.change(claimInput, { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Claim' }));
    expect(onClaim).toHaveBeenCalledWith('arr-s', 4);
  });

  it('renders inline -/+ quantity buttons on Party Shared list rows without triggering inspect', () => {
    const onInspect = vi.fn();
    const onUpdateStashQty = vi.fn();
    const campaign = {
      partyLootGp: 50,
      partyStash: [
        mkItem({ id: 'st-tor', name: 'Torch', category: 'gear', quantity: 3, entries: [], activities: [] }),
      ],
    } as unknown as CampaignRecord;

    render(
      <ContextMenuProvider>
        <InventoryHub
          mode="party"
          characterName="Pip"
          items={[]}
          attunementCount={0}
          campaign={campaign}
          defaultViewMode="list"
          onToggleEquipped={vi.fn()}
          onToggleAttuned={vi.fn()}
          onUpdateQuantity={vi.fn()}
          onUpdatePartyStashQuantity={onUpdateStashQty}
          onInspectItem={onInspect}
        />
      </ContextMenuProvider>
    );

    fireEvent.click(screen.getByLabelText('Decrease Torch quantity'));
    expect(onUpdateStashQty).toHaveBeenCalledWith('st-tor', -1);

    fireEvent.click(screen.getByLabelText('Increase Torch quantity'));
    expect(onUpdateStashQty).toHaveBeenCalledWith('st-tor', 1);
    expect(onInspect).not.toHaveBeenCalled();
  });
});
