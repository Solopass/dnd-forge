/** Customizable column layout of Beyond Classic and Unified Command. Plain JSON, layout only (no character data). */
export type ColumnLayoutKind = 'classic' | 'unified';
export type BlockSize = 'small' | 'normal' | 'large';
export type ColumnSide = 'left' | 'right';
export type StripMode = 'slim' | 'big' | 'hidden';
export type RailMode = 'full' | 'icons';

/** Sheet blocks that live in the left or right column. */
export type SheetBlockId = 'hp' | 'abilities' | 'resources' | 'skills';
/** Sections of the centre column: the tabs in Classic, the sections in Unified. */
export type CenterSectionId = 'actions' | 'spells' | 'inventory' | 'features' | 'description' | 'companions';
/** Chips and quick actions the player can pin to or drop from the Classic hero banner. */
export type HeroItemId =
  | 'hp'
  | 'ac'
  | 'prof'
  | 'speed'
  | 'passive'
  | 'inspiration'
  | 'conditions'
  | 'concentration'
  | 'exhaustion'
  | 'xp'
  | 'currency'
  | 'attunement'
  | 'builder'
  | 'combatRail';

export interface SheetBlockEntry {
  id: SheetBlockId;
  side: ColumnSide;
  hidden: boolean;
  size: BlockSize;
}

export interface CenterSectionEntry {
  id: CenterSectionId;
  hidden: boolean;
  size: BlockSize;
}

export interface ColumnLayoutConfig {
  v: 1;
  /** Column widths in px; null = the stylesheet default. */
  leftWidth: number | null;
  rightWidth: number | null;
  /** Order of the array = order inside a column. */
  blocks: SheetBlockEntry[];
  center: CenterSectionEntry[];
  /** Classic only. */
  strip: StripMode;
  /** Classic only: ordered list of chips shown in the hero banner above the ability strip. */
  heroItems?: HeroItemId[];
  /** Unified only. */
  rail: RailMode;
}
