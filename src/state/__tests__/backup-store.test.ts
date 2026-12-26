// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, waitFor } from '@testing-library/react';
import { setupStore, useFreshDatabase, logTexts } from './storeHarness';
import { db, exportFullBundle, saveCampaign, upsertCompendiumEntities } from '../../storage/db';
import { pendingChangeSince } from '../../storage/change-tracker';
import type { CompendiumEntity } from '../../types/compendium';

useFreshDatabase();
afterEach(() => vi.unstubAllGlobals());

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

  it('"Include replays" decides whether a backup carries replay frames', async () => {
    let lastBlob: Blob | undefined;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    URL.createObjectURL = vi.fn((b: Blob | MediaSource) => {
      lastBlob = b as Blob;
      return 'blob:x';
    });
    URL.revokeObjectURL = vi.fn();
    const readLast = () =>
      new Promise<string>((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.readAsText(lastBlob!);
      });
    const h = await setupStore();
    expect(h.result.current.backupStatus.includeReplays).toBe(true);
    await db.replayFrames.add({ sessionId: 's1', campaignId: 'c1', timestamp: 1, kind: 'key', data: { id: 'e1' } as never });
    await act(async () => {
      await h.result.current.runBackupNow('manual');
    });
    expect(JSON.parse(await readLast()).replayFrames).toHaveLength(1);

    await act(async () => {
      await h.result.current.setIncludeReplays(false);
    });
    expect(h.result.current.backupStatus.includeReplays).toBe(false);
    await act(async () => {
      await h.result.current.runBackupNow('manual');
    });
    expect(JSON.parse(await readLast()).replayFrames).toBeUndefined();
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

  it('always includes replays in before-restore safety backups even when includeReplays is false', async () => {
    let lastBlob: Blob | undefined;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    URL.createObjectURL = vi.fn((b: Blob | MediaSource) => {
      lastBlob = b as Blob;
      return 'blob:x';
    });
    URL.revokeObjectURL = vi.fn();

    const h = await setupStore();
    await db.replayFrames.add({ sessionId: 's1', campaignId: 'c1', timestamp: 1, kind: 'key', data: { id: 'e1' } as never });
    await act(async () => {
      await h.result.current.setIncludeReplays(false);
    });
    expect(h.result.current.backupStatus.includeReplays).toBe(false);

    const incoming = JSON.stringify({
      ...(await exportFullBundle()),
      replayFrames: [{ sessionId: 's2', campaignId: 'c1', timestamp: 2, kind: 'key', data: { id: 'e2' } }],
    });
    await act(async () => {
      const res = await h.result.current.restoreBackupReplace(incoming);
      expect(res.ok).toBe(true);
    });
    const safetyText = await new Promise<string>((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.readAsText(lastBlob!);
    });
    expect(JSON.parse(safetyText).replayFrames).toHaveLength(1);
  });

  it('rejects replace-restore when characters contains only malformed objects', async () => {
    const h = await setupStore();
    const before = await db.characters.count();
    let res: { ok: boolean; error?: string } | undefined;
    await act(async () => {
      res = await h.result.current.restoreBackupReplace(
        JSON.stringify({ app: 'dnd-forge', schemaVersion: 8, characters: [{}] })
      );
    });
    expect(res?.ok).toBe(false);
    expect(res?.error).toMatch(/no valid characters/i);
    expect(await db.characters.count()).toBe(before);
  });
});

describe('optional private GitHub backup', () => {
  function stubRepo(isPrivate: boolean) {
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ method, url, ...(typeof init?.body === 'string' ? { body: init.body } : {}) });
      if (url === 'https://api.github.com/repos/me/vault') {
        return new Response(JSON.stringify({ private: isPrivate, default_branch: 'trunk' }), { status: 200 });
      }
      if (url.startsWith('https://api.github.com/repos/me/vault/contents/backups/sidereroll-backup.json')) {
        if (method === 'PUT') return new Response(JSON.stringify({ content: { html_url: 'https://github.com/me/vault/blob/trunk/x' } }), { status: 201 });
        return new Response('Not Found', { status: 404 });
      }
      return new Response('?', { status: 500 });
    });
    return calls;
  }

  async function backupWithRepo(isPrivate: boolean) {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    localStorage.setItem('sidereroll-github-pat', 'ghp_test_token');
    const calls = stubRepo(isPrivate);
    const h = await setupStore();
    await act(async () => {
      expect((await h.result.current.setGithubBackupRepo('https://github.com/me/vault')).ok).toBe(true);
    });
    expect(h.result.current.backupStatus.githubRepo).toBe('me/vault');
    await act(async () => {
      await h.result.current.runBackupNow('manual');
    });
    return { h, calls };
  }

  it('pushes the slim bundle to a private repo', async () => {
    const { h, calls } = await backupWithRepo(true);
    const put = calls.find((c) => c.method === 'PUT');
    expect(put).toBeDefined();
    expect(JSON.parse(put!.body!).branch).toBe('trunk');
    expect(h.result.current.backupStatus.githubLastAt).not.toBeNull();
    expect(h.result.current.backupStatus.githubError).toBeNull();
  });

  it('refuses a public repo and pushes nothing, but the local backup still succeeds', async () => {
    const { h, calls } = await backupWithRepo(false);
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    expect(h.result.current.backupStatus.githubError).toMatch(/not a private repo/);
    expect(h.result.current.backupStatus.lastAt).not.toBeNull();
  });

  it('rejects a repo name that is not owner/repo and can be cleared', async () => {
    const h = await setupStore();
    await act(async () => {
      expect((await h.result.current.setGithubBackupRepo('nonsense')).ok).toBe(false);
      await h.result.current.setGithubBackupRepo('me/vault');
      await h.result.current.setGithubBackupRepo('');
    });
    expect(h.result.current.backupStatus.githubRepo).toBe('');
  });
});
