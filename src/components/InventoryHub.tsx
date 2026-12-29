import { BreakdownTrigger } from './sheet/StatBreakdown';
import { itemInactiveNote } from '../engine/item-notes';
import type { StatBreakdown } from '../types/breakdown';
import React, { useState } from 'react';
import { CampaignRecord } from '../types/campaign';
import { RawCharacterState } from '../types/character';
import { CompendiumEntity, ItemCategory } from '../types/compendium';
import { carryLevelLabel, CarryLoad } from '../engine/encumbrance';
import { displayItemName } from '../engine/magic-variants';
import { defaultIconForEntity } from '../engine/icon-catalog';
import { EntityImage } from './EntityImage';
import { handleContextMenuKey, useContextMenu } from './ContextMenuProvider';
import type { ContextMenuItem } from './ContextMenu';
import { useSheetRefresh } from './SheetRefreshContext';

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
  onDepositToPartyStash?: (id: string) => void;
  onClaimPartyStashItem?: (stashId: string) => void;
  onAddPartyStashItem?: (name: string, category: ItemCategory, quantity: number) => void;
  onOpenGearDrawer?: () => void;
  onInspectItem?: (itemId: string) => void;
  onOpenCompendium?: (category: ItemCategory) => void;
}

const CONTAINERS = ['All', 'Equipped', 'Carried', 'Backpack', 'Bag of Holding', 'Pouch'] as const;
const COINS = ['pp', 'gp', 'ep', 'sp', 'cp'] as const;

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
  onAddPartyStashItem,
  onOpenGearDrawer,
  onInspectItem,
  onOpenCompendium,
}) => {
  const [activeView, setActiveView] = useState<'personal' | 'party'>(
    mode === 'party' ? 'party' : 'personal'
  );
  const [containerFilter, setContainerFilter] = useState<string>('All');
  const [stashName, setStashName] = useState('');
  const [stashQty, setStashQty] = useState(1);

  const contextMenu = useContextMenu();
  const refreshApi = useSheetRefresh();
  const staleIds = new Set((refreshApi?.updates ?? []).map((u) => u.itemId));
  const staleCount = items.filter((i) => staleIds.has(i.id)).length;
  const view = mode === 'both' ? activeView : mode;
  const coins = currency ?? { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
  const totalGpValue =
    coins.pp * 10 + coins.gp + coins.ep * 0.5 + coins.sp * 0.1 + coins.cp * 0.01;

  const gearItems = items.filter(
    (i) =>
      i.category === 'weapon' ||
      i.category === 'armor' ||
      i.category === 'shield' ||
      i.category === 'gear'
  );

  const filteredPersonal = gearItems.filter((item) => {
    if (containerFilter === 'All') return true;
    if (containerFilter === 'Equipped') return Boolean(item.equipped);
    if (containerFilter === 'Carried') return !item.container;
    return item.container === containerFilter;
  });

  const partyStash = campaign?.partyStash ?? [];

  return (
    <div className="forge-stack">
      {mode === 'both' && (
        <div className="forge-row-between wrap gap-2">
          <div className="pill-row">
            <button
              type="button"
              className={`pill ${view === 'personal' ? 'active' : ''}`}
              onClick={() => setActiveView('personal')}
            >
              My Inventory ({gearItems.length})
            </button>
            <button
              type="button"
              className={`pill ${view === 'party' ? 'active' : ''}`}
              onClick={() => setActiveView('party')}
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
            {CONTAINERS.map((c) => (
              <button
                key={c}
                type="button"
                className={`pill ${containerFilter === c ? 'active' : ''}`}
                onClick={() => setContainerFilter(c)}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="forge-stack inv-scroll-personal">
            {filteredPersonal.length === 0 ? (
              <div className="forge-muted text-md">
                No items in {containerFilter}.
              </div>
            ) : (
              filteredPersonal.map((item) => {
                const buildItemMenu = (): ContextMenuItem[] => {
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
                  if (staleIds.has(item.id) && refreshApi) {
                    itemsList.push({
                      key: 'refresh',
                      label: 'Update from compendium',
                      onSelect: () => refreshApi.refresh([item.id]),
                    });
                  }
                  if (onDepositToPartyStash) {
                    itemsList.push({
                      key: 'deposit',
                      label: 'Send 1 to party stash',
                      onSelect: () => onDepositToPartyStash(item.id),
                    });
                  }
                  itemsList.push({
                    key: 'copy',
                    label: 'Copy name',
                    onSelect: () => {
                      try {
                        void navigator.clipboard?.writeText(displayItemName(item));
                      } catch {
                        // ignore clipboard failure
                      }
                    },
                  });
                  return itemsList;
                };
                return (
                <div
                  key={item.id}
                  className="forge-list-row"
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
                      onClick={() => onToggleEquipped(item.id)}
                    >
                      {item.equipped ? 'Unequip' : 'Equip'}
                    </button>
                    {item.requiresAttunement && (
                      <button
                        type="button"
                        className={`pill ${item.attuned ? 'active' : ''}`}
                        onClick={() => onToggleAttuned(item.id)}
                      >
                        {item.attuned ? 'Att' : 'Attune'}
                      </button>
                    )}
                    {onDepositToPartyStash && (
                      <button
                        type="button"
                        className="btn inv-party-btn"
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
                onAddPartyStashItem(stashName, 'gear', stashQty);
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

          <div className="forge-stack inv-scroll-party">
            {partyStash.length === 0 ? (
              <div className="forge-muted text-md">
                Party Shared Inventory is empty. Deposit items from your inventory or add shared loot above.
              </div>
            ) : (
              partyStash.map((item) => (
                <div key={item.id} className="forge-list-row">
                  <div>
                    <strong>{displayItemName(item)}</strong>{' '}
                    <span className="badge tabular">×{item.quantity ?? 1}</span>
                    {item.entries[0] && (
                      <div className="forge-muted text-xs">
                        {item.entries[0]}
                      </div>
                    )}
                  </div>
                  {onClaimPartyStashItem && (
                    <button
                      type="button"
                      className="btn btn-primary inv-claim-btn"
                      onClick={() => onClaimPartyStashItem(item.id)}
                    >
                      Claim →
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
