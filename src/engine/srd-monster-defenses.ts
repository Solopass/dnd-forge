import type { MonsterStatMeta } from '../types/compendium';

/**
 * Damage defences of the hand-made monsters, as their SRD 5.1 JSON copies list them. The two fold into one entry and the
 * hand-made one is usually shown, so without these a Skeleton took normal damage from a mace. Only plain damage types:
 * "from nonmagical weapons" lines are left out (the app cannot tell a magic weapon).
 */
const HAND_MONSTER_DEFENSES: Record<string, Pick<MonsterStatMeta, 'resistances' | 'immunities' | 'vulnerabilities'>> = {
  'srd-mob-skeleton': { immunities: ['poison'], vulnerabilities: ['bludgeoning'] },
  'srd-mob-zombie': { immunities: ['poison'] },
  'srd-mob-mimic': { immunities: ['acid'] },
  'srd-mob-ghoul': { immunities: ['poison'] },
  'srd-mob-gargoyle': { immunities: ['poison'] },
  'srd-mob-wight': { resistances: ['necrotic'], immunities: ['poison'] },
  'srd-mob-imp': { resistances: ['cold'] },
  'srd-mob-specter': { resistances: ['acid', 'cold', 'fire', 'lightning', 'thunder'] },
  'srd-mob-ghost': { resistances: ['acid', 'fire', 'lightning', 'thunder'] },
  'srd-mob-wraith': { resistances: ['acid', 'cold', 'fire', 'lightning', 'thunder'] },
  'srd-mob-balor': { resistances: ['cold', 'lightning'] },
};

/** A hand-made entry's own lists plus the ones above. */
export function withDefenses(id: string, meta: MonsterStatMeta): MonsterStatMeta {
  const add = HAND_MONSTER_DEFENSES[id];
  if (!add) return meta;
  const out = { ...meta };
  for (const key of ['resistances', 'immunities', 'vulnerabilities'] as const) {
    const extra = add[key];
    if (extra) out[key] = [...new Set([...(meta[key] ?? []), ...extra])];
  }
  return out;
}
