import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { useSheetStore } from '../useSheetStore';
import { SEED_CHARACTER, SEED_ENCOUNTER } from '../seed';
import { db, DndForgeDatabase } from '../../storage/db';
import { expectedCompendiumSize } from './compendiumReady';
import { useSlimCompendium } from './test-compendium';

/** Shared setup for store-level tests: a fresh fake-indexeddb, the store hook, and its startup load finished. */
export async function setupStore() {
  const size = await expectedCompendiumSize();
  const hook = renderHook(() => useSheetStore(SEED_CHARACTER, SEED_ENCOUNTER));
  await waitFor(
    async () => {
      expect(await db.compendium.count()).toBe(size);
      expect(hook.result.current.compendium.length).toBe(size);
      expect(hook.result.current.encounterList.length).toBeGreaterThan(0);
    },
    { timeout: 20_000 }
  );
  return hook;
}

export type StoreHook = Awaited<ReturnType<typeof setupStore>>;

/**
 * Mounts a second store hook sharing the test fake-indexeddb (e.g. host + player in one test).
 * Call `clearSharedPacks: true` before joining if the player should behave like an empty second browser.
 */
export async function setupSecondStore(opts?: { clearSharedPacks?: boolean }): Promise<StoreHook> {
  if (opts?.clearSharedPacks) await db.packs.clear();
  const hook = renderHook(() => useSheetStore(SEED_CHARACTER, SEED_ENCOUNTER));
  const size = await db.compendium.count();
  await waitFor(() => expect(hook.result.current.compendium.length).toBe(size), { timeout: 20_000 });
  return hook;
}

let isolatedDbSeq = 0;
const isolatedDbs: DndForgeDatabase[] = [];

/**
 * Opens an isolated Dexie database with a unique name (automatically deleted in `useFreshDatabase` afterEach).
 * Useful for tests that verify storage isolation without touching the shared singleton `db`.
 */
export async function createIsolatedDatabase(label = 'isolated'): Promise<DndForgeDatabase> {
  isolatedDbSeq += 1;
  const instance = new DndForgeDatabase(`dnd-forge-test-${label}-${Date.now()}-${isolatedDbSeq}`);
  await instance.open();
  isolatedDbs.push(instance);
  return instance;
}

/**
 * Mounts a full `useSheetStore` hook bound to its own isolated IndexedDB database instance
 * (automatically deleted in `useFreshDatabase` afterEach). Writes in this store never leak into
 * the default singleton `db` or another isolated store.
 */
export async function setupIsolatedStore(label = 'isolated-store'): Promise<{ hook: StoreHook; db: DndForgeDatabase }> {
  const isolatedDb = await createIsolatedDatabase(label);
  const hook = renderHook(() => useSheetStore(SEED_CHARACTER, SEED_ENCOUNTER, { db: isolatedDb }));
  await waitFor(() => expect(hook.result.current.startupDone).toBe(true), { timeout: 20_000 });
  return { hook, db: isolatedDb };
}

export function logTexts(h: StoreHook): string[] {
  return h.result.current.consoleLines.map((l) => l.text);
}

/** Registers the beforeEach/afterEach that reset the database and storage around every test. */
export function useFreshDatabase() {
  vi.setConfig({ testTimeout: 30_000 });
  useSlimCompendium();
  beforeEach(async () => {
    localStorage.setItem('sidereroll-free5e-autosynced', '1');
    localStorage.setItem('sidereroll-first-run-done', '1');
    await db.delete();
    await db.open();
  });
  afterEach(async () => {
    cleanup();
    await db.transaction('rw', db.tables, () => undefined);
    while (isolatedDbs.length > 0) {
      const extra = isolatedDbs.pop()!;
      await extra.transaction('rw', extra.tables, () => undefined).catch(() => undefined);
      await extra.delete();
    }
    localStorage.clear();
    vi.restoreAllMocks();
  });
}
