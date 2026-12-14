import type { CompendiumEntity, WeaponData } from '../types/compendium';
import { WEAPON_PROPERTIES, type WeaponKind, type WeaponProperty } from './content-vocabulary';

/**
 * Helpers the importers share to fill `CompendiumEntity.weapon` from source text. Pure.
 */

/** 5e.tools property codes (`"property": ["F", "L"]`). The code may carry a source suffix ("V|XPHB"). */
const FIVE_E_TOOLS_CODES: Record<string, WeaponProperty> = {
  A: 'ammunition',
  AF: 'ammunition',
  F: 'finesse',
  H: 'heavy',
  L: 'light',
  LD: 'loading',
  R: 'reach',
  RLD: 'loading',
  S: 'special',
  T: 'thrown',
  '2H': 'two-handed',
  V: 'versatile',
};

export function propertiesFromFiveEToolsCodes(codes: readonly unknown[]): WeaponProperty[] {
  const out: WeaponProperty[] = [];
  for (const c of codes) {
    const raw = typeof c === 'string' ? c : typeof (c as { uid?: unknown })?.uid === 'string' ? (c as { uid: string }).uid : '';
    const prop = FIVE_E_TOOLS_CODES[raw.split('|')[0]?.toUpperCase() ?? ''];
    if (prop && !out.includes(prop)) out.push(prop);
  }
  return out;
}

/** Property words found in free text such as "Light, Thrown (range 20/60), Versatile (1d8)". */
export function propertiesFromText(text: string): WeaponProperty[] {
  const lower = text.toLowerCase().replace(/two[\s-]handed/g, 'two-handed');
  return WEAPON_PROPERTIES.filter((p) => new RegExp(`(?<![\\w-])${p}(?![\\w-])`).test(lower));
}

/** "80/320", "range 20/60" or "(range 150/600)" read as feet. */
export function rangeFromText(text: string): { normal: number; long: number } | undefined {
  const m = text.match(/(\d+)\s*\/\s*(\d+)/);
  if (!m) return undefined;
  const normal = Number(m[1]);
  const long = Number(m[2]);
  return long >= normal ? { normal, long } : undefined;
}

/** "Versatile (1d10)" -> "1d10". */
export function versatileDamageFromText(text: string): string | undefined {
  const m = text.match(/versatile\s*\(\s*(\d+d\d+(?:\s*[+-]\s*\d+)?)\s*\)/i);
  return m?.[1]?.replace(/\s+/g, '');
}

export function buildWeaponData(input: {
  kind: WeaponKind;
  ranged: boolean;
  properties: WeaponProperty[];
  range?: { normal: number; long: number } | undefined;
  versatileDamage?: string | undefined;
}): WeaponData {
  const weapon: WeaponData = { kind: input.kind, ranged: input.ranged, properties: input.properties };
  if (input.range) weapon.range = input.range;
  if (input.versatileDamage) weapon.versatileDamage = input.versatileDamage;
  return weapon;
}

/** Old guess for entries without `weapon.ranged`: ammunition / "ranged weapon attack" text, or a known ranged weapon name. */
export function guessRangedWeapon(name: string, text: string): boolean {
  const t = `${name} ${text}`.toLowerCase();
  return (
    t.includes('ammunition') ||
    t.includes('ranged weapon attack') ||
    ['shortbow', 'longbow', 'light crossbow', 'heavy crossbow', 'hand crossbow', 'sling', 'blowgun', 'dart', 'net'].some((kw) =>
      ` ${name.toLowerCase().replace(/[^a-z]+/g, ' ')} `.includes(` ${kw} `)
    )
  );
}

/** How far a spell or weapon reaches, from its own data: "120 feet", "reach 10 ft.", "reach 5 ft. or range 20/60 ft.". */
export function attackRangeOf(item: Pick<CompendiumEntity, 'category' | 'range' | 'weapon'>): string | undefined {
  if (item.category === 'spell') return item.range;
  const w = item.weapon;
  if (!w) return undefined;
  const reach = `reach ${w.properties.includes('reach') ? 10 : 5} ft.`;
  if (!w.range) return w.ranged ? undefined : reach;
  const range = `range ${w.range.normal}/${w.range.long} ft.`;
  return w.ranged ? range : `${reach} or ${range}`;
}
