import type { Ruleset } from '../types/core';

export type TravelPace = 'fast' | 'normal' | 'slow';

export interface TravelPaceRule {
  pace: TravelPace;
  milesPerHour: number;
  milesPerDay: number;
  effect: string;
}

export const TRAVEL_PACES_2014: Record<TravelPace, TravelPaceRule> = {
  fast: { pace: 'fast', milesPerHour: 4, milesPerDay: 30, effect: '-5 penalty to passive Perception.' },
  normal: { pace: 'normal', milesPerHour: 3, milesPerDay: 24, effect: 'Standard travel pace.' },
  slow: { pace: 'slow', milesPerHour: 2, milesPerDay: 18, effect: 'Able to use Stealth.' },
};

export const TRAVEL_PACES_2024: Record<TravelPace, TravelPaceRule> = {
  fast: { pace: 'fast', milesPerHour: 4, milesPerDay: 30, effect: 'Disadvantage on Wisdom (Perception/Survival) and Dexterity (Stealth).' },
  normal: { pace: 'normal', milesPerHour: 3, milesPerDay: 24, effect: 'Disadvantage on Dexterity (Stealth).' },
  slow: { pace: 'slow', milesPerHour: 2, milesPerDay: 18, effect: 'Advantage on Wisdom (Perception/Survival) checks.' },
};

export function getTravelPace(pace: TravelPace, ruleset: Ruleset = '2024'): TravelPaceRule {
  return ruleset === '2014' ? TRAVEL_PACES_2014[pace] : TRAVEL_PACES_2024[pace];
}

export function estimateTravelHours(distanceMiles: number, pace: TravelPace, ruleset: Ruleset = '2024'): number {
  if (!Number.isFinite(distanceMiles) || distanceMiles <= 0) return 0;
  const { milesPerHour } = getTravelPace(pace, ruleset);
  return Math.round((distanceMiles / milesPerHour) * 100) / 100;
}

export interface CraftEstimate {
  costGp: number;
  days: number;
}

const SCROLL_CRAFT_2024: ReadonlyArray<CraftEstimate> = [
  { costGp: 15, days: 1 },   // Cantrip
  { costGp: 25, days: 1 },   // 1st
  { costGp: 100, days: 3 },  // 2nd
  { costGp: 150, days: 5 },  // 3rd
  { costGp: 1000, days: 10 }, // 4th
  { costGp: 1500, days: 25 }, // 5th
  { costGp: 10000, days: 40 }, // 6th
  { costGp: 12500, days: 50 }, // 7th
  { costGp: 15000, days: 60 }, // 8th
  { costGp: 50000, days: 120 }, // 9th
];

/** Estimates time and gold to scribe a Spell Scroll by spell level (0..9). */
export function estimateScrollScribing(spellLevel: number, ruleset: Ruleset = '2024'): CraftEstimate {
  const lvl = Number.isFinite(spellLevel) ? Math.max(0, Math.min(9, Math.floor(spellLevel))) : 0;
  if (ruleset === '2024') return SCROLL_CRAFT_2024[lvl]!;
  // 2014 XGE/SRD baseline: 2x cost and rough day scaling
  const base = SCROLL_CRAFT_2024[lvl]!;
  return { costGp: base.costGp * 2, days: Math.max(1, base.days * 2) };
}

export type BastionOrder = 'craft' | 'empower' | 'harvest' | 'maintain' | 'recruit' | 'research' | 'trade';

export const BASTION_ORDERS: readonly BastionOrder[] = [
  'craft',
  'empower',
  'harvest',
  'maintain',
  'recruit',
  'research',
  'trade',
];

/** Number of special facilities a character's 2024 Bastion unlocks at a given level. */
export function bastionFacilityLimit(characterLevel: number): number {
  const lvl = Number.isFinite(characterLevel) ? Math.max(0, Math.floor(characterLevel)) : 0;
  if (lvl < 5) return 0;
  if (lvl < 9) return 2;
  if (lvl < 13) return 4;
  if (lvl < 17) return 5;
  return 6;
}
