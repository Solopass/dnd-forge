// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { act } from '@testing-library/react';
import { db as defaultDb, exportFullBundle } from '../../storage/db';
import { setupIsolatedStore, useFreshDatabase } from './storeHarness';

useFreshDatabase();

describe('per-hook isolated IndexedDB injection (Horizon 5.3)', () => {
  it('keeps campaigns, characters, and compendium writes isolated across concurrent stores', async () => {
    const host = await setupIsolatedStore('host');
    const player = await setupIsolatedStore('player');

    expect(host.db.name).not.toBe(player.db.name);
    expect(host.db.name).not.toBe(defaultDb.name);

    await act(async () => {
      await host.hook.result.current.createCampaign('Host-Only Campaign', 'Eberron');
      await host.hook.result.current.createNewCharacter('Host-Only Hero');
      await host.hook.result.current.createHomebrewEntity(
        {
          id: 'hb-host-only-blade',
          name: 'Host-Only Sunblade',
          category: 'weapon',
          source: 'Homebrew',
          ruleset: '2024',
          entries: ['Glows only in the host database.'],
          activities: [],
        },
        false
      );
    });

    const hostCampaigns = await host.db.campaigns.toArray();
    const playerCampaigns = await player.db.campaigns.toArray();
    const defaultCampaigns = await defaultDb.campaigns.toArray();
    expect(hostCampaigns.some((c) => c.name === 'Host-Only Campaign')).toBe(true);
    expect(playerCampaigns.some((c) => c.name === 'Host-Only Campaign')).toBe(false);
    expect(defaultCampaigns.some((c) => c.name === 'Host-Only Campaign')).toBe(false);

    const hostChars = await host.db.characters.toArray();
    const playerChars = await player.db.characters.toArray();
    expect(hostChars.some((c) => c.name === 'Host-Only Hero')).toBe(true);
    expect(playerChars.some((c) => c.name === 'Host-Only Hero')).toBe(false);

    expect(await host.db.compendium.get('hb-host-only-blade')).toBeDefined();
    expect(await player.db.compendium.get('hb-host-only-blade')).toBeUndefined();
    expect(await defaultDb.compendium.get('hb-host-only-blade')).toBeUndefined();

    const hostBundle = await exportFullBundle({ includeReplays: false }, host.db);
    const playerBundle = await exportFullBundle({ includeReplays: false }, player.db);
    expect(hostBundle.compendium.some((e) => e.id === 'hb-host-only-blade')).toBe(true);
    expect(playerBundle.compendium.some((e) => e.id === 'hb-host-only-blade')).toBe(false);
  });
});
