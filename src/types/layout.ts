export type WidgetId =
  | 'vitals'
  | 'abilities'
  | 'skills'
  | 'conditions'
  | 'buffs_actions'
  | 'pinned_favorites'
  | 'spells'
  | 'inventory'
  | 'party_inventory'
  | 'features_notes'
  | 'description'
  | 'companions'
  | 'combat_tracker'
  | 'mini_vtt'
  | 'dice_console'
  | 'dm_notes'
  | 'dm_loot'
  | 'table_tools';

export type WidgetColSpan = 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 12;
export type WidgetHeightPreset = 'auto' | 'compact' | 'tall';
export type WidgetAccent = 'default' | 'brand' | 'gold';
/** Per-block size: Small and Large are CSS zoom (mouse screens only); normal is stored as no value. */
export type WidgetSize = 'small' | 'normal' | 'large';

export interface WidgetLayoutItem {
  id: WidgetId;
  label: string;
  colSpan: WidgetColSpan;
  heightPreset: WidgetHeightPreset;
  heightPx?: number;
  accent?: WidgetAccent;
  /** Small / Large only; absent = Normal. */
  size?: Exclude<WidgetSize, 'normal'>;
  visible: boolean;
}

export type LayoutTier = 'simple' | 'standard' | 'tactical' | 'power' | 'dm';

export interface WorkspaceLayoutConfig {
  id: string;
  name: string;
  description?: string;
  builtIn?: boolean;
  tier?: LayoutTier;
  tags?: string[];
  gap: 'tight' | 'normal' | 'wide';
  widgets: WidgetLayoutItem[];
}
