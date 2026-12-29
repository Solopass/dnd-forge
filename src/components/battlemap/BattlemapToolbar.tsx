import type { Dispatch, SetStateAction } from 'react';
import { EyeIcon } from '../Icons';
import { ToolsPopover } from '../ToolsPopover';
import type { AmbientLight, BattlemapTemplate, MapLight, MapSketchStroke, TerrainCell } from '../../types/combat';
import { AMBIENT_OPTIONS, LIGHT_BRUSHES, MIN_ZOOM, SKETCH_COLORS, type MapMode } from './battlemapUtils';

interface BattlemapToolbarProps {
  mode: MapMode;
  setMode: (mode: MapMode) => void;
  sketchColor: string;
  setSketchColor: (color: string) => void;
  groupSelected: boolean;
  selectedCount: number;
  clearSelection: () => void;
  zoom: number;
  changeZoom: (fn: (z: number) => number) => void;
  fitToArea: (byHand: boolean) => void;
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
}

export function BattlemapToolbar({
  mode,
  setMode,
  sketchColor,
  setSketchColor,
  groupSelected,
  selectedCount,
  clearSelection,
  zoom,
  changeZoom,
  fitToArea,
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
}: BattlemapToolbarProps) {
  return (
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
            aria-pressed={mode === m}
            title={m === 'ping' ? 'Ping a map cell (or Alt+Click anywhere from any mode)' : undefined}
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
              aria-pressed={sketchColor === col}
              className="btn btn-sm battlemap__btn"
              style={{ background: col, border: sketchColor === col ? '2px solid var(--text-primary-dark)' : '1px solid var(--border-subtle-dark)' }}
              onClick={() => setSketchColor(col)}
            />
          ))}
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
            {sketches.length > 0 && onClearSketches && (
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
                    mode === 'water' ||
                    mode === 'door' ||
                    mode === 'window' ||
                    mode === 'secret' ||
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
                  <option value="window">Window (Sight Passes)</option>
                  <option value="secret">Secret Door (DM)</option>
                  <option value="difficult">Difficult Terrain</option>
                  <option value="water">Water (Difficult)</option>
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
  );
}
