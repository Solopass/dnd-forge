import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getQualitativeHealthLabel, sizeToGridCells } from '../engine/dm-tools';
import { BUILTIN_MAP_PRESETS } from '../engine/map-presets';
import { computeVisionField, darkvisionOf, visionOptionsOf } from '../engine/vtt-vision';
import { clampGroupMove, membersInBox } from '../engine/group-move';
import type { EquipmentLight } from '../engine/light-sources';
import { computeDragMovementAndOa, computeRangeAndCover, aimAngleDeg, getCombatantsInAoe, parseAoeFromActivity, type AoeShape } from '../engine/vtt-aoe';
import { EyeIcon } from './Icons';
import type { ResolvedActivity } from '../types/character';
import {
  AmbientLight,
  BattlemapScene,
  CombatantNode,
  CombatEncounterState,
  MapPingEvent,
  MapSketchStroke,
  TerrainCell,
} from '../types/combat';
import { ModalDialog } from './ModalDialog';
import { ToolsPopover } from './ToolsPopover';
import { fitZoom } from '../engine/map-fit';
import { TokenPortrait } from './EntityImage';
import { pickImage, type UploadKind } from '../lib/image-upload';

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
  onMoveToken: (combatantId: string, x: number, y: number) => void;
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
  onSetTerrainCell: (x: number, y: number, kind: 'wall' | 'difficult' | 'water' | 'door' | null) => void;
  onToggleDoor?: (x: number, y: number) => void;
  onSetCombatantLight?: (combatantId: string, brightFeet: number, dimFeet: number) => void;
  /** DM only: sets how far a token sees in the dark (0 removes it). */
  onSetCombatantDarkvision?: (combatantId: string, feet: number) => void;
  onClearTerrain: () => void;
  onUpdateMapSettings: (patch: Partial<NonNullable<CombatEncounterState['map']>>) => void;
  scenes?: BattlemapScene[];
  onSaveScene?: (name: string) => void;
  onLoadScene?: (sceneId: string) => void;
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
  onInspectToken?: (combatantId: string) => void;
  onOpenPopOutPlayer?: () => void;
  ownedCharacterId?: string;
  activeCharSpeedFeet?: number;
  onDashCombatant?: (combatantId?: string) => void;
}

type MapMode =
  | 'move'
  | 'target'
  | 'measure'
  | 'ping'
  | 'sketch'
  | 'sphere'
  | 'cone'
  | 'line'
  | 'cube'
  | 'fog_paint'
  | 'fog_reveal'
  | 'wall'
  | 'difficult'
  | 'door'
  | 'erase_terrain'
  | 'light';

const CELL_PX = 50;
/** Lowest zoom the buttons reach; Fit may go lower on a tall map (see map-fit.ts). */
const MIN_ZOOM = 0.25;
/** Names of the tools that live in the "Map tools" menu, for the menu button's label. */
const MENU_TOOL_LABELS: Partial<Record<MapMode, string>> = {
  sphere: 'Sphere',
  cone: 'Cone',
  line: 'Line',
  cube: 'Cube',
  fog_paint: 'Fog Paint',
  fog_reveal: 'Fog Reveal',
  wall: 'Wall',
  door: 'Door',
  difficult: 'Difficult',
  erase_terrain: 'Erase',
  light: 'Light',
};
/** The zoom the user chose by hand this session: it wins over the automatic Fit when a map opens again. */
let manualZoom: number | null = null;
const EMPTY_TERRAIN: TerrainCell[] = [];
const AMBIENT_OPTIONS: ReadonlyArray<{ value: AmbientLight; label: string }> = [
  { value: 'bright', label: 'Ambient: Bright' },
  { value: 'dim', label: 'Ambient: Dim' },
  { value: 'dark', label: 'Ambient: Dark' },
];
const LIGHT_BRUSHES = [
  { id: 'candle', label: 'Candle (5/10 ft)', bright: 5, dim: 5 },
  { id: 'torch', label: 'Torch (20/40 ft)', bright: 20, dim: 20 },
  { id: 'lantern', label: 'Lantern (30/60 ft)', bright: 30, dim: 30 },
  { id: 'brazier', label: 'Brazier (40/80 ft)', bright: 40, dim: 40 },
] as const;
const SKETCH_COLORS = ['#f85149', '#58a6ff', '#3fb950', '#f59e0b', '#f0f6fc'] as const;

