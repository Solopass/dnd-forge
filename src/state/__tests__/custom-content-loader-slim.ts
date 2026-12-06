// Test-only stand-in for `src/engine/custom-content-loader`, wired in by an alias in vitest.config.ts
// (`vi.mock` has no effect when Vitest runs under Bun here). It re-exports the real module and
// only replaces `loadCustomRepoEntities`, which returns the slim set while slim mode is on
// (see test-compendium.ts). With slim mode off it is the real loader.
import { loadCustomRepoEntities as loadAll } from '../../engine/custom-content-loader.ts';
import { slimCompendiumActive, TEST_COMPENDIUM_IDS } from './test-compendium';
import type { CompendiumEntity } from '../../types/compendium';

export * from '../../engine/custom-content-loader.ts';

export async function loadCustomRepoEntities(): Promise<CompendiumEntity[]> {
  const all = await loadAll();
  return slimCompendiumActive() ? all.filter((e) => TEST_COMPENDIUM_IDS.has(e.id)) : all;
}
