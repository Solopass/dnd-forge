// Simulator-only stand-in for `src/engine/custom-content-loader` (wired by a Vite alias in run.ts). The store upserts the
// whole SRD on every mount; a fight only needs its own monsters, so the store gets just those. Party sheets are built from
// the full library before that (see party.ts).
import { loadCustomRepoEntities as loadAll } from '../../../src/engine/custom-content-loader.ts';
import { BUILTIN_CONTENT_PACKS } from '../../../src/engine/srd-packs';
import type { CompendiumEntity } from '../../../src/types/compendium';

export * from '../../../src/engine/custom-content-loader.ts';

const wanted = new Set<string>();

/** Monster names the next mounts need. */
export function needMonsters(names: readonly string[]): void {
  wanted.clear();
  for (const n of names) wanted.add(n);
}

/**
 * The JSON Imp's sting is piercing only (its poison needs a save) and wins over the hand-made twin, so that mix is fought through a
 * renamed copy of the hand-made Imp (piercing + poison).
 */
const MIXED = 'Mixed Imp';

export async function loadFullLibrary(): Promise<CompendiumEntity[]> {
  const imp = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).find((e) => e.name === 'Imp');
  const all = await loadAll();
  return imp ? [...all, { ...imp, id: 'sim-mob-mixed-imp', name: MIXED }] : all;
}

export async function loadCustomRepoEntities(): Promise<CompendiumEntity[]> {
  return (await loadFullLibrary()).filter((e) => e.category === 'monster' && wanted.has(e.name));
}