function getTokenColor(node: CombatantNode): string {
  if (node.tokenColor) return node.tokenColor;
  if (node.kind === 'pc') return 'var(--accent-blue-dark)';
  if (node.kind === 'summon') return 'var(--accent-purple-dark)';
  if (node.kind === 'npc') return 'var(--accent-amber-dark)';
  return 'var(--accent-red-dark)';
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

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
  onInspectToken,
  onOpenPopOutPlayer,
  activeCharSpeedFeet = 30,
  onDashCombatant,
}: BattlemapModalProps) {
  const [mode, setMode] = useState<MapMode>('move');
  const [zoom, setZoom] = useState(() => manualZoom ?? 1);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const changeZoom = (next: (z: number) => number) => {
    setZoom((z) => {
      const value = next(z);
      manualZoom = value;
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
    manualZoom = byHand ? next : manualZoom;
  };
  const [showCalibrate, setShowCalibrate] = useState(false);
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [sceneNameInput, setSceneNameInput] = useState('');
  const [selectedSceneId, setSelectedSceneId] = useState('');
  const [sketchColor, setSketchColor] = useState<string>(SKETCH_COLORS[0]);
  const [activeStroke, setActiveStroke] = useState<MapSketchStroke | null>(null);
  const [dragPreview, setDragPreview] = useState<{ id: string; x: number; y: number; origX: number; origY: number } | null>(null);
  const [measureStart, setMeasureStart] = useState<{ x: number; y: number } | null>(null);
  const [measureEnd, setMeasureEnd] = useState<{ x: number; y: number } | null>(null);
  /** true only while the pointer is down; the finished line stays until the next click or Esc */
  const [measuring, setMeasuring] = useState(false);
  const [isPainting, setIsPainting] = useState(false);
  const [hoverCell, setHoverCell] = useState<{ x: number; y: number } | null>(null);
  const [draftAoE, setDraftAoE] = useState<{
    kind: AoeShape;
    x: number;
    y: number;
    radiusFeet: number;
    angleDeg: number;
    activity?: ResolvedActivity;
  } | null>(null);
  const [draggingAoE, setDraggingAoE] = useState(false);
  // a cone or line: pressing its origin cell drags it, pressing anywhere else aims it at that cell
  const aimingAoERef = useRef(false);
  const [previewAngleDeg, setPreviewAngleDeg] = useState(0);
  const [hoveredTokenId, setHoveredTokenId] = useState<string | null>(null);
  const [selectedActionId, setSelectedActionId] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectBox, setSelectBox] = useState<{ x0: number; y0: number; x1: number; y1: number; add: boolean } | null>(null);
  const [lightBrushId, setLightBrushId] = useState<(typeof LIGHT_BRUSHES)[number]['id']>('torch');
  const lastPaintedCellRef = useRef<string>('');
  const svgRef = useRef<SVGSVGElement | null>(null);

  const cols = Math.max(8, Math.min(40, encounter.map?.cols ?? 20));
  const rows = Math.max(6, Math.min(30, encounter.map?.rows ?? 12));
  const activeMapToolLabel = MENU_TOOL_LABELS[mode];

  // the first time a map opens in a session it is sized to the visible area; a zoom chosen by hand wins afterwards
  useLayoutEffect(() => {
    if (!isOpen || embedded || manualZoom !== null) return;
    if ((scrollRef.current?.clientWidth ?? 0) > 0) {
      fitToArea(false);
      return;
    }
    // a dialog is not on screen yet when this runs: measure again a moment later
    const timer = setTimeout(() => {
      if (manualZoom === null) fitToArea(false);
    }, 80);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, embedded, cols, rows]);
  const gridFeet = encounter.map?.gridFeet ?? 5;

  useEffect(() => {
    if (!isOpen || embedded || !selectedTokenId || mode !== 'move') return;
    const onKeyDown = (e: KeyboardEvent) => {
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
      if (nx !== curX || ny !== curY) onMoveToken(node.id, nx, ny);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, embedded, selectedTokenId, mode, encounter.combatants, cols, rows, onMoveToken, playerView, ownedCharacterId]);

  useEffect(() => {
    setPreviewAngleDeg(0);
  }, [mode]);

  useEffect(() => {
    if (!isOpen || embedded) return;
    const onRotateKey = (e: KeyboardEvent) => {
      if (e.key !== 'r' && e.key !== 'R') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (draftAoE && (draftAoE.kind === 'cone' || draftAoE.kind === 'line')) {
        e.preventDefault();
        setDraftAoE((prev) =>
          prev ? { ...prev, angleDeg: (prev.angleDeg + 45) % 360 } : null
        );
      } else if (mode === 'cone' || mode === 'line') {
        e.preventDefault();
        setPreviewAngleDeg((prev) => (prev + 45) % 360);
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
      setMeasureEnd(null);
      setMeasuring(false);
    }
  }, [mode]);

  useEffect(() => {
    if (!measureStart) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // first Esc only clears the ruler; the dialog's own Esc must not also close the map
      e.stopImmediatePropagation();
      // the native <dialog> closes on Esc as the key's default action, so stopping propagation is not enough
      e.preventDefault();
      setMeasureStart(null);
      setMeasureEnd(null);
      setMeasuring(false);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [measureStart]);

  const toSvgCoords = (clientX: number, clientY: number): { sx: number; sy: number } => {
    const svg = svgRef.current;
    if (!svg) return { sx: 0, sy: 0 };
    const rect = svg.getBoundingClientRect();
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
    else if (mode === 'door') onSetTerrainCell(gx, gy, 'door');
    else if (mode === 'erase_terrain') onSetTerrainCell(gx, gy, null);
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (embedded) return;
    const { sx, sy } = toSvgCoords(e.clientX, e.clientY);
    const { gx, gy } = toGridCoords(e.clientX, e.clientY);

    if (mode === 'ping') {
      onPing?.(gx, gy);
      return;
    }
    if ((mode === 'move' || mode === 'target') && !playerView) {
      const doorCell = terrainCells.find((t) => t.x === gx && t.y === gy && t.kind === 'door');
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
    if (mode === 'sketch') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic event capture errors
      }
      setActiveStroke({
        id: `sk-${Date.now().toString(36)}`,
        color: sketchColor,
        width: 3,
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
      setMeasureStart({ x: gx, y: gy });
      setMeasureEnd({ x: gx, y: gy });
      setMeasuring(true);
      return;
    }
    if (draftAoE) {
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
    if (draggingAoE) {
      setDraftAoE((prev) =>
        !prev ? null : aimingAoERef.current ? { ...prev, angleDeg: aimAngleDeg(prev, { x: gx, y: gy }) ?? prev.angleDeg } : { ...prev, x: gx, y: gy }
      );
      return;
    }
    if (mode === 'sphere' || mode === 'cone' || mode === 'line' || mode === 'cube') {
      const radius = mode === 'cone' ? 15 : mode === 'line' ? 30 : 20;
      onAddTemplate(mode, gx, gy, radius, previewAngleDeg);
      return;
    }
    if (
      mode === 'fog_paint' ||
      mode === 'fog_reveal' ||
      mode === 'wall' ||
      mode === 'difficult' ||
      mode === 'door' ||
      mode === 'erase_terrain'
    ) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic event capture errors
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
        const baseSpeed = node.id === ownedCharacterId ? activeCharSpeedFeet : (node.speedFeet ?? 30);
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
    } else if (mode === 'measure' && measureStart && measuring) {
      setMeasureEnd({ x: gx, y: gy });
    } else if (isPainting) {
      applyPaintAt(gx, gy);
    }
  };

  const handleSvgPointerUp = () => {
    if (embedded) return;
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
          onMoveToken(dragPreview.id, dragPreview.x, dragPreview.y);
        }
      }
      setDragPreview(null);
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
        onAddSketchStroke?.(activeStroke);
      }
      setActiveStroke(null);
    }
    if (mode === 'measure') setMeasuring(false);
    setDraggingAoE(false);
    setIsPainting(false);
    lastPaintedCellRef.current = '';
  };

  const handleFileDataUrl = (file: File | undefined, kind: UploadKind, cb: (url: string) => void) => pickImage(file, kind, cb);

  const measureFeet =
    measureStart && measureEnd
      ? Math.max(Math.abs(measureEnd.x - measureStart.x), Math.abs(measureEnd.y - measureStart.y)) * gridFeet
      : 0;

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
    <div ref={scrollRef} className={embedded ? 'battlemap-scroll battlemap-scroll--embedded' : 'battlemap-scroll'}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${cols * CELL_PX} ${rows * CELL_PX}`}
        className="battlemap__svg" style={{ width: `${Math.round(zoom * 100)}%`, minWidth: `${Math.round(cols * 32 * zoom)}px` }}
        onPointerDown={handleSvgPointerDown}
        onPointerMove={handleSvgPointerMove}
        onPointerUp={handleSvgPointerUp}
        onPointerLeave={() => {
          setHoverCell(null);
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

        {/* Terrain markers */}
        {terrainCells.map((cell) => {
          if (cell.kind === 'door') {
            const x0 = cell.x * CELL_PX + 2;
            const y0 = cell.y * CELL_PX + 2;
            const size = CELL_PX - 4;
            return (
              <g key={`ter-${cell.x}-${cell.y}`} className="no-pointer">
                <rect
                  x={x0}
                  y={y0}
                  width={size}
                  height={size}
                  rx={3}
                  fill="color-mix(in srgb, var(--accent-amber-dark) 18%, transparent)"
                  stroke="var(--accent-amber-dark)"
                  strokeWidth={1.5}
                  strokeDasharray={cell.doorOpen ? '4 3' : undefined}
                />
                {cell.doorOpen ? (
                  <line
                    x1={x0 + 6}
                    y1={y0 + 6}
                    x2={x0 + size - 8}
                    y2={y0 + 16}
                    stroke="var(--accent-amber-dark)"
                    strokeWidth={3}
                    strokeLinecap="round"
                  />
                ) : (
                  <line
                    x1={x0 + 4}
                    y1={y0 + size / 2}
                    x2={x0 + size - 4}
                    y2={y0 + size / 2}
                    stroke="var(--accent-amber-dark)"
                    strokeWidth={4}
                    strokeLinecap="round"
                  />
                )}
              </g>
            );
          }
          const fill =
            cell.kind === 'wall'
              ? 'color-mix(in srgb, var(--text-secondary-dark) 72%, transparent)'
              : cell.kind === 'difficult'
                ? 'color-mix(in srgb, var(--accent-amber-dark) 35%, transparent)'
                : 'color-mix(in srgb, var(--accent-blue-dark) 35%, transparent)';
          return (
            <g key={`ter-${cell.x}-${cell.y}`} className="no-pointer">
              <rect
                x={cell.x * CELL_PX + 1}
                y={cell.y * CELL_PX + 1}
                width={CELL_PX - 2}
                height={CELL_PX - 2}
                rx={3}
                fill={fill}
                stroke={cell.kind === 'wall' ? 'var(--text-secondary-dark)' : 'var(--accent-amber-dark)'}
                strokeWidth={cell.kind === 'wall' ? 1.5 : 1}
                strokeDasharray={cell.kind === 'difficult' ? '4 2' : undefined}
              />
            </g>
          );
        })}

        {/* Grid lines */}
        {Array.from({ length: cols + 1 }).map((_, i) => (
          <line
            key={`v-${i}`}
            x1={i * CELL_PX}
            y1={0}
            x2={i * CELL_PX}
            y2={rows * CELL_PX}
            stroke="var(--text-secondary-dark)" strokeOpacity={gridOpacity}
            strokeWidth={1}
          />
        ))}
        {Array.from({ length: rows + 1 }).map((_, j) => (
          <line
            key={`h-${j}`}
            x1={0}
            y1={j * CELL_PX}
            x2={cols * CELL_PX}
            y2={j * CELL_PX}
            stroke="var(--text-secondary-dark)" strokeOpacity={gridOpacity}
            strokeWidth={1}
          />
        ))}

        {/* AoE Templates */}
        {templates.map((tpl) => {
          const cx = tpl.x * CELL_PX + CELL_PX / 2;
          const cy = tpl.y * CELL_PX + CELL_PX / 2;
          const pxSize = (tpl.radiusFeet / gridFeet) * CELL_PX;
          if (tpl.kind === 'sphere') {
            return (
              <circle
                key={tpl.id}
                cx={cx}
                cy={cy}
                r={pxSize}
                fill={tpl.color}
                stroke="var(--accent-red-dark)"
                strokeWidth={2}
              />
            );
          }
          if (tpl.kind === 'cone') {
            return (
              <polygon
                key={tpl.id}
                points={`${cx},${cy} ${cx + pxSize},${cy - pxSize * 0.55} ${cx + pxSize},${cy + pxSize * 0.55}`}
                transform={tpl.angleDeg ? `rotate(${tpl.angleDeg} ${cx} ${cy})` : undefined}
                fill={tpl.color}
                stroke="var(--accent-amber-dark)"
                strokeWidth={2}
              />
            );
          }
          if (tpl.kind === 'line') {
            return (
              <rect
                key={tpl.id}
                x={cx}
                y={cy - CELL_PX * 0.4}
                width={pxSize}
                height={CELL_PX * 0.8}
                transform={tpl.angleDeg ? `rotate(${tpl.angleDeg} ${cx} ${cy})` : undefined}
                fill={tpl.color}
                stroke="var(--accent-blue-dark)"
                strokeWidth={2}
              />
            );
          }
          return (
            <rect
              key={tpl.id}
              x={tpl.x * CELL_PX}
              y={tpl.y * CELL_PX}
              width={pxSize}
              height={pxSize}
              fill={tpl.color}
              stroke="var(--accent-purple-dark)"
              strokeWidth={2}
            />
          );
        })}

        {/* Movement Range Circle */}
        {movementTargetNode && (() => {
          const idx = encounter.combatants.findIndex((c) => c.id === movementTargetNode.id);
          const span = sizeToGridCells(movementTargetNode.size);
          const originX = dragPreview && dragPreview.id === movementTargetNode.id
            ? dragPreview.origX
            : (movementTargetNode.x ?? (movementTargetNode.kind === 'pc' ? 2 : 12 + (idx % 5)));
          const originY = dragPreview && dragPreview.id === movementTargetNode.id
            ? dragPreview.origY
            : (movementTargetNode.y ?? 2 + (idx % 6));
          const baseSpeed =
            movementTargetNode.id === ownedCharacterId
              ? activeCharSpeedFeet
              : (movementTargetNode.speedFeet ?? 30);
          const maxMoveFeet = movementTargetNode.dashed ? baseSpeed * 2 : baseSpeed;
          const cx = (originX + span / 2) * CELL_PX;
          const cy = (originY + span / 2) * CELL_PX;
          const rPx = (maxMoveFeet / gridFeet) * CELL_PX;
          return (
            <g pointerEvents="none">
              <circle
                cx={cx}
                cy={cy}
                r={rPx}
                fill={movementTargetNode.dashed ? 'rgba(63, 185, 80, 0.08)' : 'rgba(88, 166, 255, 0.08)'}
                stroke={movementTargetNode.dashed ? '#3fb950' : '#58a6ff'}
                strokeWidth={2}
                strokeDasharray="6 4"
              />
            </g>
          );
        })()}

        {/* Interactive Draggable AoE Draft */}
        {draftAoE && (() => {
          const cx = draftAoE.x * CELL_PX + CELL_PX / 2;
          const cy = draftAoE.y * CELL_PX + CELL_PX / 2;
          const pxSize = (draftAoE.radiusFeet / gridFeet) * CELL_PX;
          const rot = draftAoE.angleDeg ? `rotate(${draftAoE.angleDeg} ${cx} ${cy})` : undefined;
          return (
            <g className="battlemap__aoe-draft" style={{ cursor: 'grab' }}>
              {draftAoE.kind === 'sphere' && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={pxSize}
                  fill="rgba(248, 81, 73, 0.22)"
                  stroke="#f85149"
                  strokeWidth={2.5}
                  strokeDasharray="6 4"
                />
              )}
              {draftAoE.kind === 'cone' && (
                <polygon
                  points={`${cx},${cy} ${cx + pxSize},${cy - pxSize * 0.55} ${cx + pxSize},${cy + pxSize * 0.55}`}
                  transform={rot}
                  fill="rgba(245, 158, 11, 0.24)"
                  stroke="#f59e0b"
                  strokeWidth={2.5}
                  strokeDasharray="6 4"
                />
              )}
              {draftAoE.kind === 'line' && (
                <rect
                  x={cx}
                  y={cy - CELL_PX * 0.4}
                  width={pxSize}
                  height={CELL_PX * 0.8}
                  transform={rot}
                  fill="rgba(88, 166, 255, 0.24)"
                  stroke="#58a6ff"
                  strokeWidth={2.5}
                  strokeDasharray="6 4"
                />
              )}
              {draftAoE.kind === 'cube' && (
                <rect
                  x={draftAoE.x * CELL_PX}
                  y={draftAoE.y * CELL_PX}
                  width={pxSize}
                  height={pxSize}
                  fill="rgba(163, 113, 247, 0.24)"
                  stroke="#a371f7"
                  strokeWidth={2.5}
                  strokeDasharray="6 4"
                />
              )}
              <circle cx={cx} cy={cy} r={6} fill="#f0f6fc" stroke="#0d1117" strokeWidth={2} />
            </g>
          );
        })()}

        {/* AoE Ghost Hover Preview */}
        {hoverCell && (mode === 'sphere' || mode === 'cone' || mode === 'line' || mode === 'cube') && (() => {
          const radiusFeet = mode === 'cone' ? 15 : mode === 'line' ? 30 : 20;
          const cx = hoverCell.x * CELL_PX + CELL_PX / 2;
          const cy = hoverCell.y * CELL_PX + CELL_PX / 2;
          const pxSize = (radiusFeet / gridFeet) * CELL_PX;
          if (mode === 'sphere') {
            return <circle cx={cx} cy={cy} r={pxSize} fill="var(--accent-red-dark)" fillOpacity={0.14} stroke="var(--accent-red-dark)" strokeWidth={1.5} strokeDasharray="5 4" className="no-pointer" />;
          }
          if (mode === 'cone') {
            return <polygon points={`${cx},${cy} ${cx + pxSize},${cy - pxSize * 0.55} ${cx + pxSize},${cy + pxSize * 0.55}`} transform={previewAngleDeg ? `rotate(${previewAngleDeg} ${cx} ${cy})` : undefined} fill="var(--accent-amber-dark)" fillOpacity={0.14} stroke="var(--accent-amber-dark)" strokeWidth={1.5} strokeDasharray="5 4" className="no-pointer" />;
          }
          if (mode === 'line') {
            return <rect x={cx} y={cy - CELL_PX * 0.4} width={pxSize} height={CELL_PX * 0.8} transform={previewAngleDeg ? `rotate(${previewAngleDeg} ${cx} ${cy})` : undefined} fill="var(--accent-blue-dark)" fillOpacity={0.14} stroke="var(--accent-blue-dark)" strokeWidth={1.5} strokeDasharray="5 4" className="no-pointer" />;
          }
          return <rect x={hoverCell.x * CELL_PX} y={hoverCell.y * CELL_PX} width={pxSize} height={pxSize} fill="var(--accent-purple-dark)" fillOpacity={0.14} stroke="var(--accent-purple-dark)" strokeWidth={1.5} strokeDasharray="5 4" className="no-pointer" />;
        })()}

        {/* Freehand Sketches */}
        {[...sketches, ...(activeStroke ? [activeStroke] : [])].map((stroke) => (
          <polyline
            key={stroke.id}
            fill="none"
            stroke={stroke.color}
            strokeWidth={stroke.width}
            strokeLinecap="round"
            strokeLinejoin="round"
            points={stroke.points.map((p) => `${p.x},${p.y}`).join(' ')}
            className="no-pointer"
          />
        ))}

        {/* Combatant Tokens */}
        {visibleCombatants.map((node, idx) => {
          const encIdx = encounter.combatants.findIndex((c) => c.id === node.id);
          const fallbackIdx = encIdx >= 0 ? encIdx : idx;
          const span = sizeToGridCells(node.size);
          const baseGx = Math.max(0, Math.min(cols - span, node.x ?? (node.kind === 'pc' ? 2 : 12 + (fallbackIdx % 5))));
          const baseGy = Math.max(0, Math.min(rows - span, node.y ?? 2 + (fallbackIdx % 6)));
          const gx = dragPreview?.id === node.id ? dragPreview.x : groupDelta && selectedSet.has(node.id) ? baseGx + groupDelta.dx : baseGx;
          const gy = dragPreview?.id === node.id ? dragPreview.y : groupDelta && selectedSet.has(node.id) ? baseGy + groupDelta.dy : baseGy;
          const cx = (gx + span / 2) * CELL_PX;
          const cy = (gy + span / 2) * CELL_PX;
          const r = span * CELL_PX * 0.38;
          const isActive = encounter.combatants[encounter.activeTurnIndex]?.id === node.id;
          const isTargeted = targetSet.has(node.id);
          const isSelected = selectedTokenId === node.id;
          const fill = getTokenColor(node);
          const hpPct = node.hp.max > 0 ? Math.max(0, Math.min(1, node.hp.current / node.hp.max)) : 0;
          const hideNumeric = playerView && node.kind !== 'pc';

          return (
            <g
              key={node.id}
              opacity={node.hidden ? 0.5 : 1}
              style={{
                cursor:
                  embedded || mode !== 'move'
                    ? embedded
                      ? 'default'
                      : 'pointer'
                    : !playerView || node.id === ownedCharacterId
                      ? 'grab'
                      : 'not-allowed',
              }}
              onMouseEnter={() => setHoveredTokenId(node.id)}
              onMouseLeave={() => setHoveredTokenId((prev) => (prev === node.id ? null : prev))}
              onPointerDown={(e) => {
                if (embedded) return;
                if (mode === 'target') {
                  e.stopPropagation();
                  onToggleTarget?.(node.id);
                  setSelectedTokenId(node.id);
                  return;
                }
                if (mode === 'move') {
                  if (playerView && node.id !== ownedCharacterId) {
                    e.stopPropagation();
                    onToggleTarget?.(node.id);
                    setSelectedTokenId(node.id);
                    return;
                  }
                  e.stopPropagation();
                  if (!playerView && onMoveTokens && e.shiftKey) {
                    // Shift+click adds or removes the token from the group selection
                    setSelectedIds((prev) => {
                      const seed = prev.length === 0 && selectedTokenId && selectedTokenId !== node.id ? [selectedTokenId] : prev;
                      return seed.includes(node.id) ? seed.filter((id) => id !== node.id) : [...seed, node.id];
                    });
                    setSelectedTokenId(node.id);
                    return;
                  }
                  if (!selectedSet.has(node.id)) setSelectedIds([]);
                  try {
                    e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId);
                  } catch {
                    // ignore synthetic event capture errors
                  }
                  setSelectedTokenId(node.id);
                  setDragPreview({ id: node.id, x: baseGx, y: baseGy, origX: baseGx, origY: baseGy });
                }
              }}
            >
              <title>
                {hideNumeric
                  ? `${node.name} • ${getQualitativeHealthLabel(node.hp.current, node.hp.max)}`
                  : `${node.name} (${(node.size ?? 'medium').toUpperCase()}) • HP ${node.hp.current}/${node.hp.max} • AC ${node.ac}`}
              </title>
              {aoeHitSet.has(node.id) && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={r + 7}
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth={2.5}
                  strokeDasharray="5 3"
                />
              )}
              {isActive && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={r + 4}
                  fill="none"
                  stroke="var(--text-primary-dark)"
                  strokeWidth={2.5}
                  strokeDasharray="4 2"
                />
              )}
              {isTargeted && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={r + 7}
                  fill="none"
                  stroke="var(--accent-red-dark)"
                  strokeWidth={2}
                />
              )}
              {selectedSet.has(node.id) && (
                <circle cx={cx} cy={cy} r={r + 6} fill="none" className="battlemap__group-ring" />
              )}
              {isSelected && !isTargeted && !embedded && selectedSet.size < 2 && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={r + 6}
                  fill="none"
                  stroke="var(--accent-blue-dark)"
                  strokeWidth={1.5}
                />
              )}
              <circle cx={cx} cy={cy} r={r} fill={fill} opacity={0.92} stroke="var(--bg-base-dark)" strokeWidth={2} />
              <TokenPortrait
                href={node.portraitUrl}
                x={cx - r}
                y={cy - r}
                size={r * 2}
                clipPath={`url(#token-clip-${node.id})`}
                fallback={
                  <text
                    x={cx}
                    y={cy + 4}
                    textAnchor="middle"
                    fill="var(--bg-base-dark)"
                    fontSize={span > 1 ? 15 : 12}
                    fontWeight={800}
                  >
                    {getInitials(node.name)}
                    {span > 1 ? ` (${span}x)` : ''}
                  </text>
                }
              />
              {!hideNumeric && (
                <>
                  <rect x={cx - r * 0.8} y={cy + r - 4} width={r * 1.6} height={4} rx={2} fill="var(--bg-base-dark)" />
                  <rect
                    x={cx - r * 0.8}
                    y={cy + r - 4}
                    width={r * 1.6 * hpPct}
                    height={4}
                    rx={2}
                    fill={hpPct > 0.5 ? 'var(--accent-green-dark)' : hpPct > 0.25 ? 'var(--accent-amber-dark)' : 'var(--accent-red-dark)'}
                  />
                </>
              )}
              {(node.lightBrightFeet || node.lightDimFeet) && (
                <>
                  {node.lightDimFeet && node.lightDimFeet > 0 && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={((node.lightBrightFeet ?? 0) + node.lightDimFeet) / gridFeet * CELL_PX}
                      fill="#f59e0b"
                      fillOpacity={0.04}
                      stroke="#f59e0b"
                      strokeOpacity={0.22}
                      strokeDasharray="4 4"
                      className="no-pointer"
                    />
                  )}
                  {node.lightBrightFeet && node.lightBrightFeet > 0 && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={(node.lightBrightFeet / gridFeet) * CELL_PX}
                      fill="#f59e0b"
                      fillOpacity={0.08}
                      stroke="#f59e0b"
                      strokeOpacity={0.35}
                      className="no-pointer"
                    />
                  )}
                </>
              )}
              {(encounter.activeEffects.some((eff) => eff.sourceCombatantId === node.id && eff.isConcentration) ||
                node.conditions.some((c) => c.toLowerCase() === 'concentrating')) && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={r + 3.5}
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  strokeDasharray="6 3"
                  className="no-pointer"
                />
              )}
              {node.conditions.slice(0, 3).map((cond, cIdx) => {
                const condLow = cond.toLowerCase();
                const pipColor =
                  condLow.includes('prone')
                    ? '#f59e0b'
                    : condLow.includes('blind') || condLow.includes('stun') || condLow.includes('paralyz')
                      ? '#f85149'
                      : '#a855f7';
                return (
                  <circle
                    key={`${node.id}-cond-${cond}`}
                    cx={cx + r - 3 - cIdx * 7}
                    cy={cy - r + 3}
                    r={3}
                    fill={pipColor}
                    stroke="var(--bg-base-dark)"
                    strokeWidth={1}
                    className="no-pointer"
                  />
                );
              })}
            </g>
          );
        })}

        {/* Hover Range & Cover Badge */}
        {!embedded && hoveredTokenId && (() => {
          const hovered = encounter.combatants.find((c) => c.id === hoveredTokenId);
          const attacker =
            (ownedCharacterId
              ? encounter.combatants.find((c) => c.id === ownedCharacterId)
              : undefined) ??
            (selectedTokenId ? encounter.combatants.find((c) => c.id === selectedTokenId) : undefined) ??
            encounter.combatants[encounter.activeTurnIndex];
          if (!hovered || !attacker || hovered.id === attacker.id || hovered.hidden) return null;
          if (mode !== 'target' && !selectedAction) return null;
          const info = computeRangeAndCover(attacker, hovered, encounter, selectedAction);
          const aSpan = sizeToGridCells(attacker.size);
          const tSpan = sizeToGridCells(hovered.size);
          const ax = ((attacker.x ?? 0) + aSpan / 2) * CELL_PX;
          const ay = ((attacker.y ?? 0) + aSpan / 2) * CELL_PX;
          const tx = ((hovered.x ?? 0) + tSpan / 2) * CELL_PX;
          const ty = ((hovered.y ?? 0) + tSpan / 2) * CELL_PX;
          const mx = (ax + tx) / 2;
          const my = (ay + ty) / 2;
          const coverLabel =
            info.cover === 'three_quarters'
              ? ' • 3/4 Cover (+5 AC)'
              : info.cover === 'half'
                ? ' • Half Cover (+2 AC)'
                : '';
          const rangeLabel =
            info.rangeStatus === 'out_of_range'
              ? ' [Out of Range]'
              : info.rangeStatus === 'long_range'
                ? ' [Long Range]'
                : '';
          const badgeText = `${info.distanceFeet} ft${rangeLabel}${coverLabel}`;
          const lineStroke =
            info.rangeStatus === 'out_of_range'
              ? 'var(--accent-red-dark)'
              : info.rangeStatus === 'long_range'
                ? 'var(--accent-amber-dark)'
                : 'var(--accent-blue-dark)';
          return (
            <g className="no-pointer">
              <line
                x1={ax}
                y1={ay}
                x2={tx}
                y2={ty}
                stroke={lineStroke}
                strokeWidth={2}
                strokeDasharray="5 4"
              />
              <rect
                x={mx - Math.max(48, badgeText.length * 3.5)}
                y={my - 11}
                width={Math.max(96, badgeText.length * 7)}
                height={20}
                rx={5}
                fill="var(--bg-base-dark)"
                stroke={lineStroke}
                strokeWidth={1}
              />
              <text
                x={mx}
                y={my + 3}
                textAnchor="middle"
                fill="var(--text-primary-dark)"
                fontSize={10}
                fontWeight={700}
              >
                {badgeText}
              </text>
            </g>
          );
        })()}

        {/* Drag Movement Cost & Opportunity Attack Cue */}
        {!embedded && dragPreview && (dragPreview.x !== dragPreview.origX || dragPreview.y !== dragPreview.origY) && (() => {
          const dragged = encounter.combatants.find((c) => c.id === dragPreview.id);
          if (!dragged) return null;
          const span = sizeToGridCells(dragged.size);
          const info = computeDragMovementAndOa(
            dragged,
            dragPreview.origX,
            dragPreview.origY,
            dragPreview.x,
            dragPreview.y,
            encounter,
            dragged.id === ownedCharacterId ? activeCharSpeedFeet : dragged.speedFeet
          );
          const ox = (dragPreview.origX + span / 2) * CELL_PX;
          const oy = (dragPreview.origY + span / 2) * CELL_PX;
          const nx = (dragPreview.x + span / 2) * CELL_PX;
          const ny = (dragPreview.y + span / 2) * CELL_PX;
          const oaSuffix = info.oaThreats.length > 0 ? ` • ⚠ OA (${info.oaThreats.join(', ')})` : '';
          const label = `${info.moveCostFeet}/${info.maxSpeedFeet} ft${oaSuffix}`;
          const color =
            info.oaThreats.length > 0 || info.overBudget
              ? 'var(--accent-red-dark)'
              : 'var(--accent-blue-dark)';
          return (
            <g className="no-pointer">
              <line x1={ox} y1={oy} x2={nx} y2={ny} stroke={color} strokeWidth={2} strokeDasharray="4 4" />
              <rect
                x={nx - Math.max(44, label.length * 3.5)}
                y={ny - span * CELL_PX * 0.5 - 24}
                width={Math.max(88, label.length * 7)}
                height={18}
                rx={5}
                fill="var(--bg-base-dark)"
                stroke={color}
                strokeWidth={1}
              />
              <text
                x={nx}
                y={ny - span * CELL_PX * 0.5 - 12}
                textAnchor="middle"
                fill="var(--text-primary-dark)"
                fontSize={10}
                fontWeight={700}
              >
                {label}
              </text>
            </g>
          );
        })()}

        {/* Dynamic Vision Line-of-Sight Darkness */}
        {visibleCells &&
          Array.from({ length: rows }).map((_, y) =>
            Array.from({ length: cols }).map((__, x) => {
              const key = `${x},${y}`;
              if (fogSet.has(key)) return null;
              if (visibleCells.has(key)) {
                if (!dimCells?.has(key)) return null;
                return (
                  <rect
                    key={`dim-${key}`}
                    x={x * CELL_PX}
                    y={y * CELL_PX}
                    width={CELL_PX}
                    height={CELL_PX}
                    className={`no-pointer battlemap__dim${playerView ? ' battlemap__dim--player' : ''}`}
                  />
                );
              }
              return (
                <rect
                  key={`los-${key}`}
                  x={x * CELL_PX}
                  y={y * CELL_PX}
                  width={CELL_PX}
                  height={CELL_PX}
                  className={`no-pointer battlemap__dark${playerView ? ' battlemap__dark--player' : ''}`}
                />
              );
            })
          )}

        {/* Fog of War overlay */}
        {Array.from(fogSet).map((key) => {
          const [fxRaw, fyRaw] = key.split(',');
          const fx = Number.parseInt(fxRaw ?? '', 10);
          const fy = Number.parseInt(fyRaw ?? '', 10);
          if (Number.isNaN(fx) || Number.isNaN(fy)) return null;
          return (
            <rect
              key={`fog-${key}`}
              x={fx * CELL_PX}
              y={fy * CELL_PX}
              width={CELL_PX}
              height={CELL_PX}
              fill={playerView ? '#05070b' : 'color-mix(in srgb, var(--bg-base-dark) 56%, transparent)'}
              stroke={playerView ? 'none' : 'color-mix(in srgb, var(--text-secondary-dark) 20%, transparent)'}
              className="no-pointer"
            />
          );
        })}

        {/* Map lights (DM only: players see the lit cells, not the fixtures) */}
        {!playerView &&
          (mapLights ?? []).map((l) => {
            const cx = (l.x + 0.5) * CELL_PX;
            const cy = (l.y + 0.5) * CELL_PX;
            return (
              <g key={l.id} className="no-pointer">
                {l.dimFeet > 0 && (
                  <circle cx={cx} cy={cy} r={((l.brightFeet + l.dimFeet) / gridFeet) * CELL_PX} className="battlemap__map-light-dim" />
                )}
                {l.brightFeet > 0 && (
                  <circle cx={cx} cy={cy} r={(l.brightFeet / gridFeet) * CELL_PX} className="battlemap__map-light-bright" />
                )}
                <circle cx={cx} cy={cy} r={7} className="battlemap__map-light-core">
                  <title>{`Map light ${l.brightFeet}/${l.brightFeet + l.dimFeet} ft`}</title>
                </circle>
              </g>
            );
          })}

        {/* Drag-select box */}
        {selectBox && (
          <rect
            x={Math.min(selectBox.x0, selectBox.x1) * CELL_PX}
            y={Math.min(selectBox.y0, selectBox.y1) * CELL_PX}
            width={(Math.abs(selectBox.x1 - selectBox.x0) + 1) * CELL_PX}
            height={(Math.abs(selectBox.y1 - selectBox.y0) + 1) * CELL_PX}
            className="no-pointer battlemap__select-box"
          />
        )}

        {/* Live Map Pings */}
        {activePings.map((ping) => (
          <g key={ping.id} className="no-pointer">
            <circle
              cx={ping.x * CELL_PX + CELL_PX / 2}
              cy={ping.y * CELL_PX + CELL_PX / 2}
              r={CELL_PX * 0.55}
              fill="none"
              stroke={ping.color}
              strokeWidth={3}
            />
            <circle
              cx={ping.x * CELL_PX + CELL_PX / 2}
              cy={ping.y * CELL_PX + CELL_PX / 2}
              r={CELL_PX * 0.9}
              fill="none"
              stroke={ping.color}
              strokeWidth={1.5}
              strokeDasharray="4 3"
              opacity={0.75}
            />
          </g>
        ))}

        {/* Measurement Ruler */}
        {measureStart && measureEnd && (
          <g className="no-pointer">
            <line
              x1={measureStart.x * CELL_PX + CELL_PX / 2}
              y1={measureStart.y * CELL_PX + CELL_PX / 2}
              x2={measureEnd.x * CELL_PX + CELL_PX / 2}
              y2={measureEnd.y * CELL_PX + CELL_PX / 2}
              stroke="var(--accent-blue-dark)"
              strokeWidth={3}
              strokeDasharray="6 4"
            />
            <rect
              x={measureEnd.x * CELL_PX + 6}
              y={Math.max(4, measureEnd.y * CELL_PX - 14)}
              width={48}
              height={20}
              rx={4}
              fill="var(--bg-base-dark)"
              stroke="var(--accent-blue-dark)"
            />
            <text
              x={measureEnd.x * CELL_PX + 30}
              y={Math.max(18, measureEnd.y * CELL_PX)}
              textAnchor="middle"
              fill="var(--text-primary-dark)"
              fontSize={11}
              fontWeight={700}
            >
              {measureFeet} ft
            </text>
          </g>
        )}
      </svg>
    </div>
  );

  if (embedded) {
    return svgGrid;
  }

  // the DM does not play the active character on the map: the attack picker is for players
  const showActionPicker = resolvedActions.length > 0 && !dmTools;
  const fullVttContent = (
    <div className="forge-stack">
      {playerView && !(showActionPicker || draftAoE) && <div className="battlemap__action-row-gap" aria-hidden="true" />}

      {/* Always one row of the same height for the DM, so selecting a token never moves the map. Selected Token Quick Actions, Portrait & Vision Editor */}
      {!playerView && selectedToken && (
        <div className="subpanel forge-row-between battlemap__token-strip">
          <div className="forge-row gap-2">
            <span className="badge tabular">
              Token: <strong>{selectedToken.name}</strong> • HP {selectedToken.hp.current}/{selectedToken.hp.max} • AC {selectedToken.ac}
            </span>
            {onAdjustTokenHp && (
              <div className="forge-row battlemap__row">
                {[-5, -1, 1, 5].map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    className="btn btn-sm battlemap__btn-2"
                    onClick={() => onAdjustTokenHp(selectedToken.id, delta)}
                  >
                    {delta > 0 ? `+${delta}` : delta}
                  </button>
                ))}
              </div>
            )}
            {onToggleTokenCondition && (
              <div className="forge-row battlemap__row">
                {['Prone', 'Poisoned', 'Stunned'].map((cond) => {
                  const active = selectedToken.conditions.includes(cond);
                  return (
                    <button
                      key={cond}
                      type="button"
                      className={`pill ${active ? 'active' : ''}`}
                      onClick={() => onToggleTokenCondition(selectedToken.id, cond)}
                    >
                      {cond}
                    </button>
                  );
                })}
              </div>
            )}
            {onInspectToken && (
              <button
                type="button"
                className="btn text-sm"
                onClick={() => onInspectToken(selectedToken.id)}
              >
                Inspect
              </button>
            )}
          </div>
          <div className="forge-row">
            <label className="btn clickable">
              Upload Portrait
              <input
                type="file"
                accept="image/*"
                className="is-hidden"
                onChange={(e) => {
                  handleFileDataUrl(e.target.files?.[0], 'avatar', (url) =>
                    onSetTokenPortrait?.(selectedToken.id, url)
                  );
                  e.target.value = '';
                }}
              />
            </label>
            {selectedToken.portraitUrl && (
              <button
                type="button"
                className="btn"
                onClick={() => onSetTokenPortrait?.(selectedToken.id, undefined)}
              >
                Clear Portrait
              </button>
            )}
            <label className="forge-row">
              <span className="muted-label">Vision (ft)</span>
              <input
                type="number"
                className="input input-compact battlemap__input-3"
                min={5}
                max={300}
                step={5}
                value={selectedToken.visionFeet ?? 60}
                onChange={(e) =>
                  onSetTokenVision?.(selectedToken.id, Number.parseInt(e.target.value, 10) || 60)
                }
              />
            </label>
          </div>
        </div>
      )}
      {!playerView && !selectedToken && (
        <div className="subpanel forge-row battlemap__token-strip muted-label">Click a token for its HP, conditions and portrait.</div>
      )}
      {(showActionPicker || draftAoE) && (
        <div className="subpanel battlemap__action-row forge-row-between wrap gap-2">
          {showActionPicker && (
            <div className="forge-row wrap gap-2">
              <select
                aria-label="Choose attack or spell on battlemap"
                className="forge-input battlemap__input"
                value={selectedAction?.id ?? ''}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedActionId(nextId);
                  const act = resolvedActions.find((a) => a.id === nextId);
                  const aoe = act ? parseAoeFromActivity(act) : null;
                  if (act && aoe) {
                    setDraftAoE({
                      kind: aoe.kind,
                      radiusFeet: aoe.radiusFeet,
                      ...aoeStart(aoe.kind),
                      activity: act,
                    });
                  } else {
                    setDraftAoE(null);
                  }
                }}
              >
                {resolvedActions.map((act) => (
                  <option key={act.id} value={act.id}>
                    {act.name}
                    {act.computedAttackBonus !== null
                      ? ` (+${act.computedAttackBonus})`
                      : act.computedSaveDc !== null
                        ? ` (DC ${act.computedSaveDc})`
                        : ''}
                  </option>
                ))}
              </select>
              {selectedAction && !draftAoE && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    const aoe = parseAoeFromActivity(selectedAction);
                    if (aoe) {
                      setDraftAoE({
                        kind: aoe.kind,
                        radiusFeet: aoe.radiusFeet,
                        ...aoeStart(aoe.kind),
                        activity: selectedAction,
                      });
                      return;
                    }
                    onTriggerActivity?.(selectedAction);
                  }}
                >
                  {parseAoeFromActivity(selectedAction)
                    ? 'Place AoE'
                    : selectedTargetIds.length > 0
                      ? `Attack / Cast (${selectedTargetIds.length})`
                      : 'Use / Cast'}
                </button>
              )}
              {onDashCombatant && (
                <button
                  type="button"
                  className="pill"
                  onClick={() =>
                    onDashCombatant(
                      selectedToken && !playerView ? selectedToken.id : ownedCharacterId
                    )
                  }
                  title="Take the Dash action (doubles movement speed this turn)"
                >
                  Dash (2× Move)
                </button>
              )}
              {onSetCombatantLight && selectedToken && (!playerView || selectedToken.id === ownedCharacterId) && (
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
              )}
              {onSetCombatantDarkvision && selectedToken && !playerView && (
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
              )}
            </div>
          )}
          {draftAoE && (
            <div className="forge-row wrap gap-2">
              <span className="badge tabular">
                {draftAoE.kind.toUpperCase()} {draftAoE.radiusFeet}ft • Hits {aoeHitCombatants.length}
                {aoeHitCombatants.length > 0
                  ? `: ${aoeHitCombatants.map((c) => c.name).join(', ')}`
                  : ''}
              </span>
              {(draftAoE.kind === 'cone' || draftAoE.kind === 'line') && (
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    setDraftAoE((prev) =>
                      prev ? { ...prev, angleDeg: (prev.angleDeg + 45) % 360 } : null
                    )
                  }
                >
                  ↻ 45°
                </button>
              )}
              {draftAoE.activity && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    const hitIds = aoeHitCombatants.map((c) => c.id);
                    onAddTemplate(draftAoE.kind, draftAoE.x, draftAoE.y, draftAoE.radiusFeet, draftAoE.angleDeg);
                    if (hitIds.length > 0) {
                      onSetTargets?.(hitIds);
                    }
                    onTriggerActivity?.(draftAoE.activity!, undefined, false, hitIds);
                    setDraftAoE(null);
                  }}
                >
                  Apply AoE ({aoeHitCombatants.length})
                </button>
              )}
              {!draftAoE.activity && aoeHitCombatants.length > 0 && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    onSetTargets?.(aoeHitCombatants.map((c) => c.id));
                    onAddTemplate(draftAoE.kind, draftAoE.x, draftAoE.y, draftAoE.radiusFeet, draftAoE.angleDeg);
                    setDraftAoE(null);
                  }}
                >
                  Target Inside ({aoeHitCombatants.length})
                </button>
              )}
              <button type="button" className="btn" onClick={() => setDraftAoE(null)}>
                Cancel AoE
              </button>
            </div>
          )}
        </div>
      )}

      <div className="forge-row-between wrap gap-2 battlemap__toolbar">
        <div className="toolbar-group">
          {(
            [
              ['move', 'Move'],
              ['target', 'Target'],
              ['measure', 'Measure'],
              ['ping', 'Ping'],
              ['sketch', 'Sketch'],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              className={`pill ${mode === m ? 'active' : ''}`}
              onClick={() => setMode(m)}
            >
              {label}
            </button>
          ))}
          {mode === 'sketch' &&
            SKETCH_COLORS.map((col) => (
              <button
                key={col}
                type="button"
                aria-label={`Sketch color ${col}`}
                className="btn btn-sm battlemap__btn"
                style={{ background: col, border: sketchColor === col ? '2px solid var(--text-primary-dark)' : '1px solid var(--border-subtle-dark)' }}
                onClick={() => setSketchColor(col)}
              />
            ))}
          {groupSelected && (
            <>
              <span className="badge tabular">{selectedSet.size} selected: drag one to move all</span>
              <button type="button" className="btn btn-sm" onClick={() => setSelectedIds([])}>
                Clear selection
              </button>
            </>
          )}
        </div>

        <div className="toolbar-group">
          <button
            type="button"
            className="btn"
            onClick={() => changeZoom((z) => Math.max(MIN_ZOOM, Number((z - 0.25).toFixed(2))))}
          >
            Zoom -
          </button>
          <span className="badge tabular">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className="btn"
            onClick={() => changeZoom((z) => Math.min(2, Number((z + 0.25).toFixed(2))))}
          >
            Zoom +
          </button>
          <button
            type="button"
            className="btn"
            title="Size the whole grid to the visible map area"
            onClick={() => fitToArea(true)}
          >
            Fit
          </button>
          <ToolsPopover
            label={activeMapToolLabel ? `Map tools: ${activeMapToolLabel}` : dmTools && playerView ? 'Map tools (player view)' : 'Map tools'}
            active={Boolean(activeMapToolLabel)}
          >
            <div className="tools-popover__heading">Templates</div>
            <div className="tools-popover__row">
              <select
                aria-label="AoE template tool"
                className="forge-input battlemap__input"
                value={mode === 'sphere' || mode === 'cone' || mode === 'line' || mode === 'cube' ? mode : ''}
                onChange={(e) => {
                  const v = e.target.value as MapMode | '';
                  if (v) setMode(v);
                }}
              >
                <option value="">AoE Template...</option>
                <option value="sphere">Sphere 20ft</option>
                <option value="cone">Cone 15ft</option>
                <option value="line">Line 30ft</option>
                <option value="cube">Cube 20ft</option>
              </select>
              {templates.length > 0 && (
                <button type="button" className="btn" onClick={onClearTemplates}>
                  Clear AoE ({templates.length})
                </button>
              )}
              {sketches.length > 0 && (
                <button type="button" className="btn" onClick={onClearSketches}>
                  Clear Sketch ({sketches.length})
                </button>
              )}
            </div>
            {dmTools && (
              <>
                <div className="tools-popover__heading">Fog and terrain</div>
                <div className="tools-popover__row">
                  <select
                    aria-label="Fog and terrain brush"
                    className="forge-input battlemap__input"
                    value={
                      mode === 'fog_paint' ||
                      mode === 'fog_reveal' ||
                      mode === 'wall' ||
                      mode === 'difficult' ||
                      mode === 'door' ||
                      mode === 'erase_terrain'
                        ? mode
                        : ''
                    }
                    onChange={(e) => {
                      const v = e.target.value as MapMode | '';
                      if (v) setMode(v);
                    }}
                  >
                    <option value="">Fog / Terrain...</option>
                    <option value="fog_paint">Fog Paint</option>
                    <option value="fog_reveal">Fog Reveal</option>
                    <option value="wall">Wall</option>
                    <option value="door">Door (Toggleable)</option>
                    <option value="difficult">Difficult Terrain</option>
                    <option value="erase_terrain">Erase Terrain</option>
                  </select>
                  <button type="button" className="btn" onClick={onFillAllFog}>Fog All</button>
                  {fogCells.length > 0 && (
                    <button type="button" className="btn" onClick={onClearAllFog}>
                      Clear Fog ({fogCells.length})
                    </button>
                  )}
                  {terrainCells.length > 0 && (
                    <button type="button" className="btn" onClick={onClearTerrain}>
                      Clear Terrain ({terrainCells.length})
                    </button>
                  )}
                </div>
                <div className="tools-popover__heading">Players and vision</div>
                <div className="tools-popover__row">
                  <button
                    type="button"
                    className={`pill ${playerView ? 'active' : ''}`}
                    aria-pressed={playerView}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                    onClick={onTogglePlayerView}
                  >
                    <EyeIcon size={13} />
                    Preview as player {playerView ? 'ON' : 'OFF'}
                  </button>
                  {onOpenPopOutPlayer && (
                    <button type="button" className="btn" onClick={onOpenPopOutPlayer}>
                      Pop-Out Screen
                    </button>
                  )}
                  <button
                    type="button"
                    className={`pill ${dynamicVision ? 'active' : ''}`}
                    aria-pressed={dynamicVision}
                    onClick={() => onUpdateMapSettings({ dynamicVision: !dynamicVision })}
                  >
                    Vision {dynamicVision ? 'ON' : 'OFF'}
                  </button>
                  {dynamicVision && (
                    <button
                      type="button"
                      className={`pill ${autoRevealFog ? 'active' : ''}`}
                      aria-pressed={autoRevealFog}
                      onClick={() => onUpdateMapSettings({ autoRevealFog: !autoRevealFog })}
                    >
                      Auto-Reveal {autoRevealFog ? 'ON' : 'OFF'}
                    </button>
                  )}
                </div>
                {dynamicVision && !playerView && (
                  <div className="tools-popover__row">
                    <select
                      aria-label="Ambient light"
                      className="forge-input battlemap__input"
                      value={ambientLight}
                      onChange={(e) => onUpdateMapSettings({ ambientLight: e.target.value as AmbientLight })}
                    >
                      {AMBIENT_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                    {onToggleMapLight && (
                      <select
                        aria-label="Map light brush"
                        className="forge-input battlemap__input"
                        value={mode === 'light' ? lightBrushId : ''}
                        onChange={(e) => {
                          const v = LIGHT_BRUSHES.find((b) => b.id === e.target.value);
                          if (!v) return;
                          setLightBrushId(v.id);
                          setMode('light');
                        }}
                      >
                        <option value="">Light brush...</option>
                        {LIGHT_BRUSHES.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.label}
                          </option>
                        ))}
                      </select>
                    )}
                    {(mapLights?.length ?? 0) > 0 && onClearMapLights && (
                      <button type="button" className="btn" onClick={onClearMapLights}>
                        Clear Lights ({mapLights?.length})
                      </button>
                    )}
                  </div>
                )}
                <div className="tools-popover__heading">Map</div>
                <div className="tools-popover__row">
                  <button
                    type="button"
                    className={`btn ${showCalibrate ? 'btn-primary' : ''}`}
                    aria-pressed={showCalibrate}
                    onClick={() => setShowCalibrate((v) => !v)}
                  >
                    Map, Scenes &amp; Grid
                  </button>
                </div>
              </>
            )}
          </ToolsPopover>
        </div>
      </div>

      {showCalibrate && (
        <div className="subpanel forge-stack battlemap__subpanel">
      <div className="forge-row-between wrap gap-2">
            <div className="forge-row wrap">
              <select
                aria-label="Load preset battlemap"
                className="forge-input battlemap__input"
                value=""
                onChange={(e) => {
                  const preset = BUILTIN_MAP_PRESETS.find((p) => p.id === e.target.value);
                  if (preset) onSetMapImage(preset.dataUrl);
                }}
              >
                <option value="">Preset Maps...</option>
                {BUILTIN_MAP_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <label className="btn clickable">
                Upload Map
                <input
                  type="file"
                  accept="image/*"
                  className="is-hidden"
                  onChange={(e) => {
                    handleFileDataUrl(e.target.files?.[0], 'map', (url) => onSetMapImage(url));
                    e.target.value = '';
                  }}
                />
              </label>
              {encounter.map?.imageDataUrl && (
                <button type="button" className="btn" onClick={() => onSetMapImage(undefined)}>
                  Clear Map
                </button>
              )}
            </div>
            {onSaveScene && (
              <div className="forge-row wrap">
                <input
                  type="text"
                  className="input battlemap__input-2"
                  placeholder="Scene name..."
                  value={sceneNameInput}
                  onChange={(e) => setSceneNameInput(e.target.value)}
                />
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    onSaveScene(sceneNameInput || encounter.name || 'Saved Scene');
                    setSceneNameInput('');
                  }}
                >
                  Save Scene
                </button>
                {scenes.length > 0 && (
                  <>
                    <select
                      className="select"
                      aria-label="Select battlemap scene"
                      value={selectedSceneId}
                      onChange={(e) => setSelectedSceneId(e.target.value)}
                    >
                      <option value="">Scenes ({scenes.length})...</option>
                      {scenes.map((sc) => (
                        <option key={sc.id} value={sc.id}>
                          {sc.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn"
                      disabled={!selectedSceneId}
                      onClick={() => selectedSceneId && onLoadScene?.(selectedSceneId)}
                    >
                      Load Scene
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={!selectedSceneId}
                      onClick={() => {
                        if (selectedSceneId) {
                          onDeleteScene?.(selectedSceneId);
                          setSelectedSceneId('');
                        }
                      }}
                    >
                      Del Scene
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

        {showCalibrate && (
          <div className="subpanel forge-row battlemap__subpanel-3">
            <label className="forge-row">
              <span className="muted-label">Cols</span>
              <input
                type="number"
                className="input input-compact battlemap__input-3"
                min={8}
                max={40}
                value={cols}
                onChange={(e) =>
                  onUpdateMapSettings({ cols: Math.max(8, Math.min(40, Number.parseInt(e.target.value, 10) || 20)) })
                }
              />
            </label>
            <label className="forge-row">
              <span className="muted-label">Rows</span>
              <input
                type="number"
                className="input input-compact battlemap__input-3"
                min={6}
                max={30}
                value={rows}
                onChange={(e) =>
                  onUpdateMapSettings({ rows: Math.max(6, Math.min(30, Number.parseInt(e.target.value, 10) || 12)) })
                }
              />
            </label>
            <label className="forge-row">
              <span className="muted-label">Grid Opacity</span>
              <input
                type="range"
                min={0}
                max={0.8}
                step={0.05}
                value={gridOpacity}
                onChange={(e) => onUpdateMapSettings({ gridOpacity: Number.parseFloat(e.target.value) })}
              />
            </label>
            <label className="forge-row">
              <span className="muted-label">BG Scale</span>
              <input
                type="range"
                min={0.5}
                max={2}
                step={0.05}
                value={imageScale}
                onChange={(e) => onUpdateMapSettings({ imageScale: Number.parseFloat(e.target.value) })}
              />
            </label>
            <label className="forge-row">
              <span className="muted-label">Offset X</span>
              <input
                type="number"
                className="input input-compact battlemap__input-3"
                value={imageOffsetX}
                onChange={(e) => onUpdateMapSettings({ imageOffsetX: Number.parseInt(e.target.value, 10) || 0 })}
              />
            </label>
            <label className="forge-row">
              <span className="muted-label">Offset Y</span>
              <input
                type="number"
                className="input input-compact battlemap__input-3"
                value={imageOffsetY}
                onChange={(e) => onUpdateMapSettings({ imageOffsetY: Number.parseInt(e.target.value, 10) || 0 })}
              />
            </label>
          </div>
        )}

        {svgGrid}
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
