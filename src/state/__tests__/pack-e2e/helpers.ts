import { expect } from 'vitest';
import { act } from '@testing-library/react';
import type { StoreHook } from '../storeHarness';
import { stubGitHub, type FakeRepo } from '../../../engine/__tests__/fakeGithub';
import type { ResolvedActivity } from '../../../types/character';
import { CLASS_NAME, PACK_ID, PACK_KEY, PACK_OWNER, PACK_REPO, SUBCLASS_NAME, everythingPackV1 } from '../fixtures/everything-pack';

export async function stage(run: () => Promise<{ ok: boolean }>) {
  let res: { ok: boolean } | undefined;
  await act(async () => {
    res = await run();
  });
  expect(res?.ok).toBe(true);
}

export async function confirm(h: StoreHook) {
  expect(h.result.current.pendingImport).not.toBeNull();
  await act(async () => {
    await h.result.current.confirmPendingImport();
  });
  expect(h.result.current.pendingImport).toBeNull();
}

/** Installs the everything pack through the mocked GitHub; returns the repo map so a test can move it to v2. */
export async function installEverythingPack(h: StoreHook): Promise<Record<string, FakeRepo>> {
  const repos: Record<string, FakeRepo> = { [PACK_KEY]: everythingPackV1() };
  stubGitHub(repos);
  await stage(() => h.result.current.installPack({ owner: PACK_OWNER, repo: PACK_REPO }));
  await confirm(h);
  return repos;
}

export const packEntities = (h: StoreHook) => h.result.current.compendium.filter((e) => e.packId === PACK_ID);

export const packEntity = (h: StoreHook, name: string) => {
  const found = packEntities(h).find((e) => e.name === name);
  if (!found) throw new Error(`pack entity "${name}" not found`);
  return found;
};

export const sheetActivity = (h: StoreHook, name: string): ResolvedActivity => {
  const found = Object.values(h.result.current.resolvedSheet.actionsByEconomy)
    .flat()
    .find((a: ResolvedActivity) => a.name === name);
  if (!found) throw new Error(`sheet activity "${name}" not found`);
  return found;
};

export const STORM_ABILITIES = { str: 10, dex: 14, con: 12, int: 10, wis: 10, cha: 16 } as const;

/** A level 3 Stormcaller (Eye of the Gale) made the way the New Character dialog makes one. */
export async function createStormcaller(h: StoreHook, extraEntityIds: string[] = [], level = 3) {
  await act(async () => {
    await h.result.current.createCharacterFromPreset({
      name: 'Test Stormcaller',
      className: CLASS_NAME,
      subclassName: SUBCLASS_NAME,
      level,
      speciesName: 'Human',
      backgroundName: 'Sailor',
      ruleset: '2014',
      baseAbilities: { ...STORM_ABILITIES },
      extraEntityIds,
    });
  });
  expect(h.result.current.rawChar.name).toBe('Test Stormcaller');
}

/** The newest roll card with this label (the console is newest first). */
export const lastCard = (h: StoreHook, label: string) => h.result.current.consoleLines.find((l) => l.card?.label === label);
