import React, { useEffect, useRef, useState } from 'react';
import {
  generateShopInventory,
  rollTreasure,
  type ShopItem,
  type TreasureRollResult,
  type TreasureTier,
} from '../../engine/dm-tools';
import type { CampaignRecord, CampaignShop, ShopBuyRequest } from '../../types/campaign';
import type { RawCharacterState } from '../../types/character';
import type { CompendiumEntity } from '../../types/compendium';
import { NewDmTip } from './NewDmTip';

interface LootTabProps {
  campaign: CampaignRecord;
  characterList: RawCharacterState[];
  activeCharacterName: string;
  activeCharacterGp: number;
  activeCharacterItems?: CompendiumEntity[];
  onDistributeGold: (totalGp: number) => Promise<void>;
  onAddPartyLoot: (gp: number, items: string[]) => void;
  onAssignLootToCharacter?: (itemName: string, characterId: string) => Promise<void>;
  onBuyShopItem: (item: ShopItem, deductGold: boolean) => boolean | void;
  onUpsertShop?: (shop: CampaignShop) => void;
  onDeleteShop?: (shopId: string) => void;
  onSellInventoryItem?: (itemId: string, sellGp: number) => boolean;
  initialShopId?: { shopId: string; nonce: number } | null;
  onConsumeInitialShop?: () => void;
  onShareShop?: (shop: CampaignShop) => void;
  onCloseSharedShop?: () => void;
  activeSharedShopId?: string | null;
  pendingShopRequests?: ShopBuyRequest[];
  onApproveShopRequest?: (requestId: string) => void;
  onDismissShopRequest?: (requestId: string) => void;
}

