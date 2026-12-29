import type { CompendiumEntity, ItemCategory } from '../types/compendium';

/**
 * Built-in SVG icon keys accepted in the `icon` field of any entity, pack class, subclass, roll table, or deck.
 * Pure: no React, no DOM, no storage. `EntityIcon.tsx` renders each key as a compact `currentColor` SVG.
 */
export const BUILTIN_ICON_KEYS = [
  // Combat & gear
  'sword',
  'axe',
  'bow',
  'dagger',
  'hammer',
  'staff',
  'wand',
  'shield',
  'armor',
  'ring',
  'potion',
  'bag',
  'coin',
  'tool',
  'instrument',
  // Magic & elements
  'sparkles',
  'flame',
  'bolt',
  'snowflake',
  'skull',
  'droplet',
  'leaf',
  'sun',
  'moon',
  'eye',
  'heart',
  // Knowledge & character
  'book',
  'scroll',
  'star',
  'crown',
  'compass',
  'flag',
  'user',
  'users',
  'feather',
  // Creatures & hazards
  'dragon',
  'beast',
  'ghost',
  'gem',
  'dice',
  'cards',
  'table',
  'map',
  'key',
  'trap',
] as const;

export type BuiltinIconKey = (typeof BUILTIN_ICON_KEYS)[number];

const BUILTIN_ICON_SET: ReadonlySet<string> = new Set(BUILTIN_ICON_KEYS);

/** True when `value` is a built-in icon key (case-insensitive check on exact trimmed string). */
export function isBuiltinIconKey(value: string): value is BuiltinIconKey {
  return BUILTIN_ICON_SET.has(value);
}

/** Human-readable label for an icon key (used in pickers and aria-labels). */
export function iconLabel(key: BuiltinIconKey): string {
  return key.charAt(0).toUpperCase() + key.slice(1);
}

/** Default built-in icon for every `ItemCategory`. */
export const DEFAULT_CATEGORY_ICON: Record<ItemCategory, BuiltinIconKey> = {
  weapon: 'sword',
  armor: 'armor',
  shield: 'shield',
  gear: 'bag',
  spell: 'sparkles',
  feature: 'star',
  feat: 'crown',
  infusion: 'gem',
  monster: 'skull',
  background: 'scroll',
  species: 'user',
};

/** Default icon key for a category string (unknown categories fall back to `star`). */
export function defaultIconForCategory(category?: string): BuiltinIconKey {
  if (category && category in DEFAULT_CATEGORY_ICON) {
    return DEFAULT_CATEGORY_ICON[category as ItemCategory];
  }
  return 'star';
}

const DAMAGE_ICON: ReadonlyArray<[RegExp, BuiltinIconKey]> = [
  [/\bfire\b|\bradiant\b/i, 'flame'],
  [/\blightning\b|\bthunder\b/i, 'bolt'],
  [/\bcold\b|\bice\b/i, 'snowflake'],
  [/\bnecrotic\b/i, 'skull'],
  [/\bpoison\b|\bacid\b/i, 'droplet'],
  [/\bhealing\b/i, 'heart'],
];

const WEAPON_NAME_ICON: ReadonlyArray<[RegExp, BuiltinIconKey]> = [
  [/bow\b|\bsling\b|\bdart\b|\bblowgun\b/i, 'bow'],
  [/axe\b|\bhalberd\b|\bglaive\b/i, 'axe'],
  [/dagger\b|\bknife\b/i, 'dagger'],
  [/hammer\b|\bmaul\b|\bmace\b|\bflail\b|\bmorningstar\b|\bclub\b/i, 'hammer'],
  [/staff\b|\bspear\b|\bpike\b|\btrident\b|\blance\b/i, 'staff'],
];

