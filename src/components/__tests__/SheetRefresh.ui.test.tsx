// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { InventoryHub } from '../InventoryHub';
import { SheetRefreshProvider } from '../SheetRefreshContext';
import type { CompendiumEntity } from '../../types/compendium';

afterEach(cleanup);

const item = (id: string, name: string): CompendiumEntity => ({
  id,
  name,
  source: 'Test',
  ruleset: '2014',
  category: 'gear',
  entries: ['x'],
  activities: [],
});

const hub = (items: CompendiumEntity[]) => (
  <InventoryHub
    mode="personal"
    characterName="Hero"
    items={items}
    attunementCount={0}
    campaign={null}
    onToggleEquipped={() => {}}
    onToggleAttuned={() => {}}
    onUpdateQuantity={() => {}}
    defaultViewMode="list"
  />
);

describe('sheet refresh in the inventory', () => {
  it('shows the badge and Update all when items differ, and calls refresh', () => {
    const refresh = vi.fn(() => 1);
    render(
      <SheetRefreshProvider updates={[{ itemId: 'a-1', entityId: 'a', changes: [] }]} refresh={refresh}>
        {hub([item('a-1', 'Stale Rope'), item('b-1', 'Fresh Lamp')])}
      </SheetRefreshProvider>
    );
    expect(screen.getAllByText('Update available')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Update all (1)' }));
    expect(refresh).toHaveBeenCalledWith();
  });

  it('shows nothing without the provider or without differences', () => {
    render(hub([item('a-1', 'Stale Rope')]));
    expect(screen.queryByText('Update available')).toBeNull();
    cleanup();
    render(<SheetRefreshProvider updates={[]} refresh={() => 0}>{hub([item('a-1', 'Stale Rope')])}</SheetRefreshProvider>);
    expect(screen.queryByRole('button', { name: /Update all/ })).toBeNull();
  });
});
