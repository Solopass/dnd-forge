// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useAppUiState } from '../useAppUiState';
import type { SheetStore } from '../types';

function makeStore(): SheetStore {
  return {
    consoleLines: [],
    liveStatus: { role: 'dm' },
    encounter: { combatants: [], round: 1, activeTurnIndex: 0 },
    rawChar: { id: 'pc-1', name: 'Brenna', classes: [{ className: 'Fighter', level: 3, hitDie: 10 }] },
    sheet: { totalLevel: 3, classes: [{ className: 'Fighter', level: 3 }] },
    switchCharacter: vi.fn(async () => undefined),
    appendLog: vi.fn(),
  } as unknown as SheetStore;
}

describe('useAppUiState', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('uses monotonic nonces for jumpToBinderEntry and clears cleanly via clearBinderJump', () => {
    const store = makeStore();
    const { result, rerender } = renderHook(() => useAppUiState(store));
    const initialClearRef = result.current.clearBinderJump;
    const initialJumpRef = result.current.jumpToBinderEntry;

    act(() => {
      result.current.jumpToBinderEntry('Elara');
    });
    expect(result.current.dmSection).toBe('binder');
    expect(result.current.binderJump).toEqual({ query: 'Elara', nonce: 1 });

    act(() => {
      result.current.jumpToBinderEntry('Vex');
    });
    expect(result.current.binderJump).toEqual({ query: 'Vex', nonce: 2 });

    rerender();
    expect(result.current.clearBinderJump).toBe(initialClearRef);
    expect(result.current.jumpToBinderEntry).toBe(initialJumpRef);

    act(() => {
      result.current.clearBinderJump();
    });
    expect(result.current.binderJump).toBeNull();
  });

  it('uses monotonic nonces for jumpToShop and switches dmSection to loot', () => {
    const store = makeStore();
    const { result } = renderHook(() => useAppUiState(store));

    act(() => {
      result.current.jumpToShop('shop-1');
    });
    expect(result.current.dmSection).toBe('loot');
    expect(result.current.shopJump).toEqual({ shopId: 'shop-1', nonce: 1 });

    act(() => {
      result.current.jumpToShop('shop-2');
    });
    expect(result.current.shopJump).toEqual({ shopId: 'shop-2', nonce: 2 });

    act(() => {
      result.current.clearShopJump();
    });
    expect(result.current.shopJump).toBeNull();
  });

  it('persists table role changes in localStorage', () => {
    const store = makeStore();
    const { result } = renderHook(() => useAppUiState(store));

    act(() => {
      result.current.setTableRolePersisted('dm');
    });
    expect(localStorage.getItem('dnd-forge-table-role')).toBe('dm');
    expect(result.current.isPlayerRole).toBe(false);
  });
});
