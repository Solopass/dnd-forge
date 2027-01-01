// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BattlemapToolbar } from '../BattlemapToolbar';

function renderToolbar(overrides: Partial<Parameters<typeof BattlemapToolbar>[0]> = {}) {
  const setMode = vi.fn();
  const setHazardLabel = vi.fn();
  const setHazardSaveDc = vi.fn();
  const setHazardDamage = vi.fn();

  render(
    <BattlemapToolbar
      mode="hazard"
      setMode={setMode}
      sketchColor="#f85149"
      setSketchColor={vi.fn()}
      groupSelected={false}
      selectedCount={0}
      clearSelection={vi.fn()}
      zoom={1}
      changeZoom={vi.fn()}
      fitToArea={vi.fn()}
      activeMapToolLabel="Hazard"
      dmTools
      playerView={false}
      templates={[]}
      sketches={[]}
      fogCells={[]}
      terrainCells={[]}
      dynamicVision={false}
      autoRevealFog={false}
      ambientLight="bright"
      lightBrushId="torch"
      setLightBrushId={vi.fn()}
      mapLights={[]}
      showCalibrate={false}
      setShowCalibrate={vi.fn()}
      onClearTemplates={vi.fn()}
      onFillAllFog={vi.fn()}
      onClearAllFog={vi.fn()}
      onTogglePlayerView={vi.fn()}
      onUpdateMapSettings={vi.fn()}
      hazardLabel="Trap / Hazard"
      setHazardLabel={setHazardLabel}
      hazardSaveDc=""
      setHazardSaveDc={setHazardSaveDc}
      hazardDamage=""
      setHazardDamage={setHazardDamage}
      {...overrides}
    />
  );

  return { setMode, setHazardLabel, setHazardSaveDc, setHazardDamage };
}

describe('BattlemapToolbar hazard & terrain stamp presets', () => {
  afterEach(() => {
    cleanup();
  });

  it('populates hazard label, DC, and damage when clicking a hazard preset', () => {
    const { setHazardLabel, setHazardSaveDc, setHazardDamage } = renderToolbar();

    fireEvent.click(screen.getByRole('button', { name: /Map tools/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Fire Pit' }));

    expect(setHazardLabel).toHaveBeenCalledWith('Fire Pit');
    expect(setHazardSaveDc).toHaveBeenCalledWith('13');
    expect(setHazardDamage).toHaveBeenCalledWith('2d6 fire');
  });

  it('switches to difficult terrain mode when clicking Difficult Rubble', () => {
    const { setMode, setHazardLabel } = renderToolbar();

    fireEvent.click(screen.getByRole('button', { name: /Map tools/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Difficult Rubble' }));

    expect(setMode).toHaveBeenCalledWith('difficult');
    expect(setHazardLabel).not.toHaveBeenCalled();
  });
});
