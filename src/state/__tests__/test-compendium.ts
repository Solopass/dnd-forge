/**
 * Slim compendium for store/App tests.
 *
 * Every store test starts from a fresh fake IndexedDB, and the startup load then writes the whole SRD
 * (~4,000 entries) into it again, which costs RAM and time in every worker. Most tests only need a few
 * creatures, spells and items, so while "slim" mode is on, `loadCustomRepoEntities()` returns only the
 * entries listed in `TEST_COMPENDIUM_IDS` (a Vite alias in vitest.config.ts routes the import to `custom-content-loader-slim.ts`).
 *
 * `useFreshDatabase()` switches slim mode on. A test file that really needs the whole library (counts,
 * cross-SRD duplicate detection, startup skip) calls `useFullCompendium()` at its top level.
 */

/** Ids kept from the real SRD loader (monsters `srd14-mob-*`, items `srd14-*`, spells, features). */
export const TEST_COMPENDIUM_IDS: ReadonlySet<string> = new Set<string>([
  'srd14-arm-chain-mail',
  'srd14-arm-shield',
  'srd14-ftr-fighting-style-defense',
  'srd14-ftr-fighting-style-defense-2',
  'srd14-ftr-fighting-style-defense-3',
  'srd14-gear-torch',
  'srd14-mi-gear-cloak-of-protection',
  'srd14-mi-gear-potion-of-healing',
  'srd14-mi-gear-potion-of-healing-2',
  'srd14-mi-gear-ring-of-protection',
  'srd14-mob-bandit',
  'srd14-mob-giant-rat',
  'srd14-mob-goblin',
  'srd14-mob-ogre',
  'srd14-mob-wolf',
  'srd14-spl-acid-arrow',
  'srd14-spl-bless',
  'srd14-spl-cure-wounds',
  'srd14-spl-fire-bolt',
  'srd14-spl-fireball',
  'srd14-spl-mage-hand',
  'srd14-spl-magic-missile',
  'srd14-spl-shield',
  'srd14-wpn-dagger',
  'srd14-wpn-handaxe',
  'srd14-wpn-javelin',
  'srd14-wpn-longsword',
  'srd14-wpn-shortbow',
  'srd24-gear-longsword',
  'srd24-gear-potion-of-healing',
  'srd24-gear-torch',
  'srd24-mi-gear-cloak-of-protection',
  'srd24-mi-gear-ring-of-protection',
  'srd24-mob-bandit',
  'srd24-mob-giant-rat',
  'srd24-mob-ogre',
  'srd24-mob-wolf',
  'srd24-spl-acid-arrow',
  'srd24-spl-bless',
  'srd24-spl-cure-wounds',
  'srd24-spl-fire-bolt',
  'srd24-spl-fireball',
  'srd24-spl-mage-hand',
  'srd24-spl-magic-missile',
  'srd24-spl-shield',
]);

type SlimState = { slim: boolean; forceFull: boolean };
const KEY = '__sidereroll_slim_compendium__';
function state(): SlimState {
  const g = globalThis as unknown as Record<string, SlimState | undefined>;
  return (g[KEY] ??= { slim: false, forceFull: false });
}

/** Turns slim mode on (unless the file opted out with `useFullCompendium`). Called by `useFreshDatabase`. */
export function useSlimCompendium(): void {
  state().slim = true;
}

/** Opt-out: this test file loads the complete SRD library. Call at the top level of the test file. */
export function useFullCompendium(): void {
  state().forceFull = true;
}

export function slimCompendiumActive(): boolean {
  const s = state();
  return s.slim && !s.forceFull;
}
