// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { WorldMapTab } from '../WorldMapTab';
import type { CampaignRecord } from '../../../types/campaign';

const baseCampaign: CampaignRecord = {
  id: 'camp-1',
  name: 'Test Campaign',
  setting: 'Forgotten Realms',
  clock: {
    day: 1,
    hour: 9,
    minute: 0,
    calendarName: 'Harptos',
    weather: 'Clear',
    activeTimers: [],
  },
  partyXpTotal: 0,
  partyLootGp: 0,
  partyLootItems: [],
  packs: [],
  createdAt: '2026-12-30T00:00:00Z',
  entries: [
    {
      id: 'loc-1',
      category: 'location',
      title: 'Saltmarsh Harbor',
      summary: 'Bustling fishing port',
      body: 'Home to smugglers and merchants.',
      tags: [],
      status: 'active',
      pinned: false,
      updatedAt: '2026-12-30T00:00:00Z',
    },
  ],
  shops: [
    {
      id: 'shop-1',
      name: 'Harbor Smithy',
      locationEntryId: 'loc-1',
      priceModPct: 0,
      items: [],
    },
  ],
  worldMapPins: [
    {
      id: 'pin-1',
      xPct: 30,
      yPct: 40,
      label: 'Saltmarsh',
      kind: 'location',
      entryId: 'loc-1',
    },
  ],
};

describe('WorldMapTab cross-links', () => {
  afterEach(cleanup);

  it('opens linked Binder entry and linked shop from the selected pin card', () => {
    const onJumpToBinder = vi.fn();
    const onJumpToShop = vi.fn();

    render(
      <WorldMapTab
        campaign={baseCampaign}
        onJumpToBinder={onJumpToBinder}
        onJumpToShop={onJumpToShop}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Saltmarsh' }));
    expect(screen.getByText(/Linked Binder Note:/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Open in Binder' }));
    expect(onJumpToBinder).toHaveBeenCalledWith('Saltmarsh Harbor');

    fireEvent.click(screen.getByRole('button', { name: 'Open Linked Shop' }));
    expect(onJumpToShop).toHaveBeenCalledWith('shop-1');
  });

  it('renders pills for multiple linked shops on the same location', () => {
    const onJumpToShop = vi.fn();
    const multiShopCampaign: CampaignRecord = {
      ...baseCampaign,
      shops: [
        { id: 'shop-1', name: 'Harbor Smithy', locationEntryId: 'loc-1', priceModPct: 0, items: [] },
        { id: 'shop-2', name: 'Dockside Apothecary', locationEntryId: 'loc-1', priceModPct: 0, items: [] },
      ],
    };

    render(<WorldMapTab campaign={multiShopCampaign} onJumpToShop={onJumpToShop} />);
    fireEvent.click(screen.getByRole('button', { name: 'Saltmarsh' }));

    expect(screen.queryByRole('button', { name: 'Open Linked Shop' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Dockside Apothecary' }));
    expect(onJumpToShop).toHaveBeenCalledWith('shop-2');
  });
});
