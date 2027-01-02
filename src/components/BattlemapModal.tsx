import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { sizeToGridCells } from '../engine/dm-tools';
import { computeVisionField, darkvisionOf, visionOptionsOf } from '../engine/vtt-vision';
import { clampGroupMove, membersInBox } from '../engine/group-move';
import type { EquipmentLight } from '../engine/light-sources';
import { computeRangeAndCover, aimAngleDeg, getCombatantsInAoe, measureHexDistanceFeet, type AoeShape } from '../engine/vtt-aoe';
import { collectPathOaTriggers, detectOpportunityAttacks } from '../engine/opportunity-attack';
import { effectiveSpeedFeet, type ManeuverKind } from '../engine/combat-maneuvers';
import type { ResolvedActivity } from '../types/character';
import {
  CELL_PX,
  EMPTY_TERRAIN,
  LAYER_OPTIONS,
  LIGHT_BRUSHES,
  MENU_TOOL_LABELS,
  MIN_ZOOM,
  SKETCH_COLORS,
  SKETCH_WIDTHS,
  type DraftAoE,
  type MapLayerKey,
  type MapMode,
} from './battlemap/battlemapUtils';
import { SelectedTokenBar } from './battlemap/SelectedTokenBar';
import { BattlemapActionBar } from './battlemap/ActionBar';
import { BattlemapToolbar } from './battlemap/BattlemapToolbar';
import { BattlemapCalibratePanel } from './battlemap/BattlemapCalibratePanel';
import { BattlemapTerrainAndGrid, BattlemapVisionAndFog } from './battlemap/BattlemapOverlays';
import { BattlemapAoeLayers } from './battlemap/BattlemapAoeLayers';
import { BattlemapTokenLayer } from './battlemap/BattlemapTokenLayer';
import { BattlemapDragCue, BattlemapRangeCoverBadge } from './battlemap/BattlemapCues';
import { BattlemapDragReadout, BattlemapPrompts, type OaPromptState, type ReactionPromptState, type RepeatSavePromptState, type SentinelPromptState } from './battlemap/BattlemapPrompts';
import {
  AmbientLight,
  BattlemapScene,
  BattlemapTemplate,
  CombatEncounterState,
  MapPin,
  MapPingEvent,
  MapSketchStroke,
  type TerrainCell,
} from '../types/combat';

const EMPTY_FOG_SET = new Set<string>();
const VALID_LAYER_KEYS = new Set<string>(LAYER_OPTIONS.map((l) => l.key));

function readHiddenLayers(encounterId: string): Set<MapLayerKey> {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(`dnd-forge:battlemap-layers:${encounterId}`) : null;
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((k): k is MapLayerKey => typeof k === 'string' && VALID_LAYER_KEYS.has(k)));
  } catch {
    return new Set();
  }
}

function writeHiddenLayers(encounterId: string, layers: ReadonlySet<MapLayerKey>): void {
  try {
    window.localStorage.setItem(`dnd-forge:battlemap-layers:${encounterId}`, JSON.stringify(Array.from(layers)));
  } catch {
    // Ignore storage access errors in restricted contexts.
  }
}
import { ModalDialog } from './ModalDialog';
import { fitZoom } from '../engine/map-fit';
import type { CreatureSize } from '../types/compendium';
import { useContextMenu } from './ContextMenuProvider';
import { buildCombatantMenuItems } from './context-menus/combatantMenu';
import type { ContextMenuItem } from './ContextMenu';
import type { SettingsSection } from './SettingsModal';

interface BattlemapModalProps {
  isOpen: boolean;
  embedded?: boolean;
  embeddedFull?: boolean;
  /** The "whose turn" strip, shown at the top of the dialog (the page's own strip is covered by it). */
  turnStripNode?: ReactNode;
  encounter: CombatEncounterState;
  playerView: boolean;
  /**
   * DM map tools (fog and terrain brushes, Fog All, vision and lighting, Player View toggle, scenes and grid, Next Turn).
   * False in the player role: a player's map edits stay on their own screen and never reach the DM. Default true.
   */
  dmTools?: boolean;
  onTogglePlayerView: () => void;
  onClose: () => void;
  onMoveToken: (
    combatantId: string,
    x: number,
    y: number,
    opts?: { releaseGrapples?: boolean; path?: ReadonlyArray<{ x: number; y: number }> }
  ) => void;
  /** DM multi-select: moves several tokens in one step. */
  onMoveTokens?: (moves: Array<{ id: string; x: number; y: number }>) => void;
  /** Light brush: places a map light on the cell, or removes the one already there. */
  onToggleMapLight?: (x: number, y: number, brightFeet: number, dimFeet: number) => void;
  onClearMapLights?: () => void;
  /** Light the owned character's equipment gives (torch, lantern, candle), if they carry any. */
  equipmentLight?: EquipmentLight | null;
  onSetMapImage: (dataUrl: string | undefined) => void;
  onAddTemplate: (kind: 'sphere' | 'cone' | 'line' | 'cube', x: number, y: number, radiusFeet: number, angleDeg?: number) => void;
  onClearTemplates: () => void;
  onToggleFogCells: (cellKeys: string[], mode: 'paint' | 'reveal') => void;
  onFillAllFog: () => void;
  onClearAllFog: () => void;
  onSetTerrainCell: (
    x: number,
    y: number,
    kind: 'wall' | 'difficult' | 'water' | 'door' | 'window' | 'secret' | 'hazard' | null,
    hazardMeta?: { label?: string; saveDc?: number; damage?: string }
  ) => void;
  onToggleDoor?: (x: number, y: number) => void;
  onSetCombatantLight?: (combatantId: string, brightFeet: number, dimFeet: number) => void;
  /** DM only: sets how far a token sees in the dark (0 removes it). */
  onSetCombatantDarkvision?: (combatantId: string, feet: number) => void;
  onClearTerrain: () => void;
  onUpdateMapSettings: (patch: Partial<NonNullable<CombatEncounterState['map']>>) => void;
  scenes?: BattlemapScene[];
  onSaveScene?: (name: string) => void;
  onLoadScene?: (sceneId: string, options?: { carryParty?: boolean }) => void;
  onDeleteScene?: (sceneId: string) => void;
  onAddSketchStroke?: (stroke: MapSketchStroke) => void;
  onClearSketches?: () => void;
  activePings?: MapPingEvent[];
  onPing?: (x: number, y: number) => void;
  selectedTargetIds?: string[];
  onToggleTarget?: (combatantId: string) => void;
  onSetTargets?: (combatantIds: string[]) => void;
  resolvedActions?: ResolvedActivity[];
  onTriggerActivity?: (
    activity: ResolvedActivity,
    slotLevelOverride?: number,
    asRitual?: boolean,
    targetIdsOverride?: string[]
  ) => void;
  onSetTokenPortrait?: (combatantId: string, url: string | undefined) => void;
  onSetTokenVision?: (combatantId: string, feet: number) => void;
  onAdjustTokenHp?: (combatantId: string, delta: number) => void;
  onToggleTokenCondition?: (combatantId: string, condition: string) => void;
  onToggleCombatantEconomy?: (combatantId: string, slot: 'action' | 'bonus_action' | 'reaction' | 'free' | 'special') => void;
  onResolveManeuver?: (kind: ManeuverKind, targetId: string, attackerId?: string) => void;
  onInspectToken?: (combatantId: string) => void;
  onOpenPopOutPlayer?: () => void;
  ownedCharacterId?: string;
  activeCharSpeedFeet?: number;
  onDashCombatant?: (combatantId?: string) => void;
  onDisengageCombatant?: (combatantId?: string) => void;
  onDodgeCombatant?: (combatantId?: string) => void;
  onHelpCombatant?: (helperId?: string, targetId?: string) => void;
  onReadyCombatantAction?: (combatantId?: string, trigger?: string, description?: string) => void;
  onTriggerReadyAction?: (combatantId?: string) => void;
  onHideCombatant?: (combatantId?: string) => void;
  onUtilizeCombatant?: (combatantId?: string) => void;
  onSetTokenElevation?: (combatantId: string, feet: number) => void;
  onSetTokenMount?: (combatantId: string, mountId: string | undefined) => void;
  onSetTokenMountControl?: (combatantId: string, control: 'controlled' | 'independent') => void;
  onResolveForcedDismountSave?: (combatantId: string) => void;
  onFallToken?: (combatantId: string) => void;
  onResetTokenMovement?: (combatantId: string) => void;
  onClearTokenCurse?: (combatantId: string) => void;
  onHoldTokenBreath?: (combatantId: string) => void;
  onClearTokenBreath?: (combatantId: string) => void;
  pcConMods?: Readonly<Record<string, number>>;
  pcStrScores?: Readonly<Record<string, number>>;
  onEscapeGrapple?: (escapeeId: string, grapplerId?: string) => void;
  onReleaseGrapple?: (grapplerId: string, captiveId?: string) => void;
  onStandUpCombatant?: (combatantId?: string) => void;
  onResolveOpportunityAttack?: (attackerId: string, targetId?: string, didHit?: boolean) => void;
  pendingSentinelPrompt?: SentinelPromptState | null;
  onClearSentinelPrompt?: (attackerId?: string) => void;
  pendingReactionPrompt?: ReactionPromptState | null;
  onClearReactionPrompt?: () => void;
  pendingOaPrompt?: OaPromptState | null;
  onClearOaPrompt?: (attackerId?: string) => void;
  pendingRepeatSavePrompts?: RepeatSavePromptState[];
  onResolveRepeatSavePrompt?: (promptId: string, outcome?: 'roll' | 'pass' | 'fail') => void;
  onClearRepeatSavePrompt?: (promptId?: string) => void;
  onOpenSettings?: (section?: SettingsSection) => void;
  onSetCombatantSize?: (combatantId: string, size: CreatureSize) => void;
  onToggleCombatantHidden?: (combatantId: string) => void;
  onRemoveCombatant?: (combatantId: string) => void;
}

/** The zoom the user chose by hand this session: it wins over the automatic Fit when a map opens again. */

