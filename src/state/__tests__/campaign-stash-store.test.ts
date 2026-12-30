// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useCampaignActions } from '../store/campaign';
import type { StoreCore } from '../store/core';
import type { CampaignRecord } from '../../types/campaign';
import type { RawCharacterState } from '../../types/character';
import type { CompendiumEntity } from '../../types/compendium';

const mkItem = (over: Partial<CompendiumEntity>): CompendiumEntity =>
  ({
    id: 'it-1',
    name: 'Arrows',
    source: 'PHB',
    ruleset: '2024',
    category: 'gear',
    quantity: 10,
    activities: [],
    entries: [],
    ...over,
  }) as CompendiumEntity;

function setupHarness(initialItems: CompendiumEntity[], initialStash: CompendiumEntity[] = []) {
  let currentChar = {
    id: 'char-1',
    name: 'Pip',
    ruleset: '2024',
    items: initialItems,
    currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
  } as unknown as RawCharacterState;

  let currentCampaign = {
    id: 'camp-1',
    name: 'Test Campaign',
    partyLootGp: 120,
    partyStash: initialStash,
  } as unknown as CampaignRecord;

  const broadcast = vi.fn();
  const appendLog = vi.fn();

  const core = {
    campaignList: [currentCampaign],
    setCampaign: vi.fn(),
    appendLog,
    setCampaignList: vi.fn(),
    campaign: currentCampaign,
    persistCampaign: (updater: (prev: CampaignRecord) => CampaignRecord) => {
      currentCampaign = updater(currentCampaign);
    },
    pushToast: vi.fn(),
    characterList: [currentChar],
    setCharacterList: vi.fn(),
    rawChar: currentChar,
    setRawChar: vi.fn(),
    persistCharacter: (updater: (prev: RawCharacterState) => RawCharacterState) => {
      currentChar = updater(currentChar);
    },
    setActiveSharedHandout: vi.fn(),
    liveSessionRef: {
      current: {
        senderId: 'sender-1',
        getState: () => ({ role: 'host' }),
        broadcast,
      },
    },
  } as unknown as StoreCore;

  const rendered = renderHook(() => useCampaignActions(core));

  return {
    result: rendered.result,
    getChar: () => currentChar,
    getCampaign: () => currentCampaign,
    broadcast,
    appendLog,
  };
}

describe('useCampaignActions party stash ref-sync & stack-splitting', () => {
  it('blocks rapid double-click deposit duplication via rawCharItemsRef and broadcasts latest stash', () => {
    const h = setupHarness([mkItem({ id: 'a1', name: 'Arrows', quantity: 5 })]);

    act(() => {
      h.result.current.depositItemToPartyStash('a1', 5);
      // Second rapid click before React re-renders must be a no-op.
      h.result.current.depositItemToPartyStash('a1', 5);
    });

    expect(h.getChar().items).toHaveLength(0);
    expect(h.getCampaign().partyStash).toHaveLength(1);
    expect(h.getCampaign().partyStash![0]!.quantity).toBe(5);
    expect(h.broadcast).toHaveBeenCalledTimes(1);
    expect(h.broadcast).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'party_stash_sync',
        partyLootGp: 120,
        partyStash: [expect.objectContaining({ name: 'Arrows', quantity: 5 })],
      })
    );
  });

  it('clamps non-finite, zero, and oversized deposit/claim counts', () => {
    const h = setupHarness([mkItem({ id: 'p1', name: 'Potion', quantity: 4 })]);

    act(() => {
      h.result.current.depositItemToPartyStash('p1', Number.NaN);
      h.result.current.depositItemToPartyStash('p1', 0);
      h.result.current.depositItemToPartyStash('p1', 99);
    });

    expect(h.getChar().items).toHaveLength(0);
    expect(h.getCampaign().partyStash![0]!.quantity).toBe(4);

    const stashId = h.getCampaign().partyStash![0]!.id;
    act(() => {
      h.result.current.claimPartyStashItem(stashId, Number.NaN);
      h.result.current.claimPartyStashItem(stashId, 99);
    });

    expect(h.getCampaign().partyStash).toHaveLength(0);
    expect(h.getChar().items[0]!.quantity).toBe(4);
  });

  it('allows same-tick claim followed immediately by re-deposit via synced rawCharItemsRef', () => {
    const h = setupHarness([], [mkItem({ id: 'st-1', name: 'Torches', quantity: 6 })]);

    act(() => {
      h.result.current.claimPartyStashItem('st-1', 4);
      const claimedId = h.getChar().items[0]!.id;
      h.result.current.depositItemToPartyStash(claimedId, 2);
    });

    expect(h.getChar().items[0]!.quantity).toBe(2);
    expect(h.getCampaign().partyStash![0]!.quantity).toBe(4);
    expect(h.broadcast).toHaveBeenCalledTimes(2);
    expect(h.broadcast.mock.calls[1]![0].partyStash[0].quantity).toBe(4);
  });

  it('supports updatePartyStashQuantity for increment, decrement, and removal at zero', () => {
    const h = setupHarness([], [mkItem({ id: 'st-r', name: 'Rations', quantity: 2 })]);

    act(() => {
      h.result.current.updatePartyStashQuantity('st-r', 3);
    });
    expect(h.getCampaign().partyStash![0]!.quantity).toBe(5);

    act(() => {
      h.result.current.updatePartyStashQuantity('st-r', -5);
    });
    expect(h.getCampaign().partyStash).toHaveLength(0);
    expect(h.broadcast).toHaveBeenCalledTimes(2);
  });
});
