/**
 * The SRD armor table: base AC, Dexterity cap, category, Strength requirement and Stealth disadvantage.
 * Values come from the SRD 5.2.1 Armor table (CC-BY 4.0); SRD 5.1 has the same numbers. The Shield is
 * a flat +2 bonus, not body armor. `scripts/srd-data-fix.ts` writes them into the built-in JSON. Tests
 * keep the table equal to the hand-made armor entries and the 2014 JSON.
 *
 * Pure data and lookups: no React, DOM or storage.
 */
import { normalizeGearName } from './srd-weights';

export type SrdArmorCategory = 'light' | 'medium' | 'heavy';

export interface SrdArmorRow {
  name: string;
  category: SrdArmorCategory;
  /** Base AC (the armor's own number, before the Dexterity modifier). */
  base: number;
  /** Largest Dexterity bonus: null = no cap (light), 2 = medium, 0 = none (heavy). */
  dexCap: number | null;
  /** Strength score needed to avoid the speed penalty. */
  strength?: number;
  stealthDisadvantage: boolean;
}

export const SRD_ARMOR_ROWS: readonly SrdArmorRow[] = [
  { name: 'Padded Armor', category: 'light', base: 11, dexCap: null, stealthDisadvantage: true },
  { name: 'Leather Armor', category: 'light', base: 11, dexCap: null, stealthDisadvantage: false },
  { name: 'Studded Leather Armor', category: 'light', base: 12, dexCap: null, stealthDisadvantage: false },
  { name: 'Hide Armor', category: 'medium', base: 12, dexCap: 2, stealthDisadvantage: false },
  { name: 'Chain Shirt', category: 'medium', base: 13, dexCap: 2, stealthDisadvantage: false },
  { name: 'Scale Mail', category: 'medium', base: 14, dexCap: 2, stealthDisadvantage: true },
  { name: 'Breastplate', category: 'medium', base: 14, dexCap: 2, stealthDisadvantage: false },
  { name: 'Half Plate Armor', category: 'medium', base: 15, dexCap: 2, stealthDisadvantage: true },
  { name: 'Ring Mail', category: 'heavy', base: 14, dexCap: 0, stealthDisadvantage: true },
  { name: 'Chain Mail', category: 'heavy', base: 16, dexCap: 0, strength: 13, stealthDisadvantage: true },
  { name: 'Splint Armor', category: 'heavy', base: 17, dexCap: 0, strength: 15, stealthDisadvantage: true },
  { name: 'Plate Armor', category: 'heavy', base: 18, dexCap: 0, strength: 15, stealthDisadvantage: true },
];

/** The Shield: a flat bonus to AC while wielded. */
export const SRD_SHIELD_AC_BONUS = 2;

/** "Half-Plate Armor" (SRD 5.2), "Half Plate Armor" (5.1) and "Half Plate" are the same armor. */
function armorKey(name: string): string {
  return normalizeGearName(name).replace(/-/g, ' ');
}

const ROWS_BY_KEY: ReadonlyMap<string, SrdArmorRow> = new Map(SRD_ARMOR_ROWS.map((row) => [armorKey(row.name), row]));

/** The row for an armor name ("Half Plate" and "Half Plate Armor" are the same), or undefined. */
export function srdArmorRow(name: string): SrdArmorRow | undefined {
  return ROWS_BY_KEY.get(armorKey(name));
}

export function isSrdShieldName(name: string): boolean {
  return normalizeGearName(name) === 'shield';
}