export function BattlemapModal({
  isOpen,
  embedded = false,
  embeddedFull = false,
  turnStripNode,
  encounter,
  playerView,
  dmTools = true,
  ownedCharacterId,
  onTogglePlayerView,
  onClose,
  onMoveToken,
  onMoveTokens,
  onToggleMapLight,
  onClearMapLights,
  equipmentLight,
  onSetMapImage,
  onAddTemplate,
  onClearTemplates,
  onToggleFogCells,
  onFillAllFog,
  onClearAllFog,
  onSetTerrainCell,
  onToggleDoor,
  onSetCombatantLight,
  onSetCombatantDarkvision,
  onClearTerrain,
  onUpdateMapSettings,
  scenes = [],
  onSaveScene,
  onLoadScene,
  onDeleteScene,
  onAddSketchStroke,
  onClearSketches,
  activePings = [],
  onPing,
  selectedTargetIds = [],
  onToggleTarget,
  onSetTargets,
  resolvedActions = [],
  onTriggerActivity,
  onSetTokenPortrait,
  onSetTokenVision,
  onAdjustTokenHp,
  onToggleTokenCondition,
  onToggleCombatantEconomy,
  onResolveManeuver,
  onInspectToken,
  onOpenPopOutPlayer,
  activeCharSpeedFeet = 30,
  onDashCombatant,
  onDisengageCombatant,
  onDodgeCombatant,
  onHelpCombatant,
  onReadyCombatantAction,
  onTriggerReadyAction,
  onHideCombatant,
  onUtilizeCombatant,
  onSetTokenElevation,
  onSetTokenMount,
  onSetTokenMountControl,
  onResolveForcedDismountSave,
  onFallToken,
  onResetTokenMovement,
  onClearTokenCurse,
  onHoldTokenBreath,
  onClearTokenBreath,
  pcConMods,
  pcStrScores,
  onEscapeGrapple,
  onReleaseGrapple,
  onResolveOpportunityAttack,
  onStandUpCombatant,
  pendingSentinelPrompt,
  onClearSentinelPrompt,
  pendingReactionPrompt,
  onClearReactionPrompt,
  pendingOaPrompt,
  onClearOaPrompt,
  pendingRepeatSavePrompts,
  onResolveRepeatSavePrompt,
  onClearRepeatSavePrompt,
  onOpenSettings,
  onSetCombatantSize,
  onToggleCombatantHidden,
  onRemoveCombatant,
}: BattlemapModalProps) {
  const contextMenu = useContextMenu();
  const [mode, setMode] = useState<MapMode>('move');
  const manualZoomRef = useRef<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pinchRef = useRef<{ dist: number; startZoom: number } | null>(null);
  const changeZoom = (next: (z: number) => number) => {
    setZoom((z) => {
      const value = next(z);
      manualZoomRef.current = value;
      return value;
    });
  };
  /** Sizes the whole grid to the scroll area (its width and the height it may grow to). */
  const fitToArea = (byHand: boolean) => {
    const el = scrollRef.current;
    if (!el) return;
    const maxH = Number.parseFloat(getComputedStyle(el).maxHeight);
    const areaH = Number.isFinite(maxH) ? maxH : window.innerHeight * 0.6;
    const next = fitZoom(el.clientWidth - 4, areaH - 6, cols, rows);
    setZoom(next);
    if (byHand) manualZoomRef.current = next;
  };
  const [aoeSizeFeet, setAoeSizeFeet] = useState<number>(20);
  const focusActiveToken = () => {
    const el = scrollRef.current;
    if (!el) return;
    const active =
      encounter.combatants[encounter.activeTurnIndex] ??
      encounter.combatants.find((c) => c.id === selectedTokenId) ??
      null;
    if (!active) return;
    setSelectedTokenId(active.id);
    const tx = ((active.x ?? 0) + 0.5) * CELL_PX * zoom;
    const ty = ((active.y ?? 0) + 0.5) * CELL_PX * zoom;
    const targetLeft = Math.max(0, tx - el.clientWidth / 2);
    const targetTop = Math.max(0, ty - el.clientHeight / 2);
    if (typeof el.scrollTo === 'function') {
      el.scrollTo({ left: targetLeft, top: targetTop, behavior: 'smooth' });
    } else {
      el.scrollLeft = targetLeft;
      el.scrollTop = targetTop;
    }
  };
  const [showCalibrate, setShowCalibrate] = useState(false);
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [sketchColor, setSketchColor] = useState<string>(SKETCH_COLORS[0]);
  const [sketchWidth, setSketchWidth] = useState<number>(SKETCH_WIDTHS[1].width);
  const [sketchEraser, setSketchEraser] = useState(false);
  const eraserPushedRef = useRef(false);
  const [activeStroke, setActiveStroke] = useState<MapSketchStroke | null>(null);
  type MapUndoEntry =
    | { kind: 'sketches'; prev: MapSketchStroke[]; label?: string }
    | { kind: 'fog'; prev: string[]; label?: string }
    | { kind: 'terrain'; prev: TerrainCell[]; label?: string }
    | { kind: 'pins'; prev: MapPin[]; label?: string }
    | { kind: 'templates'; prev: BattlemapTemplate[]; label?: string };
  const [undoStack, setUndoStack] = useState<MapUndoEntry[]>([]);
  const [redoStack, setRedoStack] = useState<MapUndoEntry[]>([]);
  const pushUndo = (entry: MapUndoEntry) => {
    setUndoStack((prev) => [...prev.slice(-29), entry]);
    setRedoStack([]);
  };
  const snapshotFor = (kind: MapUndoEntry['kind'], label?: string): MapUndoEntry => {
    if (kind === 'sketches') return { kind: 'sketches', prev: sketches, label };
    if (kind === 'fog') return { kind: 'fog', prev: fogCells, label };
    if (kind === 'terrain') return { kind: 'terrain', prev: terrainCells, label };
    if (kind === 'templates') return { kind: 'templates', prev: templates, label };
    return { kind: 'pins', prev: encounter.map?.pins ?? [], label };
  };
  const undoKindLabel = (entry?: MapUndoEntry): string | undefined => {
    if (!entry) return undefined;
    if (entry.label) return entry.label;
    if (entry.kind === 'sketches') return 'sketch';
    if (entry.kind === 'fog') return 'fog';
    if (entry.kind === 'terrain') return 'terrain';
    if (entry.kind === 'templates') return 'template';
    return 'pin';
  };
  const applyUndoEntry = (entry: MapUndoEntry) => {
    if (entry.kind === 'sketches') onUpdateMapSettings({ sketches: entry.prev });
    else if (entry.kind === 'fog') onUpdateMapSettings({ fogCells: entry.prev });
    else if (entry.kind === 'terrain') onUpdateMapSettings({ terrainCells: entry.prev });
    else if (entry.kind === 'templates') onUpdateMapSettings({ templates: entry.prev });
    else if (entry.kind === 'pins') onUpdateMapSettings({ pins: entry.prev });
  };
  const lastUndo = undoStack[undoStack.length - 1];
  const lastRedo = redoStack[redoStack.length - 1];
  const isDmUndo = dmTools && !playerView;
  const canUndo = Boolean(lastUndo && (isDmUndo || lastUndo.kind === 'sketches' || lastUndo.kind === 'templates'));
  const canRedo = Boolean(lastRedo && (isDmUndo || lastRedo.kind === 'sketches' || lastRedo.kind === 'templates'));
  const undoLabel = canUndo ? undoKindLabel(lastUndo) : undefined;
  const redoLabel = canRedo ? undoKindLabel(lastRedo) : undefined;
  const handleUndo = () => {
    if (!lastUndo) return;
    if (!isDmUndo && lastUndo.kind !== 'sketches' && lastUndo.kind !== 'templates') return;
    const current = snapshotFor(lastUndo.kind, lastUndo.label);
    applyUndoEntry(lastUndo);
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-29), current]);
  };
  const handleRedo = () => {
    if (!lastRedo) return;
    if (!isDmUndo && lastRedo.kind !== 'sketches' && lastRedo.kind !== 'templates') return;
    const current = snapshotFor(lastRedo.kind, lastRedo.label);
    applyUndoEntry(lastRedo);
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-29), current]);
  };
  const handleClearTemplates = () => {
    if (templates.length > 0) pushUndo({ kind: 'templates', prev: templates, label: 'clear templates' });
    onClearTemplates();
  };
  const [dragPreview, setDragPreview] = useState<{ id: string; x: number; y: number; origX: number; origY: number } | null>(null);
  const [dragWaypoints, setDragWaypoints] = useState<Array<{ x: number; y: number }>>([]);
  const [pinDrag, setPinDrag] = useState<{ id: string; origX: number; origY: number; x: number; y: number; moved: boolean } | null>(null);
  const pinJustDraggedRef = useRef(false);
  const [hiddenLayers, setHiddenLayers] = useState<Set<MapLayerKey>>(() => readHiddenLayers(encounter.id));
  useEffect(() => {
    setHiddenLayers(readHiddenLayers(encounter.id));
    setUndoStack([]);
    setRedoStack([]);
    setPinDrag(null);
    pinJustDraggedRef.current = false;
    setEditingPin(null);
  }, [encounter.id]);
  const toggleLayer = (key: MapLayerKey) => {
    setHiddenLayers((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      writeHiddenLayers(encounter.id, next);
      return next;
    });
  };
  const [editingPin, setEditingPin] = useState<{
    id?: string;
    x: number;
    y: number;
    label: string;
    note: string;
    dmOnly: boolean;
    color?: string;
  } | null>(null);
  const mapPins = encounter.map?.pins ?? [];
  const turnKey = `${encounter.round}:${encounter.activeTurnIndex}`;
  const [movementTrail, setMovementTrail] = useState<{
    combatantId: string;
    turnKey: string;
    points: Array<{ x: number; y: number }>;
  } | null>(null);
  useEffect(() => {
    setMovementTrail((prev) => (prev && prev.turnKey !== turnKey ? null : prev));
  }, [turnKey]);
  const recordTrailStep = (combatantId: string, pathPoints: ReadonlyArray<{ x: number; y: number }>) => {
    if (pathPoints.length < 2) return;
    setMovementTrail((prev) => {
      const same = prev && prev.combatantId === combatantId && prev.turnKey === turnKey;
      const base = same ? prev.points : [pathPoints[0]!];
      const nextPts = [...base];
      for (let i = 1; i < pathPoints.length; i += 1) {
        const pt = pathPoints[i]!;
        const last = nextPts[nextPts.length - 1];
        if (!last || last.x !== pt.x || last.y !== pt.y) nextPts.push(pt);
      }
      return { combatantId, turnKey, points: nextPts.slice(-30) };
    });
  };
  const trailCombatant = movementTrail
    ? encounter.combatants.find((c) => c.id === movementTrail.combatantId)
    : undefined;
  const activeTrailPoints =
    movementTrail &&
    movementTrail.turnKey === turnKey &&
    !(playerView && trailCombatant && trailCombatant.hidden && trailCombatant.kind !== 'pc')
      ? movementTrail.points
      : [];
  const [measureStart, setMeasureStart] = useState<{ x: number; y: number } | null>(null);
  const [measureWaypoints, setMeasureWaypoints] = useState<Array<{ x: number; y: number }>>([]);
  const [measureEnd, setMeasureEnd] = useState<{ x: number; y: number } | null>(null);
  /** true only while the pointer is down; the finished line stays until the next click or Esc */
  const [measuring, setMeasuring] = useState(false);
  const [isPainting, setIsPainting] = useState(false);
  const [hazardLabel, setHazardLabel] = useState('Trap / Hazard');
  const [hazardSaveDc, setHazardSaveDc] = useState('13');
  const [hazardDamage, setHazardDamage] = useState('2d6');
  const [hoverCell, setHoverCell] = useState<{ x: number; y: number } | null>(null);
  const [draftAoE, setDraftAoE] = useState<DraftAoE | null>(null);
  const [draggingAoE, setDraggingAoE] = useState(false);
  // a cone or line: pressing its origin cell drags it, pressing anywhere else aims it at that cell
  const aimingAoERef = useRef(false);
  const [previewAngleDeg, setPreviewAngleDeg] = useState(0);
  const [hoveredTokenId, setHoveredTokenId] = useState<string | null>(null);
  const [selectedActionId, setSelectedActionId] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [oaPrompt, setOaPrompt] = useState<OaPromptState | null>(null);
  const [releaseBeforeMoveId, setReleaseBeforeMoveId] = useState<string | null>(null);
  const [selectBox, setSelectBox] = useState<{ x0: number; y0: number; x1: number; y1: number; add: boolean } | null>(null);
  const [lightBrushId, setLightBrushId] = useState<(typeof LIGHT_BRUSHES)[number]['id']>('torch');
  const lastPaintedCellRef = useRef<string>('');
  const svgRef = useRef<SVGSVGElement | null>(null);

  const cols = Math.max(8, Math.min(40, encounter.map?.cols ?? 20));
  const rows = Math.max(6, Math.min(30, encounter.map?.rows ?? 12));
  const activeMapToolLabel = MENU_TOOL_LABELS[mode];

  // the first time a map opens in a session it is sized to the visible area; a zoom chosen by hand wins afterwards
  useLayoutEffect(() => {
    if (!isOpen || embedded || manualZoomRef.current !== null) return;
    if ((scrollRef.current?.clientWidth ?? 0) > 0) {
      fitToArea(false);
      return;
    }
    // a dialog is not on screen yet when this runs: measure again a moment later
    const timer = setTimeout(() => {
      if (manualZoomRef.current === null) fitToArea(false);
    }, 80);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, embedded, cols, rows]);
  const gridFeet = encounter.map?.gridFeet ?? 5;
  const gridType = encounter.map?.gridType ?? 'square';
  const ambientPresetId = encounter.map?.ambientPresetId;

  useEffect(() => {
    if (!isOpen || embedded || !selectedTokenId || mode !== 'move') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      let dx = 0;
      let dy = 0;
      if (e.key === 'ArrowLeft') dx = -1;
      else if (e.key === 'ArrowRight') dx = 1;
      else if (e.key === 'ArrowUp') dy = -1;
      else if (e.key === 'ArrowDown') dy = 1;
      if (dx === 0 && dy === 0) return;

      const idx = encounter.combatants.findIndex((c) => c.id === selectedTokenId);
      const node = idx >= 0 ? encounter.combatants[idx] : undefined;
      if (!node || (playerView && node.id !== ownedCharacterId && node.characterId !== ownedCharacterId)) return;
      e.preventDefault();
      const span = sizeToGridCells(node.size);
      const curX = node.x ?? (node.kind === 'pc' ? 2 : 12 + (idx % 5));
      const curY = node.y ?? 2 + (idx % 6);
      const nx = Math.max(0, Math.min(cols - span, curX + dx));
      const ny = Math.max(0, Math.min(rows - span, curY + dy));
      if (nx !== curX || ny !== curY) {
        if (playerView) {
          const baseSpeed =
            node.speedFeet ??
            (node.id === ownedCharacterId || node.characterId === ownedCharacterId ? activeCharSpeedFeet : 30);
          const maxMoveFeet = node.dashed ? baseSpeed * 2 : baseSpeed;
          const used = node.movementUsedFeet ?? 0;
          if (used + gridFeet > maxMoveFeet) return;
        }
        const releaseGrapples = releaseBeforeMoveId === node.id;
        if (releaseGrapples) setReleaseBeforeMoveId(null);
        const triggers = detectOpportunityAttacks(
          node,
          { x: curX, y: curY },
          { x: nx, y: ny },
          encounter.combatants,
          gridFeet
        );
        if (triggers.length > 0) setOaPrompt({ moverId: node.id, moverName: node.name, triggers });
        onMoveToken(node.id, nx, ny, releaseGrapples ? { releaseGrapples: true } : undefined);
        recordTrailStep(node.id, [
          { x: curX, y: curY },
          { x: nx, y: ny },
        ]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, embedded, selectedTokenId, mode, encounter.combatants, cols, rows, gridFeet, onMoveToken, playerView, ownedCharacterId, activeCharSpeedFeet, releaseBeforeMoveId]);

  useEffect(() => {
    setPreviewAngleDeg(0);
  }, [mode]);

  useEffect(() => {
    if (!isOpen || embedded) return;
    const onRotateKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      const delta =
        key === 'r' ? 45 : key === '[' || key === 'q' ? -15 : key === ']' || key === 'e' ? 15 : 0;
      if (delta === 0) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (draftAoE && (draftAoE.kind === 'cone' || draftAoE.kind === 'line')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setDraftAoE((prev) =>
          prev ? { ...prev, angleDeg: ((prev.angleDeg + delta) % 360 + 360) % 360 } : null
        );
      } else if (mode === 'cone' || mode === 'line') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setPreviewAngleDeg((prev) => ((prev + delta) % 360 + 360) % 360);
      }
    };
    window.addEventListener('keydown', onRotateKey);
    return () => window.removeEventListener('keydown', onRotateKey);
  }, [isOpen, embedded, mode, draftAoE]);
  const gridOpacity = encounter.map?.gridOpacity ?? 0.25;
  const imageScale = encounter.map?.imageScale ?? 1;
  const imageOffsetX = encounter.map?.imageOffsetX ?? 0;
  const imageOffsetY = encounter.map?.imageOffsetY ?? 0;
  const dynamicVision = Boolean(encounter.map?.dynamicVision);
  const autoRevealFog = Boolean(encounter.map?.autoRevealFog);
  const fogCells = encounter.map?.fogCells ?? [];
  const fogSet = new Set(fogCells);
  const terrainCells = encounter.map?.terrainCells ?? EMPTY_TERRAIN;
  const ambientLight: AmbientLight = encounter.map?.ambientLight ?? 'bright';
  const mapLights = encounter.map?.lights;
  const templates = encounter.map?.templates ?? [];
  const sketches = encounter.map?.sketches ?? [];
  const targetSet = new Set(selectedTargetIds);

  const visionField = useMemo(() => {
    if (!dynamicVision) return null;
    const hasViewer = encounter.combatants.some(
      (c) => (c.kind === 'pc' || c.kind === 'summon') && !c.hidden && c.hp.current > 0
    );
    if (!hasViewer) return null;
    return computeVisionField(
      encounter.combatants,
      cols,
      rows,
      gridFeet,
      terrainCells,
      visionOptionsOf({ ambientLight, lights: mapLights })
    );
  }, [dynamicVision, encounter.combatants, cols, rows, gridFeet, terrainCells, ambientLight, mapLights]);
  const visibleCells = visionField?.visible ?? null;
  const dimCells = visionField?.dim ?? null;

  /** The drag-selected group (DM only); ids that left the encounter are ignored. */
  const selectedSet = useMemo(() => {
    if (playerView) return new Set<string>();
    const present = new Set(encounter.combatants.map((c) => c.id));
    return new Set(selectedIds.filter((id) => present.has(id)));
  }, [playerView, selectedIds, encounter.combatants]);
  const groupSelected = selectedSet.size > 1 && Boolean(onMoveTokens);

  /** Grid position and size of a token (the same fallback and clamping the token drawing uses). */
  const groupMembers = (): Array<{ id: string; x: number; y: number; span: number }> =>
    encounter.combatants.flatMap((c, idx) => {
      const span = sizeToGridCells(c.size);
      return [{
        id: c.id,
        x: Math.max(0, Math.min(cols - span, c.x ?? (c.kind === 'pc' ? 2 : 12 + (idx % 5)))),
        y: Math.max(0, Math.min(rows - span, c.y ?? 2 + (idx % 6))),
        span,
      }];
    });

  /** While a selected token is dragged, the whole selected group follows by the same offset. */
  const groupDelta =
    dragPreview && groupSelected && selectedSet.has(dragPreview.id)
      ? { dx: dragPreview.x - dragPreview.origX, dy: dragPreview.y - dragPreview.origY }
      : null;

  useEffect(() => {
    if (!isOpen || embedded || playerView || mode !== 'move' || selectedSet.size < 2 || !onMoveTokens) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape') {
        if (dragPreview) return;
        e.preventDefault();
        setSelectedIds([]);
        return;
      }
      const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
      const dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
      if (dx === 0 && dy === 0) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const members = groupMembers().filter((m) => selectedSet.has(m.id));
      const d = clampGroupMove(members, dx, dy, cols, rows);
      if (d.dx !== 0 || d.dy !== 0) onMoveTokens(members.map((m) => ({ id: m.id, x: m.x + d.dx, y: m.y + d.dy })));
    };
    // capture phase: the single-token arrow handler must not also move the anchor token
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, embedded, playerView, mode, selectedSet, onMoveTokens, cols, rows, encounter.combatants]);

  useEffect(() => {
    if (mode !== 'measure') {
      setMeasureStart(null);
      setMeasureWaypoints([]);
      setMeasureEnd(null);
      setMeasuring(false);
    }
  }, [mode]);

  useEffect(() => {
    if (!dragPreview) return;
    const isGroupDrag = groupSelected && selectedSet.has(dragPreview.id);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === ' ') {
        if (isGroupDrag) return;
        e.preventDefault();
        setDragWaypoints((prev) => {
          if (prev.length >= 18) return prev;
          const last = prev[prev.length - 1] ?? { x: dragPreview.origX, y: dragPreview.origY };
          if (last.x === dragPreview.x && last.y === dragPreview.y) return prev;
          return [...prev, { x: dragPreview.x, y: dragPreview.y }];
        });
      } else if (e.key === 'Backspace') {
        if (isGroupDrag) return;
        e.preventDefault();
        setDragWaypoints((prev) => prev.slice(0, -1));
      } else if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        e.preventDefault();
        setDragPreview(null);
        setDragWaypoints([]);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [dragPreview, groupSelected, selectedSet]);

  useEffect(() => {
    if (!isOpen || embedded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z' && canUndo) {
        e.preventDefault();
        handleUndo();
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        ((e.shiftKey && e.key.toLowerCase() === 'z') || (!e.shiftKey && e.key.toLowerCase() === 'y')) &&
        canRedo
      ) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (dragPreview || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape' && mode !== 'move' && !measureStart && !draftAoE && !e.defaultPrevented) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setMode('move');
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'm' || key === 'v') {
        e.preventDefault();
        setMode('move');
      } else if (key === 't') {
        e.preventDefault();
        setMode('target');
      } else if (key === 'd') {
        e.preventDefault();
        setMode('measure');
      } else if (key === 'p') {
        e.preventDefault();
        setMode('ping');
      } else if (key === 's') {
        e.preventDefault();
        setMode('sketch');
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        changeZoom((z) => Math.min(2, Number((z + 0.25).toFixed(2))));
      } else if (e.key === '-') {
        e.preventDefault();
        changeZoom((z) => Math.max(MIN_ZOOM, Number((z - 0.25).toFixed(2))));
      } else if (e.key === '0' || (!embedded && key === 'g')) {
        e.preventDefault();
        fitToArea(true);
      } else if (!embedded && key === 'f' && !playerView && selectedTokenId && onFallToken) {
        const token = encounter.combatants.find((c) => c.id === selectedTokenId);
        if (token && (token.elevationFeet ?? 0) > 0) {
          e.preventDefault();
          onFallToken(token.id);
        }
      } else if (!embedded && key === 'r' && !playerView && selectedTokenId && onResetTokenMovement) {
        e.preventDefault();
        onResetTokenMovement(selectedTokenId);
        setMovementTrail((prev) => (prev?.combatantId === selectedTokenId ? null : prev));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, embedded, mode, measureStart, draftAoE, dragPreview, playerView, selectedTokenId, encounter.combatants, onFallToken, onResetTokenMovement, fitToArea, canUndo, canRedo, undoStack, redoStack]);

  useEffect(() => {
    if (!measureStart) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          target.closest?.('.battlemap__pin-bar'))
      ) {
        return;
      }
      if (e.key === 'Escape') {
        // first Esc only clears the ruler; the dialog's own Esc must not also close the map
        e.stopImmediatePropagation();
        // the native <dialog> closes on Esc as the key's default action, so stopping propagation is not enough
        e.preventDefault();
        setMeasureStart(null);
        setMeasureWaypoints([]);
        setMeasureEnd(null);
        setMeasuring(false);
      } else if (e.key === ' ' && measureEnd) {
        e.preventDefault();
        setMeasureWaypoints((prev) => {
          if (prev.length >= 18) return prev;
          const last = prev[prev.length - 1] ?? measureStart;
          if (last.x === measureEnd.x && last.y === measureEnd.y) return prev;
          return [...prev, measureEnd];
        });
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        setMeasureWaypoints((prev) => prev.slice(0, -1));
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [measureStart, measureEnd]);

  const toSvgCoords = (clientX: number, clientY: number): { sx: number; sy: number } => {
    const svg = svgRef.current;
    if (!svg || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return { sx: 0, sy: 0 };
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return { sx: 0, sy: 0 };
    const sx = Math.max(0, Math.min(cols * CELL_PX, ((clientX - rect.left) / rect.width) * (cols * CELL_PX)));
    const sy = Math.max(0, Math.min(rows * CELL_PX, ((clientY - rect.top) / rect.height) * (rows * CELL_PX)));
    return { sx, sy };
  };

  const toGridCoords = (clientX: number, clientY: number): { gx: number; gy: number } => {
    const { sx, sy } = toSvgCoords(clientX, clientY);
    const gx = Math.max(0, Math.min(cols - 1, Math.floor(sx / CELL_PX)));
    const gy = Math.max(0, Math.min(rows - 1, Math.floor(sy / CELL_PX)));
    return { gx, gy };
  };

  const applyPaintAt = (gx: number, gy: number) => {
    const key = `${gx},${gy}`;
    if (lastPaintedCellRef.current === key) return;
    lastPaintedCellRef.current = key;
    if (mode === 'fog_paint') onToggleFogCells([key], 'paint');
    else if (mode === 'fog_reveal') onToggleFogCells([key], 'reveal');
    else if (mode === 'wall') onSetTerrainCell(gx, gy, 'wall');
    else if (mode === 'difficult') onSetTerrainCell(gx, gy, 'difficult');
    else if (mode === 'water') onSetTerrainCell(gx, gy, 'water');
    else if (mode === 'door') onSetTerrainCell(gx, gy, 'door');
    else if (mode === 'window') onSetTerrainCell(gx, gy, 'window');
    else if (mode === 'secret') onSetTerrainCell(gx, gy, 'secret');
    else if (mode === 'hazard') {
      const dc = Number.parseInt(hazardSaveDc, 10);
      onSetTerrainCell(gx, gy, 'hazard', {
        label: hazardLabel,
        saveDc: Number.isFinite(dc) && dc > 0 ? dc : undefined,
        damage: hazardDamage,
      });
    }
    else if (mode === 'erase_terrain') onSetTerrainCell(gx, gy, null);
  };

  const eraseStrokeAt = (sx: number, sy: number) => {
    if (hiddenLayers.has('sketches')) return;
    const hit = sketches.find((st) => {
      const thresh = Math.max(10, st.width * 2 + 6);
      const t2 = thresh * thresh;
      for (let i = 1; i < st.points.length; i += 1) {
        const a = st.points[i - 1]!;
        const b = st.points[i]!;
        const vx = b.x - a.x;
        const vy = b.y - a.y;
        const len2 = vx * vx + vy * vy;
        const u = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((sx - a.x) * vx + (sy - a.y) * vy) / len2));
        const dx = sx - (a.x + u * vx);
        const dy = sy - (a.y + u * vy);
        if (dx * dx + dy * dy <= t2) return true;
      }
      return false;
    });
    if (!hit) return;
    if (!eraserPushedRef.current) {
      eraserPushedRef.current = true;
      pushUndo({ kind: 'sketches', prev: sketches });
    }
    onUpdateMapSettings({ sketches: sketches.filter((s) => s.id !== hit.id) });
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (embedded) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const { sx, sy } = toSvgCoords(e.clientX, e.clientY);
    const { gx, gy } = toGridCoords(e.clientX, e.clientY);

    if (mode === 'ping' || (e.altKey && onPing)) {
      onPing?.(gx, gy);
      return;
    }
    if ((mode === 'move' || mode === 'target') && !playerView) {
      const doorCell = terrainCells.find(
        (t) => t.x === gx && t.y === gy && (t.kind === 'door' || t.kind === 'secret')
      );
      if (doorCell) {
        onToggleDoor?.(gx, gy);
        return;
      }
    }
    if (mode === 'light') {
      if (playerView) return;
      const brush = LIGHT_BRUSHES.find((b) => b.id === lightBrushId) ?? LIGHT_BRUSHES[1];
      onToggleMapLight?.(gx, gy, brush.bright, brush.dim);
      return;
    }
    if (mode === 'pin') {
      if (playerView || hiddenLayers.has('pins')) return;
      setEditingPin({ x: gx, y: gy, label: '', note: '', dmOnly: true });
      return;
    }
    if (mode === 'sketch') {
      if (hiddenLayers.has('sketches')) return;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic event capture errors
      }
      if (sketchEraser) {
        setIsPainting(true);
        eraserPushedRef.current = false;
        eraseStrokeAt(sx, sy);
        return;
      }
      setActiveStroke({
        id: `sk-${Date.now().toString(36)}`,
        color: sketchColor,
        width: sketchWidth,
        points: [{ x: Math.round(sx), y: Math.round(sy) }],
      });
      return;
    }
    if (mode === 'measure') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic event capture errors
      }
      if (e.shiftKey && measureStart && measureEnd) {
        setMeasureWaypoints((prev) => (prev.length >= 18 ? prev : [...prev, measureEnd]));
        setMeasureEnd({ x: gx, y: gy });
        setMeasuring(true);
        return;
      }
      setMeasureWaypoints([]);
      setMeasureStart({ x: gx, y: gy });
      setMeasureEnd({ x: gx, y: gy });
      setMeasuring(true);
      return;
    }
    const isAoeMode = mode === 'sphere' || mode === 'cone' || mode === 'line' || mode === 'cube';
    if (draftAoE && (mode === 'move' || isAoeMode)) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic event capture errors
      }
      setDraggingAoE(true);
      const directional = draftAoE.kind === 'cone' || draftAoE.kind === 'line';
      aimingAoERef.current = directional && (gx !== draftAoE.x || gy !== draftAoE.y);
      if (aimingAoERef.current) {
        setDraftAoE((prev) => (prev ? { ...prev, angleDeg: aimAngleDeg(prev, { x: gx, y: gy }) ?? prev.angleDeg } : null));
      } else {
        setDraftAoE((prev) => (prev ? { ...prev, x: gx, y: gy } : null));
      }
      return;
    }
    if (isAoeMode) {
      pushUndo({ kind: 'templates', prev: templates, label: 'template' });
      onAddTemplate(mode, gx, gy, aoeSizeFeet, previewAngleDeg);
      return;
    }
    if (
      mode === 'fog_paint' ||
      mode === 'fog_reveal' ||
      mode === 'wall' ||
      mode === 'difficult' ||
      mode === 'water' ||
      mode === 'door' ||
      mode === 'window' ||
      mode === 'secret' ||
      mode === 'hazard' ||
      mode === 'erase_terrain'
    ) {
      if (playerView) return;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic event capture errors
      }
      if (mode === 'fog_paint' || mode === 'fog_reveal') {
        pushUndo({ kind: 'fog', prev: fogCells });
      } else {
        pushUndo({ kind: 'terrain', prev: terrainCells });
      }
      setIsPainting(true);
      lastPaintedCellRef.current = '';
      applyPaintAt(gx, gy);
      return;
    }
    if (mode === 'move' && !playerView && onMoveTokens) {
      // empty map in Move mode: drag a box to select tokens (Shift adds to the selection)
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic event capture errors
      }
      setSelectBox({ x0: gx, y0: gy, x1: gx, y1: gy, add: e.shiftKey });
    }
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (embedded) return;
    const { sx, sy } = toSvgCoords(e.clientX, e.clientY);
    const { gx, gy } = toGridCoords(e.clientX, e.clientY);

    if (pinDrag) {
      setPinDrag((prev) =>
        prev ? { ...prev, x: gx, y: gy, moved: prev.moved || gx !== prev.x || gy !== prev.y } : null
      );
      return;
    }
    if (draggingAoE) {
      setDraftAoE((prev) =>
        !prev ? null : aimingAoERef.current ? { ...prev, angleDeg: aimAngleDeg(prev, { x: gx, y: gy }) ?? prev.angleDeg } : { ...prev, x: gx, y: gy }
      );
      return;
    }
    if (mode === 'sphere' || mode === 'cone' || mode === 'line' || mode === 'cube') {
      setHoverCell({ x: gx, y: gy });
    } else if (hoverCell) {
      setHoverCell(null);
    }

    if (dragPreview) {
      const node = encounter.combatants.find((c) => c.id === dragPreview.id);
      const span = sizeToGridCells(node?.size);
      let nextX = Math.max(0, Math.min(cols - span, gx));
      let nextY = Math.max(0, Math.min(rows - span, gy));
      if (playerView && node) {
        const baseSpeed =
          node.speedFeet ??
          (node.id === ownedCharacterId || node.characterId === ownedCharacterId ? activeCharSpeedFeet : 30);
        const maxMoveFeet = node.dashed ? baseSpeed * 2 : baseSpeed;
        const maxCells = Math.max(0, Math.floor(maxMoveFeet / gridFeet));
        nextX = Math.max(dragPreview.origX - maxCells, Math.min(dragPreview.origX + maxCells, nextX));
        nextY = Math.max(dragPreview.origY - maxCells, Math.min(dragPreview.origY + maxCells, nextY));
        nextX = Math.max(0, Math.min(cols - span, nextX));
        nextY = Math.max(0, Math.min(rows - span, nextY));
      }
      if (groupSelected && !playerView && selectedSet.has(dragPreview.id)) {
        const members = groupMembers().filter((m) => selectedSet.has(m.id));
        const d = clampGroupMove(members, nextX - dragPreview.origX, nextY - dragPreview.origY, cols, rows);
        nextX = dragPreview.origX + d.dx;
        nextY = dragPreview.origY + d.dy;
      }
      setDragPreview({
        ...dragPreview,
        x: nextX,
        y: nextY,
      });
    } else if (selectBox) {
      setSelectBox({ ...selectBox, x1: gx, y1: gy });
    } else if (activeStroke) {
      setActiveStroke((prev) =>
        prev
          ? { ...prev, points: [...prev.points, { x: Math.round(sx), y: Math.round(sy) }] }
          : null
      );
    } else if (mode === 'sketch' && sketchEraser && isPainting) {
      eraseStrokeAt(sx, sy);
    } else if (mode === 'measure' && measureStart && measuring) {
      setMeasureEnd({ x: gx, y: gy });
    } else if (isPainting) {
      applyPaintAt(gx, gy);
    }
  };

  const handleSvgPointerUp = (e?: React.PointerEvent<SVGSVGElement>) => {
    if (embedded) return;
    if (pinDrag) {
      if (pinDrag.moved && (pinDrag.x !== pinDrag.origX || pinDrag.y !== pinDrag.origY)) {
        pinJustDraggedRef.current = true;
        pushUndo({ kind: 'pins', prev: mapPins, label: 'pin move' });
        onUpdateMapSettings({
          pins: mapPins.map((p) => (p.id === pinDrag.id ? { ...p, x: pinDrag.x, y: pinDrag.y } : p)),
        });
      }
      setPinDrag(null);
      return;
    }
    if (dragPreview) {
      const dx = dragPreview.x - dragPreview.origX;
      const dy = dragPreview.y - dragPreview.origY;
      if (dx !== 0 || dy !== 0) {
        if (groupSelected && onMoveTokens && selectedSet.has(dragPreview.id)) {
          onMoveTokens(
            groupMembers()
              .filter((m) => selectedSet.has(m.id))
              .map((m) => ({ id: m.id, x: m.x + dx, y: m.y + dy }))
          );
        } else {
          const mover = encounter.combatants.find((c) => c.id === dragPreview.id);
          const pathPoints = [
            { x: dragPreview.origX, y: dragPreview.origY },
            ...dragWaypoints,
            { x: dragPreview.x, y: dragPreview.y },
          ];
          if (mover) {
            const triggers = collectPathOaTriggers(mover, pathPoints, encounter.combatants, gridFeet);
            if (triggers.length > 0) setOaPrompt({ moverId: mover.id, moverName: mover.name, triggers });
          }
          const armedForMover = releaseBeforeMoveId === dragPreview.id;
          const dropGrapples = Boolean(e?.altKey || armedForMover);
          const moveOpts =
            dropGrapples || dragWaypoints.length > 0
              ? {
                  ...(dropGrapples ? { releaseGrapples: true } : {}),
                  ...(dragWaypoints.length > 0 ? { path: pathPoints } : {}),
                }
              : undefined;
          onMoveToken(dragPreview.id, dragPreview.x, dragPreview.y, moveOpts);
          recordTrailStep(dragPreview.id, pathPoints);
          if (armedForMover) setReleaseBeforeMoveId(null);
        }
      }
      setDragPreview(null);
      setDragWaypoints([]);
    }
    if (selectBox) {
      const hit = membersInBox(groupMembers(), selectBox);
      if (selectBox.add) setSelectedIds((prev) => Array.from(new Set([...prev, ...hit])));
      else setSelectedIds(hit);
      if (hit[0]) setSelectedTokenId(hit[0]);
      setSelectBox(null);
    }
    if (activeStroke) {
      if (activeStroke.points.length >= 2) {
        pushUndo({ kind: 'sketches', prev: sketches });
        onAddSketchStroke?.(activeStroke);
      }
      setActiveStroke(null);
    }
    if (mode === 'measure') setMeasuring(false);
    setDraggingAoE(false);
    setIsPainting(false);
    eraserPushedRef.current = false;
    lastPaintedCellRef.current = '';
  };


  const measureFeet = useMemo(() => {
    if (!measureStart || !measureEnd) return 0;
    const pts = [measureStart, ...measureWaypoints, measureEnd];
    let total = 0;
    for (let i = 1; i < pts.length; i += 1) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      total +=
        gridType === 'hex'
          ? measureHexDistanceFeet(a, b, gridFeet)
          : Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) * gridFeet;
    }
    return total;
  }, [measureStart, measureWaypoints, measureEnd, gridType, gridFeet]);

  const measureStatus = useMemo((): { label: string; tone: 'ok' | 'dash' | 'over' } | undefined => {
    if (!measureStart || !measureEnd || measureFeet <= 0) return undefined;
    const speedToken =
      (selectedTokenId ? encounter.combatants.find((c) => c.id === selectedTokenId) : undefined) ??
      encounter.combatants[encounter.activeTurnIndex] ??
      null;
    if (!speedToken) return undefined;
    const rawSpeed =
      speedToken.speedFeet ??
      (speedToken.id === ownedCharacterId || speedToken.characterId === ownedCharacterId
        ? activeCharSpeedFeet
        : 30);
    const singleSpeed = effectiveSpeedFeet(speedToken, rawSpeed, encounter.activeEffects);
    const maxCurrent = singleSpeed * (speedToken.dashed ? 2 : 1);
    const remaining = Math.max(0, maxCurrent - (speedToken.movementUsedFeet ?? 0));
    if (measureFeet <= remaining) {
      return { label: `${remaining - measureFeet} ft left`, tone: 'ok' };
    }
    const dashBonus = speedToken.dashed ? 0 : singleSpeed;
    if (dashBonus > 0 && measureFeet <= remaining + dashBonus) {
      return { label: 'Dash', tone: 'dash' };
    }
    return { label: `+${measureFeet - (remaining + dashBonus)} over`, tone: 'over' };
  }, [measureStart, measureEnd, measureFeet, selectedTokenId, encounter.combatants, encounter.activeTurnIndex, encounter.activeEffects, ownedCharacterId, activeCharSpeedFeet]);

  const visibleCombatants = encounter.combatants.filter((c, idx) => {
    if (!playerView) return true;
    if (c.hidden && c.kind !== 'pc') return false;
    if (visibleCells && c.kind !== 'pc' && c.kind !== 'summon') {
      const span = sizeToGridCells(c.size);
      const bx = Math.max(0, Math.min(cols - span, c.x ?? (12 + (idx % 5))));
      const by = Math.max(0, Math.min(rows - span, c.y ?? (2 + (idx % 6))));
      let anyVisible = false;
      for (let dy = 0; dy < span; dy++) {
        for (let dx = 0; dx < span; dx++) {
          if (visibleCells.has(`${bx + dx},${by + dy}`)) anyVisible = true;
        }
      }
      return anyVisible;
    }
    return true;
  });

  /**
   * Where a new spell template starts: a cone or line at the caster's token (your own token, else the selected
   * one, else whoever's turn it is), pointing at the nearest other token; anything else in the middle of the map.
   */
  const aoeStart = (kind: AoeShape): { x: number; y: number; angleDeg: number } => {
    const middle = { x: Math.floor(cols / 2), y: Math.floor(rows / 2), angleDeg: 0 };
    if (kind !== 'cone' && kind !== 'line') return middle;
    const caster =
      encounter.combatants.find((c) => c.id === ownedCharacterId) ??
      encounter.combatants.find((c) => c.id === selectedTokenId) ??
      encounter.combatants[encounter.activeTurnIndex];
    if (!caster || caster.x === undefined || caster.y === undefined) return middle;
    const from = { x: caster.x, y: caster.y };
    let nearest: { x: number; y: number } | null = null;
    let best = Infinity;
    for (const c of encounter.combatants) {
      if (c.id === caster.id || c.hidden || c.x === undefined || c.y === undefined) continue;
      const d = Math.hypot(c.x - from.x, c.y - from.y);
      if (d > 0 && d < best) {
        best = d;
        nearest = { x: c.x, y: c.y };
      }
    }
    return { ...from, angleDeg: (nearest ? aimAngleDeg(from, nearest) : undefined) ?? 0 };
  };

  const selectedToken = selectedTokenId
    ? encounter.combatants.find((c) => c.id === selectedTokenId) ?? null
    : null;

  // the equipment light is offered for the owned token, and only when it differs from the Torch preset
  const showEquipmentLight = Boolean(
    equipmentLight &&
      selectedToken &&
      selectedToken.id === ownedCharacterId &&
      !(equipmentLight.brightFeet === 20 && equipmentLight.dimFeet === 20)
  );

  const aoeHitCombatants = useMemo(
    () => (draftAoE ? getCombatantsInAoe(draftAoE, visibleCombatants, gridFeet) : []),
    [draftAoE, visibleCombatants, gridFeet]
  );
  const aoeHitSet = new Set(aoeHitCombatants.map((c) => c.id));
  const selectedAction = resolvedActions.find((a) => a.id === selectedActionId) ?? resolvedActions[0];
  const movementTargetNode =
    mode === 'move'
      ? (dragPreview
          ? encounter.combatants.find((c) => c.id === dragPreview.id) ?? null
          : selectedToken && (!playerView || selectedToken.id === ownedCharacterId)
            ? selectedToken
            : null)
      : null;

  const svgGrid = (
    <div
      ref={scrollRef}
      className={embedded ? 'battlemap-scroll battlemap-scroll--embedded' : 'battlemap-scroll'}
      onTouchStart={(e) => {
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        if (e.touches.length === 2 && t0 && t1) {
          const dx = t0.clientX - t1.clientX;
          const dy = t0.clientY - t1.clientY;
          pinchRef.current = { dist: Math.hypot(dx, dy) || 1, startZoom: zoom };
        }
      }}
      onTouchMove={(e) => {
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        if (e.touches.length === 2 && t0 && t1 && pinchRef.current) {
          const dx = t0.clientX - t1.clientX;
          const dy = t0.clientY - t1.clientY;
          const ratio = Math.hypot(dx, dy) / pinchRef.current.dist;
          const next = Math.max(MIN_ZOOM, Math.min(2, Math.round(pinchRef.current.startZoom * ratio * 20) / 20));
          changeZoom(() => next);
        }
      }}
      onTouchEnd={() => {
        pinchRef.current = null;
      }}
      onTouchCancel={() => {
        pinchRef.current = null;
      }}
    >
      <svg
        ref={svgRef}
        role="img"
        aria-label={`Battlemap grid, ${cols} by ${rows} squares`}
        viewBox={`0 0 ${cols * CELL_PX} ${rows * CELL_PX}`}
        className="battlemap__svg" style={{ width: `${Math.round(zoom * 100)}%`, minWidth: `${Math.round(cols * 32 * zoom)}px` }}
        onPointerDown={handleSvgPointerDown}
        onPointerMove={handleSvgPointerMove}
        onPointerUp={handleSvgPointerUp}
        onContextMenu={(e) => {
          if (embedded) return;
          const { gx, gy } = toGridCoords(e.clientX, e.clientY);
          const isDm = dmTools && !playerView;
          const items: ContextMenuItem[] = [];
          items.push({ key: 'g-cell', group: `Map (${gx + 1}, ${gy + 1})` });
          if (onPing) {
            items.push({ key: 'ping', label: 'Ping here', onSelect: () => onPing(gx, gy) });
          }
          if (isDm) {
            const doorCell = terrainCells.find(
              (t) => t.x === gx && t.y === gy && (t.kind === 'door' || t.kind === 'secret')
            );
            if (doorCell && onToggleDoor) {
              items.push({ key: 'toggle-door', label: 'Toggle door', onSelect: () => onToggleDoor(gx, gy) });
            }
            if (onToggleMapLight) {
              const hasLight = (mapLights ?? []).some((l) => l.x === gx && l.y === gy);
              const brush = LIGHT_BRUSHES[1] ?? LIGHT_BRUSHES[0];
              items.push({
                key: 'toggle-light',
                label: hasLight ? 'Remove light here' : 'Place light here',
                onSelect: () => onToggleMapLight(gx, gy, brush.bright, brush.dim),
              });
            }
            const cellKey = `${gx},${gy}`;
            if (fogSet.has(cellKey)) {
              items.push({
                key: 'reveal-fog',
                label: 'Reveal fog cell',
                onSelect: () => onToggleFogCells([cellKey], 'reveal'),
              });
            } else if (fogCells.length > 0) {
              items.push({
                key: 'paint-fog',
                label: 'Cover cell with fog',
                onSelect: () => onToggleFogCells([cellKey], 'paint'),
              });
            }
          }
          items.push({
            key: 'tools',
            label: 'Tool',
            closeOnSelect: true,
            pills: (['move', 'target', 'measure', 'sphere', 'sketch'] as const).map((m) => ({
              key: `mode-${m}`,
              label: m === 'sphere' ? 'AoE' : m[0]!.toUpperCase() + m.slice(1),
              active: mode === m,
              onSelect: () => setMode(m),
            })),
          });
          if (selectedTargetIds.length > 0 && onSetTargets) {
            items.push({ key: 'clear-targets', label: 'Clear targets', onSelect: () => onSetTargets([]) });
          }
          items.push({ key: 'reset-zoom', label: 'Reset zoom (100%)', onSelect: () => changeZoom(() => 1) });
          items.push({
            key: 'toggle-grid',
            label: gridOpacity > 0 ? 'Hide grid' : 'Show grid',
            onSelect: () => onUpdateMapSettings({ gridOpacity: gridOpacity > 0 ? 0 : 0.25 }),
          });
          if (onOpenSettings) {
            items.push({ key: 'g-settings', group: 'Settings' });
            items.push({
              key: 'settings-sound',
              label: 'Initiative alert sound…',
              onSelect: () => onOpenSettings('sound'),
            });
            items.push({
              key: 'settings-size',
              label: 'Sheet size…',
              onSelect: () => onOpenSettings('sheet-size'),
            });
          }
          contextMenu.openFromEvent(e, 'Battlemap menu', items);
        }}
        onPointerCancel={() => {
          setHoverCell(null);
          setPinDrag(null);
          setDragPreview(null);
          setDragWaypoints([]);
          setSelectBox(null);
          setActiveStroke(null);
          setMeasuring(false);
          setIsPainting(false);
          eraserPushedRef.current = false;
          setDraggingAoE(false);
        }}
        onLostPointerCapture={() => {
          setPinDrag(null);
          setDragPreview(null);
          setDragWaypoints([]);
          setSelectBox(null);
          setActiveStroke(null);
          setMeasuring(false);
          setIsPainting(false);
          eraserPushedRef.current = false;
          setDraggingAoE(false);
        }}
        onPointerLeave={(e) => {
          setHoverCell(null);
          if (svgRef.current?.hasPointerCapture?.(e.pointerId)) return;
          handleSvgPointerUp();
        }}
      >
        <defs>
          {visibleCombatants.map((node, idx) => {
            const span = sizeToGridCells(node.size);
            const baseGx = Math.max(0, Math.min(cols - span, node.x ?? (node.kind === 'pc' ? 2 : 12 + (idx % 5))));
            const baseGy = Math.max(0, Math.min(rows - span, node.y ?? 2 + (idx % 6)));
            const gx = dragPreview?.id === node.id ? dragPreview.x : groupDelta && selectedSet.has(node.id) ? baseGx + groupDelta.dx : baseGx;
            const gy = dragPreview?.id === node.id ? dragPreview.y : groupDelta && selectedSet.has(node.id) ? baseGy + groupDelta.dy : baseGy;
            const cx = (gx + span / 2) * CELL_PX;
            const cy = (gy + span / 2) * CELL_PX;
            const r = span * CELL_PX * 0.38;
            return (
              <clipPath key={`clip-${node.id}`} id={`token-clip-${node.id}`}>
                <circle cx={cx} cy={cy} r={r} />
              </clipPath>
            );
          })}
        </defs>

        {encounter.map?.imageDataUrl && (
          <image
            href={encounter.map.imageDataUrl}
            x={imageOffsetX}
            y={imageOffsetY}
            width={cols * CELL_PX * imageScale}
            height={rows * CELL_PX * imageScale}
            preserveAspectRatio="none"
          />
        )}

        <BattlemapTerrainAndGrid
          terrainCells={hiddenLayers.has('terrain') ? EMPTY_TERRAIN : terrainCells}
          cols={cols}
          rows={rows}
          gridOpacity={hiddenLayers.has('grid') ? 0 : gridOpacity}
          gridType={gridType}
          playerView={playerView}
        />

        <BattlemapAoeLayers
          templates={hiddenLayers.has('aoe') ? [] : templates}
          gridFeet={gridFeet}
          mode={mode}
          hoverCell={hoverCell}
          previewAngleDeg={previewAngleDeg}
          draftAoE={draftAoE}
          sketches={hiddenLayers.has('sketches') ? [] : sketches}
          activeStroke={activeStroke}
          movementTargetNode={movementTargetNode}
          combatants={encounter.combatants}
          activeEffects={encounter.activeEffects}
          dragPreview={dragPreview}
          ownedCharacterId={ownedCharacterId}
          activeCharSpeedFeet={activeCharSpeedFeet}
          measureStart={measureStart}
          measureWaypoints={measureWaypoints}
          measureEnd={measureEnd}
          measureFeet={measureFeet}
          measureStatus={measureStatus}
          movementTrail={activeTrailPoints}
          aoeSizeFeet={aoeSizeFeet}
        />

        {/* Combatant Tokens */}
        <BattlemapTokenLayer
          encounter={encounter}
          visibleCombatants={visibleCombatants}
          cols={cols}
          rows={rows}
          gridFeet={gridFeet}
          embedded={embedded}
          playerView={playerView}
          mode={mode}
          ownedCharacterId={ownedCharacterId}
          activeCharSpeedFeet={activeCharSpeedFeet}
          dragPreview={dragPreview}
          groupDelta={groupDelta}
          selectedSet={selectedSet}
          targetSet={targetSet}
          aoeHitSet={aoeHitSet}
          selectedTokenId={selectedTokenId}
          hasGroupMove={Boolean(onMoveTokens)}
          onToggleTarget={onToggleTarget}
          onTokenContextMenu={(e, node) => {
            const hideHp = playerView && node.kind !== 'pc';
            const readOnly = hideHp || (playerView && node.id !== ownedCharacterId && node.characterId !== ownedCharacterId);
            const items = buildCombatantMenuItems({
              node,
              targeted: targetSet.has(node.id),
              hideHp,
              readOnly,
              isDm: dmTools && !playerView,
              onToggleTarget,
              onInspect: onInspectToken,
              onAdjustHp: onAdjustTokenHp,
              onToggleCondition: onToggleTokenCondition,
              onSetSize: onSetCombatantSize,
              onToggleHidden: onToggleCombatantHidden,
              onRemove: onRemoveCombatant,
            });
            contextMenu.openFromEvent(e, `${node.name} actions`, items);
          }}
          setHoveredTokenId={setHoveredTokenId}
          setSelectedTokenId={setSelectedTokenId}
          setSelectedIds={setSelectedIds}
          setDragPreview={setDragPreview}
        />

        {/* Hover Range & Cover Badge */}
        {!embedded && hoveredTokenId && (
          <BattlemapRangeCoverBadge
            encounter={encounter}
            hoveredTokenId={hoveredTokenId}
            ownedCharacterId={ownedCharacterId}
            selectedTokenId={selectedTokenId}
            mode={mode}
            selectedAction={selectedAction}
          />
        )}

        {/* Drag Movement Cost & Opportunity Attack Cue */}
        {!embedded && dragPreview && (dragPreview.x !== dragPreview.origX || dragPreview.y !== dragPreview.origY) && (
          <BattlemapDragCue
            encounter={encounter}
            dragPreview={dragPreview}
            waypoints={groupSelected && selectedSet.has(dragPreview.id) ? [] : dragWaypoints}
            isGroupDrag={Boolean(groupSelected && !playerView && selectedSet.has(dragPreview.id))}
            ownedCharacterId={ownedCharacterId}
            activeCharSpeedFeet={activeCharSpeedFeet}
          />
        )}

        <BattlemapVisionAndFog
          cols={cols}
          rows={rows}
          gridFeet={gridFeet}
          visibleCells={visibleCells}
          dimCells={dimCells}
          fogSet={hiddenLayers.has('fog') ? EMPTY_FOG_SET : fogSet}
          playerView={playerView}
          mapLights={hiddenLayers.has('light') ? undefined : mapLights}
          selectBox={selectBox}
          activePings={activePings}
          pins={hiddenLayers.has('pins') ? [] : mapPins}
          draggingPin={pinDrag ? { id: pinDrag.id, x: pinDrag.x, y: pinDrag.y } : null}
          onPinPointerDown={(e, pin) => {
            if (playerView || !dmTools) return;
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            try {
              svgRef.current?.setPointerCapture(e.pointerId);
            } catch {
              // ignore synthetic event capture errors
            }
            pinJustDraggedRef.current = false;
            setPinDrag({ id: pin.id, origX: pin.x, origY: pin.y, x: pin.x, y: pin.y, moved: false });
          }}
          onPinClick={(pin) => {
            if (pinJustDraggedRef.current) {
              pinJustDraggedRef.current = false;
              return;
            }
            setEditingPin({
              id: pin.id,
              x: pin.x,
              y: pin.y,
              label: pin.label,
              note: pin.note ?? '',
              dmOnly: Boolean(pin.dmOnly),
              color: pin.color,
            });
          }}
        />
      </svg>
    </div>
  );

  if (embedded) {
    return svgGrid;
  }

  // the DM does not play the active character on the map: the attack picker is for players
  const showActionPicker = resolvedActions.length > 0 && !dmTools;
  // the token's light and darkvision: the DM's token row shows both, a player's action row shows the light of their own token
  const tokenLightSelect = onSetCombatantLight && selectedToken && (!playerView || selectedToken.id === ownedCharacterId) ? (
    <select
      aria-label="Token light emitter"
      className="forge-input battlemap__input"
      value={
        !selectedToken.lightBrightFeet
          ? 'none'
          : showEquipmentLight &&
              equipmentLight &&
              selectedToken.lightBrightFeet === equipmentLight.brightFeet &&
              (selectedToken.lightDimFeet ?? 0) === equipmentLight.dimFeet
            ? 'equipment'
            : selectedToken.lightBrightFeet >= 60
              ? 'daylight'
              : 'torch'
      }
      onChange={(e) => {
        const v = e.target.value;
        if (v === 'equipment' && equipmentLight) onSetCombatantLight(selectedToken.id, equipmentLight.brightFeet, equipmentLight.dimFeet);
        else if (v === 'torch') onSetCombatantLight(selectedToken.id, 20, 20);
        else if (v === 'daylight') onSetCombatantLight(selectedToken.id, 60, 60);
        else onSetCombatantLight(selectedToken.id, 0, 0);
      }}
    >
      <option value="none">Light: Off</option>
      <option value="torch">Light: Torch (20/40 ft)</option>
      <option value="daylight">Light: Daylight (60/120 ft)</option>
      {showEquipmentLight && equipmentLight && (
        <option value="equipment">
          {`Light: ${equipmentLight.label} (${equipmentLight.brightFeet}/${equipmentLight.brightFeet + equipmentLight.dimFeet} ft, from equipment)`}
        </option>
      )}
    </select>
  ) : null;
  const tokenDarkvisionField = onSetCombatantDarkvision && selectedToken && !playerView ? (
    <label className="forge-label battlemap__input">
      Darkvision (ft){' '}
      <input
        key={`${selectedToken.id}-${darkvisionOf(selectedToken)}`}
        type="number"
        min={0}
        max={300}
        step={5}
        className="forge-input tabular"
        defaultValue={darkvisionOf(selectedToken)}
        onBlur={(e) => {
          const feet = Number(e.target.value);
          if (Number.isFinite(feet) && feet !== darkvisionOf(selectedToken)) onSetCombatantDarkvision(selectedToken.id, feet);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
    </label>
  ) : null;
  const activeCombatant = encounter.combatants[encounter.activeTurnIndex] ?? null;
  const fullVttContent = (
    <div className="forge-stack">
      {playerView && !(showActionPicker || draftAoE) && <div className="battlemap__action-row-gap" aria-hidden="true" />}

      {/* Always one row of the same height for the DM, so selecting a token never moves the map. Selected Token Quick Actions, Portrait & Vision Editor */}
      {!playerView && (
        <SelectedTokenBar
          selectedToken={selectedToken}
          combatants={encounter.combatants}
          terrainCells={encounter.map?.terrainCells}
          pcConMods={pcConMods}
          pcStrScores={pcStrScores}
          tokenLightSelect={tokenLightSelect}
          tokenDarkvisionField={tokenDarkvisionField}
          onAdjustTokenHp={onAdjustTokenHp}
          onToggleTokenCondition={onToggleTokenCondition}
          onResolveManeuver={onResolveManeuver}
          canManeuver={Boolean(selectedToken && activeCombatant && activeCombatant.id !== selectedToken.id)}
          onInspectToken={onInspectToken}
          onSetTokenPortrait={onSetTokenPortrait}
          onSetTokenVision={onSetTokenVision}
          onSetTokenElevation={onSetTokenElevation}
          onSetTokenMount={onSetTokenMount}
          onSetTokenMountControl={onSetTokenMountControl}
          onDashCombatant={onDashCombatant}
          onDisengageCombatant={onDisengageCombatant}
          onDodgeCombatant={onDodgeCombatant}
          onFallToken={onFallToken}
          onResetTokenMovement={onResetTokenMovement}
          onClearTokenCurse={onClearTokenCurse}
          onHoldTokenBreath={onHoldTokenBreath}
          onClearTokenBreath={onClearTokenBreath}
          onTriggerReadyAction={onTriggerReadyAction}
        />
      )}
      {(showActionPicker || draftAoE) && (
        <BattlemapActionBar
          showActionPicker={showActionPicker}
          playerView={playerView}
          resolvedActions={resolvedActions}
          selectedAction={selectedAction ?? null}
          selectedTargetIds={selectedTargetIds}
          selectedToken={selectedToken}
          ownedCharacterId={ownedCharacterId}
          draftAoE={draftAoE}
          aoeHitCombatants={aoeHitCombatants}
          tokenLightSelect={tokenLightSelect}
          aoeStart={aoeStart}
          setSelectedActionId={setSelectedActionId}
          setDraftAoE={setDraftAoE}
          onTriggerActivity={onTriggerActivity}
          onDashCombatant={onDashCombatant}
          onDisengageCombatant={onDisengageCombatant}
          onDodgeCombatant={onDodgeCombatant}
          onHelpCombatant={onHelpCombatant}
          onReadyCombatantAction={onReadyCombatantAction}
          onHideCombatant={onHideCombatant}
          onUtilizeCombatant={onUtilizeCombatant}
          onEscapeGrapple={onEscapeGrapple}
          onStandUpCombatant={onStandUpCombatant}
          onResolveManeuver={
            onResolveManeuver
              ? (kind, targetId) => onResolveManeuver(kind, targetId, ownedCharacterId)
              : undefined
          }
          onAddTemplate={onAddTemplate}
          onSetTargets={onSetTargets}
          isControlledMount={Boolean(
            selectedToken &&
              encounter.combatants.some(
                (c) => c.mountedOnId === selectedToken.id && c.mountControl === 'controlled',
              ),
          )}
          baseSpeedFeet={
            selectedToken
              ? (selectedToken.speedFeet ??
                  (selectedToken.id === ownedCharacterId || selectedToken.characterId === ownedCharacterId
                    ? activeCharSpeedFeet
                    : 30)) * (selectedToken.dashed ? 2 : 1)
              : undefined
          }
          effectiveSpeedFeet={
            selectedToken
              ? effectiveSpeedFeet(
                  selectedToken,
                  selectedToken.speedFeet ??
                    (selectedToken.id === ownedCharacterId || selectedToken.characterId === ownedCharacterId
                      ? activeCharSpeedFeet
                      : 30),
                  encounter.activeEffects
                ) * (selectedToken.dashed ? 2 : 1)
              : undefined
          }
          targetCoverHint={(() => {
            if (selectedTargetIds.length !== 1) return undefined;
            const target = encounter.combatants.find((c) => c.id === selectedTargetIds[0]);
            const attacker =
              (ownedCharacterId
                ? encounter.combatants.find((c) => c.id === ownedCharacterId)
                : undefined) ??
              selectedToken ??
              encounter.combatants[encounter.activeTurnIndex];
            if (!target || !attacker || target.id === attacker.id || target.hidden) return undefined;
            const info = computeRangeAndCover(attacker, target, encounter, selectedAction);
            const cover =
              info.cover === 'total'
                ? ' • Total Cover (Blocked)'
                : info.cover === 'three_quarters'
                  ? ' • 3/4 Cover (+5 AC)'
                  : info.cover === 'half'
                    ? ' • Half Cover (+2 AC)'
                    : '';
            const range =
              info.rangeStatus === 'out_of_range'
                ? ' [Out of Range]'
                : info.rangeStatus === 'long_range'
                  ? ' [Long Range]'
                  : '';
            return `${info.distanceFeet} ft${range}${cover}`;
          })()}
        />
      )}

      <BattlemapToolbar
        mode={mode}
        setMode={setMode}
        aoeSizeFeet={aoeSizeFeet}
        setAoeSizeFeet={setAoeSizeFeet}
        sketchColor={sketchColor}
        setSketchColor={setSketchColor}
        sketchWidth={sketchWidth}
        setSketchWidth={setSketchWidth}
        sketchEraser={sketchEraser}
        setSketchEraser={setSketchEraser}
        canUndo={canUndo}
        onUndo={handleUndo}
        undoLabel={undoLabel}
        canRedo={canRedo}
        onRedo={handleRedo}
        redoLabel={redoLabel}
        hiddenLayers={hiddenLayers}
        onToggleLayer={toggleLayer}
        groupSelected={groupSelected}
        selectedCount={selectedSet.size}
        clearSelection={() => setSelectedIds([])}
        zoom={zoom}
        changeZoom={changeZoom}
        fitToArea={fitToArea}
        onFocusActive={focusActiveToken}
        activeMapToolLabel={activeMapToolLabel}
        dmTools={dmTools}
        playerView={playerView}
        templates={templates}
        sketches={sketches}
        fogCells={fogCells}
        terrainCells={terrainCells}
        dynamicVision={dynamicVision}
        autoRevealFog={autoRevealFog}
        ambientLight={ambientLight}
        lightBrushId={lightBrushId}
        setLightBrushId={setLightBrushId}
        mapLights={mapLights}
        showCalibrate={showCalibrate}
        setShowCalibrate={setShowCalibrate}
        onClearTemplates={handleClearTemplates}
        onClearSketches={onClearSketches}
        onFillAllFog={onFillAllFog}
        onClearAllFog={onClearAllFog}
        onClearTerrain={onClearTerrain}
        onTogglePlayerView={onTogglePlayerView}
        onOpenPopOutPlayer={onOpenPopOutPlayer}
        onUpdateMapSettings={onUpdateMapSettings}
        onToggleMapLight={onToggleMapLight}
        onClearMapLights={onClearMapLights}
        hazardLabel={hazardLabel}
        setHazardLabel={setHazardLabel}
        hazardSaveDc={hazardSaveDc}
        setHazardSaveDc={setHazardSaveDc}
        hazardDamage={hazardDamage}
        setHazardDamage={setHazardDamage}
      />

      {editingPin && (
        <div
          className="forge-row wrap gap-2 battlemap__pin-bar"
          role="region"
          aria-label={editingPin.id ? 'Edit map pin' : 'New map pin'}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              setEditingPin(null);
            }
          }}
        >
          {dmTools && !playerView ? (
            <>
              <input
                type="text"
                className="forge-input"
                aria-label="Pin label"
                placeholder="Label (e.g. Room 1, Trap)"
                value={editingPin.label}
                maxLength={40}
                onChange={(e) => setEditingPin((p) => (p ? { ...p, label: e.target.value } : null))}
              />
              <input
                type="text"
                className="forge-input"
                aria-label="Pin note"
                placeholder="Optional note..."
                value={editingPin.note}
                maxLength={240}
                onChange={(e) => setEditingPin((p) => (p ? { ...p, note: e.target.value } : null))}
              />
              <select
                aria-label="Pin color"
                className="forge-input"
                value={editingPin.color ?? ''}
                onChange={(e) => setEditingPin((p) => (p ? { ...p, color: e.target.value || undefined } : null))}
              >
                <option value="">Color: Default</option>
                <option value="#f85149">Color: Red</option>
                <option value="#58a6ff">Color: Blue</option>
                <option value="#3fb950">Color: Green</option>
                <option value="#f59e0b">Color: Amber</option>
                <option value="#f0f6fc">Color: White</option>
              </select>
              <button
                type="button"
                className={`pill ${editingPin.dmOnly ? 'active' : ''}`}
                aria-pressed={editingPin.dmOnly}
                onClick={() => setEditingPin((p) => (p ? { ...p, dmOnly: !p.dmOnly } : null))}
              >
                {editingPin.dmOnly ? 'DM only' : 'Visible to players'}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  const label = editingPin.label.trim() || 'Pin';
                  const nextPin: MapPin = {
                    id: editingPin.id ?? `pin-${Date.now().toString(36)}`,
                    x: editingPin.x,
                    y: editingPin.y,
                    label,
                    note: editingPin.note.trim() || undefined,
                    dmOnly: editingPin.dmOnly,
                    ...(editingPin.color ? { color: editingPin.color } : {}),
                  };
                  const existing = encounter.map?.pins ?? [];
                  const nextPins = editingPin.id
                    ? existing.map((p) => (p.id === editingPin.id ? nextPin : p))
                    : [...existing, nextPin];
                  pushUndo({ kind: 'pins', prev: existing, label: 'pin save' });
                  onUpdateMapSettings({ pins: nextPins });
                  setEditingPin(null);
                }}
              >
                Save pin
              </button>
              {editingPin.id && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    const existing = encounter.map?.pins ?? [];
                    pushUndo({ kind: 'pins', prev: existing, label: 'pin delete' });
                    onUpdateMapSettings({ pins: existing.filter((p) => p.id !== editingPin.id) });
                    setEditingPin(null);
                  }}
                >
                  Delete
                </button>
              )}
              <button type="button" className="btn btn-sm" onClick={() => setEditingPin(null)}>
                Cancel
              </button>
            </>
          ) : (
            <>
              <strong>{editingPin.label}</strong>
              {editingPin.note && <span className="muted">{editingPin.note}</span>}
              <button type="button" className="btn btn-sm" onClick={() => setEditingPin(null)}>
                Close
              </button>
            </>
          )}
        </div>
      )}

      {showCalibrate && (
        <BattlemapCalibratePanel
          encounterName={encounter.name}
          hasMapImage={Boolean(encounter.map?.imageDataUrl)}
          scenes={scenes}
          cols={cols}
          rows={rows}
          gridType={gridType}
          ambientPresetId={ambientPresetId}
          gridOpacity={gridOpacity}
          imageScale={imageScale}
          imageOffsetX={imageOffsetX}
          imageOffsetY={imageOffsetY}
          onSetMapImage={onSetMapImage}
          onUpdateMapSettings={onUpdateMapSettings}
          onSaveScene={onSaveScene}
          onLoadScene={onLoadScene}
          onDeleteScene={onDeleteScene}
        />
      )}

      <BattlemapPrompts
        encounter={encounter}
        playerView={playerView}
        selectedTokenId={selectedTokenId}
        releaseBeforeMoveId={releaseBeforeMoveId}
        setReleaseBeforeMoveId={setReleaseBeforeMoveId}
        oaPrompt={oaPrompt ?? pendingOaPrompt ?? null}
        setOaPrompt={(next) => {
          if (oaPrompt !== null) {
            setOaPrompt(next);
          } else if (typeof next === 'function') {
            const updated = next(pendingOaPrompt ?? null);
            if (updated === null) onClearOaPrompt?.();
            else {
              onClearOaPrompt?.();
              setOaPrompt(updated);
            }
          } else if (next === null) {
            onClearOaPrompt?.();
          } else {
            setOaPrompt(next);
          }
        }}
        pendingSentinelPrompt={pendingSentinelPrompt}
        onClearSentinelPrompt={onClearSentinelPrompt}
        pendingReactionPrompt={pendingReactionPrompt}
        onClearReactionPrompt={onClearReactionPrompt}
        pendingRepeatSavePrompts={pendingRepeatSavePrompts}
        onResolveRepeatSavePrompt={onResolveRepeatSavePrompt}
        onClearRepeatSavePrompt={onClearRepeatSavePrompt}
        onResolveOpportunityAttack={onResolveOpportunityAttack}
        onToggleCombatantEconomy={onToggleCombatantEconomy}
        onReleaseGrapple={onReleaseGrapple}
        onFallToken={onFallToken}
        onLandToken={onSetTokenElevation ? (id) => onSetTokenElevation(id, 0) : undefined}
        onDismountToken={onSetTokenMount ? (id) => onSetTokenMount(id, undefined) : undefined}
        onResolveForcedDismountSave={onResolveForcedDismountSave}
        onAdjustTokenHp={onAdjustTokenHp}
      />

        {svgGrid}

        {dragPreview &&
          (dragPreview.x !== dragPreview.origX || dragPreview.y !== dragPreview.origY) && (
            <BattlemapDragReadout
              encounter={encounter}
              dragPreview={dragPreview}
              waypoints={groupSelected && selectedSet.has(dragPreview.id) ? [] : dragWaypoints}
              isGroupDrag={groupSelected && selectedSet.has(dragPreview.id)}
              gridFeet={gridFeet}
              ownedCharacterId={ownedCharacterId}
              activeCharSpeedFeet={activeCharSpeedFeet}
              releaseBeforeMoveId={releaseBeforeMoveId}
            />
          )}
      </div>
  );

  if (embeddedFull) {
    return fullVttContent;
  }

  return (
    <ModalDialog
      isOpen={isOpen}
      wide
      onClose={onClose}
      title={`${encounter.name} — Tactical VTT Battlemap (${playerView ? 'Player View' : 'DM View'})`}
    >
      {turnStripNode}
      {fullVttContent}
    </ModalDialog>
  );
}
