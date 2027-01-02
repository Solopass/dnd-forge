import { BreakdownTrigger } from './sheet/StatBreakdown';
import { itemInactiveNote } from '../engine/item-notes';
import type { StatBreakdown } from '../types/breakdown';
import React, { useEffect, useMemo, useState } from 'react';
import { CampaignRecord } from '../types/campaign';
import { RawCharacterState } from '../types/character';
import { CompendiumEntity, ItemCategory } from '../types/compendium';
import { carryLevelLabel, CarryLoad } from '../engine/encumbrance';
import { displayItemName } from '../engine/magic-variants';
import { defaultIconForEntity } from '../engine/icon-catalog';
import { EntityImage } from './EntityImage';
import { handleContextMenuKey, useContextMenu } from './ContextMenuProvider';
import { copyToClipboard, type ContextMenuItem } from './ContextMenu';
import { useSheetRefresh } from './SheetRefreshContext';
import { handleInspectRowClick, inspectRowClass } from './sheet/inspect-row';
import { InventoryGrid } from './inventory/InventoryGrid';

export type InventoryViewMode = 'grid' | 'list';
export type InventorySortKey = 'default' | 'name' | 'equipped' | 'weight' | 'qty' | 'category';

interface InventoryHubProps {
  mode: 'personal' | 'party' | 'both';
  characterName: string;
  items: CompendiumEntity[];
  currency?: RawCharacterState['currency'];
  attunementCount: number;
  /** Carry weight under the encumbrance house rule; omitted or rule 'off' hides the readout. */
  carry?: CarryLoad;
  /** Where the carrying capacity comes from (a card on the load badge). */
  carryBreakdown?: StatBreakdown;
  campaign: CampaignRecord | null;
  onToggleEquipped: (id: string) => void;
  onToggleAttuned: (id: string) => void;
  onUpdateQuantity: (id: string, delta: number) => void;
  onUpdateContainer?: (id: string, container: string) => void;
  onUpdateCurrency?: (coin: 'cp' | 'sp' | 'ep' | 'gp' | 'pp', value: number) => void;
  onSimplifyCurrency?: () => void;
  onDepositToPartyStash?: (id: string, amount?: number) => void;
  onClaimPartyStashItem?: (stashId: string, amount?: number) => void;
  onUpdatePartyStashQuantity?: (stashId: string, delta: number) => void;
  onAddPartyStashItem?: (name: string, category: ItemCategory, quantity: number) => void;
  onInspectItem?: (itemId: string) => void;
  inspectedItemId?: string | null;
  onOpenGearDrawer?: () => void;
  onOpenCompendium?: (category: ItemCategory) => void;
  /** Initial Grid vs List layout (defaults to saved preference, or 'grid'). */
  defaultViewMode?: InventoryViewMode;
}

const CONTAINERS = ['All', 'Equipped', 'Carried', 'Backpack', 'Bag of Holding', 'Pouch'] as const;
const CONTAINER_CHOICES: Array<{ label: string; value: string }> = [
  { label: 'Carried', value: '' },
  { label: 'Backpack', value: 'Backpack' },
  { label: 'Bag of Holding', value: 'Bag of Holding' },
  { label: 'Pouch', value: 'Pouch' },
];
const COINS = ['pp', 'gp', 'ep', 'sp', 'cp'] as const;
const VIEW_MODE_KEY = 'dnd-forge:inventory-view';
const SORT_KEY = 'dnd-forge:inventory-sort';
const PARTY_ORDER_KEY = 'dnd-forge:party-stash-order';

function personalOrderKey(characterName: string): string {
  return `dnd-forge:inventory-order:${characterName.trim().toLowerCase() || 'default'}`;
}

function readInitialViewMode(fallback?: InventoryViewMode): InventoryViewMode {
  if (fallback) return fallback;
  try {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem(VIEW_MODE_KEY) : null;
    if (saved === 'list' || saved === 'grid') return saved;
  } catch {
    // Ignore storage access errors in restricted contexts.
  }
  return 'grid';
}

function readInitialSortKey(): InventorySortKey {
  try {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem(SORT_KEY) : null;
    if (
      saved === 'default' ||
      saved === 'name' ||
      saved === 'equipped' ||
      saved === 'weight' ||
      saved === 'qty' ||
      saved === 'category'
    ) {
      return saved;
    }
  } catch {
    // Ignore storage access errors.
  }
  return 'default';
}

function readStoredOrder(key: string): string[] {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeStoredOrder(key: string, ids: string[]): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    // Ignore storage access errors.
  }
}

function applySlotOrder(list: CompendiumEntity[], orderIds: string[]): CompendiumEntity[] {
  if (orderIds.length === 0) return list;
  const rank = new Map(orderIds.map((id, idx) => [id, idx]));
  return [...list].sort((a, b) => {
    const rA = rank.get(a.id);
    const rB = rank.get(b.id);
    if (rA !== undefined && rB !== undefined) return rA - rB;
    if (rA !== undefined) return -1;
    if (rB !== undefined) return 1;
    return 0;
  });
}

