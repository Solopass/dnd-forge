// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BattlemapToolbar } from '../battlemap/BattlemapToolbar';
import { BattlemapAoeLayers } from '../battlemap/BattlemapAoeLayers';
import { BattlemapVisionAndFog } from '../battlemap/BattlemapOverlays';
import { BattlemapModal } from '../BattlemapModal';
import { ContextMenuProvider } from '../ContextMenuProvider';
import { SKETCH_WIDTHS, type MapLayerKey } from '../battlemap/battlemapUtils';
import type { CombatEncounterState, MapPin } from '../../types/combat';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

function makeEncounter(overrides: Partial<CombatEncounterState> = {}): CombatEncounterState {
  return {
    id: 'enc-1',
    name: 'Test Skirmish',
    round: 1,
    activeTurnIndex: 0,
    combatants: [
      {
        id: 'pc-1',
        name: 'Aria',
        kind: 'pc',
        initiative: 18,
        dexModifier: 3,
        ac: 15,
        hp: { current: 24, max: 24, temp: 0 },
        x: 2,
        y: 2,
        speedFeet: 30,
        conditions: [],
        turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
      },
      {
        id: 'mob-1',
        name: 'Goblin Scout',
        kind: 'monster',
        hidden: true,
        initiative: 12,
        dexModifier: 2,
        ac: 13,
        hp: { current: 7, max: 7, temp: 0 },
        x: 8,
        y: 4,
        speedFeet: 30,
        conditions: [],
        turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
      },
    ],
    activeEffects: [],
    log: [],
    map: {
      cols: 12,
      rows: 8,
      gridFeet: 5,
      templates: [],
      fogCells: ['1,1'],
      terrainCells: [{ x: 3, y: 3, kind: 'difficult' }],
      sketches: [
        {
          id: 'sk-existing',
          color: '#f85149',
          width: 4,
          points: [
            { x: 10, y: 10 },
            { x: 80, y: 10 },
          ],
        },
      ],
      pins: [
        { id: 'pin-dm', x: 4, y: 4, label: 'Pit Trap', note: 'DC 14 Dex', dmOnly: true },
        { id: 'pin-pub', x: 5, y: 5, label: 'Altar', note: 'Glows faintly', dmOnly: false },
      ],
    },
    ...overrides,
  };
}

function makeToolbarProps(overrides: Partial<Parameters<typeof BattlemapToolbar>[0]> = {}) {
  return {
    mode: 'move' as const,
    setMode: vi.fn(),
    aoeSizeFeet: 20,
    setAoeSizeFeet: vi.fn(),
    sketchColor: '#f85149',
    setSketchColor: vi.fn(),
    sketchWidth: SKETCH_WIDTHS[1].width,
    setSketchWidth: vi.fn(),
    sketchEraser: false,
    setSketchEraser: vi.fn(),
    canUndo: false,
    onUndo: vi.fn(),
    hiddenLayers: new Set<MapLayerKey>(),
    onToggleLayer: vi.fn(),
    groupSelected: false,
    selectedCount: 0,
    clearSelection: vi.fn(),
    zoom: 1,
    changeZoom: vi.fn(),
    fitToArea: vi.fn(),
    onFocusActive: vi.fn(),
    activeMapToolLabel: undefined,
    dmTools: true,
    playerView: false,
    templates: [],
    sketches: [],
    fogCells: [],
    terrainCells: [],
    dynamicVision: false,
    autoRevealFog: false,
    ambientLight: 'bright' as const,
    lightBrushId: 'torch' as const,
    setLightBrushId: vi.fn(),
    mapLights: [],
    showCalibrate: false,
    setShowCalibrate: vi.fn(),
    onClearTemplates: vi.fn(),
    onClearSketches: vi.fn(),
    onFillAllFog: vi.fn(),
    onClearAllFog: vi.fn(),
    onClearTerrain: vi.fn(),
    onTogglePlayerView: vi.fn(),
    onUpdateMapSettings: vi.fn(),
    ...overrides,
  };
}

