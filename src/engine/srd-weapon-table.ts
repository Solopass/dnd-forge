/**
 * The SRD weapon table: one row per weapon (damage, type, properties, range, versatile dice, simple or
 * martial, 2024 mastery). Values come from the SRD 5.2.1 Weapons table (CC-BY 4.0) and, where 5.1 differs
 * (`srd51`), from the SRD 5.1 weapons table (CC-BY 4.0). `scripts/srd-data-fix.ts` writes them into the
 * built-in JSON; the hand-made weapons in `srd-packs.ts` / `srd-expansion.ts` read `weapon` from here.
 * Tests keep it equal to the dice and property text already in the repo.
 *
 * Pure data and lookups: no React, DOM or storage.
 */
import type { WeaponData } from '../types/compendium';
import type { Ruleset, WeaponMastery } from '../types/core';
import { getEditionRule, normalizeEdition } from './edition-rules';
import type { WeaponKind, WeaponProperty } from './content-vocabulary';
import { normalizeGearName } from './srd-weights';

type Range = { normal: number; long: number };

export interface SrdWeaponRow {
  /** SRD 5.2 name. */
  name: string;
  kind: WeaponKind;
  /** Ranged weapon (a thrown melee weapon is not "ranged"). */
  ranged: boolean;
  /** Damage dice; absent for a weapon that deals none (the 5.1 Net). */
  damage?: string;
  damageType?: string;
  properties: WeaponProperty[];
  range?: Range;
  /** Two-handed damage of a Versatile weapon. */
  versatile?: string;
  /** SRD 5.2 weapon mastery (2024 only). */
  mastery?: WeaponMastery;
  /** Only in this ruleset's SRD. */
  only?: Ruleset;
  /** What SRD 5.1 says where it differs from SRD 5.2 (`versatile: null` removes it). */
  srd51?: { damage?: string; properties?: WeaponProperty[]; versatile?: string | null; range?: Range | null };
}

const r = (normal: number, long: number): Range => ({ normal, long });

