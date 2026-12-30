import { useEffect, useRef, useState } from 'react';
import type { CompendiumEntity } from '../../types/compendium';
import { displayItemName } from '../../engine/magic-variants';
import { defaultIconForEntity } from '../../engine/icon-catalog';
import { itemInactiveNote } from '../../engine/item-notes';
import { EntityImage } from '../EntityImage';
import { handleContextMenuKey, useContextMenu } from '../ContextMenuProvider';
import type { ContextMenuItem } from '../ContextMenu';
import { ItemHoverCard } from './ItemHoverCard';

export interface InventoryGridProps {
  items: CompendiumEntity[];
  allItems?: CompendiumEntity[];
  staleIds?: Set<string>;
  inspectedItemId?: string | null;
  isPartyStash?: boolean;
  emptyMessage: string;
  minSlots?: number;
  hoverHint?: string;
  buildMenu: (item: CompendiumEntity) => ContextMenuItem[];
  onSlotClick?: (item: CompendiumEntity) => void;
  onQuickToggleEquipped?: (item: CompendiumEntity) => void;
  onQuickToggleAttuned?: (item: CompendiumEntity) => void;
  onDragStartItem?: (itemId: string) => void;
  onDragEndItem?: () => void;
  onReorderItems?: (sourceId: string, targetId: string) => void;
  testId?: string;
}

const HOVER_DELAY_MS = 120;

/**
 * Estimate grid column count from rendered slot widths for Up/Down arrow navigation.
 */
function estimateColumns(grid: HTMLElement | null): number {
  if (!grid) return 1;
  const slots = Array.from(grid.querySelectorAll<HTMLElement>('[data-slot-index]'));
  if (slots.length <= 1) return 1;
  const firstTop = slots[0]!.getBoundingClientRect().top;
  let cols = 1;
  for (let i = 1; i < slots.length; i += 1) {
    if (Math.abs(slots[i]!.getBoundingClientRect().top - firstTop) <= 4) {
      cols += 1;
    } else {
      break;
    }
  }
  return Math.max(1, cols);
}

/**
 * RuneScape-style slot grid for both personal inventory and party shared stash.
 * Hover or keyboard focus opens a floating ItemHoverCard with full stats and notes.
 * Supports arrow-key navigation, E/A quick keys, Shift+Click equip, and drag-and-drop
 * both onto container pills/tabs and slot-to-slot reordering.
 */
