import { ReactNode, useEffect, useRef, useState } from 'react';
import { weaponMasteryTip } from '../engine/weapon-mastery';
import {
  ALL_COL_SPANS,
  gapPxFor,
  heightFromDrag,
  moveWidgetById,
  newestLines,
  reorderWidget,
  resizeWidget,
  rowSpanFor,
  setWidgetAccent,
  setWidgetSize,
  spanForDrag,
  tidyModularLayout,
  toggleWidgetVisibility,
} from '../engine/layout-engine';
import {
  WidgetAccent,
  WidgetColSpan,
  WidgetHeightPreset,
  WidgetId,
  WidgetSize,
  WorkspaceLayoutConfig,
} from '../types/layout';
import { RawCharacterState, ResolvedActivity, ResolvedCharacterSheet } from '../types/character';
import { CombatEncounterState } from '../types/combat';
import { CampaignRecord } from '../types/campaign';
import { formatWorldClock } from '../engine/dm-tools';
import { parse5eToolsEntries } from '../engine/tags';
import { scaleDiceForUpcast } from '../engine/dice';
import { InventoryHub } from './InventoryHub';
import { ItemCategory } from '../types/compendium';
import type { SheetBlocks } from './sheet/types';
import { useContextMenu } from './ContextMenuProvider';

interface ModularCanvasProps {
  layout: WorkspaceLayoutConfig;
  onChangeLayout: (next: WorkspaceLayoutConfig) => void;
  isEditing: boolean;
  canUndoEdit?: boolean;
  canRedoEdit?: boolean;
  onUndoEdit?: () => void;
  onRedoEdit?: () => void;
  sheet: ResolvedCharacterSheet;
  rawChar: RawCharacterState;
  /** Shared sheet blocks (vitals, abilities, skills, conditions, actions, spells, features), built once in app/panels.tsx. */
  sheetBlocks: SheetBlocks;
  onTriggerActivity: (activity: ResolvedActivity, slotLevelOverride?: number, asRitual?: boolean) => void;
  onRollInlineExpression: (label: string, expression: string) => void;
  onLog?: (message: string, tone?: 'info' | 'warn') => void;
  onToggleEquipped: (itemId: string) => void;
  onToggleAttuned: (itemId: string) => void;
  onOpenGearDrawer: () => void;
  encounter: CombatEncounterState;
  combatDrawerNode: ReactNode;
  miniVttNode: ReactNode;
  descriptionNode?: ReactNode;
  companionsNode?: ReactNode;
  tableToolsNode?: ReactNode;
  consoleLines: Array<{ id: string; text: string; tone: string }>;
  isPlayerRole?: boolean;
  campaign?: CampaignRecord;
  characterList?: RawCharacterState[];
  onAdvanceClock?: (minutes: number) => void;
  onAssignLootToCharacter?: (itemName: string, characterId: string) => Promise<void>;
  onDistributeGold?: (gp: number) => Promise<void>;
  onUpdateQuantity?: (itemId: string, delta: number) => void;
  onUpdateContainer?: (itemId: string, container: string) => void;
  onUpdateCurrency?: (coin: 'cp' | 'sp' | 'ep' | 'gp' | 'pp', value: number) => void;
  onSimplifyCurrency?: () => void;
  onDepositToPartyStash?: (itemId: string) => void;
  onClaimPartyStashItem?: (stashId: string) => void;
  onAddPartyStashItem?: (name: string, category: ItemCategory, quantity: number) => void;
}


