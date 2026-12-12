// Simulator-only stand-in for `src/engine/custom-content-loader` (wired by a Vite alias in run.ts). The store upserts the
// whole SRD on every mount; a fight only needs its own monsters, so the store gets just those. Party sheets are built from
// the full library before that (see party.ts).
import { loadCustomRepoEntities as loadAll } from '../../../src/engine/custom-content-loader.ts';
import type { CompendiumEntity } from '../../../src/types/compendium';

export * from '../../../src/engine/custom-content-loader.ts';

const wanted = new Set<string>();

/** Monster names the next mounts need. */
export function needMonsters(names: readonly string[]): void {
  wanted.clear();
  for (const n of names) wanted.add(n);
}

export async function loadCustomRepoEntities(): Promise<CompendiumEntity[]> {
  return (await loadAll()).filter((e) => e.category === 'monster' && wanted.has(e.name));
}

export const loadFullLibrary = loadAll;
