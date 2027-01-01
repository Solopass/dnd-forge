import type { Dispatch, SetStateAction } from 'react';
import { EyeIcon } from '../Icons';
import { ToolsPopover } from '../ToolsPopover';
import type { AmbientLight, BattlemapTemplate, MapLight, MapSketchStroke, TerrainCell } from '../../types/combat';
import { AMBIENT_OPTIONS, HAZARD_STAMP_PRESETS, LAYER_OPTIONS, LIGHT_BRUSHES, MIN_ZOOM, SKETCH_COLORS, SKETCH_WIDTHS, type MapLayerKey, type MapMode } from './battlemapUtils';

const AOE_SIZE_PRESETS = [5, 10, 15, 20, 30, 40, 60, 100] as const;

const AOE_TOOLS: ReadonlyArray<{ mode: Extract<MapMode, 'sphere' | 'cone' | 'line' | 'cube'>; label: string }> = [
  { mode: 'sphere', label: 'Sphere' },
  { mode: 'cone', label: 'Cone' },
  { mode: 'line', label: 'Line' },
  { mode: 'cube', label: 'Cube' },
];

const TERRAIN_TOOLS: ReadonlyArray<{ mode: MapMode; label: string }> = [
  { mode: 'fog_paint', label: 'Fog Paint' },
  { mode: 'fog_reveal', label: 'Fog Reveal' },
  { mode: 'wall', label: 'Wall' },
  { mode: 'door', label: 'Door' },
  { mode: 'window', label: 'Window' },
  { mode: 'secret', label: 'Secret Door' },
  { mode: 'difficult', label: 'Difficult' },
  { mode: 'water', label: 'Water' },
  { mode: 'hazard', label: 'Hazard' },
  { mode: 'erase_terrain', label: 'Erase' },
];

interface BattlemapToolbarProps {
  mode: MapMode;
  setMode: (mode: MapMode) => void;
  aoeSizeFeet?: number;
  setAoeSizeFeet?: (feet: number) => void;
  sketchColor: string;
  setSketchColor: (color: string) => void;
  sketchWidth?: number;
  setSketchWidth?: (width: number) => void;
  sketchEraser?: boolean;
  setSketchEraser?: Dispatch<SetStateAction<boolean>>;
  canUndo?: boolean;
  onUndo?: () => void;
  undoLabel?: string;
  canRedo?: boolean;
  onRedo?: () => void;
  redoLabel?: string;
  hiddenLayers?: ReadonlySet<MapLayerKey>;
  onToggleLayer?: (key: MapLayerKey) => void;
  groupSelected: boolean;
  selectedCount: number;
  clearSelection: () => void;
  zoom: number;
  changeZoom: (fn: (z: number) => number) => void;
  fitToArea: (byHand: boolean) => void;
  onFocusActive?: () => void;
  activeMapToolLabel: string | undefined;
  dmTools: boolean;
  playerView: boolean;
  templates: BattlemapTemplate[];
  sketches: MapSketchStroke[];
  fogCells: string[];
  terrainCells: TerrainCell[];
  dynamicVision: boolean;
  autoRevealFog: boolean;
  ambientLight: AmbientLight;
  lightBrushId: (typeof LIGHT_BRUSHES)[number]['id'];
  setLightBrushId: (id: (typeof LIGHT_BRUSHES)[number]['id']) => void;
  mapLights: MapLight[] | undefined;
  showCalibrate: boolean;
  setShowCalibrate: Dispatch<SetStateAction<boolean>>;
  onClearTemplates: () => void;
  onClearSketches?: () => void;
  onFillAllFog: () => void;
  onClearAllFog: () => void;
  onClearTerrain?: () => void;
  onTogglePlayerView: () => void;
  onOpenPopOutPlayer?: () => void;
  onUpdateMapSettings: (patch: { dynamicVision?: boolean; autoRevealFog?: boolean; ambientLight?: AmbientLight }) => void;
  onToggleMapLight?: (x: number, y: number, brightFeet: number, dimFeet: number) => void;
  onClearMapLights?: () => void;
  hazardLabel?: string;
  setHazardLabel?: (v: string) => void;
  hazardSaveDc?: string;
  setHazardSaveDc?: (v: string) => void;
  hazardDamage?: string;
  setHazardDamage?: (v: string) => void;
}

