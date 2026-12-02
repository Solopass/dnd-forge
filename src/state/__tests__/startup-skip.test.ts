// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_CONTENT_PACKS } from '../../engine/srd-packs';
import { db } from '../../storage/db';
import { renderHook, waitFor } from '@testing-library/react';
import { useSheetStore } from '../useSheetStore';
import { SEED_CHARACTER, SEED_ENCOUNTER } from '../seed';
import { setupStore, useFreshDatabase } from './storeHarness';

useFreshDatabase();
afterEach(() => vi.unstubAllEnvs());

const builtinId = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities)[0]!.id;

/** Ids passed to every compendium bulkPut while `fn` runs. */
async function putIdsDuring(fn: () => Promise<void>): Promise<Set<string>> {
  const ids = new Set<string>();
  const original = db.compendium.bulkPut.bind(db.compendium);
  vi.spyOn(db.compendium, 'bulkPut').mockImplementation(((items: { id: string }[], ...rest: unknown[]) => {
    for (const i of items) ids.add(i.id);
    return (original as (...a: unknown[]) => unknown)(items, ...rest);
  }) as unknown as typeof db.compendium.bulkPut);
  await fn();
  return ids;
}

describe('startup skips re-writing built-in content', () => {
  it('does not bulkPut built-in rows on a second start, and restores them if they are gone', async () => {
    vi.stubEnv('DEV', false);
    const first = await setupStore();
    first.unmount();

    const second = await putIdsDuring(async () => {
      const h = await setupStore();
      h.unmount();
    });
    expect(second.has(builtinId)).toBe(false);
    vi.restoreAllMocks();

    await db.compendium.clear();
    const third = await putIdsDuring(async () => {
      // the seed character's items are not re-added (it is already saved), so setupStore's exact count does not apply
      const h = renderHook(() => useSheetStore(SEED_CHARACTER, SEED_ENCOUNTER));
      await waitFor(async () => expect(await db.compendium.get(builtinId)).toBeDefined(), { timeout: 20_000 });
      h.unmount();
    });
    expect(third.has(builtinId)).toBe(true);
  });
});
