import type { AmbientLight, CombatantNode, TerrainCell } from '../../types/combat';
import type { ResolvedActivity } from '../../types/character';
import type { AoeShape } from '../../engine/vtt-aoe';

export type MapMode =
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
  | 'water'
  | 'door'
  | 'window'
  | 'secret'
  | 'hazard'
  | 'erase_terrain'
  | 'light'
  | 'pin';

export type MapLayerKey = 'grid' | 'terrain' | 'aoe' | 'sketches' | 'fog' | 'light' | 'pins';

export const LAYER_OPTIONS: ReadonlyArray<{ key: MapLayerKey; label: string }> = [
  { key: 'grid', label: 'Grid' },
  { key: 'terrain', label: 'Terrain' },
  { key: 'aoe', label: 'AoEs' },
  { key: 'sketches', label: 'Sketches' },
  { key: 'fog', label: 'Fog' },
  { key: 'light', label: 'Lights' },
  { key: 'pins', label: 'Pins' },
];

export interface DraftAoE {
  kind: AoeShape;
  x: number;
  y: number;
  radiusFeet: number;
  angleDeg: number;
  activity?: ResolvedActivity;
}

export const CELL_PX = 50;
/** Lowest zoom the buttons reach; Fit may go lower on a tall map (see map-fit.ts). */
export const MIN_ZOOM = 0.25;
/** Names of the tools that live in the "Map tools" menu, for the menu button's label. */
export const MENU_TOOL_LABELS: Partial<Record<MapMode, string>> = {
  sphere: 'Sphere',
  cone: 'Cone',
  line: 'Line',
  cube: 'Cube',
  fog_paint: 'Fog Paint',
  fog_reveal: 'Fog Reveal',
  wall: 'Wall',
  door: 'Door',
  window: 'Window',
  secret: 'Secret Door',
  difficult: 'Difficult',
  water: 'Water',
  hazard: 'Hazard',
  erase_terrain: 'Erase',
  light: 'Light',
  pin: 'Pin',
};
export const EMPTY_TERRAIN: TerrainCell[] = [];
export const AMBIENT_OPTIONS: ReadonlyArray<{ value: AmbientLight; label: string }> = [
  { value: 'bright', label: 'Ambient: Bright' },
  { value: 'dim', label: 'Ambient: Dim' },
  { value: 'dark', label: 'Ambient: Dark' },
];
export const LIGHT_BRUSHES = [
  { id: 'candle', label: 'Candle (5/10 ft)', bright: 5, dim: 5 },
  { id: 'torch', label: 'Torch (20/40 ft)', bright: 20, dim: 20 },
  { id: 'lantern', label: 'Lantern (30/60 ft)', bright: 30, dim: 30 },
  { id: 'brazier', label: 'Brazier (40/80 ft)', bright: 40, dim: 40 },
] as const;
export const SKETCH_COLORS = ['#f85149', '#58a6ff', '#3fb950', '#f59e0b', '#f0f6fc'] as const;
export const SKETCH_WIDTHS = [
  { label: 'Thin', width: 2 },
  { label: 'Med', width: 4 },
  { label: 'Thick', width: 8 },
] as const;

export interface HazardStampPreset {
  id: string;
  label: string;
  kind: 'hazard' | 'difficult';
  saveDc?: number;
  damage?: string;
}

export const HAZARD_STAMP_PRESETS: readonly HazardStampPreset[] = [
  { id: 'fire-pit', label: 'Fire Pit', kind: 'hazard', saveDc: 13, damage: '2d6 fire' },
  { id: 'rubble', label: 'Difficult Rubble', kind: 'difficult' },
  { id: 'web', label: 'Web / Entangle', kind: 'hazard', saveDc: 12, damage: 'restrained' },
  { id: 'poison-cloud', label: 'Poison Cloud', kind: 'hazard', saveDc: 14, damage: '2d8 poison' },
] as const;

export function getTokenColor(node: CombatantNode): string {
  if (node.tokenColor) return node.tokenColor;
  if (node.kind === 'pc') return 'var(--accent-blue-dark)';
  if (node.kind === 'summon') return 'var(--accent-purple-dark)';
  if (node.kind === 'npc') return 'var(--accent-amber-dark)';
  return 'var(--accent-red-dark)';
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}