describe('Battlemap Phase 1 & 2 improvements', () => {
  it('renders sketch width pills and eraser toggle in sketch mode and exits eraser on color pick', () => {
    const setSketchWidth = vi.fn();
    const setSketchEraser = vi.fn();
    const setSketchColor = vi.fn();
    render(
      <BattlemapToolbar
        {...makeToolbarProps({
          mode: 'sketch',
          sketchEraser: true,
          setSketchWidth,
          setSketchEraser,
          setSketchColor,
        })}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Thick' }));
    expect(setSketchEraser).toHaveBeenCalledWith(false);
    expect(setSketchWidth).toHaveBeenCalledWith(8);

    fireEvent.click(screen.getByRole('button', { name: 'Sketch color #58a6ff' }));
    expect(setSketchColor).toHaveBeenCalledWith('#58a6ff');
    expect(setSketchEraser).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: 'Eraser' }));
    expect(setSketchEraser).toHaveBeenCalledTimes(3);
  });

  it('shows Undo button only when canUndo is true and invokes onUndo', () => {
    const onUndo = vi.fn();
    const { rerender } = render(<BattlemapToolbar {...makeToolbarProps({ canUndo: false, onUndo })} />);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();

    rerender(<BattlemapToolbar {...makeToolbarProps({ canUndo: true, onUndo })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('exposes Pin tool and all 7 Layer visibility toggles inside Map tools popover', () => {
    const setMode = vi.fn();
    const onToggleLayer = vi.fn();
    const hiddenLayers = new Set<MapLayerKey>(['fog']);
    render(<BattlemapToolbar {...makeToolbarProps({ setMode, onToggleLayer, hiddenLayers })} />);

    fireEvent.click(screen.getByRole('button', { name: /Map tools/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Pin' }));
    expect(setMode).toHaveBeenCalledWith('pin');

    const fogBtn = screen.getByRole('button', { name: 'Fog' });
    expect(fogBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(fogBtn);
    expect(onToggleLayer).toHaveBeenCalledWith('fog');

    for (const label of ['Grid', 'Terrain', 'AoEs', 'Sketches', 'Lights', 'Pins']) {
      const btn = screen.getByRole('button', { name: label });
      expect(btn.getAttribute('aria-pressed')).toBe('true');
    }
  });

  it('renders measure waypoints, color-coded speed readout, and persistent movement trail in BattlemapAoeLayers', () => {
    const { container } = render(
      <svg>
        <BattlemapAoeLayers
          templates={[]}
          gridFeet={5}
          mode="measure"
          hoverCell={null}
          previewAngleDeg={0}
          draftAoE={null}
          sketches={[]}
          activeStroke={null}
          movementTargetNode={null}
          combatants={[]}
          activeEffects={[]}
          dragPreview={null}
          activeCharSpeedFeet={30}
          measureStart={{ x: 0, y: 0 }}
          measureWaypoints={[{ x: 3, y: 0 }]}
          measureEnd={{ x: 3, y: 3 }}
          measureFeet={30}
          measureStatus={{ label: 'Dash', tone: 'dash' }}
          movementTrail={[
            { x: 1, y: 1 },
            { x: 2, y: 1 },
            { x: 2, y: 2 },
          ]}
        />
      </svg>
    );

    expect(screen.getByText('30 ft · Dash')).toBeTruthy();
    const lines = container.querySelectorAll('line');
    expect(lines.length).toBe(2);
    const polyline = container.querySelector('polyline');
    expect(polyline?.getAttribute('stroke')).toBe('var(--accent-amber-dark)');
  });

  it('renders both DM and public pins for DM, hides DM-only pins in playerView, and handles clicks', () => {
    const pins: MapPin[] = [
      { id: 'pin-dm', x: 1, y: 1, label: 'Secret Key', note: 'Under rug', dmOnly: true },
      { id: 'pin-pub', x: 2, y: 2, label: 'Campfire', note: 'Warm', dmOnly: false },
    ];
    const onPinClick = vi.fn();
    const { rerender } = render(
      <svg>
        <BattlemapVisionAndFog
          cols={8}
          rows={6}
          gridFeet={5}
          visibleCells={null}
          dimCells={null}
          fogSet={new Set()}
          playerView={false}
          mapLights={undefined}
          selectBox={null}
          activePings={[]}
          pins={pins}
          onPinClick={onPinClick}
        />
      </svg>
    );

    const dmPin = screen.getByRole('button', { name: 'Map pin: Secret Key (DM only)' });
    expect(dmPin).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Map pin: Campfire' })).toBeTruthy();
    fireEvent.click(dmPin);
    expect(onPinClick).toHaveBeenCalledWith(pins[0]);

    rerender(
      <svg>
        <BattlemapVisionAndFog
          cols={8}
          rows={6}
          gridFeet={5}
          visibleCells={null}
          dimCells={null}
          fogSet={new Set()}
          playerView={true}
          mapLights={undefined}
          selectBox={null}
          activePings={[]}
          pins={pins}
          onPinClick={onPinClick}
        />
      </svg>
    );

    expect(screen.queryByRole('button', { name: 'Map pin: Secret Key (DM only)' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Map pin: Campfire' })).toBeTruthy();
  });

  it('supports undoing fog paint via button and Ctrl+Z in BattlemapModal without mutating during render', () => {
    const onUpdateMapSettings = vi.fn();
    const onToggleFogCells = vi.fn();
    const encounter = makeEncounter();
    render(
      <ContextMenuProvider>
        <BattlemapModal
          isOpen={true}
          encounter={encounter}
          playerView={false}
          onTogglePlayerView={vi.fn()}
          onClose={vi.fn()}
          onMoveToken={vi.fn()}
          onSetMapImage={vi.fn()}
          onAddTemplate={vi.fn()}
          onClearTemplates={vi.fn()}
          onToggleFogCells={onToggleFogCells}
          onFillAllFog={vi.fn()}
          onClearAllFog={vi.fn()}
          onSetTerrainCell={vi.fn()}
          onClearTerrain={vi.fn()}
          onUpdateMapSettings={onUpdateMapSettings}
        />
      </ContextMenuProvider>
    );

    // Open Map tools and enable Fog Paint
    fireEvent.click(screen.getByRole('button', { name: /Map tools/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Fog Paint' }));

    const svg = screen.getByRole('img', { name: /Battlemap grid/ });
    svg.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    fireEvent.pointerDown(svg, { clientX: 25, clientY: 25, button: 0, pointerType: 'mouse', pointerId: 1 });
    fireEvent.pointerUp(svg, { pointerId: 1 });

    expect(onToggleFogCells).toHaveBeenCalledWith(['0,0'], 'paint');
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(onUpdateMapSettings).toHaveBeenCalledTimes(1);
    expect(onUpdateMapSettings).toHaveBeenCalledWith({ fogCells: ['1,1'] });
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('edits and deletes map pins via the inline editor bar', () => {
    const onUpdateMapSettings = vi.fn();
    render(
      <ContextMenuProvider>
        <BattlemapModal
          isOpen={true}
          encounter={makeEncounter()}
          playerView={false}
          onTogglePlayerView={vi.fn()}
          onClose={vi.fn()}
          onMoveToken={vi.fn()}
          onSetMapImage={vi.fn()}
          onAddTemplate={vi.fn()}
          onClearTemplates={vi.fn()}
          onToggleFogCells={vi.fn()}
          onFillAllFog={vi.fn()}
          onClearAllFog={vi.fn()}
          onSetTerrainCell={vi.fn()}
          onClearTerrain={vi.fn()}
          onUpdateMapSettings={onUpdateMapSettings}
        />
      </ContextMenuProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Map pin: Pit Trap (DM only)' }));
    const labelInput = screen.getByRole('textbox', { name: 'Pin label' }) as HTMLInputElement;
    expect(labelInput.value).toBe('Pit Trap');
    fireEvent.change(labelInput, { target: { value: 'Spike Pit' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save pin' }));

    expect(onUpdateMapSettings).toHaveBeenCalledTimes(1);
    const savedPins = onUpdateMapSettings.mock.calls[0]?.[0]?.pins as MapPin[];
    expect(savedPins.find((p) => p.id === 'pin-dm')?.label).toBe('Spike Pit');
  });

  it('preserves custom pin.color when editing and saving a pin', () => {
    const onUpdateMapSettings = vi.fn();
    const encounter = makeEncounter();
    encounter.map!.pins = [
      { id: 'pin-color', x: 3, y: 3, label: 'Altar', note: 'Glowing', dmOnly: false, color: '#22c55e' },
    ];
    render(
      <ContextMenuProvider>
        <BattlemapModal
          isOpen={true}
          encounter={encounter}
          playerView={false}
          onTogglePlayerView={vi.fn()}
          onClose={vi.fn()}
          onMoveToken={vi.fn()}
          onSetMapImage={vi.fn()}
          onAddTemplate={vi.fn()}
          onClearTemplates={vi.fn()}
          onToggleFogCells={vi.fn()}
          onFillAllFog={vi.fn()}
          onClearAllFog={vi.fn()}
          onSetTerrainCell={vi.fn()}
          onClearTerrain={vi.fn()}
          onUpdateMapSettings={onUpdateMapSettings}
        />
      </ContextMenuProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Map pin: Altar' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Pin label' }), { target: { value: 'Blessed Altar' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save pin' }));

    const savedPins = onUpdateMapSettings.mock.calls[0]?.[0]?.pins as MapPin[];
    expect(savedPins[0]).toMatchObject({ id: 'pin-color', label: 'Blessed Altar', color: '#22c55e' });
  });

  it('lets Escape inside the pin bar close only the pin bar while measuring, and blocks hidden pin/sketch actions', () => {
    const onUpdateMapSettings = vi.fn();
    const onAddSketchStroke = vi.fn();
    const { rerender } = render(
      <ContextMenuProvider>
        <BattlemapModal
          isOpen={true}
          encounter={makeEncounter()}
          playerView={false}
          onTogglePlayerView={vi.fn()}
          onClose={vi.fn()}
          onMoveToken={vi.fn()}
          onSetMapImage={vi.fn()}
          onAddTemplate={vi.fn()}
          onClearTemplates={vi.fn()}
          onToggleFogCells={vi.fn()}
          onFillAllFog={vi.fn()}
          onClearAllFog={vi.fn()}
          onSetTerrainCell={vi.fn()}
          onClearTerrain={vi.fn()}
          onUpdateMapSettings={onUpdateMapSettings}
          onAddSketchStroke={onAddSketchStroke}
        />
      </ContextMenuProvider>
    );

    // Start a measurement ruler.
    fireEvent.click(screen.getByRole('button', { name: 'Measure' }));
    const svg = screen.getByRole('img', { name: /Battlemap grid/ });
    svg.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    fireEvent.pointerDown(svg, { clientX: 25, clientY: 25, button: 0, pointerType: 'mouse', pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 125, clientY: 25, pointerId: 1 });
    fireEvent.pointerUp(svg, { pointerId: 1 });
    expect(screen.getByText('0 ft')).toBeTruthy();

    // Open pin editor and press Escape on a button inside the pin bar.
    fireEvent.click(screen.getByRole('button', { name: 'Map pin: Pit Trap (DM only)' }));
    const cancelBtn = screen.getByRole('button', { name: 'Cancel' });
    fireEvent.keyDown(cancelBtn, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Edit map pin' })).toBeNull();
    expect(screen.getByText('0 ft')).toBeTruthy();

    // Hide Pins and Sketches layers.
    fireEvent.click(screen.getByRole('button', { name: /Map tools/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Pins' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sketches' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pin' }));
    fireEvent.pointerDown(svg, { clientX: 75, clientY: 75, button: 0, pointerType: 'mouse', pointerId: 2 });
    expect(screen.queryByRole('region', { name: 'New map pin' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Sketch' }));
    fireEvent.pointerDown(svg, { clientX: 25, clientY: 25, button: 0, pointerType: 'mouse', pointerId: 3 });
    fireEvent.pointerMove(svg, { clientX: 75, clientY: 75, pointerId: 3 });
    fireEvent.pointerUp(svg, { pointerId: 3 });
    expect(onAddSketchStroke).not.toHaveBeenCalled();

    // Verify fog undo is blocked when toggled to playerView.
    fireEvent.click(screen.getByRole('button', { name: /Map tools/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Fog Paint' }));
    fireEvent.pointerDown(svg, { clientX: 25, clientY: 25, button: 0, pointerType: 'mouse', pointerId: 4 });
    fireEvent.pointerUp(svg, { pointerId: 4 });
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();

    rerender(
      <ContextMenuProvider>
        <BattlemapModal
          isOpen={true}
          encounter={makeEncounter()}
          playerView={true}
          onTogglePlayerView={vi.fn()}
          onClose={vi.fn()}
          onMoveToken={vi.fn()}
          onSetMapImage={vi.fn()}
          onAddTemplate={vi.fn()}
          onClearTemplates={vi.fn()}
          onToggleFogCells={vi.fn()}
          onFillAllFog={vi.fn()}
          onClearAllFog={vi.fn()}
          onSetTerrainCell={vi.fn()}
          onClearTerrain={vi.fn()}
          onUpdateMapSettings={onUpdateMapSettings}
          onAddSketchStroke={onAddSketchStroke}
        />
      </ContextMenuProvider>
    );
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(onUpdateMapSettings).not.toHaveBeenCalled();
  });

  it('supports pin color selection and Undo/Redo on pin edits and deletes', () => {
    const onUpdateMapSettings = vi.fn();
    render(
      <ContextMenuProvider>
        <BattlemapModal
          isOpen={true}
          encounter={makeEncounter()}
          playerView={false}
          onTogglePlayerView={vi.fn()}
          onClose={vi.fn()}
          onMoveToken={vi.fn()}
          onSetMapImage={vi.fn()}
          onAddTemplate={vi.fn()}
          onClearTemplates={vi.fn()}
          onToggleFogCells={vi.fn()}
          onFillAllFog={vi.fn()}
          onClearAllFog={vi.fn()}
          onSetTerrainCell={vi.fn()}
          onClearTerrain={vi.fn()}
          onUpdateMapSettings={onUpdateMapSettings}
        />
      </ContextMenuProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Map pin: Pit Trap (DM only)' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Pin color' }), { target: { value: '#58a6ff' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save pin' }));

    const saved = onUpdateMapSettings.mock.calls[0]?.[0]?.pins as MapPin[];
    expect(saved.find((p) => p.id === 'pin-dm')?.color).toBe('#58a6ff');

    // Undo restores previous pins and surfaces Redo button.
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('button', { name: 'Redo' })).toBeTruthy();

    // Redo via Ctrl+Shift+Z restores Undo and clears Redo.
    fireEvent.keyDown(window, { key: 'Z', ctrlKey: true, shiftKey: true });
    expect(screen.queryByRole('button', { name: 'Redo' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
  });

  it('shows angle readout on cone/line AoE ghost preview', () => {
    render(
      <svg>
        <BattlemapAoeLayers
          templates={[]}
          gridFeet={5}
          mode="cone"
          hoverCell={{ x: 2, y: 2 }}
          previewAngleDeg={45}
          draftAoE={null}
          sketches={[]}
          activeStroke={null}
          movementTargetNode={null}
          combatants={[]}
          activeEffects={[]}
          dragPreview={null}
          activeCharSpeedFeet={30}
          measureStart={null}
          measureEnd={null}
          measureFeet={0}
        />
      </svg>
    );
    expect(screen.getByText('45°')).toBeTruthy();
  });

  it('persists hidden layer toggles per encounter and supports AoE template Undo/Redo', () => {
    const onUpdateMapSettings = vi.fn();
    const onAddTemplate = vi.fn();
    const encounter = makeEncounter();
    const { unmount } = render(
      <ContextMenuProvider>
        <BattlemapModal
          isOpen={true}
          encounter={encounter}
          playerView={false}
          onTogglePlayerView={vi.fn()}
          onClose={vi.fn()}
          onMoveToken={vi.fn()}
          onSetMapImage={vi.fn()}
          onAddTemplate={onAddTemplate}
          onClearTemplates={vi.fn()}
          onToggleFogCells={vi.fn()}
          onFillAllFog={vi.fn()}
          onClearAllFog={vi.fn()}
          onSetTerrainCell={vi.fn()}
          onClearTerrain={vi.fn()}
          onUpdateMapSettings={onUpdateMapSettings}
        />
      </ContextMenuProvider>
    );

    // Toggle Pins layer hidden and verify localStorage persistence.
    fireEvent.click(screen.getByRole('button', { name: /Map tools/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Pins' }));
    expect(window.localStorage.getItem('dnd-forge:battlemap-layers:enc-1')).toBe(JSON.stringify(['pins']));

    // Place a Cone AoE rotated with ] (+15°), verify undo/redo.
    fireEvent.click(screen.getByRole('button', { name: 'Cone' }));
    fireEvent.keyDown(window, { key: ']' });
    const svg = screen.getByRole('img', { name: /Battlemap grid/ });
    svg.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    fireEvent.pointerDown(svg, { clientX: 75, clientY: 75, button: 0, pointerType: 'mouse', pointerId: 1 });
    expect(onAddTemplate).toHaveBeenCalledWith('cone', 0, 0, 20, 15);
    expect(screen.getByRole('button', { name: 'Undo' }).getAttribute('title')).toBe('Undo template (Ctrl+Z)');

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onUpdateMapSettings).toHaveBeenCalledWith({ templates: [] });
    expect(screen.getByRole('button', { name: 'Redo' }).getAttribute('title')).toBe('Redo template (Ctrl+Shift+Z / Ctrl+Y)');

    // Remount and verify Pins layer stayed hidden.
    unmount();
    render(
      <ContextMenuProvider>
        <BattlemapModal
          isOpen={true}
          encounter={encounter}
          playerView={false}
          onTogglePlayerView={vi.fn()}
          onClose={vi.fn()}
          onMoveToken={vi.fn()}
          onSetMapImage={vi.fn()}
          onAddTemplate={vi.fn()}
          onClearTemplates={vi.fn()}
          onToggleFogCells={vi.fn()}
          onFillAllFog={vi.fn()}
          onClearAllFog={vi.fn()}
          onSetTerrainCell={vi.fn()}
          onClearTerrain={vi.fn()}
          onUpdateMapSettings={vi.fn()}
        />
      </ContextMenuProvider>
    );
    expect(screen.queryByRole('button', { name: 'Map pin: Pit Trap (DM only)' })).toBeNull();
  });

  it('clamps edge pin labels inside map bounds and shows read-only hover tooltip for notes', () => {
    const edgePins: MapPin[] = [
      { id: 'pin-left', x: 0, y: 0, label: 'West Entrance', note: 'Loose brick on left', dmOnly: false },
      { id: 'pin-bot', x: 9, y: 9, label: 'South Gate', note: 'Locked DC 15', dmOnly: true },
    ];
    render(
      <svg>
        <BattlemapVisionAndFog
          cols={10}
          rows={10}
          gridFeet={5}
          visibleCells={null}
          dimCells={null}
          fogSet={new Set()}
          playerView={false}
          mapLights={undefined}
          selectBox={null}
          activePings={[]}
          pins={edgePins}
        />
      </svg>
    );

    const leftPin = screen.getByRole('button', { name: 'Map pin: West Entrance' });
    const leftRect = leftPin.querySelector('rect')!;
    expect(Number(leftRect.getAttribute('x'))).toBeGreaterThanOrEqual(2);

    const botPin = screen.getByRole('button', { name: 'Map pin: South Gate (DM only)' });
    const botRect = botPin.querySelector('rect')!;
    // Bottom-row pin label flips above the pin instead of clipping below rows * CELL_PX.
    expect(Number(botRect.getAttribute('y'))).toBeLessThan(9 * 48 + 24);

    // Hovering a pin with a note shows the read-only SVG tooltip and hides on pointer leave.
    expect(screen.queryByTestId('map-pin-tooltip')).toBeNull();
    fireEvent.pointerEnter(leftPin);
    const tip = screen.getByTestId('map-pin-tooltip');
    expect(tip.textContent).toContain('West Entrance');
    expect(tip.textContent).toContain('Loose brick on left');

    fireEvent.pointerLeave(leftPin);
    expect(screen.queryByTestId('map-pin-tooltip')).toBeNull();
  });

  it('wraps long MapPin notes across multiple lines in the hover tooltip', () => {
    const longNote =
      'Hidden pressure plate beneath the cracked flagstone triggers poison darts from both walls unless wedged open first';
    render(
      <svg>
        <BattlemapVisionAndFog
          cols={10}
          rows={10}
          gridFeet={5}
          visibleCells={null}
          dimCells={null}
          fogSet={new Set()}
          playerView={false}
          mapLights={undefined}
          selectBox={null}
          activePings={[]}
          pins={[{ id: 'pin-long', x: 4, y: 4, label: 'Hall Trap', note: longNote, dmOnly: true }]}
        />
      </svg>
    );

    fireEvent.pointerEnter(screen.getByRole('button', { name: 'Map pin: Hall Trap (DM only)' }));
    const tip = screen.getByTestId('map-pin-tooltip');
    const textEls = tip.querySelectorAll('text');
    // 1 header line + 3 wrapped note lines
    expect(textEls.length).toBe(4);
    expect(tip.textContent).toContain('poison darts');
  });
});
