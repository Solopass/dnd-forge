import { useState } from 'react';
import { BUILTIN_MAP_PRESETS } from '../../engine/map-presets';
import { pickImage } from '../../lib/image-upload';
import type { BattlemapScene } from '../../types/combat';

interface BattlemapCalibratePanelProps {
  encounterName: string;
  hasMapImage: boolean;
  scenes: BattlemapScene[];
  cols: number;
  rows: number;
  gridType?: 'square' | 'hex';
  ambientPresetId?: 'tavern' | 'rain' | 'dungeon' | 'battle';
  gridOpacity: number;
  imageScale: number;
  imageOffsetX: number;
  imageOffsetY: number;
  onSetMapImage: (url: string | undefined) => void;
  onUpdateMapSettings: (patch: {
    cols?: number;
    rows?: number;
    gridType?: 'square' | 'hex';
    ambientPresetId?: 'tavern' | 'rain' | 'dungeon' | 'battle' | undefined;
    gridOpacity?: number;
    imageScale?: number;
    imageOffsetX?: number;
    imageOffsetY?: number;
  }) => void;
  onSaveScene?: (name: string) => void;
  onLoadScene?: (sceneId: string, options?: { carryParty?: boolean }) => void;
  onDeleteScene?: (sceneId: string) => void;
}

export function BattlemapCalibratePanel({
  encounterName,
  hasMapImage,
  scenes,
  cols,
  rows,
  gridType = 'square',
  ambientPresetId,
  gridOpacity,
  imageScale,
  imageOffsetX,
  imageOffsetY,
  onSetMapImage,
  onUpdateMapSettings,
  onSaveScene,
  onLoadScene,
  onDeleteScene,
}: BattlemapCalibratePanelProps) {
  const [sceneNameInput, setSceneNameInput] = useState('');
  const [selectedSceneId, setSelectedSceneId] = useState('');
  const [confirmDeleteScene, setConfirmDeleteScene] = useState(false);
  const selectedScene = scenes.find((sc) => sc.id === selectedSceneId) ?? null;

  return (
    <>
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
                  pickImage(e.target.files?.[0], 'map', (url) => onSetMapImage(url));
                  e.target.value = '';
                }}
              />
            </label>
            {hasMapImage && (
              <button type="button" className="btn" onClick={() => onSetMapImage(undefined)}>
                Clear Map
              </button>
            )}
          </div>
          {(onSaveScene || (scenes.length > 0 && (onLoadScene || onDeleteScene))) && (
            <div className="forge-row wrap">
              {onSaveScene && (
                <>
                  <input
                    type="text"
                    aria-label="New scene name"
                    className="input battlemap__input-2"
                    placeholder="Scene name..."
                    value={sceneNameInput}
                    onChange={(e) => setSceneNameInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      onSaveScene(sceneNameInput.trim() || encounterName || 'Saved Scene');
                      setSceneNameInput('');
                    }}
                  >
                    Save Scene
                  </button>
                </>
              )}
              {scenes.length > 0 && (onLoadScene || onDeleteScene) && (
                <>
                  <select
                    className="select"
                    aria-label="Select battlemap scene"
                    value={selectedScene ? selectedScene.id : ''}
                    onChange={(e) => {
                      setSelectedSceneId(e.target.value);
                      setConfirmDeleteScene(false);
                    }}
                  >
                    <option value="">Scenes ({scenes.length})...</option>
                    {scenes.map((sc) => (
                      <option key={sc.id} value={sc.id}>
                        {sc.name}
                      </option>
                    ))}
                  </select>
                  {onLoadScene && (
                    <>
                      <button
                        type="button"
                        className="btn"
                        disabled={!selectedScene}
                        onClick={() => selectedScene && onLoadScene(selectedScene.id)}
                      >
                        Load Scene
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={!selectedScene}
                        title="Load scene and carry party HP, conditions, and lights over"
                        onClick={() => selectedScene && onLoadScene(selectedScene.id, { carryParty: true })}
                      >
                        Carry Party
                      </button>
                    </>
                  )}
                  {onDeleteScene &&
                    (confirmDeleteScene && selectedScene ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-danger"
                          onClick={() => {
                            onDeleteScene(selectedScene.id);
                            setSelectedSceneId('');
                            setConfirmDeleteScene(false);
                          }}
                        >
                          Confirm Del
                        </button>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => setConfirmDeleteScene(false)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-danger"
                        disabled={!selectedScene}
                        onClick={() => selectedScene && setConfirmDeleteScene(true)}
                      >
                        Del Scene
                      </button>
                    ))}
                </>
              )}
            </div>
          )}
        </div>
        {selectedScene && (
          <div className="forge-row wrap gap-2" aria-label="Selected scene preview">
            <span className="muted-label">{selectedScene.name}:</span>
            <span className="badge tabular">
              {selectedScene.cols}×{selectedScene.rows} {selectedScene.gridType ?? 'square'}
            </span>
            <span className="badge tabular">
              {selectedScene.terrainCells?.length ?? 0} terrain
            </span>
            {(selectedScene.fogCells?.length ?? 0) > 0 && (
              <span className="badge tabular">
                {selectedScene.fogCells!.length} fog
              </span>
            )}
            {(selectedScene.lights?.length ?? 0) > 0 && (
              <span className="badge tabular">
                {selectedScene.lights!.length} lights
              </span>
            )}
            {selectedScene.ambientLight && (
              <span className="badge">light: {selectedScene.ambientLight}</span>
            )}
            {selectedScene.ambientPresetId && (
              <span className="badge">ambience: {selectedScene.ambientPresetId}</span>
            )}
          </div>
        )}
      </div>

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
          <span className="muted-label">Grid</span>
          <select
            aria-label="Battlemap grid type"
            className="select"
            value={gridType}
            onChange={(e) => onUpdateMapSettings({ gridType: e.target.value as 'square' | 'hex' })}
          >
            <option value="square">Square</option>
            <option value="hex">Hex</option>
          </select>
        </label>
        <label className="forge-row">
          <span className="muted-label">Ambience</span>
          <select
            aria-label="Scene linked ambience"
            className="select"
            value={ambientPresetId ?? ''}
            onChange={(e) =>
              onUpdateMapSettings({
                ambientPresetId: (e.target.value || undefined) as 'tavern' | 'rain' | 'dungeon' | 'battle' | undefined,
              })
            }
          >
            <option value="">None</option>
            <option value="tavern">Tavern</option>
            <option value="rain">Rain</option>
            <option value="dungeon">Dungeon</option>
            <option value="battle">Battle</option>
          </select>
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
    </>
  );
}