function moveItemId(currentIds: string[], sourceId: string, targetId: string): string[] {
  const from = currentIds.indexOf(sourceId);
  const to = currentIds.indexOf(targetId);
  if (from === -1 || to === -1 || from === to) return currentIds;
  const next = [...currentIds];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved!);
  return next;
}

function sortItems(list: CompendiumEntity[], sortBy: InventorySortKey, customOrder: string[]): CompendiumEntity[] {
  if (sortBy === 'default') return applySlotOrder(list, customOrder);
  const copy = [...list];
  copy.sort((a, b) => {
    switch (sortBy) {
      case 'name':
        return displayItemName(a).localeCompare(displayItemName(b));
      case 'equipped': {
        const eqDiff = Number(Boolean(b.equipped)) - Number(Boolean(a.equipped));
        return eqDiff !== 0 ? eqDiff : displayItemName(a).localeCompare(displayItemName(b));
      }
      case 'weight': {
        const wA = (a.weight ?? 0) * (a.quantity ?? 1);
        const wB = (b.weight ?? 0) * (b.quantity ?? 1);
        return wB - wA || displayItemName(a).localeCompare(displayItemName(b));
      }
      case 'qty': {
        const qDiff = (b.quantity ?? 1) - (a.quantity ?? 1);
        return qDiff !== 0 ? qDiff : displayItemName(a).localeCompare(displayItemName(b));
      }
      case 'category': {
        const cDiff = a.category.localeCompare(b.category);
        return cDiff !== 0 ? cDiff : displayItemName(a).localeCompare(displayItemName(b));
      }
    }
  });
  return copy;
}

function containerDropValue(pill: (typeof CONTAINERS)[number]): string | null {
  if (pill === 'All' || pill === 'Equipped') return null;
  return pill === 'Carried' ? '' : pill;
}