export function ModularCanvas({
  layout,
  onChangeLayout,
  isEditing,
  canUndoEdit = false,
  canRedoEdit = false,
  onUndoEdit,
  onRedoEdit,
  sheet,
  rawChar,
  sheetBlocks,
  onTriggerActivity,
  onRollInlineExpression,
  onLog,
  onToggleEquipped,
  onToggleAttuned,
  onOpenGearDrawer,
  encounter,
  combatDrawerNode,
  miniVttNode,
  descriptionNode,
  companionsNode,
  tableToolsNode,
  consoleLines,
  isPlayerRole = false,
  campaign,
  characterList = [],
  onAdvanceClock,
  onAssignLootToCharacter,
  onDistributeGold,
  onUpdateQuantity,
  onUpdateContainer,
  onUpdateCurrency,
  onSimplifyCurrency,
  onDepositToPartyStash,
  onClaimPartyStashItem,
  onAddPartyStashItem,
}: ModularCanvasProps) {
  const contextMenu = useContextMenu();
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [resizingInfo, setResizingInfo] = useState<{ id: WidgetId; text: string } | null>(null);
  const [collapsedIds, setCollapsedIds] = useState<Set<WidgetId>>(() => new Set());
  const [focusedWidgetId, setFocusedWidgetId] = useState<WidgetId | null>(null);
  /** Grid rows each block spans (measured height), so short blocks leave no gap under them. */
  const [rowSpans, setRowSpans] = useState<Record<string, number>>({});
  const [lootTargetId, setLootTargetId] = useState('');
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('dnd-forge-pinned-actions');
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const canvasRef = useRef<HTMLDivElement | null>(null);

  const togglePin = (id: string) => {
    const next = pinnedIds.includes(id)
      ? pinnedIds.filter((x) => x !== id)
      : [...pinnedIds, id];
    setPinnedIds(next);
    try {
      localStorage.setItem('dnd-forge-pinned-actions', JSON.stringify(next));
    } catch (err) {
      onLog?.(`Could not save pinned action: ${err instanceof Error ? err.message : String(err)}`, 'warn');
    }
  };

  const allActivities: ResolvedActivity[] = [
    ...sheet.actionsByEconomy.action,
    ...sheet.actionsByEconomy.bonus_action,
    ...sheet.actionsByEconomy.reaction,
    ...sheet.actionsByEconomy.free,
    ...sheet.actionsByEconomy.special,
  ];

  const resizingRef = useRef(false);
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  useEffect(() => () => {
    resizeCleanupRef.current?.();
    resizeCleanupRef.current = null;
  }, []);

  useEffect(() => {
    if (!focusedWidgetId) return;
    if (isEditing) {
      setFocusedWidgetId(null);
      return;
    }
    const target = layout.widgets.find((w) => w.id === focusedWidgetId);
    const hiddenByRole = isPlayerRole && (focusedWidgetId === 'dm_notes' || focusedWidgetId === 'dm_loot');
    if (!target || !target.visible || hiddenByRole) {
      setFocusedWidgetId(null);
    }
  }, [focusedWidgetId, isEditing, isPlayerRole, layout.widgets]);

  useEffect(() => {
    if (!focusedWidgetId) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('[role="dialog"], [aria-modal="true"]')) return;
      e.preventDefault();
      setFocusedWidgetId(null);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [focusedWidgetId]);

  const toggleCollapsed = (id: WidgetId) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const zoomOf = (el: HTMLElement | null) => Number.parseFloat(el ? getComputedStyle(el).zoom : '1') || 1;
  const unzoomedHeight = (el: HTMLElement | null) =>
    el ? el.getBoundingClientRect().height / (zoomOf(canvasRef.current) * zoomOf(el)) : 320;

  const startResizePointer = (
    widgetId: WidgetId,
    startSpan: WidgetColSpan,
    startHeightPx: number,
    blockEl: HTMLElement | null,
    startX: number,
    startY: number,
    axis: 'x' | 'y' | 'both'
  ) => {
    // clean up any previous drag listener if still attached
    resizeCleanupRef.current?.();
    // the block is draggable for reordering; while a handle is held, that drag must not start
    resizingRef.current = true;
    const canvasWidth = canvasRef.current?.getBoundingClientRect().width || 1100;
    // the size setting zooms the canvas: pointer distances are on screen, a block's `height` is in its own (zoomed) pixels
    // (the block's own Small / Large zoom counts too)
    const zoom = zoomOf(canvasRef.current) * zoomOf(blockEl);

    const onMove = (ev: PointerEvent) => {
      let nextSpan = startSpan;
      let nextHeight: number | undefined = undefined;
      if (axis === 'x' || axis === 'both') {
        nextSpan = spanForDrag(startSpan, ev.clientX - startX, canvasWidth);
      }
      if (axis === 'y' || axis === 'both') {
        nextHeight = heightFromDrag(startHeightPx, ev.clientY - startY, zoom);
      }
      setResizingInfo({
        id: widgetId,
        text: nextHeight ? `${nextSpan}/12 cols • ${nextHeight}px` : `${nextSpan}/12 cols`,
      });
      onChangeLayout(resizeWidget(layoutRef.current, widgetId, nextSpan, undefined, nextHeight));
    };

    const cleanup = () => {
      resizingRef.current = false;
      setResizingInfo(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      if (resizeCleanupRef.current === cleanup) resizeCleanupRef.current = null;
    };

    resizeCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };

  const gapPx = gapPxFor(layout.gap);
  const widgetIdsKey = layout.widgets
    .map((w) => `${w.id}:${w.colSpan ?? ''}:${w.heightPreset ?? ''}:${w.heightPx ?? ''}:${w.size ?? ''}`)
    .join('|');
  // pack: measure every block and give it as many small grid rows as it is tall. A ResizeObserver keeps it right when content changes.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const measure = () => {
      const zoom = Number.parseFloat(getComputedStyle(canvas).zoom) || 1;
      const next: Record<string, number> = {};
      canvas.querySelectorAll<HTMLElement>(':scope > [data-widget-id]').forEach((el) => {
        next[el.dataset.widgetId ?? ''] = rowSpanFor(el.getBoundingClientRect().height / zoom, gapPx);
      });
      setRowSpans((prev) => {
        const keys = Object.keys(next);
        return keys.length === Object.keys(prev).length && keys.every((k) => prev[k] === next[k]) ? prev : next;
      });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    canvas.querySelectorAll(':scope > [data-widget-id]').forEach((el) => ro.observe(el));
    return () => ro.disconnect();
  }, [gapPx, widgetIdsKey]);

  const renderActivityCompact = (act: ResolvedActivity) => {
    const dmg = act.computedDamage;
    const label =
      act.computedAttackBonus !== null
        ? `${act.computedAttackBonus >= 0 ? '+' : ''}${act.computedAttackBonus} / ${dmg ?? 'Roll'}`
        : act.type === 'save' && act.computedSaveDc !== null
          ? `DC ${act.computedSaveDc} ${act.saveAbility?.toUpperCase() ?? ''}`
          : dmg
            ? scaleDiceForUpcast(dmg, act.upcastDicePerLevel, 0)
            : 'Use';
    const descText = (act.resolvedDescription ?? act.description ?? '').trim();
    const parsed = descText
      ? parse5eToolsEntries(descText)
          .map((s) => (s.kind === 'text' ? s.value : s.display))
          .join('')
      : '';
    return (
      <div key={act.id} className="forge-list-row gap-2">
        <div className="modular-canvas__div">
          <div className="modular-canvas__div-2">
            {act.name}{' '}
            {act.weaponMastery && (
              <span className="badge modular-canvas__badge" title={weaponMasteryTip(act.weaponMastery)}>
                Mastery: {act.weaponMastery}
              </span>
            )}
          </div>
          {parsed && (
            <div className="forge-muted modular-canvas__muted">
              {parsed}
            </div>
          )}
        </div>
        <div className="forge-row gap-1">
          <button
            type="button"
            className="btn btn-sm modular-canvas__btn"
            style={{ color: pinnedIds.includes(act.id) ? 'var(--accent-gold)' : 'var(--text-muted)' }}
            onClick={() => togglePin(act.id)}
            aria-pressed={pinnedIds.includes(act.id)}
            aria-label={pinnedIds.includes(act.id) ? `Unpin ${act.name}` : `Pin ${act.name}`}
          >
            {pinnedIds.includes(act.id) ? '★' : '☆'}
          </button>
          <button
            type="button"
            className="btn btn-primary tabular forge-nowrap"
            onClick={() => onTriggerActivity(act)}
            aria-label={`Use ${act.name}${label === 'Use' ? '' : ` (${label})`}`}
          >
            {label}
          </button>
        </div>
      </div>
    );
  };

  const renderWidgetBody = (id: WidgetId): ReactNode => {
    switch (id) {
      case 'vitals':
        return (
          <div className="forge-stack">
            {sheetBlocks.hpNode}
            {sheetBlocks.restNode}
            {sheetBlocks.resourcesNode}
          </div>
        );

      case 'abilities':
        return sheetBlocks.abilitiesNode;

      case 'skills':
        return sheetBlocks.skillsNode;

      case 'conditions':
        return <div className="forge-stack">{sheetBlocks.conditionsNode}</div>;

      case 'buffs_actions':
        return sheetBlocks.actionsNode;

      case 'pinned_favorites': {
        const pinned = allActivities.filter((a) => pinnedIds.includes(a.id));
        return pinned.length === 0 ? (
          <div className="forge-muted text-md">
            Click ☆ on any action or spell to pin your favorites here.
          </div>
        ) : (
          <div className="forge-stack">{pinned.map(renderActivityCompact)}</div>
        );
      }

      case 'spells':
        return sheetBlocks.spellsNode;


      case 'inventory': {
        return (
          <InventoryHub
            mode="personal"
            characterName={rawChar.name}
            items={rawChar.items}
            currency={rawChar.currency}
            attunementCount={sheet.attunementCount}
            carry={sheet.carry}
            carryBreakdown={sheet.breakdowns['carry.capacity']}
            campaign={campaign ?? null}
            onToggleEquipped={onToggleEquipped}
            onToggleAttuned={onToggleAttuned}
            onUpdateQuantity={onUpdateQuantity ?? (() => {})}
            onUpdateContainer={onUpdateContainer}
            onUpdateCurrency={onUpdateCurrency}
            onSimplifyCurrency={onSimplifyCurrency}
            onDepositToPartyStash={onDepositToPartyStash}
            onOpenGearDrawer={onOpenGearDrawer}
          />
        );
      }

      case 'party_inventory': {
        return (
          <InventoryHub
            mode="party"
            characterName={rawChar.name}
            items={rawChar.items}
            currency={rawChar.currency}
            attunementCount={sheet.attunementCount}
            carry={sheet.carry}
            carryBreakdown={sheet.breakdowns['carry.capacity']}
            campaign={campaign ?? null}
            onToggleEquipped={onToggleEquipped}
            onToggleAttuned={onToggleAttuned}
            onUpdateQuantity={onUpdateQuantity ?? (() => {})}
            onClaimPartyStashItem={onClaimPartyStashItem}
            onAddPartyStashItem={onAddPartyStashItem}
          />
        );
      }

      case 'features_notes':
        return sheetBlocks.featuresNode;


      case 'description':
        return <div className="modular-canvas__div-4">{descriptionNode}</div>;

      case 'companions':
        return <div className="modular-canvas__div-4">{companionsNode}</div>;
      case 'table_tools':
        return <div className="modular-canvas__div-4">{tableToolsNode}</div>;

      case 'combat_tracker':
        return <div className="modular-canvas__div-4">{combatDrawerNode}</div>;

      case 'mini_vtt':
        return <div className="modular-canvas__div-4">{miniVttNode}</div>;

      case 'dice_console':
        return (
          <div className="forge-stack">
            <div className="forge-row gap-2 wrap">
              {['1d20', '1d12', '1d10', '1d8', '1d6', '1d4'].map((expr) => (
                <button
                  key={expr}
                  type="button"
                  className="btn tabular"
                  onClick={() => onRollInlineExpression(`Quick ${expr}`, expr)}
                >
                  {expr}
                </button>
              ))}
            </div>
            <div className="forge-stack modular-canvas__stack-2">
              {newestLines(consoleLines, 8).map((line) => (
                <div key={line.id} className="forge-muted tabular text-sm">
                  {line.text}
                </div>
              ))}
            </div>
          </div>
        );

      case 'dm_notes':
        if (isPlayerRole || !campaign) {
          return <div className="forge-muted text-md">DM-only widget.</div>;
        }
        return (
          <div className="forge-stack">
            <div className="forge-row-between wrap gap-2">
              <strong className="tabular modular-canvas__tabular">
                {formatWorldClock(campaign.clock)}
              </strong>
              <span className="badge">{campaign.clock.weather}</span>
            </div>
            {onAdvanceClock && (
              <div className="pill-row">
                <button type="button" className="btn" onClick={() => onAdvanceClock(10)}>+10m</button>
                <button type="button" className="btn" onClick={() => onAdvanceClock(60)}>+1h</button>
                <button type="button" className="btn" onClick={() => onAdvanceClock(480)}>+8h</button>
                <button type="button" className="btn" onClick={() => onAdvanceClock(1440)}>+1d</button>
              </div>
            )}
            <div className="forge-stack modular-canvas__stack-3">
              {campaign.entries.slice(0, 5).map((entry) => (
                <div key={entry.id} className="subpanel modular-canvas__subpanel-3">
                  <div className="modular-canvas__div-2">
                    {entry.title} <span className="badge">{entry.category.toUpperCase()}</span>
                  </div>
                  {entry.summary && <div className="forge-muted text-sm">{entry.summary}</div>}
                </div>
              ))}
            </div>
          </div>
        );

      case 'dm_loot':
        if (isPlayerRole || !campaign) {
          return <div className="forge-muted text-md">DM-only widget.</div>;
        }
        return (
          <div className="forge-stack">
            <div className="forge-row-between wrap gap-2">
              <span className="tabular">
                Party Gold: <strong>{campaign.partyLootGp.toLocaleString()} GP</strong>
              </span>
              {onDistributeGold && characterList.length > 0 && (
                <button
                  type="button"
                  className="btn"
                  disabled={campaign.partyLootGp < characterList.length}
                  onClick={() => void onDistributeGold(campaign.partyLootGp)}
                >
                  Split GP ({characterList.length} PCs)
                </button>
              )}
            </div>
            {characterList.length > 0 && campaign.partyLootItems.length > 0 && (
              <select
                aria-label="Stash recipient"
                className="forge-input"
                value={lootTargetId || characterList[0]?.id || ''}
                onChange={(e) => setLootTargetId(e.target.value)}
              >
                {characterList.map((c) => (
                  <option key={c.id} value={c.id}>
                    Recipient: {c.name}
                  </option>
                ))}
              </select>
            )}
            <div className="forge-stack modular-canvas__stack-3">
              {campaign.partyLootItems.length === 0 ? (
                <div className="forge-muted text-md">No stash items.</div>
              ) : (
                campaign.partyLootItems.map((itemName, idx) => (
                  <div key={`${itemName}-${idx}`} className="forge-list-row">
                    <span className="text-md">{itemName}</span>
                    {onAssignLootToCharacter && characterList.length > 0 && (
                      <button
                        type="button"
                        className="btn"
                        onClick={() =>
                          void onAssignLootToCharacter(itemName, lootTargetId || characterList[0]!.id)
                        }
                      >
                        Give
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        );
    }
  };

  return (
    <div className="modular-shell">
      {(encounter.combatants.length > 1 || encounter.round > 1) &&
        !layout.widgets.find((w) => w.id === 'mini_vtt')?.visible && (
          <div className="subpanel forge-row-between modular-canvas__subpanel-4">
            <span className="badge">Combat Active (Round {encounter.round})</span>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onChangeLayout(toggleWidgetVisibility(layout, 'mini_vtt'))}
            >
              Show Battlemap Block
            </button>
          </div>
        )}
      {isEditing && (
        <div className="modular-edit-qol-bar subpanel forge-row-between wrap gap-2" role="toolbar" aria-label="Edit blocks tools">
          <span className="forge-muted text-sm">Drag blocks to reorder, drag edges to resize, or press Alt+E when done.</span>
          <div className="forge-row gap-2">
            <button
              type="button"
              className="btn customize-btn"
              onClick={() => onChangeLayout(tidyModularLayout(layout))}
              title="Compact visible blocks into balanced 12-column rows"
            >
              Tidy Grid
            </button>
            {onUndoEdit && (
              <button
                type="button"
                className="btn customize-btn"
                disabled={!canUndoEdit}
                onClick={onUndoEdit}
                aria-label="Undo layout edit"
              >
                Undo
              </button>
            )}
            {onRedoEdit && (
              <button
                type="button"
                className="btn customize-btn"
                disabled={!canRedoEdit}
                onClick={onRedoEdit}
                aria-label="Redo layout edit"
              >
                Redo
              </button>
            )}
          </div>
        </div>
      )}
      <div
        ref={canvasRef}
        className={`modular-canvas ${isEditing ? 'editing' : ''} ${focusedWidgetId ? 'has-focused' : ''}`}
        style={{ columnGap: gapPx }}
      >
        {layout.widgets.map((w, idx) => {
          if (!w.visible) return null;
          if (isPlayerRole && (w.id === 'dm_notes' || w.id === 'dm_loot')) return null;
          if (focusedWidgetId && focusedWidgetId !== w.id) return null;
          const isCollapsed = collapsedIds.has(w.id) && focusedWidgetId !== w.id;
          const isFocused = focusedWidgetId === w.id;
          return (
            <section
              key={w.id}
              data-widget-id={w.id}
              data-accent={w.accent ?? 'default'}
              data-block-size={w.size}
              className={`widget-frame height-${w.heightPreset} ${isEditing ? 'editing' : ''} ${
                isCollapsed ? 'is-collapsed' : ''
              } ${isFocused ? 'is-focused' : ''} ${
                dragOverIndex === idx ? 'drag-over' : ''
              }`}
              style={{
                gridColumn: isFocused ? '1 / -1' : `span ${w.colSpan}`,
                gridRow: isFocused ? 'auto' : `span ${isCollapsed ? 1 : rowSpans[w.id] ?? 1}`,
                ...(!isCollapsed && !isFocused && w.heightPx ? { height: w.heightPx } : {}),
              }}
              draggable={isEditing}
              onDragStart={(e) => {
                if (resizingRef.current) {
                  e.preventDefault();
                  return;
                }
                setDragIndex(idx);
              }}
              onDragOver={(e) => {
                if (!isEditing) return;
                e.preventDefault();
                setDragOverIndex(idx);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOverIndex(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragIndex !== null && dragIndex !== idx) {
                  onChangeLayout(reorderWidget(layout, dragIndex, idx));
                }
                setDragIndex(null);
                setDragOverIndex(null);
              }}
            >
              <div
                className="widget-toolbar"
                onContextMenu={(e) =>
                  contextMenu.openFromEvent(e, `${w.label} widget`, [
                    { key: 'g-w', group: w.label },
                    {
                      key: 'move-prev',
                      label: 'Move earlier',
                      onSelect: () => onChangeLayout(moveWidgetById(layout, w.id, -1)),
                    },
                    {
                      key: 'move-next',
                      label: 'Move later',
                      onSelect: () => onChangeLayout(moveWidgetById(layout, w.id, 1)),
                    },
                    {
                      key: 'size',
                      label: 'Block size',
                      closeOnSelect: true,
                      pills: (['small', 'normal', 'large'] as const).map((sz) => ({
                        key: `sz-${sz}`,
                        label: sz[0]!.toUpperCase() + sz.slice(1),
                        active: (w.size ?? 'normal') === sz,
                        onSelect: () => onChangeLayout(setWidgetSize(layout, w.id, sz)),
                      })),
                    },
                    {
                      key: 'hide',
                      label: 'Hide widget',
                      danger: true,
                      onSelect: () => onChangeLayout(toggleWidgetVisibility(layout, w.id)),
                    },
                  ])
                }
              >
                <div className="widget-drag-handle">
                  {isEditing && <span aria-hidden="true">⠿</span>}
                  <span>{w.label.toUpperCase()}</span>
                </div>
                {!isEditing && (
                  <div className="widget-header-actions">
                    <button
                      type="button"
                      className="btn customize-btn"
                      aria-label={isCollapsed ? `Expand ${w.label}` : `Collapse ${w.label}`}
                      aria-expanded={!isCollapsed}
                      title={isCollapsed ? 'Expand block' : 'Collapse block'}
                      onClick={() => toggleCollapsed(w.id)}
                    >
                      {isCollapsed ? '▸' : '▾'}
                    </button>
                    <button
                      type="button"
                      className="btn customize-btn"
                      aria-label={isFocused ? `Exit focus view for ${w.label}` : `Focus ${w.label}`}
                      title={isFocused ? 'Restore grid (Esc)' : 'Maximize block'}
                      onClick={() => setFocusedWidgetId(isFocused ? null : w.id)}
                    >
                      {isFocused ? '⤡' : '⤢'}
                    </button>
                  </div>
                )}
                {isEditing && (
                  <div className="widget-toolbar__tools">
                    <button type="button" className="btn customize-btn" title="Move earlier" aria-label={`Move ${w.label} earlier`} onClick={() => onChangeLayout(moveWidgetById(layout, w.id, -1))}>←</button>
                    <button type="button" className="btn customize-btn" title="Move later" aria-label={`Move ${w.label} later`} onClick={() => onChangeLayout(moveWidgetById(layout, w.id, 1))}>→</button>
                    <select
                      aria-label={`${w.label} width`}
                      className="forge-input widget-toolbar__select"
                      value={w.colSpan}
                      onChange={(e) => onChangeLayout(resizeWidget(layout, w.id, Number(e.target.value) as WidgetColSpan))}
                    >
                      {ALL_COL_SPANS.map((sp) => (
                        <option key={sp} value={sp}>{sp === 12 ? 'Full' : `${sp}/12`}</option>
                      ))}
                    </select>
                    <select
                      aria-label={`${w.label} size`}
                      className="forge-input widget-toolbar__select"
                      value={w.size ?? 'normal'}
                      onChange={(e) => onChangeLayout(setWidgetSize(layout, w.id, e.target.value as WidgetSize))}
                    >
                      <option value="small">Small</option>
                      <option value="normal">Normal</option>
                      <option value="large">Large</option>
                    </select>
                    <button type="button" className="btn customize-btn" onClick={() => onChangeLayout(toggleWidgetVisibility(layout, w.id))}>Hide</button>
                    <details className="widget-more">
                      <summary aria-label={`More options for ${w.label}`}>⋯</summary>
                      <div className="widget-more__menu">
                        <select
                          aria-label={`${w.label} height`}
                          className="forge-input widget-toolbar__select"
                          value={w.heightPreset}
                          onChange={(e) => onChangeLayout(resizeWidget(layout, w.id, w.colSpan, e.target.value as WidgetHeightPreset, null))}
                        >
                          <option value="auto">Auto H</option>
                          <option value="compact">Compact H</option>
                          <option value="tall">Tall H</option>
                        </select>
                        <select
                          aria-label={`${w.label} accent`}
                          className="forge-input widget-toolbar__select"
                          value={w.accent ?? 'default'}
                          onChange={(e) => onChangeLayout(setWidgetAccent(layout, w.id, e.target.value as WidgetAccent))}
                        >
                          <option value="default">Standard</option>
                          <option value="brand">Brand Tint</option>
                          <option value="gold">Gold Tint</option>
                        </select>
                      </div>
                    </details>
                  </div>
                )}
              </div>

              {resizingInfo?.id === w.id && (
                <div className="widget-resize-hud tabular">{resizingInfo.text}</div>
              )}

              <div className="widget-body">{renderWidgetBody(w.id)}</div>

              {isEditing && (
                <>
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={`Resize ${w.label} width`}
                    aria-valuemin={ALL_COL_SPANS[0]}
                    aria-valuemax={ALL_COL_SPANS[ALL_COL_SPANS.length - 1]}
                    aria-valuenow={w.colSpan}
                    tabIndex={0}
                    className="widget-resize-handle"
                    title="Drag horizontally to resize width"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const cardEl = e.currentTarget.parentElement;
                      const h = unzoomedHeight(cardEl);
                      startResizePointer(w.id, w.colSpan, h, cardEl, e.clientX, e.clientY, 'x');
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                      e.preventDefault();
                      const curIdx = ALL_COL_SPANS.indexOf(w.colSpan);
                      const nextIdx = Math.max(0, Math.min(ALL_COL_SPANS.length - 1, curIdx + (e.key === 'ArrowRight' ? 1 : -1)));
                      onChangeLayout(resizeWidget(layoutRef.current, w.id, ALL_COL_SPANS[nextIdx]!));
                    }}
                  />
                  <div
                    role="separator"
                    aria-orientation="horizontal"
                    aria-label={`Resize ${w.label} height`}
                    aria-valuemin={160}
                    aria-valuemax={1600}
                    aria-valuenow={Math.round(w.heightPx ?? 240)}
                    tabIndex={0}
                    className="widget-resize-handle-y"
                    title="Drag vertically to resize height"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const cardEl = e.currentTarget.parentElement;
                      const h = unzoomedHeight(cardEl);
                      startResizePointer(w.id, w.colSpan, h, cardEl, e.clientX, e.clientY, 'y');
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                      e.preventDefault();
                      const cardEl = e.currentTarget.parentElement;
                      const h = unzoomedHeight(cardEl);
                      const nextH = Math.max(160, Math.round(h + (e.key === 'ArrowDown' ? 24 : -24)));
                      onChangeLayout(resizeWidget(layoutRef.current, w.id, w.colSpan, undefined, nextH));
                    }}
                  />
                  <div
                    role="separator"
                    aria-label={`Resize ${w.label} width and height`}
                    aria-valuemin={ALL_COL_SPANS[0]}
                    aria-valuemax={ALL_COL_SPANS[ALL_COL_SPANS.length - 1]}
                    aria-valuenow={w.colSpan}
                    aria-valuetext={`${w.colSpan} of 12 columns, ${Math.round(w.heightPx ?? 240)}px height`}
                    tabIndex={0}
                    className="widget-resize-handle-corner"
                    title="Drag corner to resize width & height"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const cardEl = e.currentTarget.parentElement;
                      const h = unzoomedHeight(cardEl);
                      startResizePointer(w.id, w.colSpan, h, cardEl, e.clientX, e.clientY, 'both');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                        e.preventDefault();
                        const curIdx = ALL_COL_SPANS.indexOf(w.colSpan);
                        const nextIdx = Math.max(0, Math.min(ALL_COL_SPANS.length - 1, curIdx + (e.key === 'ArrowRight' ? 1 : -1)));
                        onChangeLayout(resizeWidget(layoutRef.current, w.id, ALL_COL_SPANS[nextIdx]!));
                      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                        e.preventDefault();
                        const cardEl = e.currentTarget.parentElement;
                        const h = unzoomedHeight(cardEl);
                        const nextH = Math.max(160, Math.round(h + (e.key === 'ArrowDown' ? 24 : -24)));
                        onChangeLayout(resizeWidget(layoutRef.current, w.id, w.colSpan, undefined, nextH));
                      }
                    }}
                  />
                </>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
