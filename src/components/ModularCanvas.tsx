import { ReactNode, useRef, useState } from 'react';
import {
  BUILTIN_LAYOUT_PRESETS,
  moveWidgetById,
  readStoredSavedLayouts,
  reorderWidget,
  resizeWidget,
  spanForDrag,
  saveCustomLayoutPreset,
  setWidgetAccent,
  toggleWidgetVisibility,
} from '../engine/layout-engine';
import {
  WidgetAccent,
  WidgetColSpan,
  WidgetHeightPreset,
  WidgetId,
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

interface ModularCanvasProps {
  layout: WorkspaceLayoutConfig;
  onChangeLayout: (next: WorkspaceLayoutConfig) => void;
  isEditing: boolean;
  onToggleEditing: (editing: boolean) => void;
  onOpenThemeStudio: () => void;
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

const QUICK_SPANS: WidgetColSpan[] = [3, 4, 6, 8, 12];

export function ModularCanvas({
  layout,
  onChangeLayout,
  isEditing,
  onToggleEditing,
  onOpenThemeStudio,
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
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [resizingInfo, setResizingInfo] = useState<{ id: WidgetId; text: string } | null>(null);
  const [savedPresets, setSavedPresets] = useState<WorkspaceLayoutConfig[]>(() => readStoredSavedLayouts());
  const [presetNameInput, setPresetNameInput] = useState('');
  const [lootTargetId, setLootTargetId] = useState('');
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('dnd-forge-pinned-actions');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const canvasRef = useRef<HTMLDivElement | null>(null);

  const togglePin = (id: string) => {
    setPinnedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem('dnd-forge-pinned-actions', JSON.stringify(next));
      } catch (err) {
        onLog?.(`Could not save pinned action: ${err instanceof Error ? err.message : String(err)}`, 'warn');
      }
      return next;
    });
  };

  const hiddenWidgets = layout.widgets.filter((w) => !w.visible);
  const allActivities: ResolvedActivity[] = [
    ...sheet.actionsByEconomy.action,
    ...sheet.actionsByEconomy.bonus_action,
    ...sheet.actionsByEconomy.reaction,
    ...sheet.actionsByEconomy.free,
    ...sheet.actionsByEconomy.special,
  ];

  const resizingRef = useRef(false);
  const startResizePointer = (
    widgetId: WidgetId,
    startSpan: WidgetColSpan,
    startHeightPx: number,
    startX: number,
    startY: number,
    axis: 'x' | 'y' | 'both'
  ) => {
    // the block is draggable for reordering; while a handle is held, that drag must not start
    resizingRef.current = true;
    const canvasWidth = canvasRef.current?.getBoundingClientRect().width || 1100;
    // the size setting zooms the canvas: pointer distances are on screen, a block's `height` is in its own (zoomed) pixels
    const zoom = Number.parseFloat(canvasRef.current ? getComputedStyle(canvasRef.current).zoom : '1') || 1;

    const onMove = (ev: PointerEvent) => {
      let nextSpan = startSpan;
      let nextHeight: number | undefined = undefined;
      if (axis === 'x' || axis === 'both') {
        nextSpan = spanForDrag(startSpan, ev.clientX - startX, canvasWidth);
      }
      if (axis === 'y' || axis === 'both') {
        nextHeight = Math.max(180, Math.min(820, Math.round((startHeightPx + (ev.clientY - startY)) / zoom)));
      }
      setResizingInfo({
        id: widgetId,
        text: nextHeight ? `${nextSpan}/12 cols • ${nextHeight}px` : `${nextSpan}/12 cols`,
      });
      onChangeLayout(resizeWidget(layout, widgetId, nextSpan, undefined, nextHeight));
    };

    const onUp = () => {
      resizingRef.current = false;
      setResizingInfo(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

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
              <span className="badge modular-canvas__badge">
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
              {consoleLines.slice(-8).reverse().map((line) => (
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
        <div className="modular-edit-bar" role="region" aria-label="Layout editor toolbar">
          <div className="forge-row wrap gap-3">
            <strong>Customize Blocks</strong>
            <select
              aria-label="Load layout preset"
              className="forge-input"
              value={layout.id}
              onChange={(e) => {
                const preset = [...BUILTIN_LAYOUT_PRESETS, ...savedPresets].find(
                  (p) => p.id === e.target.value
                );
                if (preset) onChangeLayout(structuredClone(preset));
              }}
            >
              {BUILTIN_LAYOUT_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  Preset: {p.name}
                </option>
              ))}
              {savedPresets.map((p) => (
                <option key={p.id} value={p.id}>
                  Saved: {p.name}
                </option>
              ))}
              {![...BUILTIN_LAYOUT_PRESETS, ...savedPresets].some((p) => p.id === layout.id) && (
                <option value={layout.id}>{layout.name}</option>
              )}
            </select>
            <input
              aria-label="Save custom layout preset name"
              type="text"
              className="forge-input modular-canvas__input-3"
              placeholder="Save preset as..."
              value={presetNameInput}
              onChange={(e) => setPresetNameInput(e.target.value)}
            />
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (!presetNameInput.trim()) return;
                const updated = saveCustomLayoutPreset(layout, presetNameInput);
                setSavedPresets(updated);
                if (updated[0]) onChangeLayout(structuredClone(updated[0]));
                setPresetNameInput('');
              }}
            >
              Save Preset
            </button>
            <button type="button" className="btn" onClick={onOpenThemeStudio}>
              Theme &amp; Share...
            </button>
          </div>
          <div className="forge-row wrap gap-2">
            <button
              type="button"
              className="btn"
              onClick={() => onChangeLayout(structuredClone(BUILTIN_LAYOUT_PRESETS[0]!))}
            >
              Reset Default
            </button>
            <button type="button" className="btn btn-primary" onClick={() => onToggleEditing(false)}>
              Done Editing
            </button>
          </div>
          {hiddenWidgets.length > 0 && (
            <div className="pill-row modular-canvas__pill-row">
              <span className="muted-label">Hidden blocks (click to restore):</span>
              {hiddenWidgets.map((hw) => (
                <button
                  key={hw.id}
                  type="button"
                  className="pill"
                  onClick={() => onChangeLayout(toggleWidgetVisibility(layout, hw.id))}
                >
                  + {hw.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div
        ref={canvasRef}
        className={`modular-canvas ${isEditing ? 'editing' : ''}`}
        style={{
          gap: layout.gap === 'tight' ? 6 : layout.gap === 'wide' ? 16 : 10,
        }}
      >
        {layout.widgets.map((w, idx) => {
          if (!w.visible) return null;
          if (isPlayerRole && (w.id === 'dm_notes' || w.id === 'dm_loot')) return null;
          return (
            <section
              key={w.id}
              data-accent={w.accent ?? 'default'}
              className={`widget-frame height-${w.heightPreset} ${isEditing ? 'editing' : ''} ${
                dragOverIndex === idx ? 'drag-over' : ''
              }`}
              style={{
                gridColumn: `span ${w.colSpan}`,
                ...(w.heightPx ? { height: w.heightPx } : {}),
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
              onDragLeave={() => setDragOverIndex(null)}
              onDrop={(e) => {
                e.preventDefault();
                if (dragIndex !== null && dragIndex !== idx) {
                  onChangeLayout(reorderWidget(layout, dragIndex, idx));
                }
                setDragIndex(null);
                setDragOverIndex(null);
              }}
            >
              <div className="widget-toolbar">
                <div className="widget-drag-handle">
                  {isEditing && <span aria-hidden="true">⠿</span>}
                  <span>{w.label.toUpperCase()}</span>
                </div>
                {isEditing && (
                  <div className="forge-row wrap gap-1">
                    <button
                      type="button"
                      className="btn"
                      title="Move earlier"
                      onClick={() => onChangeLayout(moveWidgetById(layout, w.id, -1))}
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      className="btn"
                      title="Move later"
                      onClick={() => onChangeLayout(moveWidgetById(layout, w.id, 1))}
                    >
                      →
                    </button>
                    {QUICK_SPANS.map((sp) => (
                      <button
                        key={sp}
                        type="button"
                        className={`pill ${w.colSpan === sp ? 'active' : ''}`}
                        style={{ padding: '1px 5px', fontSize: 10 }}
                        onClick={() => onChangeLayout(resizeWidget(layout, w.id, sp))}
                      >
                        {sp === 12 ? 'Full' : `${sp}/12`}
                      </button>
                    ))}
                    <select
                      aria-label={`${w.label} height`}
                      className="forge-input modular-canvas__input-4"
                      value={w.heightPreset}
                      onChange={(e) =>
                        onChangeLayout(
                          resizeWidget(layout, w.id, w.colSpan, e.target.value as WidgetHeightPreset, null)
                        )
                      }
                    >
                      <option value="auto">Auto H</option>
                      <option value="compact">Compact H</option>
                      <option value="tall">Tall H</option>
                    </select>
                    <select
                      aria-label={`${w.label} accent`}
                      className="forge-input modular-canvas__input-4"
                      value={w.accent ?? 'default'}
                      onChange={(e) =>
                        onChangeLayout(setWidgetAccent(layout, w.id, e.target.value as WidgetAccent))
                      }
                    >
                      <option value="default">Standard</option>
                      <option value="brand">Brand Tint</option>
                      <option value="gold">Gold Tint</option>
                    </select>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => onChangeLayout(toggleWidgetVisibility(layout, w.id))}
                    >
                      Hide
                    </button>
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
                    tabIndex={0}
                    className="widget-resize-handle"
                    title="Drag horizontally to resize width"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const cardEl = e.currentTarget.parentElement;
                      const h = cardEl ? cardEl.getBoundingClientRect().height : 320;
                      startResizePointer(w.id, w.colSpan, h, e.clientX, e.clientY, 'x');
                    }}
                  />
                  <div
                    role="separator"
                    aria-orientation="horizontal"
                    aria-label={`Resize ${w.label} height`}
                    tabIndex={0}
                    className="widget-resize-handle-y"
                    title="Drag vertically to resize height"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const cardEl = e.currentTarget.parentElement;
                      const h = cardEl ? cardEl.getBoundingClientRect().height : 320;
                      startResizePointer(w.id, w.colSpan, h, e.clientX, e.clientY, 'y');
                    }}
                  />
                  <div
                    aria-label={`Resize ${w.label} width and height`}
                    className="widget-resize-handle-corner"
                    title="Drag corner to resize width & height"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const cardEl = e.currentTarget.parentElement;
                      const h = cardEl ? cardEl.getBoundingClientRect().height : 320;
                      startResizePointer(w.id, w.colSpan, h, e.clientX, e.clientY, 'both');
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