const GEAR_NAME_ICON: ReadonlyArray<[RegExp, BuiltinIconKey]> = [
  [/\bpotion\b|\belixir\b|\bflask\b|\bvial\b|\bacid\b|\balchemist/i, 'potion'],
  [/\bscroll\b|\bparchment\b|\bletter\b|\bmap\b/i, 'scroll'],
  [/\bwand\b|\brod\b/i, 'wand'],
  [/\bstaff\b/i, 'staff'],
  [/\bring\b|\bsignet\b/i, 'ring'],
  [/\bbook\b|\btome\b|\bmanual\b|\bgrimoire\b|\bjournal\b|\blibram\b/i, 'book'],
  [/\bcoin\b|\bgold\b|\bgem\b|\bjewel\b|\bnecklace\b|\bamulet\b|\bpendant\b/i, 'gem'],
  [/\blute\b|\bflute\b|\bdrum\b|\bhorn\b|\bharp\b|\blyre\b|\bbagpipe/i, 'instrument'],
  [/\btool\b|\bkit\b|\bthieves\b|\bhammer\b|\bcrowbar\b/i, 'tool'],
  [/\bkey\b|\block\b/i, 'key'],
  [/\bcompass\b|\bspyglass\b|\blantern\b|\btorch\b/i, 'compass'],
];

const CREATURE_ICON: ReadonlyArray<[RegExp, BuiltinIconKey]> = [
  [/\bdragon\b/i, 'dragon'],
  [/\bundead\b|\bspirit\b|\bghost\b|\bwraith\b|\bspecter\b/i, 'ghost'],
  [/\bbeast\b|\bmonstrosity\b/i, 'beast'],
  [/\bplant\b|\bfey\b/i, 'leaf'],
  [/\bcelestial\b/i, 'sun'],
  [/\bfiend\b/i, 'flame'],
  [/\bconstruct\b|\booze\b/i, 'gem'],
  [/\bhumanoid\b|\bgiant\b/i, 'users'],
  [/\baberration\b/i, 'eye'],
];

type EntityIconHint = Pick<CompendiumEntity, 'category' | 'name'> & {
  icon?: string;
  weapon?: CompendiumEntity['weapon'];
  activities?: CompendiumEntity['activities'];
  monsterMeta?: CompendiumEntity['monsterMeta'];
  entries?: string[];
};

/**
 * Picks a smart built-in SVG icon key for any entity based on its category, damage type, weapon kind,
 * creature type, or name. Zero extra fields required in JSON.
 */
export function defaultIconForEntity(entity: EntityIconHint): BuiltinIconKey {
  const cat = entity.category;
  const name = entity.name ?? '';

  if (cat === 'weapon') {
    if (entity.weapon?.ranged) return 'bow';
    for (const [re, key] of WEAPON_NAME_ICON) if (re.test(name)) return key;
    return 'sword';
  }

  if (cat === 'spell') {
    const acts = entity.activities ?? [];
    if (acts.some((a) => a.type === 'heal')) return 'heart';
    const dmgTypes = acts.map((a) => a.damageType ?? '').join(' ');
    for (const [re, key] of DAMAGE_ICON) if (re.test(dmgTypes)) return key;
    const text = `${name} ${(entity.entries ?? [])[0] ?? ''}`;
    if (/\bheal\b|\brestore\b|\bcure\b/i.test(text)) return 'heart';
    if (/\bfire\b|\bflame\b|\bhell\b/i.test(name)) return 'flame';
    if (/\blightning\b|\bthunder\b|\bstorm\b|\bshock\b/i.test(name)) return 'bolt';
    if (/\bfrost\b|\bice\b|\bcold\b|\bchill\b|\bsnow\b/i.test(name)) return 'snowflake';
    if (/\bshadow\b|\bdark\b|\bmoon\b|\bnight\b/i.test(name)) return 'moon';
    if (/\bsun\b|\blight\b|\bdaylight\b|\bradiant\b/i.test(name)) return 'sun';
    if (/\beye\b|\bsee\b|\bdetect\b|\bclairvoy/i.test(name)) return 'eye';
    return 'sparkles';
  }

  if (cat === 'monster') {
    const type = `${entity.monsterMeta?.creatureType ?? ''} ${name}`;
    for (const [re, key] of CREATURE_ICON) if (re.test(type)) return key;
    return 'skull';
  }

  if (cat === 'gear') {
    for (const [re, key] of GEAR_NAME_ICON) if (re.test(name)) return key;
    return 'bag';
  }

  return DEFAULT_CATEGORY_ICON[cat] ?? 'star';
}