export const InventoryHub: React.FC<InventoryHubProps> = ({
  mode,
  characterName,
  items,
  currency,
  attunementCount,
  carry,
  carryBreakdown,
  campaign,
  onToggleEquipped,
  onToggleAttuned,
  onUpdateQuantity,
  onUpdateContainer,
  onUpdateCurrency,
  onSimplifyCurrency,
  onDepositToPartyStash,
  onClaimPartyStashItem,
  onUpdatePartyStashQuantity,
  onAddPartyStashItem,
  onOpenGearDrawer,
  onInspectItem,
  inspectedItemId,
  onOpenCompendium,
  defaultViewMode,
}) => {
  const [activeView, setActiveView] = useState<'personal' | 'party'>(
    mode === 'party' ? 'party' : 'personal'
  );
  const [viewMode, setViewModeState] = useState<InventoryViewMode>(() => readInitialViewMode(defaultViewMode));
  const [sortBy, setSortByState] = useState<InventorySortKey>(readInitialSortKey);
  const [personalSearch, setPersonalSearch] = useState('');
  const [partySearch, setPartySearch] = useState('');
  const [containerFilter, setContainerFilter] = useState<string>('All');
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [stashName, setStashName] = useState('');
  const [stashQty, setStashQty] = useState(1);
  const [splitPrompt, setSplitPrompt] = useState<{
    mode: 'deposit' | 'claim';
    itemId: string;
    name: string;
    max: number;
    qty: string;
  } | null>(null);

  const pOrderKey = personalOrderKey(characterName);
  const [personalOrder, setPersonalOrder] = useState<string[]>(() => readStoredOrder(pOrderKey));
  const [partyOrder, setPartyOrder] = useState<string[]>(() => readStoredOrder(PARTY_ORDER_KEY));

  useEffect(() => {
    setPersonalOrder(readStoredOrder(pOrderKey));
  }, [pOrderKey]);

  useEffect(() => {
    setSplitPrompt(null);
  }, [activeView, pOrderKey]);

  const setViewMode = (next: InventoryViewMode) => {
    setViewModeState(next);
    try {
      window.localStorage.setItem(VIEW_MODE_KEY, next);
    } catch {
      // Ignore storage access errors.
    }
  };

  const setSortBy = (next: InventorySortKey) => {
    setSortByState(next);
    try {
      window.localStorage.setItem(SORT_KEY, next);
    } catch {
      // Ignore storage access errors.
    }
  };

  const contextMenu = useContextMenu();
  const refreshApi = useSheetRefresh();
  const staleIds = new Set((refreshApi?.updates ?? []).map((u) => u.itemId));
  const staleCount = items.filter((i) => staleIds.has(i.id)).length;
  const view = mode === 'both' ? activeView : mode;
  const rawCoins = currency ?? { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
  const safeCoin = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);
  const coins = {
    cp: safeCoin(rawCoins.cp),
    sp: safeCoin(rawCoins.sp),
    ep: safeCoin(rawCoins.ep),
    gp: safeCoin(rawCoins.gp),
    pp: safeCoin(rawCoins.pp),
  };
  const totalGpValue =
    coins.pp * 10 + coins.gp + coins.ep * 0.5 + coins.sp * 0.1 + coins.cp * 0.01;

  const gearItems = items.filter(
    (i) =>
      i.category === 'weapon' ||
      i.category === 'armor' ||
      i.category === 'shield' ||
      i.category === 'gear'
  );

  const personalQuery = personalSearch.trim().toLowerCase();
  const partyQuery = partySearch.trim().toLowerCase();

  const filteredPersonal = useMemo(() => {
    const byContainer = gearItems.filter((item) => {
      if (containerFilter === 'All') return true;
      if (containerFilter === 'Equipped') return Boolean(item.equipped);
      if (containerFilter === 'Carried') return !item.container;
      return item.container === containerFilter;
    });
    const byQuery = personalQuery
      ? byContainer.filter((item) => {
          const name = displayItemName(item).toLowerCase();
          return (
            name.includes(personalQuery) ||
            item.category.toLowerCase().includes(personalQuery) ||
            (item.container ?? '').toLowerCase().includes(personalQuery)
          );
        })
      : byContainer;
    return sortItems(byQuery, sortBy, personalOrder);
  }, [gearItems, containerFilter, personalQuery, sortBy, personalOrder]);

  const partyStash = campaign?.partyStash ?? [];
  const filteredPartyStash = useMemo(() => {
    const byQuery = partyQuery
      ? partyStash.filter((item) => {
          const name = displayItemName(item).toLowerCase();
          return (
            name.includes(partyQuery) ||
            item.category.toLowerCase().includes(partyQuery)
          );
        })
      : partyStash;
    return sortItems(byQuery, sortBy, partyOrder);
  }, [partyStash, partyQuery, sortBy, partyOrder]);

  const handleReorderPersonal = (sourceId: string, targetId: string) => {
    if (sortBy !== 'default') return;
    const baseOrder = sortItems(gearItems, 'default', personalOrder).map((it) => it.id);
    const nextOrder = moveItemId(baseOrder, sourceId, targetId);
    setPersonalOrder(nextOrder);
    writeStoredOrder(pOrderKey, nextOrder);
  };

  const handleReorderParty = (sourceId: string, targetId: string) => {
    if (sortBy !== 'default') return;
    const baseOrder = sortItems(partyStash, 'default', partyOrder).map((it) => it.id);
    const nextOrder = moveItemId(baseOrder, sourceId, targetId);
    setPartyOrder(nextOrder);
    writeStoredOrder(PARTY_ORDER_KEY, nextOrder);
  };

  const buildPersonalItemMenu = (item: CompendiumEntity): ContextMenuItem[] => {
    const itemsList: ContextMenuItem[] = [
      { key: 'g-item', group: displayItemName(item) },
    ];
    if (onInspectItem) {
      itemsList.push({
        key: 'inspect',
        label: 'Inspect item',
        onSelect: () => onInspectItem(item.id),
      });
    }
    itemsList.push({
      key: 'equip',
      label: item.equipped ? 'Unequip' : 'Equip',
      onSelect: () => onToggleEquipped(item.id),
    });
    if (item.requiresAttunement) {
      itemsList.push({
        key: 'attune',
        label: item.attuned ? 'Unattune' : 'Attune',
        onSelect: () => onToggleAttuned(item.id),
      });
    }
    itemsList.push({
      key: 'qty',
      label: `Quantity (×${item.quantity ?? 1})`,
      pills: [
        { key: 'qty-m1', label: '−1', onSelect: () => onUpdateQuantity(item.id, -1) },
        { key: 'qty-p1', label: '+1', onSelect: () => onUpdateQuantity(item.id, 1) },
        { key: 'qty-p5', label: '+5', onSelect: () => onUpdateQuantity(item.id, 5) },
      ],
    });
    if (onUpdateContainer) {
      const currentContainer = item.container ?? '';
      itemsList.push({
        key: 'container',
        label: 'Move to',
        closeOnSelect: true,
        pills: CONTAINER_CHOICES.map((c) => ({
          key: `ctr-${c.value || 'carried'}`,
          label: c.label,
          active: currentContainer === c.value,
          onSelect: () => onUpdateContainer(item.id, c.value),
        })),
      });
    }
    if (staleIds.has(item.id) && refreshApi) {
      itemsList.push({
        key: 'refresh',
        label: 'Update from compendium',
        onSelect: () => refreshApi.refresh([item.id]),
      });
    }
    if (onDepositToPartyStash) {
      const stackQty = item.quantity ?? 1;
      if (stackQty > 1) {
        const halfQty = Math.max(1, Math.floor(stackQty / 2));
        itemsList.push({
          key: 'deposit',
          label: 'Send to party stash',
          closeOnSelect: true,
          pills: [
            { key: 'dep-1', label: '1', onSelect: () => onDepositToPartyStash(item.id, 1) },
            ...(halfQty > 1 && halfQty < stackQty
              ? [{ key: 'dep-half', label: `Half (${halfQty})`, onSelect: () => onDepositToPartyStash(item.id, halfQty) }]
              : []),
            { key: 'dep-all', label: `All (${stackQty})`, onSelect: () => onDepositToPartyStash(item.id, stackQty) },
            {
              key: 'dep-custom',
              label: 'Custom…',
              onSelect: () =>
                setSplitPrompt({
                  mode: 'deposit',
                  itemId: item.id,
                  name: displayItemName(item),
                  max: stackQty,
                  qty: String(halfQty),
                }),
            },
          ],
        });
      } else {
        itemsList.push({
          key: 'deposit',
          label: 'Send 1 to party stash',
          onSelect: () => onDepositToPartyStash(item.id, 1),
        });
      }
    }
    itemsList.push({
      key: 'copy',
      label: 'Copy name',
      onSelect: () => copyToClipboard(displayItemName(item)),
    });
    return itemsList;
  };

  const buildPartyItemMenu = (item: CompendiumEntity): ContextMenuItem[] => {
    const itemsList: ContextMenuItem[] = [
      { key: 'g-stash', group: `${displayItemName(item)} (×${item.quantity ?? 1})` },
    ];
    if (onClaimPartyStashItem) {
      const stackQty = item.quantity ?? 1;
      if (stackQty > 1) {
        const halfQty = Math.max(1, Math.floor(stackQty / 2));
        itemsList.push({
          key: 'claim',
          label: `Claim → ${characterName}`,
          closeOnSelect: true,
          pills: [
            { key: 'clm-1', label: '1', onSelect: () => onClaimPartyStashItem(item.id, 1) },
            ...(halfQty > 1 && halfQty < stackQty
              ? [{ key: 'clm-half', label: `Half (${halfQty})`, onSelect: () => onClaimPartyStashItem(item.id, halfQty) }]
              : []),
            { key: 'clm-all', label: `All (${stackQty})`, onSelect: () => onClaimPartyStashItem(item.id, stackQty) },
            {
              key: 'clm-custom',
              label: 'Custom…',
              onSelect: () =>
                setSplitPrompt({
                  mode: 'claim',
                  itemId: item.id,
                  name: displayItemName(item),
                  max: stackQty,
                  qty: String(halfQty),
                }),
            },
          ],
        });
      } else {
        itemsList.push({
          key: 'claim',
          label: `Claim 1 → ${characterName}`,
          onSelect: () => onClaimPartyStashItem(item.id, 1),
        });
      }
    }
    if (onInspectItem) {
      itemsList.push({
        key: 'inspect',
        label: 'Inspect item',
        onSelect: () => onInspectItem(item.id),
      });
    }
    itemsList.push({
      key: 'copy',
      label: 'Copy name',
      onSelect: () => copyToClipboard(displayItemName(item)),
    });
    return itemsList;
  };

  const readDroppedItemId = (e: React.DragEvent): string | null => {
    let id: string | null = null;
    try {
      const fromTransfer = e.dataTransfer?.getData('text/plain');
      if (fromTransfer) id = fromTransfer;
    } catch {
      // Ignore synthetic events without dataTransfer.
    }
    id = id ?? draggingItemId;
    return id && gearItems.some((it) => it.id === id) ? id : null;
  };

  const viewToggle = (
    <div className="inv-view-toggle" role="group" aria-label="Inventory layout">
      <button
        type="button"
        className={`pill ${viewMode === 'grid' ? 'active' : ''}`}
        aria-pressed={viewMode === 'grid'}
        onClick={() => setViewMode('grid')}
      >
        Grid
      </button>
      <button
        type="button"
        className={`pill ${viewMode === 'list' ? 'active' : ''}`}
        aria-pressed={viewMode === 'list'}
        onClick={() => setViewMode('list')}
      >
        List
      </button>
    </div>
  );

  const activeSearch = view === 'party' ? partySearch : personalSearch;
  const setActiveSearch = view === 'party' ? setPartySearch : setPersonalSearch;

  const activeOrder = view === 'party' ? partyOrder : personalOrder;
  const hasCustomOrder = activeOrder.length > 0;
  const resetActiveOrder = () => {
    if (view === 'party') {
      setPartyOrder([]);
      try {
        window.localStorage.removeItem(PARTY_ORDER_KEY);
      } catch {
        // Ignore storage access errors.
      }
    } else {
      setPersonalOrder([]);
      try {
        window.localStorage.removeItem(pOrderKey);
      } catch {
        // Ignore storage access errors.
      }
    }
  };

  const filterBar = (
    <div className="inv-filter-bar">
      <div className="inv-search-wrap">
        <input
          type="search"
          className="forge-input inv-search-input"
          aria-label={view === 'party' ? 'Filter party stash' : 'Filter inventory'}
          placeholder={view === 'party' ? 'Filter party stash…' : 'Filter items…'}
          value={activeSearch}
          onChange={(e) => setActiveSearch(e.target.value)}
        />
        {activeSearch && (
          <button
            type="button"
            className="inv-search-clear"
            aria-label="Clear item filter"
            onClick={() => setActiveSearch('')}
          >
            ×
          </button>
        )}
      </div>
      <select
        aria-label="Sort inventory"
        className="forge-input inv-sort-select"
        value={sortBy}
        onChange={(e) => setSortBy(e.target.value as InventorySortKey)}
      >
        <option value="default">{hasCustomOrder ? 'Sort: Custom' : 'Sort: Default'}</option>
        <option value="name">Sort: Name</option>
        <option value="equipped">Sort: Equipped</option>
        <option value="weight">Sort: Weight</option>
        <option value="qty">Sort: Quantity</option>
        <option value="category">Sort: Category</option>
      </select>
      {hasCustomOrder && (
        <button
          type="button"
          className="btn inv-btn-xs"
          onClick={resetActiveOrder}
          title="Clear saved drag-and-drop slot order"
        >
          Reset order
        </button>
      )}
      {viewToggle}
    </div>
  );

  const splitPromptBar = splitPrompt && (
    <form
      className="subpanel forge-row wrap gap-2"
      data-testid="inv-split-prompt"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setSplitPrompt(null);
        }
      }}
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = Number.parseInt(splitPrompt.qty, 10);
        const clamped = Math.min(Math.max(1, Number.isFinite(parsed) ? parsed : 1), splitPrompt.max);
        if (splitPrompt.mode === 'deposit' && onDepositToPartyStash) {
          onDepositToPartyStash(splitPrompt.itemId, clamped);
        } else if (splitPrompt.mode === 'claim' && onClaimPartyStashItem) {
          onClaimPartyStashItem(splitPrompt.itemId, clamped);
        }
        setSplitPrompt(null);
      }}
    >
      <span className="text-sm">
        {splitPrompt.mode === 'deposit' ? 'Send' : 'Claim'} <strong>{splitPrompt.name}</strong> (max {splitPrompt.max})
      </span>
      <input
        type="number"
        min={1}
        max={splitPrompt.max}
        aria-label="Custom split quantity"
        className="forge-input tabular inv-stash-qty"
        value={splitPrompt.qty}
        onChange={(e) => {
          const val = e.target.value;
          setSplitPrompt((prev) => (prev ? { ...prev, qty: val } : null));
        }}
      />
      <button type="submit" className="btn btn-primary inv-btn-xs">
        {splitPrompt.mode === 'deposit' ? 'Send' : 'Claim'}
      </button>
      <button type="button" className="btn inv-btn-xs" onClick={() => setSplitPrompt(null)}>
        Cancel
      </button>
    </form>
  );

  const personalEmptyMsg = personalQuery
    ? `No items matching "${personalSearch.trim()}" in ${containerFilter}.`
    : `No items in ${containerFilter}.`;

  const partyEmptyMsg = partyQuery
    ? `No party stash items matching "${partySearch.trim()}".`
    : 'Party Shared Inventory is empty. Deposit items from your inventory or add shared loot above.';

  const personalHoverHint = onInspectItem
    ? 'Click: Inspect · Shift+Click/E: Equip · Drag: Move · Right-click: Actions'
    : 'Shift+Click/E: Equip · Drag: Move · Right-click: Actions';

  const partyHoverHint = onInspectItem
    ? 'Click: Inspect · Drag: Reorder · Right-click: Actions'
    : onClaimPartyStashItem
      ? 'Click: Claim 1 · Drag: Reorder · Right-click: Actions'
      : 'Drag: Reorder · Right-click: Actions';

  return (
    <div className="forge-stack">
      {mode === 'both' && (
        <div className="forge-row-between wrap gap-2">
          <div className="pill-row">
            <button
              type="button"
              className={`pill ${view === 'personal' ? 'active' : ''}`}
              aria-pressed={view === 'personal'}
              onClick={() => setActiveView('personal')}
            >
              My Inventory ({gearItems.length})
            </button>
            <button
              type="button"
              className={`pill ${view === 'party' ? 'active' : ''} ${dropTarget === 'party-tab' ? 'inv-drop-target' : ''}`}
              aria-pressed={view === 'party'}
              onClick={() => setActiveView('party')}
              onDragOver={
                onDepositToPartyStash
                  ? (e) => {
                      if (!draggingItemId) return;
                      e.preventDefault();
                      setDropTarget('party-tab');
                    }
                  : undefined
              }
              onDragLeave={() => {
                if (dropTarget === 'party-tab') setDropTarget(null);
              }}
              onDrop={
                onDepositToPartyStash
                  ? (e) => {
                      e.preventDefault();
                      setDropTarget(null);
                      const id = readDroppedItemId(e);
                      if (id) onDepositToPartyStash(id);
                      setDraggingItemId(null);
                    }
                  : undefined
              }
              title={onDepositToPartyStash ? 'Switch to Party Shared (or drop an item here to send 1)' : undefined}
            >
              Party Shared ({partyStash.length})
            </button>
          </div>
          {onOpenGearDrawer && (
            <button type="button" className="btn btn-info" onClick={onOpenGearDrawer}>
              Full Gear Drawer
            </button>
          )}
        </div>
      )}

      {view === 'personal' && (
        <div className="forge-stack">
          <div className="forge-row-between wrap gap-2">
            <div className="pill-row tabular text-sm">
              <span className="badge">Attuned {attunementCount}/3</span>
              <span className="badge">Purse {totalGpValue.toFixed(1)} gp</span>
              {carry && carry.rule !== 'off' && (
                <BreakdownTrigger as="span" inline breakdown={carryBreakdown}>
                <span
                  className={`badge ${carry.level === 'over' || carry.level === 'heavy' ? 'badge--danger' : ''}`}
                  title={`Carrying capacity ${carry.capacity} lb${
                    carry.rule === 'variant' ? `; Encumbered over ${carry.encumberedAt} lb, Heavily over ${carry.heavyAt} lb` : ''
                  }${carry.storedWeight > 0 ? `; ${carry.storedWeight} lb stored in extradimensional bags is not counted` : ''}`}
                  data-testid="carry-load"
                >
                  {carry.level === 'light' || carry.level === 'none'
                    ? 'Load'
                    : carryLevelLabel(carry.level)}{' '}
                  {Math.round(carry.total * 10) / 10} / {carry.capacity} lb
                </span>
                </BreakdownTrigger>
              )}
            </div>
            <div className="forge-row gap-2">
              {onOpenCompendium && (
                <button
                  type="button"
                  className="btn btn-primary inv-btn-sm"
                  onClick={() => onOpenCompendium('gear')}
                >
                  + Add Gear
                </button>
              )}
              {onSimplifyCurrency && (
                <button
                  type="button"
                  className="btn inv-btn-xs"
                  onClick={onSimplifyCurrency}
                  title="Convert CP/SP/EP into optimal PP/GP/SP/CP"
                >
                  Simplify Coins
                </button>
              )}
            </div>
          </div>

          {refreshApi && staleCount > 0 && (
            <div className="sheet-refresh forge-row-between wrap gap-2" role="status">
              <span>
                {staleCount} item{staleCount === 1 ? '' : 's'} differ{staleCount === 1 ? 's' : ''} from the compendium entry.
              </span>
              <button type="button" className="btn btn-warning" onClick={() => refreshApi.refresh()}>
                Update all ({staleCount})
              </button>
            </div>
          )}

          {onUpdateCurrency && (
            <div className="forge-row wrap gap-1">
              {COINS.map((coin) => (
                <div
                  key={coin}
                  className="subpanel forge-row inv-coin-pill"
                >
                  <span className="forge-muted">{coin.toUpperCase()}</span>
                  <button
                    type="button"
                    className="btn inv-coin-btn"
                    onClick={() => onUpdateCurrency(coin, Math.max(0, coins[coin] - 1))}
                  >
                    -
                  </button>
                  <strong className="tabular">{coins[coin]}</strong>
                  <button
                    type="button"
                    className="btn inv-coin-btn"
                    onClick={() => onUpdateCurrency(coin, coins[coin] + 1)}
                  >
                    +
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="pill-row text-xs">
            {CONTAINERS.map((c) => {
              const targetVal = containerDropValue(c);
              const canDrop = Boolean(onUpdateContainer && targetVal !== null);
              const dropKey = `ctr-${c}`;
              return (
                <button
                  key={c}
                  type="button"
                  className={`pill ${containerFilter === c ? 'active' : ''} ${dropTarget === dropKey ? 'inv-drop-target' : ''}`}
                  aria-pressed={containerFilter === c}
                  onClick={() => setContainerFilter(c)}
                  onDragOver={
                    canDrop
                      ? (e) => {
                          if (!draggingItemId) return;
                          e.preventDefault();
                          setDropTarget(dropKey);
                        }
                      : undefined
                  }
                  onDragLeave={() => {
                    if (dropTarget === dropKey) setDropTarget(null);
                  }}
                  onDrop={
                    canDrop
                      ? (e) => {
                          e.preventDefault();
                          setDropTarget(null);
                          const id = readDroppedItemId(e);
                          if (id && targetVal !== null) onUpdateContainer!(id, targetVal);
                          setDraggingItemId(null);
                        }
                      : undefined
                  }
                  title={canDrop ? `Filter by ${c} (or drop an item here to move it)` : undefined}
                >
                  {c}
                </button>
              );
            })}
          </div>

          {filterBar}
          {splitPrompt?.mode === 'deposit' && splitPromptBar}

          <div className="forge-stack inv-scroll-personal">
            {viewMode === 'grid' ? (
              <InventoryGrid
                items={filteredPersonal}
                allItems={items}
                staleIds={staleIds}
                inspectedItemId={inspectedItemId}
                emptyMessage={personalEmptyMsg}
                minSlots={12}
                hoverHint={personalHoverHint}
                buildMenu={buildPersonalItemMenu}
                onSlotClick={onInspectItem ? (item) => onInspectItem(item.id) : undefined}
                onQuickToggleEquipped={(item) => onToggleEquipped(item.id)}
                onQuickToggleAttuned={(item) => {
                  if (item.requiresAttunement) onToggleAttuned(item.id);
                }}
                onDragStartItem={(id) => setDraggingItemId(id)}
                onDragEndItem={() => {
                  setDraggingItemId(null);
                  setDropTarget(null);
                }}
                onReorderItems={sortBy === 'default' ? handleReorderPersonal : undefined}
                testId="inv-grid-personal"
              />
            ) : filteredPersonal.length === 0 ? (
              <div className="forge-muted text-md">{personalEmptyMsg}</div>
            ) : (
              filteredPersonal.map((item) => {
                const buildItemMenu = () => buildPersonalItemMenu(item);
                return (
                <div
                  key={item.id}
                  className={inspectRowClass('forge-list-row', Boolean(onInspectItem), inspectedItemId === item.id)}
                  onClick={onInspectItem ? (e) => handleInspectRowClick(e, () => onInspectItem(item.id)) : undefined}
                  onContextMenu={(e) => contextMenu.openFromEvent(e, `${displayItemName(item)} actions`, buildItemMenu())}
                  onKeyDown={(e) => handleContextMenuKey(e, contextMenu, `${displayItemName(item)} actions`, buildItemMenu)}
                >
                  <div className="inv-item-main">
                    <div className="forge-row gap-2 wrap">
                      <EntityImage src={item.imageUrl} icon={item.icon ?? defaultIconForEntity(item)} name={item.name} category={item.category} size="badge" />
                      {onInspectItem ? (
                        <button
                          type="button"
                          onClick={() => onInspectItem(item.id)}
                          className="inv-item-link"
                          title="Open full details in right Inspector panel"
                        >
                          <strong>{displayItemName(item)}</strong>
                        </button>
                      ) : (
                        <strong>{displayItemName(item)}</strong>
                      )}
                      {staleIds.has(item.id) && (
                        <span className="badge sheet-refresh__badge" title="The compendium entry changed. Open the item to see what and update it.">
                          Update available
                        </span>
                      )}
                      <span className="forge-muted text-xs">
                        {item.category.toUpperCase()}
                        {item.container ? ` • ${item.container}` : ''}
                      </span>
                    </div>
                    {itemInactiveNote(item, items) && (
                      <div className="item-note" data-testid="item-inactive-note">{itemInactiveNote(item, items)}</div>
                    )}
                  </div>
                  <div className="pill-row inv-item-controls">
                    <button
                      type="button"
                      className="btn inv-qty-btn"
                      aria-label={`Decrease ${item.name} quantity`}
                      disabled={(item.quantity ?? 1) <= 0}
                      onClick={() => onUpdateQuantity(item.id, -1)}
                    >
                      -
                    </button>
                    <span className="tabular text-sm">
                      ×{item.quantity ?? 1}
                    </span>
                    <button
                      type="button"
                      className="btn inv-qty-btn"
                      aria-label={`Increase ${item.name} quantity`}
                      onClick={() => onUpdateQuantity(item.id, 1)}
                    >
                      +
                    </button>
                    {onUpdateContainer && (
                      <select
                        aria-label={`${item.name} container`}
                        className="forge-input inv-container-select"
                        value={item.container ?? ''}
                        onChange={(e) => onUpdateContainer(item.id, e.target.value)}
                      >
                        <option value="">Carried</option>
                        <option value="Backpack">Backpack</option>
                        <option value="Bag of Holding">Bag of Holding</option>
                        <option value="Pouch">Pouch</option>
                      </select>
                    )}
                    <button
                      type="button"
                      className={`pill ${item.equipped ? 'active' : ''}`}
                      aria-pressed={Boolean(item.equipped)}
                      onClick={() => onToggleEquipped(item.id)}
                    >
                      {item.equipped ? 'Unequip' : 'Equip'}
                    </button>
                    {item.requiresAttunement && (
                      <button
                        type="button"
                        className={`pill ${item.attuned ? 'active' : ''}`}
                        aria-pressed={Boolean(item.attuned)}
                        onClick={() => onToggleAttuned(item.id)}
                      >
                        {item.attuned ? 'Att' : 'Attune'}
                      </button>
                    )}
                    {onDepositToPartyStash && (
                      <button
                        type="button"
                        className="btn inv-party-btn"
                        aria-label={`Send ${item.name} to party stash`}
                        title="Send 1 to Party Shared Inventory"
                        onClick={() => onDepositToPartyStash(item.id)}
                      >
                        → Party
                      </button>
                    )}
                  </div>
                </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {view === 'party' && (
        <div className="forge-stack">
          <div className="forge-row-between wrap gap-2">
            <span className="forge-muted text-sm">
              Shared across party • Claiming moves 1 to <strong>{characterName}</strong>
            </span>
            {campaign && (
              <span className="badge tabular">
                Party Gold: {campaign.partyLootGp.toLocaleString()} GP
              </span>
            )}
          </div>

          {onAddPartyStashItem && (
            <form
              className="forge-row gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!stashName.trim()) return;
                onAddPartyStashItem(stashName.trim(), 'gear', stashQty);
                setStashName('');
                setStashQty(1);
              }}
            >
              <input
                type="text"
                className="forge-input flex-1"
                placeholder="Add shared item (e.g. Potion of Healing, Rope)..."
                value={stashName}
                onChange={(e) => setStashName(e.target.value)}
              />
              <input
                type="number"
                min={1}
                className="forge-input tabular inv-stash-qty"
                value={stashQty}
                onChange={(e) => setStashQty(Math.max(1, Number.parseInt(e.target.value, 10) || 1))}
              />
              <button type="submit" className="btn btn-primary">
                + Stash
              </button>
            </form>
          )}

          {filterBar}
          {splitPrompt?.mode === 'claim' && splitPromptBar}

          <div className="forge-stack inv-scroll-party">
            {viewMode === 'grid' ? (
              <InventoryGrid
                items={filteredPartyStash}
                isPartyStash
                inspectedItemId={inspectedItemId}
                emptyMessage={partyEmptyMsg}
                minSlots={8}
                hoverHint={partyHoverHint}
                buildMenu={buildPartyItemMenu}
                onSlotClick={
                  onInspectItem
                    ? (item) => onInspectItem(item.id)
                    : onClaimPartyStashItem
                      ? (item) => onClaimPartyStashItem(item.id)
                      : undefined
                }
                onReorderItems={sortBy === 'default' ? handleReorderParty : undefined}
                testId="inv-grid-party"
              />
            ) : filteredPartyStash.length === 0 ? (
              <div className="forge-muted text-md">{partyEmptyMsg}</div>
            ) : (
              filteredPartyStash.map((item) => (
                <div
                  key={item.id}
                  className={inspectRowClass('forge-list-row', Boolean(onInspectItem), inspectedItemId === item.id)}
                  onClick={onInspectItem ? (e) => handleInspectRowClick(e, () => onInspectItem(item.id)) : undefined}
                  onContextMenu={(e) => contextMenu.openFromEvent(e, `${displayItemName(item)} actions`, buildPartyItemMenu(item))}
                  onKeyDown={(e) => handleContextMenuKey(e, contextMenu, `${displayItemName(item)} actions`, () => buildPartyItemMenu(item))}
                >
                  <div className="forge-row gap-2 wrap">
                    <EntityImage src={item.imageUrl} icon={item.icon ?? defaultIconForEntity(item)} name={item.name} category={item.category} size="badge" />
                    <div>
                      <strong>{displayItemName(item)}</strong>{' '}
                      <span className="badge tabular">×{item.quantity ?? 1}</span>
                      {typeof item.entries?.[0] === 'string' && item.entries[0] && (
                        <div className="forge-muted text-xs">
                          {item.entries[0]}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="pill-row inv-item-controls">
                    {onUpdatePartyStashQuantity && (
                      <>
                        <button
                          type="button"
                          className="btn inv-qty-btn"
                          aria-label={`Decrease ${item.name} quantity`}
                          onClick={() => onUpdatePartyStashQuantity(item.id, -1)}
                        >
                          -
                        </button>
                        <span className="tabular text-sm">
                          ×{item.quantity ?? 1}
                        </span>
                        <button
                          type="button"
                          className="btn inv-qty-btn"
                          aria-label={`Increase ${item.name} quantity`}
                          onClick={() => onUpdatePartyStashQuantity(item.id, 1)}
                        >
                          +
                        </button>
                      </>
                    )}
                    {onClaimPartyStashItem && (
                      <button
                        type="button"
                        className="btn btn-primary inv-claim-btn"
                        aria-label={`Claim ${item.name} from party stash`}
                        onClick={() => onClaimPartyStashItem(item.id)}
                      >
                        Claim →
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
