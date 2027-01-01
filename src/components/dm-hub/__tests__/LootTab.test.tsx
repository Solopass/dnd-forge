// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LootTab } from '../LootTab';
import type { CampaignRecord, CampaignShop } from '../../../types/campaign';

const sampleShop: CampaignShop = {
  id: 'shop-1',
  name: 'Harbor Smithy',
  priceModPct: 10,
  items: [
    {
      id: 'it-1',
      name: 'Silvered Dagger',
      category: 'weapon',
      rarity: 'common',
      notes: 'Good against lycanthropes',
      priceGp: 100,
      stock: 1,
      restockTo: 5,
    },
    {
      id: 'it-2',
      name: 'Potion of Healing',
      category: 'potion',
      rarity: 'common',
      notes: 'Restores 2d4+2 HP',
      priceGp: 50,
      stock: 0,
    },
  ],
};

const sampleCampaign: CampaignRecord = {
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
  partyLootGp: 200,
  partyLootItems: [],
  packs: [],
  shops: [sampleShop],
  createdAt: '2026-12-30T00:00:00Z',
  entries: [],
};

describe('LootTab saved location shops', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('filters saved shop items by category and copies formatted price list', () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(
      <LootTab
        campaign={sampleCampaign}
        characterList={[]}
        activeCharacterName="Hero"
        activeCharacterGp={500}
        onDistributeGold={vi.fn()}
        onAddPartyLoot={vi.fn()}
        onBuyShopItem={vi.fn()}
        onUpsertShop={vi.fn()}
      />
    );

    const filterGroup = screen.getByRole('group', { name: 'Filter saved shop by category' });
    expect(filterGroup).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'weapon (1)' }));
    const savedCard = screen.getByTestId('saved-shops-card');
    expect(savedCard.textContent).toContain('Silvered Dagger');
    expect(savedCard.textContent).not.toContain('Potion of Healing');

    fireEvent.click(screen.getByTestId('shop-copy-price-list-btn'));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(
      'Harbor Smithy (+10% price mod)\n- Silvered Dagger (weapon): 110 GP [Stock: 1]'
    );
  });

  it('restocks items using per-item restockTo with default 3 fallback', () => {
    const onUpsertShop = vi.fn();
    render(
      <LootTab
        campaign={sampleCampaign}
        characterList={[]}
        activeCharacterName="Hero"
        activeCharacterGp={500}
        onDistributeGold={vi.fn()}
        onAddPartyLoot={vi.fn()}
        onBuyShopItem={vi.fn()}
        onUpsertShop={onUpsertShop}
      />
    );

    fireEvent.click(screen.getByTestId('shop-restock-all-btn'));
    expect(onUpsertShop).toHaveBeenCalledTimes(1);
    const updated = onUpsertShop.mock.calls[0]?.[0] as CampaignShop;
    expect(updated.items.find((x) => x.id === 'it-1')?.stock).toBe(5);
    expect(updated.items.find((x) => x.id === 'it-2')?.stock).toBe(3);
  });

  it('saves custom shop item with selected category', () => {
    const onUpsertShop = vi.fn();
    render(
      <LootTab
        campaign={sampleCampaign}
        characterList={[]}
        activeCharacterName="Hero"
        activeCharacterGp={500}
        onDistributeGold={vi.fn()}
        onAddPartyLoot={vi.fn()}
        onBuyShopItem={vi.fn()}
        onUpsertShop={onUpsertShop}
      />
    );

    fireEvent.change(screen.getByLabelText('Custom shop item name'), {
      target: { value: 'Antitoxin' },
    });
    fireEvent.change(screen.getByLabelText('Custom shop item category'), {
      target: { value: 'potion' },
    });
    fireEvent.click(screen.getByRole('button', { name: '+ Add Item' }));

    expect(onUpsertShop).toHaveBeenCalledTimes(1);
    const updated = onUpsertShop.mock.calls[0]?.[0] as CampaignShop;
    const added = updated.items.find((x) => x.name === 'Antitoxin');
    expect(added?.category).toBe('potion');
  });

  it('shows Copy failed when clipboard writeText rejects', async () => {
    const writeText = vi.fn(async () => {
      throw new Error('Permission denied');
    });
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(
      <LootTab
        campaign={sampleCampaign}
        characterList={[]}
        activeCharacterName="Hero"
        activeCharacterGp={500}
        onDistributeGold={vi.fn()}
        onAddPartyLoot={vi.fn()}
        onBuyShopItem={vi.fn()}
        onUpsertShop={vi.fn()}
      />
    );

    const btn = screen.getByTestId('shop-copy-price-list-btn');
    fireEvent.click(btn);
    expect(await screen.findByText('Copy failed')).toBeTruthy();
  });

  it('updates item restockTo via inline input and resets category filter on Delete Shop', () => {
    const onUpsertShop = vi.fn();
    const onDeleteShop = vi.fn();
    const secondShop: CampaignShop = {
      id: 'shop-2',
      name: 'Market Stall',
      priceModPct: 0,
      items: [
        {
          id: 'it-3',
          name: 'Rope',
          category: 'gear',
          rarity: 'common',
          notes: '50 ft hemp rope',
          priceGp: 1,
          stock: 4,
        },
      ],
    };
    const multiShopCampaign: CampaignRecord = {
      ...sampleCampaign,
      shops: [sampleShop, secondShop],
    };

    const { rerender } = render(
      <LootTab
        campaign={multiShopCampaign}
        characterList={[]}
        activeCharacterName="Hero"
        activeCharacterGp={500}
        onDistributeGold={vi.fn()}
        onAddPartyLoot={vi.fn()}
        onBuyShopItem={vi.fn()}
        onUpsertShop={onUpsertShop}
        onDeleteShop={onDeleteShop}
      />
    );

    fireEvent.change(screen.getByLabelText('Restock target for Potion of Healing'), {
      target: { value: '6' },
    });
    expect(onUpsertShop).toHaveBeenCalledTimes(1);
    const updatedShop = onUpsertShop.mock.calls[0]?.[0] as CampaignShop;
    expect(updatedShop.items.find((x) => x.id === 'it-2')?.restockTo).toBe(6);

    fireEvent.click(screen.getByRole('button', { name: 'potion (1)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete Shop' }));
    expect(onDeleteShop).toHaveBeenCalledWith('shop-1');

    rerender(
      <LootTab
        campaign={{ ...multiShopCampaign, shops: [secondShop] }}
        characterList={[]}
        activeCharacterName="Hero"
        activeCharacterGp={500}
        onDistributeGold={vi.fn()}
        onAddPartyLoot={vi.fn()}
        onBuyShopItem={vi.fn()}
        onUpsertShop={onUpsertShop}
        onDeleteShop={onDeleteShop}
      />
    );
    expect(screen.getByTestId('saved-shops-card').textContent).toContain('Rope');
  });

  it('selects initialShopId once, resets category filter, and calls onConsumeInitialShop', () => {
    const onConsumeInitialShop = vi.fn();
    const secondShop: CampaignShop = {
      id: 'shop-2',
      name: 'Market Stall',
      priceModPct: 0,
      items: [
        {
          id: 'it-3',
          name: 'Rope',
          category: 'gear',
          rarity: 'common',
          notes: '50 ft hemp rope',
          priceGp: 1,
          stock: 4,
        },
      ],
    };

    render(
      <LootTab
        campaign={{ ...sampleCampaign, shops: [sampleShop, secondShop] }}
        characterList={[]}
        activeCharacterName="Hero"
        activeCharacterGp={500}
        initialShopId={{ shopId: 'shop-2', nonce: 1 }}
        onConsumeInitialShop={onConsumeInitialShop}
        onDistributeGold={vi.fn()}
        onAddPartyLoot={vi.fn()}
        onBuyShopItem={vi.fn()}
        onUpsertShop={vi.fn()}
      />
    );

    expect(screen.getByTestId('saved-shops-card').textContent).toContain('Rope');
    expect(onConsumeInitialShop).toHaveBeenCalledTimes(1);
  });

  it('toggles Share Shop and Close Shop controls for Live Table trading', () => {
    const onShareShop = vi.fn();
    const onCloseSharedShop = vi.fn();
    const { rerender } = render(
      <LootTab
        campaign={sampleCampaign}
        characterList={[]}
        activeCharacterName="Hero"
        activeCharacterGp={500}
        onDistributeGold={vi.fn()}
        onAddPartyLoot={vi.fn()}
        onBuyShopItem={vi.fn()}
        onUpsertShop={vi.fn()}
        onShareShop={onShareShop}
        onCloseSharedShop={onCloseSharedShop}
        activeSharedShopId={null}
      />
    );

    fireEvent.click(screen.getByTestId('shop-share-live-btn'));
    expect(onShareShop).toHaveBeenCalledWith(sampleShop);

    rerender(
      <LootTab
        campaign={sampleCampaign}
        characterList={[]}
        activeCharacterName="Hero"
        activeCharacterGp={500}
        onDistributeGold={vi.fn()}
        onAddPartyLoot={vi.fn()}
        onBuyShopItem={vi.fn()}
        onUpsertShop={vi.fn()}
        onShareShop={onShareShop}
        onCloseSharedShop={onCloseSharedShop}
        activeSharedShopId={sampleShop.id}
      />
    );

    fireEvent.click(screen.getByTestId('shop-close-live-btn'));
    expect(onCloseSharedShop).toHaveBeenCalledTimes(1);
  });

  it('renders pending buy requests with Approve and Dismiss callbacks', () => {
    const onApproveShopRequest = vi.fn();
    const onDismissShopRequest = vi.fn();
    render(
      <LootTab
        campaign={sampleCampaign}
        characterList={[]}
        activeCharacterName="Hero"
        activeCharacterGp={500}
        onDistributeGold={vi.fn()}
        onAddPartyLoot={vi.fn()}
        onBuyShopItem={vi.fn()}
        onUpsertShop={vi.fn()}
        pendingShopRequests={[
          {
            id: 'req-1',
            senderId: 'p1',
            senderName: 'Bryn',
            shopId: 'shop-1',
            itemId: 'it-1',
            itemName: 'Silvered Dagger',
            priceGp: 110,
          },
        ]}
        onApproveShopRequest={onApproveShopRequest}
        onDismissShopRequest={onDismissShopRequest}
      />
    );

    expect(screen.getByTestId('shop-pending-requests').textContent).toContain('Bryn');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(onApproveShopRequest).toHaveBeenCalledWith('req-1');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onDismissShopRequest).toHaveBeenCalledWith('req-1');
  });
});