export function LootTab({
  campaign,
  characterList,
  activeCharacterName,
  activeCharacterGp,
  activeCharacterItems = [],
  onDistributeGold,
  onAddPartyLoot,
  onAssignLootToCharacter,
  onBuyShopItem,
  onUpsertShop,
  onDeleteShop,
  onSellInventoryItem,
  initialShopId,
  onConsumeInitialShop,
  onShareShop,
  onCloseSharedShop,
  activeSharedShopId,
  pendingShopRequests = [],
  onApproveShopRequest,
  onDismissShopRequest,
}: LootTabProps) {
  const [treasureTier, setTreasureTier] = useState<TreasureTier>('5-10');
  const [treasureMode, setTreasureMode] = useState<'individual' | 'hoard'>('hoard');
  const [lastTreasure, setLastTreasure] = useState<TreasureRollResult | null>(null);
  const [shopTier, setShopTier] = useState<'village' | 'town' | 'city'>('city');
  const [lootRecipientId, setLootRecipientId] = useState('');
  const [sellItemId, setSellItemId] = useState('');
  const [sellPriceGp, setSellPriceGp] = useState('5');
  const [newShopName, setNewShopName] = useState('');
  const [newShopLocationId, setNewShopLocationId] = useState('');
  const [selectedShopId, setSelectedShopId] = useState<string>(initialShopId?.shopId ?? '');
  const [customItemName, setCustomItemName] = useState('');
  const [customItemCategory, setCustomItemCategory] = useState<string>('gear');
  const [customItemGp, setCustomItemGp] = useState('10');
  const [customItemStock, setCustomItemStock] = useState('1');
  const [shopCategoryFilter, setShopCategoryFilter] = useState<string>('all');
  const [copyStatus, setCopyStatus] = useState<{ shopId: string; ok: boolean } | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!initialShopId) return;
    setSelectedShopId(initialShopId.shopId);
    setShopCategoryFilter('all');
    onConsumeInitialShop?.();
  }, [initialShopId, onConsumeInitialShop]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const shopItems = generateShopInventory(shopTier);
  const savedShops = campaign.shops ?? [];
  const activeShop = savedShops.find((s) => s.id === selectedShopId) ?? savedShops[0] ?? null;
  const shopCategories = activeShop
    ? Array.from(new Set(activeShop.items.map((item) => item.category))).sort()
    : [];
  const activeCategoryFilter =
    shopCategoryFilter !== 'all' && shopCategories.includes(shopCategoryFilter)
      ? shopCategoryFilter
      : 'all';
  const visibleShopItems = activeShop
    ? activeShop.items.filter((item) => activeCategoryFilter === 'all' || item.category === activeCategoryFilter)
    : [];
  const locationEntries = campaign.entries.filter((e) => e.category === 'location');
  const sellableItems = activeCharacterItems.filter(
    (i) => i.category === 'gear' || i.category === 'weapon' || i.category === 'armor' || i.category === 'shield'
  );

  const adjustedPrice = (baseGp: number, modPct: number) =>
    Math.max(1, Math.round(baseGp * (1 + modPct / 100)));

  return (
    <div className="forge-stack">
      <NewDmTip tipKey="loot" title="What do I do next?">
        Roll treasure after a big fight, or save a local shop to keep stock persistent. Click <strong>Share Shop</strong> during a Live Table session so players can browse and request items.
      </NewDmTip>
      <div className="forge-grid-2 dm-hub__grid-2">
        <div className="card forge-stack">
          <div className="forge-section-label">SRD TREASURE &amp; HOARD ROLLER</div>
          <div className="forge-row wrap">
            <select
              aria-label="Challenge tier"
              className="forge-input"
              value={treasureTier}
              onChange={(e) => setTreasureTier(e.target.value as TreasureTier)}
            >
              <option value="0-4">CR 0–4</option>
              <option value="5-10">CR 5–10</option>
              <option value="11-16">CR 11–16</option>
              <option value="17+">CR 17+</option>
            </select>
            <select
              aria-label="Treasure mode"
              className="forge-input"
              value={treasureMode}
              onChange={(e) => setTreasureMode(e.target.value as 'individual' | 'hoard')}
            >
              <option value="individual">Individual</option>
              <option value="hoard">Treasure Hoard</option>
            </select>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setLastTreasure(rollTreasure(treasureTier, treasureMode))}
            >
              Roll Treasure
            </button>
          </div>

          {lastTreasure && (
            <div className="card forge-stack dm-hub__card">
              <div className="tabular">
                <strong>Rolled Coins ({lastTreasure.totalGpValue.toLocaleString()} GP value):</strong>{' '}
                {lastTreasure.coins.pp > 0 ? `${lastTreasure.coins.pp} pp ` : ''}
                {lastTreasure.coins.gp > 0 ? `${lastTreasure.coins.gp} gp ` : ''}
                {lastTreasure.coins.ep > 0 ? `${lastTreasure.coins.ep} ep ` : ''}
                {lastTreasure.coins.sp > 0 ? `${lastTreasure.coins.sp} sp ` : ''}
                {lastTreasure.coins.cp > 0 ? `${lastTreasure.coins.cp} cp` : ''}
              </div>
              {lastTreasure.valuables.length > 0 && (
                <div className="forge-muted">Gems / Art: {lastTreasure.valuables.join(', ')}</div>
              )}
              {lastTreasure.magicItems.length > 0 && (
                <div className="dm-hub__div-3">
                  Magic Items: {lastTreasure.magicItems.join(', ')}
                </div>
              )}
              <div className="forge-row wrap">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void onDistributeGold(lastTreasure.totalGpValue)}
                >
                  Split GP to Party ({characterList.length} PCs)
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    onAddPartyLoot(lastTreasure.totalGpValue, [
                      ...lastTreasure.valuables,
                      ...lastTreasure.magicItems,
                    ])
                  }
                >
                  Save to Party Stash
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="card forge-stack">
          <div className="forge-section-label">PARTY TREASURY &amp; SHARED STASH</div>
          <div className="tabular">
            Party stash: <strong>{campaign.partyLootGp.toLocaleString()} GP</strong>{' '}
            <button
              type="button"
              className="btn dm-hub__btn"
              disabled={campaign.partyLootGp < characterList.length}
              onClick={() => void onDistributeGold(campaign.partyLootGp)}
            >
              Distribute All GP
            </button>
          </div>
          <div className="forge-row-between wrap gap-2">
            <div className="forge-muted text-md">
              Stash Items ({campaign.partyLootItems.length})
            </div>
            {onAssignLootToCharacter && characterList.length > 0 && campaign.partyLootItems.length > 0 && (
              <select
                aria-label="Recipient character for party stash"
                className="forge-input dm-hub__input-10"
                value={lootRecipientId || characterList[0]?.id || ''}
                onChange={(e) => setLootRecipientId(e.target.value)}
              >
                {characterList.map((c) => (
                  <option key={c.id} value={c.id}>
                    Give to: {c.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          {campaign.partyLootItems.length === 0 ? (
            <div className="forge-muted text-md">No items in Party Stash yet.</div>
          ) : (
            <div className="forge-stack dm-hub__stack-2">
              {campaign.partyLootItems.map((itemName, idx) => (
                <div key={`${itemName}-${idx}`} className="forge-list-row">
                  <span className="text-md">{itemName}</span>
                  {onAssignLootToCharacter && characterList.length > 0 && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() =>
                        void onAssignLootToCharacter(itemName, lootRecipientId || characterList[0]!.id)
                      }
                    >
                      Give to PC
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          <div className="forge-muted text-md">
            The stash is shared by the party. Shop purchases are paid from the active character&apos;s own purse (see Merchant Shop below).
          </div>
        </div>
      </div>

      <div className="card forge-stack">
        <div className="forge-row-between wrap">
          <span className="forge-section-label mb-0">
            MERCHANT SHOP GENERATOR
          </span>
          <span className="badge tabular" data-testid="shop-purse">
            {activeCharacterName}&apos;s purse: {activeCharacterGp.toLocaleString()} GP
          </span>
          <div className="pill-row">
            {(['village', 'town', 'city'] as const).map((tier) => (
              <button
                key={tier}
                type="button"
                className={`pill ${shopTier === tier ? 'active' : ''}`}
                onClick={() => setShopTier(tier)}
              >
                {tier.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        <div tabIndex={0} role="region" aria-labelledby="shop-table-caption" className="table-wrapper">
          <table className="dm-table" style={{ '--label-2': '"Type"', '--label-3': '"Price"', '--label-4': '"Actions"' } as React.CSSProperties}>
            <caption id="shop-table-caption" className="sr-only">Merchant shop inventory</caption>
            <thead>
              <tr>
                <th scope="col">Item</th>
                <th scope="col">Type / Notes</th>
                <th scope="col">Price</th>
                <th scope="col">Purchase</th>
              </tr>
            </thead>
            <tbody>
              {shopItems.map((item) => (
                <tr key={item.id}>
                  <th scope="row">{item.name}</th>
                  <td>
                    {item.category} ({item.rarity}) — {item.notes}
                  </td>
                  <td className="tabular">{item.priceGp} GP</td>
                  <td>
                    <div className="forge-row">
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => onBuyShopItem(item, true)}
                      >
                        Buy ({item.priceGp}g)
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => onBuyShopItem(item, false)}
                      >
                        Give Free
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {onUpsertShop && (
        <div className="card forge-stack" data-testid="saved-shops-card">
          <div className="forge-row-between wrap gap-2">
            <span className="forge-section-label mb-0">SAVED LOCATION SHOPS ({savedShops.length})</span>
            <div className="forge-row wrap gap-2">
              <input
                type="text"
                className="forge-input dm-hub__input-12"
                placeholder="Shop name (e.g. Harbor Smithy)"
                value={newShopName}
                onChange={(e) => setNewShopName(e.target.value)}
              />
              <select
                aria-label="Link shop to Binder location"
                className="forge-input"
                value={newShopLocationId}
                onChange={(e) => setNewShopLocationId(e.target.value)}
              >
                <option value="">Link location (optional)</option>
                {locationEntries.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const id = `shop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
                  const name = newShopName.trim() || `${shopTier.charAt(0).toUpperCase() + shopTier.slice(1)} Merchant`;
                  const shop: CampaignShop = {
                    id,
                    name,
                    locationEntryId: newShopLocationId || undefined,
                    priceModPct: 0,
                    items: shopItems.map((it) => ({
                      id: it.id,
                      name: it.name,
                      category: it.category,
                      rarity: it.rarity,
                      notes: it.notes,
                      priceGp: it.priceGp,
                      stock: 3,
                    })),
                  };
                  onUpsertShop(shop);
                  setSelectedShopId(id);
                  setNewShopName('');
                }}
              >
                Save Current Shop
              </button>
            </div>
          </div>

          {savedShops.length > 0 && activeShop && (
            <>
              <div className="forge-row-between wrap gap-2">
                <div className="pill-row">
                  {savedShops.map((shop) => (
                    <button
                      key={shop.id}
                      type="button"
                      className={`pill ${activeShop.id === shop.id ? 'active' : ''}`}
                      onClick={() => {
                        setSelectedShopId(shop.id);
                        setShopCategoryFilter('all');
                      }}
                    >
                      {shop.name}
                    </button>
                  ))}
                </div>
                <div className="forge-row wrap gap-2">
                  <label className="forge-row gap-1 text-sm tabular">
                    <span>Price mod: {activeShop.priceModPct >= 0 ? `+${activeShop.priceModPct}` : activeShop.priceModPct}%</span>
                    <input
                      aria-label="Shop price modifier percent"
                      type="range"
                      min={-50}
                      max={100}
                      step={5}
                      value={activeShop.priceModPct}
                      onChange={(e) =>
                        onUpsertShop({ ...activeShop, priceModPct: Number(e.target.value) })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-sm"
                    data-testid="shop-copy-price-list-btn"
                    onClick={async () => {
                      const modText = activeShop.priceModPct === 0
                        ? 'standard prices'
                        : `${activeShop.priceModPct > 0 ? '+' : ''}${activeShop.priceModPct}% price mod`;
                      const lines = [
                        `${activeShop.name} (${modText})`,
                        ...visibleShopItems.map(
                          (x) => `- ${x.name} (${x.category}): ${adjustedPrice(x.priceGp, activeShop.priceModPct)} GP [Stock: ${x.stock}]`
                        ),
                      ];
                      let ok = false;
                      try {
                        if (navigator.clipboard?.writeText) {
                          await navigator.clipboard.writeText(lines.join('\n'));
                          ok = true;
                        }
                      } catch {
                        ok = false;
                      }
                      const shopId = activeShop.id;
                      setCopyStatus({ shopId, ok });
                      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
                      copyTimerRef.current = setTimeout(
                        () => setCopyStatus((cur) => (cur?.shopId === shopId ? null : cur)),
                        1500
                      );
                    }}
                  >
                    {copyStatus?.shopId === activeShop.id
                      ? copyStatus.ok
                        ? 'Copied!'
                        : 'Copy failed'
                      : 'Copy Price List'}
                  </button>
                  {onShareShop && (
                    activeSharedShopId === activeShop.id ? (
                      onCloseSharedShop && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          data-testid="shop-close-live-btn"
                          onClick={onCloseSharedShop}
                        >
                          Close Shop
                        </button>
                      )
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm"
                        data-testid="shop-share-live-btn"
                        onClick={() => onShareShop(activeShop)}
                      >
                        Share Shop
                      </button>
                    )
                  )}
                  <button
                    type="button"
                    className="btn btn-sm"
                    data-testid="shop-restock-all-btn"
                    onClick={() =>
                      onUpsertShop({
                        ...activeShop,
                        items: activeShop.items.map((x) => ({ ...x, stock: Math.max(x.stock, x.restockTo ?? 3) })),
                      })
                    }
                  >
                    Restock All
                  </button>
                  {onDeleteShop && (
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => {
                        onDeleteShop(activeShop.id);
                        setSelectedShopId('');
                        setShopCategoryFilter('all');
                      }}
                    >
                      Delete Shop
                    </button>
                  )}
                </div>
              </div>

              {shopCategories.length > 1 && (
                <div className="pill-row" role="group" aria-label="Filter saved shop by category">
                  <button
                    type="button"
                    className={`pill ${activeCategoryFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setShopCategoryFilter('all')}
                  >
                    All ({activeShop.items.length})
                  </button>
                  {shopCategories.map((cat) => {
                    const count = activeShop.items.filter((x) => x.category === cat).length;
                    return (
                      <button
                        key={cat}
                        type="button"
                        className={`pill ${activeCategoryFilter === cat ? 'active' : ''}`}
                        onClick={() => setShopCategoryFilter(cat)}
                      >
                        {cat} ({count})
                      </button>
                    );
                  })}
                </div>
              )}

              {pendingShopRequests.length > 0 && (
                <div className="subpanel forge-stack gap-2" role="region" aria-label="Pending live shop buy requests" data-testid="shop-pending-requests">
                  <div className="forge-section-label mb-0">PENDING BUY REQUESTS ({pendingShopRequests.length})</div>
                  {pendingShopRequests.map((req) => (
                    <div key={req.id} className="forge-list-row">
                      <span className="text-md">
                        <strong>{req.senderName}</strong> wants <strong>{req.itemName}</strong> ({req.priceGp} GP)
                      </span>
                      <div className="forge-row gap-1">
                        {onApproveShopRequest && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => onApproveShopRequest(req.id)}
                          >
                            Approve
                          </button>
                        )}
                        {onDismissShopRequest && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => onDismissShopRequest(req.id)}
                          >
                            Dismiss
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="forge-stack dm-hub__stack-2">
                {visibleShopItems.map((item) => {
                  const finalPrice = adjustedPrice(item.priceGp, activeShop.priceModPct);
                  return (
                    <div key={item.id} className="forge-list-row">
                      <span className="text-md">
                        <strong>{item.name}</strong> ({item.category}) —{' '}
                        <span className="tabular">{finalPrice} GP</span>
                      </span>
                      <div className="forge-row gap-1">
                        <span className="badge tabular">Stock: {item.stock}</span>
                        <input
                          type="number"
                          min={0}
                          className="forge-input tabular dm-hub__input-short"
                          aria-label={`Restock target for ${item.name}`}
                          title="Restock target for Restock All"
                          value={item.restockTo ?? 3}
                          onChange={(e) => {
                            const next = Math.max(0, Number.parseInt(e.target.value, 10) || 0);
                            onUpsertShop({
                              ...activeShop,
                              items: activeShop.items.map((x) =>
                                x.id === item.id ? { ...x, restockTo: next } : x
                              ),
                            });
                          }}
                        />
                        <button
                          type="button"
                          className="btn btn-sm"
                          aria-label={`Decrease stock for ${item.name}`}
                          disabled={item.stock <= 0}
                          onClick={() =>
                            onUpsertShop({
                              ...activeShop,
                              items: activeShop.items.map((x) =>
                                x.id === item.id ? { ...x, stock: Math.max(0, x.stock - 1) } : x
                              ),
                            })
                          }
                        >
                          -
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          aria-label={`Increase stock for ${item.name}`}
                          onClick={() =>
                            onUpsertShop({
                              ...activeShop,
                              items: activeShop.items.map((x) =>
                                x.id === item.id ? { ...x, stock: x.stock + 1 } : x
                              ),
                            })
                          }
                        >
                          +
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={item.stock <= 0}
                          onClick={() => {
                            const ok = onBuyShopItem(
                              {
                                id: item.id,
                                name: item.name,
                                category: item.category as ShopItem['category'],
                                rarity: item.rarity as ShopItem['rarity'],
                                notes: item.notes,
                                priceGp: finalPrice,
                              },
                              true
                            );
                            if (ok !== false) {
                              onUpsertShop({
                                ...activeShop,
                                items: activeShop.items.map((x) =>
                                  x.id === item.id ? { ...x, stock: Math.max(0, x.stock - 1) } : x
                                ),
                              });
                            }
                          }}
                        >
                          Buy ({finalPrice}g)
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="forge-row wrap gap-2" data-testid="shop-custom-item-row">
                <input
                  type="text"
                  className="forge-input flex-1"
                  aria-label="Custom shop item name"
                  placeholder="Custom item name (e.g. Silvered Dagger)"
                  value={customItemName}
                  onChange={(e) => setCustomItemName(e.target.value)}
                />
                <select
                  className="forge-input"
                  aria-label="Custom shop item category"
                  value={customItemCategory}
                  onChange={(e) => setCustomItemCategory(e.target.value)}
                >
                  <option value="gear">gear</option>
                  <option value="weapon">weapon</option>
                  <option value="armor">armor</option>
                  <option value="potion">potion</option>
                  <option value="magic">magic</option>
                </select>
                <input
                  type="number"
                  min={1}
                  className="forge-input tabular dm-hub__input-7"
                  aria-label="Custom shop item price GP"
                  value={customItemGp}
                  onChange={(e) => setCustomItemGp(e.target.value)}
                />
                <input
                  type="number"
                  min={1}
                  className="forge-input tabular dm-hub__input-short"
                  aria-label="Custom shop item stock"
                  value={customItemStock}
                  onChange={(e) => setCustomItemStock(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={!customItemName.trim()}
                  onClick={() => {
                    const name = customItemName.trim();
                    if (!name) return;
                    const priceGp = Math.max(1, Number.parseInt(customItemGp, 10) || 1);
                    const stock = Math.max(1, Number.parseInt(customItemStock, 10) || 1);
                    onUpsertShop({
                      ...activeShop,
                      items: [
                        ...activeShop.items,
                        {
                          id: `cust-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
                          name,
                          category: customItemCategory,
                          rarity: 'common',
                          notes: 'Custom shop item',
                          priceGp,
                          stock,
                        },
                      ],
                    });
                    setCustomItemName('');
                  }}
                >
                  + Add Item
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {onSellInventoryItem && (
        <div className="card forge-stack">
          <div className="forge-section-label">SELL FROM {activeCharacterName.toUpperCase()}&apos;S INVENTORY (50% RESALE)</div>
          {sellableItems.length === 0 ? (
            <div className="forge-muted text-sm">No gear, weapons, armor, or magic items in inventory to sell.</div>
          ) : (
            <div className="forge-row wrap gap-2">
              <select
                aria-label="Item to sell"
                className="forge-input flex-1"
                value={sellItemId || sellableItems[0]?.id || ''}
                onChange={(e) => setSellItemId(e.target.value)}
              >
                {sellableItems.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name}{(it.quantity ?? 1) > 1 ? ` ×${it.quantity}` : ''} ({it.category})
                  </option>
                ))}
              </select>
              <label className="forge-row gap-1">
                <span className="forge-label">SELL GP</span>
                <input
                  aria-label="Sale price in GP"
                  type="number"
                  min={0}
                  className="forge-input tabular dm-hub__input-7"
                  value={sellPriceGp}
                  onChange={(e) => setSellPriceGp(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const chosenId = sellItemId || sellableItems[0]?.id;
                  if (!chosenId) return;
                  const gp = Math.max(0, Number.parseInt(sellPriceGp, 10) || 0);
                  if (onSellInventoryItem(chosenId, gp)) {
                    setSellItemId('');
                  }
                }}
              >
                Sell Item (+{Math.max(0, Number.parseInt(sellPriceGp, 10) || 0)} GP)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