export function InventoryGrid({
  items,
  allItems,
  staleIds,
  inspectedItemId,
  isPartyStash = false,
  emptyMessage,
  minSlots = 12,
  hoverHint,
  buildMenu,
  onSlotClick,
  onQuickToggleEquipped,
  onQuickToggleAttuned,
  onDragStartItem,
  onDragEndItem,
  onReorderItems,
  testId,
}: InventoryGridProps) {
  const contextMenu = useContextMenu();
  const gridRef = useRef<HTMLDivElement | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const [hovered, setHovered] = useState<{ item: CompendiumEntity; rect: DOMRect } | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const clearHoverTimer = () => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };

  const dismissHover = () => {
    clearHoverTimer();
    setHovered(null);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismissHover();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', dismissHover, true);
    window.addEventListener('resize', dismissHover);
    return () => {
      clearHoverTimer();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', dismissHover, true);
      window.removeEventListener('resize', dismissHover);
    };
  }, []);

  // Dismiss tooltip if the hovered item was removed or filtered out.
  useEffect(() => {
    if (hovered && !items.some((it) => it.id === hovered.item.id)) {
      dismissHover();
    }
  }, [items, hovered]);

  if (items.length === 0) {
    return <div className="forge-muted text-md">{emptyMessage}</div>;
  }

  const showHover = (el: HTMLElement, item: CompendiumEntity, immediate = false) => {
    clearHoverTimer();
    const show = () => setHovered({ item, rect: el.getBoundingClientRect() });
    if (immediate) {
      show();
    } else {
      hoverTimerRef.current = window.setTimeout(show, HOVER_DELAY_MS);
    }
  };

  const focusSlot = (index: number) => {
    const clamped = Math.max(0, Math.min(items.length - 1, index));
    const el = gridRef.current?.querySelector<HTMLElement>(`[data-slot-index="${clamped}"]`);
    el?.focus();
  };

  const canDrag = Boolean(onDragStartItem || onReorderItems);
  const emptyCount = Math.max(0, minSlots - items.length);

  return (
    <>
      <div ref={gridRef} className="inv-grid" data-testid={testId ?? 'inv-grid'} role="list">
        {items.map((item, idx) => {
          const qty = item.quantity ?? 1;
          const isStale = Boolean(staleIds?.has(item.id));
          const isInactive = Boolean(!isPartyStash && allItems && itemInactiveNote(item, allItems));
          const isInspected = Boolean(inspectedItemId && inspectedItemId === item.id);
          const name = displayItemName(item);
          const labelParts = [name];
          if (qty > 1) labelParts.push(`quantity ${qty}`);
          if (!isPartyStash && item.equipped) labelParts.push('equipped');
          if (!isPartyStash && item.attuned) labelParts.push('attuned');
          if (isStale) labelParts.push('update available');

          const cls = [
            'inv-grid-slot',
            !isPartyStash && item.equipped ? 'inv-grid-slot--equipped' : '',
            isInspected ? 'inv-grid-slot--inspected' : '',
            draggingId === item.id ? 'inv-grid-slot--dragging' : '',
            dragOverId === item.id && draggingId !== item.id ? 'inv-grid-slot--drag-over' : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <button
              key={item.id}
              type="button"
              role="listitem"
              data-slot-index={idx}
              className={cls}
              draggable={canDrag}
              aria-label={labelParts.join(', ')}
              data-testid={`inv-slot-${item.id}`}
              onClick={(e) => {
                dismissHover();
                if (!isPartyStash && e.shiftKey && onQuickToggleEquipped) {
                  onQuickToggleEquipped(item);
                  return;
                }
                onSlotClick?.(item);
              }}
              onDragStart={(e) => {
                dismissHover();
                setDraggingId(item.id);
                try {
                  e.dataTransfer.setData('text/plain', item.id);
                  e.dataTransfer.effectAllowed = 'move';
                } catch {
                  // Ignore synthetic drag events without dataTransfer.
                }
                onDragStartItem?.(item.id);
              }}
              onDragOver={
                onReorderItems
                  ? (e) => {
                      if (!draggingId || draggingId === item.id) return;
                      e.preventDefault();
                      if (dragOverId !== item.id) setDragOverId(item.id);
                    }
                  : undefined
              }
              onDragLeave={() => {
                if (dragOverId === item.id) setDragOverId(null);
              }}
              onDrop={
                onReorderItems
                  ? (e) => {
                      e.preventDefault();
                      setDragOverId(null);
                      let sourceId: string | null = null;
                      try {
                        sourceId = e.dataTransfer?.getData('text/plain') || null;
                      } catch {
                        // Ignore synthetic drag events without dataTransfer.
                      }
                      sourceId = sourceId ?? draggingId;
                      setDraggingId(null);
                      if (sourceId && sourceId !== item.id && items.some((it) => it.id === sourceId)) {
                        onReorderItems(sourceId, item.id);
                      }
                    }
                  : undefined
              }
              onDragEnd={() => {
                setDraggingId(null);
                setDragOverId(null);
                onDragEndItem?.();
              }}
              onMouseEnter={(e) => showHover(e.currentTarget, item, false)}
              onMouseLeave={dismissHover}
              onFocus={(e) => showHover(e.currentTarget, item, true)}
              onBlur={dismissHover}
              onContextMenu={(e) => {
                dismissHover();
                contextMenu.openFromEvent(e, `${name} actions`, buildMenu(item));
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  focusSlot(idx + 1);
                  return;
                }
                if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  focusSlot(idx - 1);
                  return;
                }
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  focusSlot(idx + estimateColumns(gridRef.current));
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  focusSlot(idx - estimateColumns(gridRef.current));
                  return;
                }
                if (e.key === 'Home') {
                  e.preventDefault();
                  focusSlot(0);
                  return;
                }
                if (e.key === 'End') {
                  e.preventDefault();
                  focusSlot(items.length - 1);
                  return;
                }
                if (!isPartyStash && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'e' || e.key === 'E') && onQuickToggleEquipped) {
                  e.preventDefault();
                  onQuickToggleEquipped(item);
                  return;
                }
                if (!isPartyStash && !e.ctrlKey && !e.metaKey && !e.altKey && item.requiresAttunement && (e.key === 'a' || e.key === 'A') && onQuickToggleAttuned) {
                  e.preventDefault();
                  onQuickToggleAttuned(item);
                  return;
                }
                if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) dismissHover();
                handleContextMenuKey(e, contextMenu, `${name} actions`, () => buildMenu(item));
              }}
            >
              {qty > 1 && (
                <span className="inv-grid-slot__qty tabular" aria-hidden="true">
                  ×{qty}
                </span>
              )}

              <span className="inv-grid-slot__pips" aria-hidden="true">
                {!isPartyStash && item.equipped && (
                  <span className="inv-grid-slot__pip inv-grid-slot__pip--equipped" title="Equipped">E</span>
                )}
                {!isPartyStash && item.requiresAttunement && (
                  <span
                    className={`inv-grid-slot__pip ${item.attuned ? 'inv-grid-slot__pip--attuned' : 'inv-grid-slot__pip--unattuned'}`}
                    title={item.attuned ? 'Attuned' : 'Requires attunement'}
                  >
                    A
                  </span>
                )}
                {(isStale || isInactive) && (
                  <span
                    className="inv-grid-slot__pip inv-grid-slot__pip--warn"
                    title={isStale ? 'Update available' : 'Inactive'}
                  >
                    !
                  </span>
                )}
              </span>

              <span className="inv-grid-slot__art">
                <EntityImage
                  src={item.imageUrl}
                  icon={item.icon ?? defaultIconForEntity(item)}
                  name={item.name}
                  category={item.category}
                  size="thumb"
                  zoomable={false}
                />
              </span>

              <span className="inv-grid-slot__label">{name}</span>
            </button>
          );
        })}

        {Array.from({ length: emptyCount }).map((_, idx) => (
          <div key={`empty-${idx}`} className="inv-grid-slot inv-grid-slot--empty" aria-hidden="true" />
        ))}
      </div>

      {hovered && (
        <ItemHoverCard
          item={hovered.item}
          allItems={allItems}
          anchorRect={hovered.rect}
          isStale={Boolean(staleIds?.has(hovered.item.id))}
          isPartyStash={isPartyStash}
          hint={hoverHint}
        />
      )}
    </>
  );
}
