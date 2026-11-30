// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { act, waitFor } from '@testing-library/react';
import { setupStore, useFreshDatabase, logTexts } from './storeHarness';
import { db, exportFullBundle, saveCampaign, upsertCompendiumEntities } from '../../storage/db';
import { pendingChangeSince } from '../../storage/change-tracker';
import type { CompendiumEntity } from '../../types/compendium';

useFreshDatabase();

const homebrew = (id: string): CompendiumEntity => ({
  id,
  name: `Homebrew ${id}`,
  category: 'spell',
  source: 'Homebrew',
  ruleset: '2014',
  entries: ['text'],
  activities: [],
});

describe('backup slice', () => {
  it('Back up now without a folder downloads a slim file and records it', async () => {
    const clicks: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push(this.download);
    });
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const h = await setupStore();
    await act(async () => {
      await h.result.current.runBackupNow('manual');
    });
    expect(clicks).toHaveLength(1);
    expect(clicks[0]).toMatch(/^sidereroll-backup-\d{4}-\d{2}-\d{2}\.json$/);
    expect(h.result.current.backupStatus.target).toBe('download');
    expect(h.result.current.backupStatus.lastAt).not.toBeNull();
    expect(pendingChangeSince()).toBeNull();
  });

  it('auto backups never download when there is no folder', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const h = await setupStore();
    let res: { ok: boolean } | undefined;
    await act(async () => {
      res = await h.result.current.runBackupNow('auto');
    });
    expect(res?.ok).toBe(false);
    expect(click).not.toHaveBeenCalled();
  });

  it('replace-restore swaps the data, keeps built-ins and saves a safety backup first', async () => {
    const files: Array<{ name: string; json: string }> = [];
    let lastBlob: Blob | undefined;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      files.push({ name: this.download, json: '' });
    });
    URL.createObjectURL = vi.fn((b: Blob | MediaSource) => {
      lastBlob = b as Blob;
      return 'blob:x';
    });
    URL.revokeObjectURL = vi.fn();

    const h = await setupStore();
    await upsertCompendiumEntities([homebrew('hb-one')]);
    await saveCampaign({ ...h.result.current.campaign, id: 'camp-keep', name: 'Keep Me' });
    const slimJson = JSON.stringify({
      ...(await exportFullBundle()),
      compendium: [homebrew('hb-one')],
    });

    // change things after the backup was taken
    await upsertCompendiumEntities([homebrew('hb-two')]);
    await db.campaigns.delete('camp-keep');

    let res: { ok: boolean; error?: string } | undefined;
    await act(async () => {
      res = await h.result.current.restoreBackupReplace(slimJson);
    });
    expect(res?.ok, res?.error).toBe(true);
    // safety backup: the first download is the "before-restore" file and holds what existed before (hb-two)
    expect(files[0]?.name).toMatch(/^sidereroll-before-restore-\d+\.json$/);
    expect(lastBlob).toBeDefined();
    const safetyText = await new Promise<string>((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.readAsText(lastBlob!);
    });
    expect(safetyText).toContain('hb-two');

    await waitFor(() => expect(h.result.current.campaignList.some((c) => c.id === 'camp-keep')).toBe(true));
    expect(await db.compendium.get('hb-one')).toBeDefined();
    expect(await db.compendium.get('hb-two')).toBeUndefined();
    expect((await db.compendium.toArray()).some((e) => e.source.startsWith('SRD'))).toBe(true);
    expect(h.result.current.compendium.some((e) => e.id === 'hb-one')).toBe(true);
    expect(logTexts(h).some((t) => t.startsWith('Restored '))).toBe(true);
  });

  it('refuses a file that is not a backup, without touching data', async () => {
    const h = await setupStore();
    const before = await db.characters.count();
    let res: { ok: boolean; error?: string } | undefined;
    await act(async () => {
      res = await h.result.current.restoreBackupReplace('{"hello":1}');
    });
    expect(res?.ok).toBe(false);
    await act(async () => {
      res = await h.result.current.restoreBackupReplace('not json');
    });
    expect(res?.ok).toBe(false);
    expect(await db.characters.count()).toBe(before);
  });
});