export const SRD_WEAPON_ROWS: readonly SrdWeaponRow[] = [
  // Simple melee
  { name: 'Club', kind: 'simple', ranged: false, damage: '1d4', damageType: 'bludgeoning', properties: ['light'], mastery: 'Slow' },
  { name: 'Dagger', kind: 'simple', ranged: false, damage: '1d4', damageType: 'piercing', properties: ['finesse', 'light', 'thrown'], range: r(20, 60), mastery: 'Nick' },
  { name: 'Greatclub', kind: 'simple', ranged: false, damage: '1d8', damageType: 'bludgeoning', properties: ['two-handed'], mastery: 'Push' },
  { name: 'Handaxe', kind: 'simple', ranged: false, damage: '1d6', damageType: 'slashing', properties: ['light', 'thrown'], range: r(20, 60), mastery: 'Vex' },
  { name: 'Javelin', kind: 'simple', ranged: false, damage: '1d6', damageType: 'piercing', properties: ['thrown'], range: r(30, 120), mastery: 'Slow' },
  { name: 'Light Hammer', kind: 'simple', ranged: false, damage: '1d4', damageType: 'bludgeoning', properties: ['light', 'thrown'], range: r(20, 60), mastery: 'Nick' },
  { name: 'Mace', kind: 'simple', ranged: false, damage: '1d6', damageType: 'bludgeoning', properties: [], mastery: 'Sap' },
  { name: 'Quarterstaff', kind: 'simple', ranged: false, damage: '1d6', damageType: 'bludgeoning', properties: ['versatile'], versatile: '1d8', mastery: 'Topple' },
  { name: 'Sickle', kind: 'simple', ranged: false, damage: '1d4', damageType: 'slashing', properties: ['light'], mastery: 'Nick' },
  { name: 'Spear', kind: 'simple', ranged: false, damage: '1d6', damageType: 'piercing', properties: ['thrown', 'versatile'], range: r(20, 60), versatile: '1d8', mastery: 'Sap' },
  // Simple ranged
  { name: 'Dart', kind: 'simple', ranged: true, damage: '1d4', damageType: 'piercing', properties: ['finesse', 'thrown'], range: r(20, 60), mastery: 'Vex' },
  { name: 'Light Crossbow', kind: 'simple', ranged: true, damage: '1d8', damageType: 'piercing', properties: ['ammunition', 'loading', 'two-handed'], range: r(80, 320), mastery: 'Slow' },
  { name: 'Shortbow', kind: 'simple', ranged: true, damage: '1d6', damageType: 'piercing', properties: ['ammunition', 'two-handed'], range: r(80, 320), mastery: 'Vex' },
  { name: 'Sling', kind: 'simple', ranged: true, damage: '1d4', damageType: 'bludgeoning', properties: ['ammunition'], range: r(30, 120), mastery: 'Slow' },
  // Martial melee
  { name: 'Battleaxe', kind: 'martial', ranged: false, damage: '1d8', damageType: 'slashing', properties: ['versatile'], versatile: '1d10', mastery: 'Topple' },
  { name: 'Flail', kind: 'martial', ranged: false, damage: '1d8', damageType: 'bludgeoning', properties: [], mastery: 'Sap' },
  { name: 'Glaive', kind: 'martial', ranged: false, damage: '1d10', damageType: 'slashing', properties: ['heavy', 'reach', 'two-handed'], mastery: 'Graze' },
  { name: 'Greataxe', kind: 'martial', ranged: false, damage: '1d12', damageType: 'slashing', properties: ['heavy', 'two-handed'], mastery: 'Cleave' },
  { name: 'Greatsword', kind: 'martial', ranged: false, damage: '2d6', damageType: 'slashing', properties: ['heavy', 'two-handed'], mastery: 'Graze' },
  { name: 'Halberd', kind: 'martial', ranged: false, damage: '1d10', damageType: 'slashing', properties: ['heavy', 'reach', 'two-handed'], mastery: 'Cleave' },
  {
    name: 'Lance', kind: 'martial', ranged: false, damage: '1d10', damageType: 'piercing', properties: ['heavy', 'reach', 'two-handed'], mastery: 'Topple',
    // SRD 5.1: 1d12, Reach, Special (disadvantage within 5 feet, two hands unless mounted).
    srd51: { damage: '1d12', properties: ['reach', 'special'] },
  },
  { name: 'Longsword', kind: 'martial', ranged: false, damage: '1d8', damageType: 'slashing', properties: ['versatile'], versatile: '1d10', mastery: 'Sap' },
  { name: 'Maul', kind: 'martial', ranged: false, damage: '2d6', damageType: 'bludgeoning', properties: ['heavy', 'two-handed'], mastery: 'Topple' },
  { name: 'Morningstar', kind: 'martial', ranged: false, damage: '1d8', damageType: 'piercing', properties: [], mastery: 'Sap' },
  { name: 'Pike', kind: 'martial', ranged: false, damage: '1d10', damageType: 'piercing', properties: ['heavy', 'reach', 'two-handed'], mastery: 'Push' },
  { name: 'Rapier', kind: 'martial', ranged: false, damage: '1d8', damageType: 'piercing', properties: ['finesse'], mastery: 'Vex' },
  { name: 'Scimitar', kind: 'martial', ranged: false, damage: '1d6', damageType: 'slashing', properties: ['finesse', 'light'], mastery: 'Nick' },
  { name: 'Shortsword', kind: 'martial', ranged: false, damage: '1d6', damageType: 'piercing', properties: ['finesse', 'light'], mastery: 'Vex' },
  {
    name: 'Trident', kind: 'martial', ranged: false, damage: '1d8', damageType: 'piercing', properties: ['thrown', 'versatile'], range: r(20, 60), versatile: '1d10', mastery: 'Topple',
    // SRD 5.1: 1d6, versatile (1d8).
    srd51: { damage: '1d6', versatile: '1d8' },
  },
  { name: 'Warhammer', kind: 'martial', ranged: false, damage: '1d8', damageType: 'bludgeoning', properties: ['versatile'], versatile: '1d10', mastery: 'Push' },
  {
    name: 'War Pick', kind: 'martial', ranged: false, damage: '1d8', damageType: 'piercing', properties: ['versatile'], versatile: '1d10', mastery: 'Sap',
    // SRD 5.1: no properties.
    srd51: { properties: [], versatile: null },
  },
  { name: 'Whip', kind: 'martial', ranged: false, damage: '1d4', damageType: 'slashing', properties: ['finesse', 'reach'], mastery: 'Slow' },
  // Martial ranged
  { name: 'Blowgun', kind: 'martial', ranged: true, damage: '1', damageType: 'piercing', properties: ['ammunition', 'loading'], range: r(25, 100), mastery: 'Vex' },
  { name: 'Hand Crossbow', kind: 'martial', ranged: true, damage: '1d6', damageType: 'piercing', properties: ['ammunition', 'light', 'loading'], range: r(30, 120), mastery: 'Vex' },
  { name: 'Heavy Crossbow', kind: 'martial', ranged: true, damage: '1d10', damageType: 'piercing', properties: ['ammunition', 'heavy', 'loading', 'two-handed'], range: r(100, 400), mastery: 'Push' },
  { name: 'Longbow', kind: 'martial', ranged: true, damage: '1d8', damageType: 'piercing', properties: ['ammunition', 'heavy', 'two-handed'], range: r(150, 600), mastery: 'Slow' },
  { name: 'Musket', kind: 'martial', ranged: true, damage: '1d12', damageType: 'piercing', properties: ['ammunition', 'loading', 'two-handed'], range: r(40, 120), mastery: 'Slow', only: '2024' },
  { name: 'Pistol', kind: 'martial', ranged: true, damage: '1d10', damageType: 'piercing', properties: ['ammunition', 'loading'], range: r(30, 90), mastery: 'Vex', only: '2024' },
  // SRD 5.1 only. The Net deals no damage: it restrains (a "special" thrown weapon).
  { name: 'Net', kind: 'martial', ranged: true, properties: ['special', 'thrown'], range: r(5, 15), only: '2014' },
];

