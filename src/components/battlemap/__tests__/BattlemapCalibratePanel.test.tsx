// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BattlemapCalibratePanel } from '../BattlemapCalibratePanel';
import type { BattlemapScene } from '../../../types/combat';

const sampleScene: BattlemapScene = {
  id: 'scene-1',
  name: 'Flooded Crypt',
  cols: 24,
  rows: 16,
  gridFeet: 5,
  gridType: 'hex',
  terrainCells: [
    { x: 1, y: 1, kind: 'wall' },
    { x: 2, y: 1, kind: 'water' },
  ],
  fogCells: ['0,0', '1,0', '2,0'],
  lights: [{ id: 'l-1', x: 5, y: 5, brightFeet: 20, dimFeet: 20 }],
  ambientLight: 'dim',
  ambientPresetId: 'dungeon',
  updatedAt: '2026-12-31T00:00:00Z',
};

describe('BattlemapCalibratePanel safe scene loading', () => {
  afterEach(cleanup);

  it('shows scene preview metadata and wires Load Scene, Carry Party, and two-step Del Scene', () => {
    const onLoadScene = vi.fn();
    const onDeleteScene = vi.fn();

    render(
      <BattlemapCalibratePanel
        encounterName="Crypt"
        hasMapImage={false}
        scenes={[sampleScene]}
        cols={20}
        rows={12}
        gridOpacity={0.25}
        imageScale={1}
        imageOffsetX={0}
        imageOffsetY={0}
        onSetMapImage={vi.fn()}
        onUpdateMapSettings={vi.fn()}
        onLoadScene={onLoadScene}
        onDeleteScene={onDeleteScene}
      />
    );

    fireEvent.change(screen.getByLabelText('Select battlemap scene'), {
      target: { value: 'scene-1' },
    });

    const preview = screen.getByLabelText('Selected scene preview');
    expect(preview.textContent).toContain('24×16 hex');
    expect(preview.textContent).toContain('2 terrain');
    expect(preview.textContent).toContain('3 fog');
    expect(preview.textContent).toContain('1 lights');
    expect(preview.textContent).toContain('light: dim');
    expect(preview.textContent).toContain('ambience: dungeon');

    fireEvent.click(screen.getByRole('button', { name: 'Load Scene' }));
    expect(onLoadScene).toHaveBeenCalledWith('scene-1');

    fireEvent.click(screen.getByRole('button', { name: 'Carry Party' }));
    expect(onLoadScene).toHaveBeenCalledWith('scene-1', { carryParty: true });

    fireEvent.click(screen.getByRole('button', { name: 'Del Scene' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onDeleteScene).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Del Scene' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Del' }));
    expect(onDeleteScene).toHaveBeenCalledWith('scene-1');
  });
});
