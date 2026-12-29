import { ThemeOverrideKey, ThemeTokens } from '../../types/theme';

export const COLOR_FIELDS: Array<{ key: keyof ThemeTokens; label: string }> = [
  { key: 'bgBase', label: 'Canvas Base' },
  { key: 'bgSurface', label: 'Card Surface' },
  { key: 'bgElevated', label: 'Elevated Surface' },
  { key: 'bgCardHeader', label: 'Card Header' },
  { key: 'borderSubtle', label: 'Borders' },
  { key: 'textPrimary', label: 'Primary Text' },
  { key: 'textSecondary', label: 'Secondary Text' },
  { key: 'textMuted', label: 'Muted Text' },
  { key: 'accentBrand', label: 'Primary Accent' },
  { key: 'accentSecondary', label: 'Gold / Secondary' },
  { key: 'accentSuccess', label: 'Success' },
  { key: 'accentDanger', label: 'Danger' },
  { key: 'accentWarning', label: 'Warning' },
];

export const OVERRIDE_GROUPS: Array<{
  title: string;
  openByDefault?: boolean;
  items: Array<{ key: ThemeOverrideKey; label: string; fallback: (t: ThemeTokens) => string }>;
}> = [
  {
    title: 'Buttons & Pills',
    openByDefault: true,
    items: [
      { key: 'btnPrimaryBg', label: 'Primary Button Fill', fallback: (t) => t.accentBrand },
      { key: 'btnPrimaryBorder', label: 'Primary Button Border', fallback: (t) => t.accentBrand },
      { key: 'btnPrimaryText', label: 'Primary Button Text', fallback: (t) => t.textPrimary },
      { key: 'btnHoverBg', label: 'Button Hover Surface', fallback: (t) => t.bgElevated },
      { key: 'btnInfoAccent', label: 'Info / Compendium', fallback: (t) => t.accentBlue ?? t.accentBrand },
      { key: 'btnSuccessAccent', label: 'Success / Heal', fallback: (t) => t.accentSuccess },
      { key: 'btnWarningAccent', label: 'Warning / Reset', fallback: (t) => t.accentWarning },
      { key: 'btnDangerAccent', label: 'Danger / Damage', fallback: (t) => t.accentDanger },
      { key: 'btnPurpleAccent', label: 'Arcane / Themes', fallback: (t) => t.accentPurple ?? t.accentSecondary },
      { key: 'btnTealAccent', label: 'Teal / Live Table', fallback: (t) => t.accentTeal ?? '#2dd4bf' },
      { key: 'btnGoldAccent', label: 'Gold / Roster', fallback: (t) => t.accentGold ?? t.accentSecondary },
      { key: 'btnDiceAccent', label: 'Dice / Reroll', fallback: (t) => t.accentMagenta ?? '#d946ef' },
      { key: 'pillActiveBg', label: 'Active Pill Fill', fallback: (t) => t.accentBrand },
      { key: 'pillActiveBorder', label: 'Active Pill Border', fallback: (t) => t.accentBrand },
    ],
  },
  {
    title: 'Ability Tiles (STR – CHA)',
    items: [
      { key: 'abStr', label: 'Strength (STR)', fallback: (t) => t.accentDanger },
      { key: 'abDex', label: 'Dexterity (DEX)', fallback: (t) => t.accentSuccess },
      { key: 'abCon', label: 'Constitution (CON)', fallback: (t) => t.accentWarning },
      { key: 'abInt', label: 'Intelligence (INT)', fallback: (t) => t.accentBlue ?? t.accentBrand },
      { key: 'abWis', label: 'Wisdom (WIS)', fallback: (t) => t.accentTeal ?? '#2dd4bf' },
      { key: 'abCha', label: 'Charisma (CHA)', fallback: (t) => t.accentMagenta ?? '#d946ef' },
    ],
  },
  {
    title: 'Action Economy Bands',
    items: [
      { key: 'econAction', label: 'Action', fallback: (t) => t.accentBlue ?? t.accentBrand },
      { key: 'econBonus', label: 'Bonus Action', fallback: (t) => t.accentWarning },
      { key: 'econReaction', label: 'Reaction', fallback: (t) => t.accentDanger },
      { key: 'econFree', label: 'Free / Other', fallback: (t) => t.accentTeal ?? '#2dd4bf' },
    ],
  },
  {
    title: 'Combat Vitals & Passives',
    items: [
      { key: 'vitalAc', label: 'Armor Class (AC)', fallback: (t) => t.accentGold ?? t.accentSecondary },
      { key: 'vitalInit', label: 'Initiative', fallback: (t) => t.accentBlue ?? t.accentBrand },
      { key: 'vitalSpeed', label: 'Speed', fallback: (t) => t.accentSuccess },
      { key: 'vitalSpell', label: 'Spell Save / Atk', fallback: (t) => t.accentPurple ?? t.accentSecondary },
      { key: 'vitalHp', label: 'HP Accent', fallback: (t) => t.accentSuccess },
      { key: 'vitalTempHp', label: 'Temp HP Accent', fallback: (t) => t.accentBlue ?? t.accentBrand },
      { key: 'passivePerc', label: 'Passive Perception', fallback: (t) => t.accentTeal ?? '#2dd4bf' },
      { key: 'passiveInv', label: 'Passive Investigation', fallback: (t) => t.accentBlue ?? t.accentBrand },
      { key: 'passiveIns', label: 'Passive Insight', fallback: (t) => t.accentMagenta ?? '#d946ef' },
      { key: 'skillExpertise', label: 'Skill Expertise', fallback: (t) => t.accentGold ?? t.accentSecondary },
    ],
  },
  {
    title: 'Chrome & Regions',
    items: [
      { key: 'topbarBg', label: 'Top Bar Background', fallback: (t) => t.bgSurface },
      { key: 'topbarBorder', label: 'Top Bar Border', fallback: (t) => t.borderSubtle },
      { key: 'consoleBg', label: 'Dice Console Background', fallback: (t) => t.bgSurface },
    ],
  },
];

export function isValidHex(val: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(val.trim());
}
