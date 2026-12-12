/** Mounts the app's real store (`useSheetStore`) with no UI. Needs a DOM and an IndexedDB (jsdom + fake-indexeddb). */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useSheetStore } from '../../../src/state/useSheetStore';
import { db, saveCharacter } from '../../../src/storage/db';
import type { RawCharacterState } from '../../../src/types/character';
import type { CombatEncounterState } from '../../../src/types/combat';

export type Store = ReturnType<typeof useSheetStore>;

export interface Mounted {
  /** The latest store (actions are closures over the last render: read it again after every `run`). */
  get(): Store;
  /** Runs one store action and lets React render its effects, like one click in the app. */
  run<T>(action: (s: Store) => T | Promise<T>): Promise<T>;
  unmount(): Promise<void>;
}

const macrotask = () => new Promise<void>((r) => setTimeout(r, 0));

export async function mountStore(party: RawCharacterState[], encounter: CombatEncounterState): Promise<Mounted> {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const first = party[0];
  if (!first) throw new Error('the party is empty');
  await db.delete();
  await db.open();
  localStorage.clear();
  localStorage.setItem('sidereroll-free5e-autosynced', '1');
  localStorage.setItem('sidereroll-first-run-done', '1');
  localStorage.setItem('sidereroll-replay-auto', '0');
  localStorage.setItem('sidereroll-active-character', first.id);
  for (const c of party) await saveCharacter(structuredClone(c));

  let current: Store | null = null;
  const Probe = () => {
    current = useSheetStore(first, encounter);
    return null;
  };
  let root: Root | null = null;
  await act(async () => {
    root = createRoot(document.createElement('div'));
    root.render(createElement(Probe));
  });
  const get = (): Store => {
    if (!current) throw new Error('the store did not render');
    return current;
  };
  const started = performance.now();
  while (!(get().startupDone && get().compendium.length > 0 && party.every((p) => get().characterList.some((c) => c.id === p.id)))) {
    if (performance.now() - started > 30_000) throw new Error('the store did not finish its startup load within 30 s');
    await act(macrotask);
  }
  return {
    get,
    async run(action) {
      let out: unknown;
      await act(async () => {
        out = await action(get());
      });
      return out as never;
    },
    async unmount() {
      await act(async () => root?.unmount());
      // let writes that are still in flight finish before the next fight deletes the database
      await db.transaction('rw', db.tables, () => undefined);
    },
  };
}