export function BattlemapToolbar({
  mode,
  setMode,
  aoeSizeFeet = 20,
  setAoeSizeFeet,
  sketchColor,
  setSketchColor,
  sketchWidth = 4,
  setSketchWidth,
  sketchEraser = false,
  setSketchEraser,
  canUndo = false,
  onUndo,
  undoLabel,
  canRedo = false,
  onRedo,
  redoLabel,
  hiddenLayers,
  onToggleLayer,
  groupSelected,
  selectedCount,
  clearSelection,
  zoom,
  changeZoom,
  fitToArea,
  onFocusActive,
  activeMapToolLabel,
  dmTools,
  playerView,
  templates,
  sketches,
  fogCells,
  terrainCells,
  dynamicVision,
  autoRevealFog,
  ambientLight,
  lightBrushId,
  setLightBrushId,
  mapLights,
  showCalibrate,
  setShowCalibrate,
  onClearTemplates,
  onClearSketches,
  onFillAllFog,
  onClearAllFog,
  onClearTerrain,
  onTogglePlayerView,
  onOpenPopOutPlayer,
  onUpdateMapSettings,
  onToggleMapLight,
  onClearMapLights,
  hazardLabel = 'Trap / Hazard',
  setHazardLabel,
  hazardSaveDc = '',
  setHazardSaveDc,
  hazardDamage = '',
  setHazardDamage,
}: BattlemapToolbarProps) {
  return (
    <div className="forge-row-between wrap gap-2 battlemap__toolbar">
      <div className="toolbar-group">
        {(
          [
            ['move', 'Move', 'Move tokens (M / V)'],
            ['target', 'Target', 'Select target (T)'],
            ['measure', 'Measure', 'Measure distance (D)'],
            ['ping', 'Ping', 'Ping a map cell (P, or Alt+Click anywhere)'],
            ['sketch', 'Sketch', 'Draw on the map (S)'],
          ] as const
        ).map(([m, label, title]) => (
          <button
            key={m}
            type="button"
            className={`pill ${mode === m ? 'active' : ''}`}
            aria-pressed={mode === m}
            title={title}
            onClick={() => setMode(m)}
          >
            {label}
          </button>
        ))}
        {activeMapToolLabel && (
          <button
            type="button"
            className="btn btn-sm"
            title="Exit current map tool and return to Move (Esc)"
            onClick={() => setMode('move')}
          >
            × {activeMapToolLabel}
          </button>
        )}
        {mode === 'sketch' && (
          <>
            {SKETCH_COLORS.map((col) => (
              <button
                key={col}
                type="button"
                aria-label={`Sketch color ${col}`}
                aria-pressed={!sketchEraser && sketchColor === col}
                className="btn btn-sm battlemap__btn"
                style={{ background: col, border: !sketchEraser && sketchColor === col ? '2px solid var(--text-primary-dark)' : '1px solid var(--border-subtle-dark)' }}
                onClick={() => {
                  setSketchEraser?.(false);
                  setSketchColor(col);
                }}
              />
            ))}
            {setSketchWidth &&
              SKETCH_WIDTHS.map((w) => (
                <button
                  key={w.label}
                  type="button"
                  className={`pill ${!sketchEraser && sketchWidth === w.width ? 'active' : ''}`}
                  aria-pressed={!sketchEraser && sketchWidth === w.width}
                  title={`${w.label} stroke (${w.width}px)`}
                  onClick={() => {
                    setSketchEraser?.(false);
                    setSketchWidth(w.width);
                  }}
                >
                  {w.label}
                </button>
              ))}
            {setSketchEraser && (
              <button
                type="button"
                className={`pill ${sketchEraser ? 'active' : ''}`}
                aria-pressed={sketchEraser}
                title="Erase individual sketch strokes"
                onClick={() => setSketchEraser((v) => !v)}
              >
                Eraser
              </button>
            )}
          </>
        )}
        {canUndo && onUndo && (
          <button
            type="button"
            className="btn btn-sm"
            title={undoLabel ? `Undo ${undoLabel} (Ctrl+Z)` : 'Undo last sketch, fog, terrain, or pin edit (Ctrl+Z)'}
            onClick={onUndo}
          >
            Undo
          </button>
        )}
        {canRedo && onRedo && (
          <button
            type="button"
            className="btn btn-sm"
            title={redoLabel ? `Redo ${redoLabel} (Ctrl+Shift+Z / Ctrl+Y)` : 'Redo last undone map edit (Ctrl+Shift+Z / Ctrl+Y)'}
            onClick={onRedo}
          >
            Redo
          </button>
        )}
        {groupSelected && (
          <>
            <span className="badge tabular">{selectedCount} selected: drag one to move all</span>
            <button type="button" className="btn btn-sm" onClick={clearSelection}>
              Clear selection
            </button>
          </>
        )}
      </div>

      <div className="toolbar-group">
        <button
          type="button"
          className="btn"
          title="Zoom out (-)"
          onClick={() => changeZoom((z) => Math.max(MIN_ZOOM, Number((z - 0.25).toFixed(2))))}
        >
          Zoom -
        </button>
        <span className="badge tabular">{Math.round(zoom * 100)}%</span>
        <button
          type="button"
          className="btn"
          title="Zoom in (+)"
          onClick={() => changeZoom((z) => Math.min(2, Number((z + 0.25).toFixed(2))))}
        >
          Zoom +
        </button>
        <button
          type="button"
          className="btn"
          title="Size the whole grid to the visible map area (0 / G)"
          onClick={() => fitToArea(true)}
        >
          Fit
        </button>
        {onFocusActive && (
          <button
            type="button"
            className="btn"
            title="Center map on the active turn or selected token"
            onClick={onFocusActive}
          >
            Focus
          </button>
        )}
        <ToolsPopover
          label={activeMapToolLabel ? `Map tools: ${activeMapToolLabel}` : dmTools && playerView ? 'Map tools (player view)' : 'Map tools'}
          active={Boolean(activeMapToolLabel)}
        >
          <div className="tools-popover__heading">Templates</div>
          <div className="tools-popover__row">
            {AOE_TOOLS.map((t) => (
              <button
                key={t.mode}
                type="button"
                className={`pill ${mode === t.mode ? 'active' : ''}`}
                aria-pressed={mode === t.mode}
                onClick={() => setMode(mode === t.mode ? 'move' : t.mode)}
              >
                {t.label}
              </button>
            ))}
          </div>
          {setAoeSizeFeet && (
            <div className="tools-popover__row">
              <select
                aria-label="AoE template size"
                className="forge-input battlemap__input"
                value={aoeSizeFeet}
                onChange={(e) => setAoeSizeFeet(Number(e.target.value))}
              >
                {AOE_SIZE_PRESETS.map((ft) => (
                  <option key={ft} value={ft}>
                    Size: {ft} ft
                  </option>
                ))}
              </select>
            </div>
          )}
          {(templates.length > 0 || (sketches.length > 0 && onClearSketches)) && (
            <div className="tools-popover__row">
              {templates.length > 0 && (
                <button type="button" className="btn" onClick={onClearTemplates}>
                  Clear AoE ({templates.length})
                </button>
              )}
              {sketches.length > 0 && onClearSketches && (
                <button type="button" className="btn" onClick={onClearSketches}>
                  Clear Sketch ({sketches.length})
                </button>
              )}
            </div>
          )}
          {dmTools && (
            <>
              <div className="tools-popover__heading">Fog and terrain</div>
              <div className="tools-popover__row">
                {TERRAIN_TOOLS.map((t) => (
                  <button
                    key={t.mode}
                    type="button"
                    className={`pill ${mode === t.mode ? 'active' : ''}`}
                    aria-pressed={mode === t.mode}
                    onClick={() => setMode(mode === t.mode ? 'move' : t.mode)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {mode === 'hazard' && setHazardLabel && setHazardSaveDc && setHazardDamage && (
                <>
                  <div className="tools-popover__row" data-testid="hazard-stamp-presets" role="group" aria-label="Hazard and terrain stamp presets">
                    {HAZARD_STAMP_PRESETS.map((preset) => {
                      const isActive = preset.kind === 'hazard' && hazardLabel === preset.label;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          className={`pill ${isActive ? 'active' : ''}`}
                          aria-pressed={isActive}
                          onClick={() => {
                            if (preset.kind === 'difficult') {
                              setMode('difficult');
                              return;
                            }
                            setHazardLabel(preset.label);
                            setHazardSaveDc(preset.saveDc !== undefined ? String(preset.saveDc) : '');
                            setHazardDamage(preset.damage ?? '');
                          }}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="tools-popover__row" data-testid="hazard-brush-config">
                    <input
                      type="text"
                      className="forge-input battlemap__input"
                      aria-label="Hazard label"
                      placeholder="Label (e.g. Pit Trap)"
                      value={hazardLabel}
                      onChange={(e) => setHazardLabel(e.target.value)}
                    />
                    <input
                      type="number"
                      className="forge-input battlemap__input"
                      aria-label="Hazard save DC"
                      placeholder="DC"
                      value={hazardSaveDc}
                      onChange={(e) => setHazardSaveDc(e.target.value)}
                    />
                    <input
                      type="text"
                      className="forge-input battlemap__input"
                      aria-label="Hazard damage"
                      placeholder="2d6 fire"
                      value={hazardDamage}
                      onChange={(e) => setHazardDamage(e.target.value)}
                    />
                  </div>
                </>
              )}
              <div className="tools-popover__row">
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
                <>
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
                  </div>
                  {onToggleMapLight && (
                    <div className="tools-popover__row">
                      {LIGHT_BRUSHES.map((b) => {
                        const isActive = mode === 'light' && lightBrushId === b.id;
                        return (
                          <button
                            key={b.id}
                            type="button"
                            className={`pill ${isActive ? 'active' : ''}`}
                            aria-pressed={isActive}
                            title={b.label}
                            onClick={() => {
                              if (isActive) {
                                setMode('move');
                              } else {
                                setLightBrushId(b.id);
                                setMode('light');
                              }
                            }}
                          >
                            {b.label.split(' ')[0]}
                          </button>
                        );
                      })}
                      {(mapLights?.length ?? 0) > 0 && onClearMapLights && (
                        <button type="button" className="btn" onClick={onClearMapLights}>
                          Clear Lights ({mapLights?.length})
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
              <div className="tools-popover__heading">Map</div>
              <div className="tools-popover__row">
                <button
                  type="button"
                  className={`pill ${mode === 'pin' ? 'active' : ''}`}
                  aria-pressed={mode === 'pin'}
                  title="Drop labeled room or trap notes on the map"
                  onClick={() => setMode(mode === 'pin' ? 'move' : 'pin')}
                >
                  Pin
                </button>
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
          {onToggleLayer && (
            <>
              <div className="tools-popover__heading">Layers</div>
              <div className="tools-popover__row">
                {LAYER_OPTIONS.map((layer) => {
                  const visible = !hiddenLayers?.has(layer.key);
                  return (
                    <button
                      key={layer.key}
                      type="button"
                      className={`pill ${visible ? 'active' : ''}`}
                      aria-pressed={visible}
                      title={`${visible ? 'Hide' : 'Show'} ${layer.label.toLowerCase()} layer`}
                      onClick={() => onToggleLayer(layer.key)}
                    >
                      {layer.label}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </ToolsPopover>
      </div>
    </div>
  );
}
