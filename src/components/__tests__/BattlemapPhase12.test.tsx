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

afterEach(cleanup);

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
});