/** Lookup key: "Crossbow, light" and "Light Crossbow" are the same weapon; "Dagger (Nick)" is a Dagger. */
export function weaponKey(name: string): string {
  const base = normalizeGearName(name);
  const m = /^crossbow,\s*(\w+)$/.exec(base);
  return m ? `${m[1]} crossbow` : base;
}

const ROWS_BY_KEY: ReadonlyMap<string, SrdWeaponRow> = new Map(SRD_WEAPON_ROWS.map((row) => [weaponKey(row.name), row]));

/** The row for a weapon name, or undefined when it is not an SRD weapon in that ruleset. */
export function srdWeaponRow(name: string, ruleset: Ruleset): SrdWeaponRow | undefined {
  const row = ROWS_BY_KEY.get(weaponKey(name));
  if (!row || (row.only && row.only !== ruleset)) return undefined;
  return row;
}

export interface SrdWeaponValues {
  kind: WeaponKind;
  ranged: boolean;
  damage?: string;
  damageType?: string;
  properties: WeaponProperty[];
  range?: Range;
  versatile?: string;
  mastery?: WeaponMastery;
}

/** The row's values for one ruleset (SRD 5.1 overrides applied for 2014; mastery only for 2024). */
export function srdWeaponValues(name: string, ruleset: Ruleset): SrdWeaponValues | undefined {
  const row = srdWeaponRow(name, ruleset);
  if (!row) return undefined;
  const o = normalizeEdition(ruleset) === '2014' ? row.srd51 : undefined;
  const range = o?.range === null ? undefined : o?.range ?? row.range;
  const versatile = o?.versatile === null ? undefined : o?.versatile ?? row.versatile;
  const damage = o?.damage ?? row.damage;
  return {
    kind: row.kind,
    ranged: row.ranged,
    ...(damage !== undefined ? { damage } : {}),
    ...(row.damageType !== undefined ? { damageType: row.damageType } : {}),
    properties: [...(o?.properties ?? row.properties)],
    ...(range ? { range: { ...range } } : {}),
    ...(versatile ? { versatile } : {}),
    ...(getEditionRule('weaponMasteryEnabled', ruleset) && row.mastery ? { mastery: row.mastery } : {}),
  };
}

/** The `weapon` field of a weapon entity, or undefined for a name that is not an SRD weapon. */
export function srdWeaponData(name: string, ruleset: Ruleset): WeaponData | undefined {
  const v = srdWeaponValues(name, ruleset);
  if (!v) return undefined;
  return {
    kind: v.kind,
    ranged: v.ranged,
    properties: v.properties,
    ...(v.range ? { range: v.range } : {}),
    ...(v.versatile ? { versatileDamage: v.versatile } : {}),
  };
}
