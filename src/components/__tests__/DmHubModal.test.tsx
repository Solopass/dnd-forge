// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DmHubModal } from '../DmHubModal';
import type { CampaignRecord } from '../../types/campaign';
import type { CombatEncounterState } from '../../types/combat';

const campaign1: CampaignRecord = {
  id: 'camp-1',
  name: 'Saltmarsh',
  setting: 'Greyhawk',
  clock: {
    day: 1,
    hour: 9,
    minute: 0,
    calendarName: 'Harptos',
    weather: 'Clear',
    activeTimers: [],
  },
  partyXpTotal: 0,
  partyLootGp: 100,
  partyLootItems: [],
  packs: [],
  createdAt: '2026-12-30T00:00:00Z',
  entries: [
    {
      id: 'loc-1',
      category: 'location',
      title: 'Saltmarsh Harbor',
      summary: 'Fishing port',
      body: 'Smugglers cove nearby.',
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
    {
      id: 'shop-2',
      name: 'Market Stall',
      priceModPct: 0,
      items: [
        {
          id: 'it-1',
          name: 'Hempen Rope',
          category: 'gear',
          rarity: 'common',
          notes: '50 ft',
          priceGp: 1,
          stock: 2,
        },
      ],
    },
  ],
  worldMapPins: [
    {
      id: 'pin-1',
      xPct: 40,
      yPct: 50,
      label: 'Harbor Pin',
      kind: 'location',
      entryId: 'loc-1',
    },
  ],
};

const campaign2: CampaignRecord = {
  ...campaign1,
  id: 'camp-2',
  name: 'Strahd',
  entries: [],
  shops: [],
  worldMapPins: [],
};

const emptyEncounter: CombatEncounterState = {
  id: 'enc-1',
  name: 'Skirmish',
  round: 1,
  activeTurnIndex: 0,
  combatants: [],
  activeEffects: [],
  log: [],
  initiativeRolled: false,
};

function makeProps(overrides: Partial<Parameters<typeof DmHubModal>[0]> = {}) {
  return {
    isOpen: true,
    onClose: vi.fn(),
    campaign: campaign1,
    campaignList: [campaign1, campaign2],
    characterList: [],
    activeCharacterName: 'Brenna',
    activeCharacterGp: 50,
    encounter: emptyEncounter,
    onCreateCampaign: vi.fn(async () => undefined),
    onDeleteCampaign: vi.fn(async () => undefined),
    onUpsertEntry: vi.fn(),
    onDeleteEntry: vi.fn(),
    onAdvanceClock: vi.fn(),
    onAddTimer: vi.fn(),
    onSetWeather: vi.fn(),
    onAddPartyLoot: vi.fn(),
    onDistributeGold: vi.fn(async () => undefined),
    onBuyShopItem: vi.fn(() => true),
    onUpsertShop: vi.fn(),
    onDeleteShop: vi.fn(),
    onAwardXp: vi.fn(async () => undefined),
    onMilestoneLevelUp: vi.fn(async () => undefined),
    onRollExpression: vi.fn(),
    ...overrides,
  };
}

describe('DmHubModal', () => {
  afterEach(cleanup);

  it('forwards binderJump and calls onConsumeBinderJump on the Binder tab', () => {
    const onConsumeBinderJump = vi.fn();
    render(
      <DmHubModal
        {...makeProps({
          activeTab: 'binder',
          binderJump: { query: 'Saltmarsh Harbor', nonce: 1 },
          onConsumeBinderJump,
        })}
      />
    );

    expect((screen.getByLabelText('Search campaign binder') as HTMLInputElement).value).toBe('Saltmarsh Harbor');
    expect(onConsumeBinderJump).toHaveBeenCalledTimes(1);
  });

  it('forwards shopJump and calls onConsumeShopJump on the Loot tab', () => {
    const onConsumeShopJump = vi.fn();
    render(
      <DmHubModal
        {...makeProps({
          activeTab: 'loot',
          shopJump: { shopId: 'shop-2', nonce: 1 },
          onConsumeShopJump,
        })}
      />
    );

    expect(screen.getByTestId('saved-shops-card').textContent).toContain('Hempen Rope');
    expect(onConsumeShopJump).toHaveBeenCalledTimes(1);
  });

  it('forwards WorldMap pin cross-link actions to onJumpToBinder and onJumpToShop', () => {
    const onJumpToBinder = vi.fn();
    const onJumpToShop = vi.fn();
    render(
      <DmHubModal
        {...makeProps({
          activeTab: 'worldmap',
          onJumpToBinder,
          onJumpToShop,
        })}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Harbor Pin' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open in Binder' }));
    expect(onJumpToBinder).toHaveBeenCalledWith('Saltmarsh Harbor');

    fireEvent.click(screen.getByRole('button', { name: 'Open Linked Shop' }));
    expect(onJumpToShop).toHaveBeenCalledWith('shop-1');
  });

  it('handles campaign creation validation and two-step delete confirmation in Binder campaign bar', () => {
    const onCreateCampaign = vi.fn(async () => undefined);
    const onDeleteCampaign = vi.fn(async () => undefined);
    render(
      <DmHubModal
        {...makeProps({
          activeTab: 'binder',
          onCreateCampaign,
          onDeleteCampaign,
        })}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '+ New Campaign' }));
    expect(onCreateCampaign).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('New campaign name'), {
      target: { value: 'Eberron' },
    });
    fireEvent.click(screen.getByRole('button', { name: '+ New Campaign' }));
    expect(onCreateCampaign).toHaveBeenCalledWith('Eberron', 'Homebrew');

    fireEvent.click(screen.getByRole('button', { name: 'Del' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onDeleteCampaign).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Del' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Del' }));
    expect(onDeleteCampaign).toHaveBeenCalledWith('camp-1');
  });

  it('supports keyboard navigation and ARIA tabpanel linkage on the DM Hub tablist', () => {
    render(<DmHubModal {...makeProps()} />);
    const tablist = screen.getByRole('tablist', { name: 'DM Hub Sections' });
    const tabs = screen.getAllByRole('tab');
    expect(tabs.length).toBeGreaterThan(2);
    const activeTab = tabs.find((t) => t.getAttribute('aria-selected') === 'true')!;
    expect(activeTab.getAttribute('tabindex')).toBe('0');
    const panel = screen.getByRole('tabpanel');
    expect(panel.getAttribute('aria-labelledby')).toBe(activeTab.id);

    fireEvent.keyDown(tablist, { key: 'ArrowRight' });
    expect(screen.getAllByRole('tab').find((t) => t.getAttribute('aria-selected') === 'true')?.id).not.toBe(activeTab.id);

    fireEvent.keyDown(tablist, { key: 'End' });
    expect(tabs[tabs.length - 1]!.getAttribute('aria-selected')).toBe('true');

    fireEvent.keyDown(tablist, { key: 'Home' });
    expect(tabs[0]!.getAttribute('aria-selected')).toBe('true');
  });
});
