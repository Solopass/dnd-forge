import type { Ruleset } from '../types/core';
import { getEditionRule, normalizeEdition } from './edition-rules';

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
  return normalizeEdition(ruleset) === '2014' ? TRAVEL_PACES_2014[pace] : TRAVEL_PACES_2024[pace];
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
  const base = SCROLL_CRAFT_2024[lvl]!;
  const mult = getEditionRule('scrollScribingMultiplier', ruleset);
  return mult === 1 ? base : { costGp: base.costGp * mult, days: Math.max(1, base.days * mult) };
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

export interface BastionEventResult {
  roll: number;
  name: string;
  summary: string;
}

export const BASTION_EVENTS_2024: ReadonlyArray<{ min: number; max: number; name: string; summary: string }> = [
  { min: 1, max: 50, name: 'All Is Well', summary: 'No incident occurs. The Bastion operates normally this turn.' },
  { min: 51, max: 55, name: 'Attack', summary: 'A hostile force assaults the Bastion. Check Bastion Defenders (d6 losses on defeat).' },
  { min: 56, max: 58, name: 'Criminal Hireling', summary: 'One hireling commits a crime. Pay 1d6 × 100 gp bribe or lose them.' },
  { min: 59, max: 63, name: 'Extraordinary Opportunity', summary: 'A rare chance arises; spend 500 gp to gain a benefit or rumor.' },
  { min: 64, max: 72, name: 'Friendly Visitors', summary: 'Travelers request shelter or aid and pay 1d6 × 100 gp.' },
  { min: 73, max: 76, name: 'Guest', summary: 'A notable guest arrives with a favor, secret, or temporary boon.' },
  { min: 77, max: 79, name: 'Lost Hirelings', summary: 'A special facility loses its hirelings until replaced next turn.' },
  { min: 80, max: 83, name: 'Magical Discovery', summary: 'Hirelings uncover an uncommon potion or spell scroll.' },
  { min: 84, max: 91, name: 'Refugees', summary: '2d4 refugees seek sanctuary and offer 1d6 × 10 gp or labor.' },
  { min: 92, max: 98, name: 'Request for Aid', summary: 'A local leader asks for help; lending Defenders earns 1d6 × 100 gp.' },
  { min: 99, max: 100, name: 'Treasure', summary: 'Roll on the Treasure table or claim a random rolled valuable item.' },
];

/** Rolls on the 2024 Bastion Turn Event table (d100). Pass `roll` (1..100) for deterministic checks. */
export function rollBastionEvent(roll?: number): BastionEventResult {
  const clamped =
    roll !== undefined && Number.isFinite(roll)
      ? Math.max(1, Math.min(100, Math.floor(roll)))
      : Math.floor(Math.random() * 100) + 1;
  const entry =
    BASTION_EVENTS_2024.find((e) => clamped >= e.min && clamped <= e.max) ??
    BASTION_EVENTS_2024[0]!;
  return { roll: clamped, name: entry.name, summary: entry.summary };
}

/** Returns true when advancing the campaign clock crosses at least one 7-day 2024 Bastion turn boundary. */
export function shouldTriggerBastionTurn(prevDay: number, nextDay: number): boolean {
  if (!Number.isFinite(prevDay) || !Number.isFinite(nextDay) || nextDay <= prevDay) return false;
  return Math.floor(prevDay / 7) < Math.floor(nextDay / 7);
}

/**
 * Advances all downtime projects by `deltaDays` (clamped at `daysTotal`) and reports
 * only the projects that newly crossed from incomplete to complete.
 */
export function advanceDowntimeProjects<T extends { daysDone: number; daysTotal: number }>(
  projects: readonly T[],
  deltaDays: number
): { projects: T[]; completed: T[] } {
  const safeDays = Number.isFinite(deltaDays) ? Math.max(0, Math.floor(deltaDays)) : 0;
  if (safeDays === 0) return { projects: [...projects], completed: [] };
  const completed: T[] = [];
  const next = projects.map((p) => {
    const daysDone = Math.min(p.daysTotal, p.daysDone + safeDays);
    const updated = daysDone === p.daysDone ? p : { ...p, daysDone };
    if (p.daysDone < p.daysTotal && daysDone >= p.daysTotal) {
      completed.push(updated);
    }
    return updated;
  });
  return { projects: next, completed };
}
