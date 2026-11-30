// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  backupAgeStatus,
  backupBannerKind,
  backupAgeText,
  backupDue,
  backupFileName,
  filesToPrune,
  isRebuildableEntity,
  slimBundle,
} from '../backup-policy';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';
import { loadCustomRepoEntities } from '../custom-content-loader';
import { db, exportFullBundle, importBackupBundle, saveCampaign, upsertCompendiumEntities } from '../../storage/db';
import { setupStore, useFreshDatabase } from '../../state/__tests__/storeHarness';
import type { CompendiumEntity } from '../../types/compendium';

const ent = (over: Partial<CompendiumEntity>): CompendiumEntity => ({
  id: 'x',
  name: 'X',
  category: 'spell',
  source: 'Mine',
  ruleset: '2014',
  entries: [],
  activities: [],
  ...over,
});

const H = 60 * 60 * 1000;
const D = 24 * H;

describe('backup file names and pruning', () => {
  it('names one file per local day', () => {
    expect(backupFileName(new Date(2026, 10, 5, 23, 59))).toBe('sidereroll-backup-2026-11-05.json');
  });

  it('prunes only old sidereroll backups, never other files', () => {
    const now = new Date(2026, 10, 30, 12);
    const names = [
      'sidereroll-backup-2026-11-30.json',
      'sidereroll-backup-2026-11-17.json', // 13 days: kept
      'sidereroll-backup-2026-11-16.json', // 14 days: pruned
      'sidereroll-backup-2025-01-01.json',
      'sidereroll-before-restore-123.json',
      'notes.txt',
      'sidereroll-backup-2020-01-01.json.bak',
    ];
    expect(filesToPrune(names, now, 14)).toEqual(['sidereroll-backup-2026-11-16.json', 'sidereroll-backup-2025-01-01.json']);
  });
});

describe('backupDue', () => {
  const now = 100 * D;
  it('is false when nothing changed', () => {
    expect(backupDue({ lastAt: null, lastChangeAt: null, now, leaving: true })).toBe(false);
    expect(backupDue({ lastAt: now - 3 * D, lastChangeAt: null, now })).toBe(false);
  });
  it('is true on the first change when never backed up', () => {
    expect(backupDue({ lastAt: null, lastChangeAt: now - 1000, now })).toBe(true);
  });
  it('is true when the last backup is over 24 h old', () => {
    expect(backupDue({ lastAt: now - 25 * H, lastChangeAt: now - 1000, now })).toBe(true);
    expect(backupDue({ lastAt: now - 23 * H, lastChangeAt: now - 1000, now })).toBe(false);
  });
  it('on leaving needs at least 10 minutes of changes', () => {
    expect(backupDue({ lastAt: now - 2 * H, lastChangeAt: now - 5 * 60_000, now, leaving: true })).toBe(false);
    expect(backupDue({ lastAt: now - 2 * H, lastChangeAt: now - 11 * 60_000, now, leaving: true })).toBe(true);
    expect(backupDue({ lastAt: now - 2 * H, lastChangeAt: now - 11 * 60_000, now })).toBe(false);
  });
});

describe('backupAgeStatus / text', () => {
  const now = 100 * D;
  it('classifies the age', () => {
    expect(backupAgeStatus(null, now)).toBe('never');
    expect(backupAgeStatus(now - 6 * D, now)).toBe('ok');
    expect(backupAgeStatus(now - 8 * D, now)).toBe('stale');
  });
  it('words it', () => {
    expect(backupAgeText(null, now)).toBe('never');
    expect(backupAgeText(now - 30_000, now)).toBe('just now');
    expect(backupAgeText(now - 2 * H, now)).toBe('2h ago');
    expect(backupAgeText(now - 3 * D, now)).toBe('3 days ago');
  });
});

describe('slimBundle', () => {
  const bundle = {
    compendium: [
      ent({ id: 'srd-a', source: 'SRD 5.1', ruleset: '2014' }),
      ent({ id: 'srd24-b', source: 'SRD 5.2', ruleset: '2024' }),
      ent({ id: 'free5e-c', source: 'Free5e', packId: 'free5e' }),
      ent({ id: 'home-1', source: 'Homebrew' }),
      ent({ id: 'mypack:thing', source: 'Pack', packId: 'mypack' }),
    ],
    keep: 1,
  };
  it('drops rebuildable rows and keeps homebrew and pack entities', () => {
    const slim = slimBundle(bundle);
    expect(slim.compendium.map((e) => e.id)).toEqual(['home-1', 'mypack:thing']);
    expect(slim.keep).toBe(1);
    expect(isRebuildableEntity(bundle.compendium[0]!)).toBe(true);
  });
  it('full keeps everything', () => {
    expect(slimBundle(bundle, { full: true }).compendium).toHaveLength(5);
  });
});

describe('slim bundle round trip', () => {
  useFreshDatabase();
  it('replace-restores user data and the built-ins come back from the startup content', async () => {
    const hook = await setupStore();
    const homebrew = ent({ id: 'homebrew-test-spell', name: 'Homebrew Test Spell', source: 'Homebrew' });
    await upsertCompendiumEntities([homebrew]);
    await saveCampaign({ ...hook.result.current.campaign, id: 'camp-rt', name: 'Round Trip Campaign' });

    const before = await exportFullBundle();
    const slim = slimBundle(before);
    expect(slim.compendium.length).toBeLessThan(before.compendium.length / 10);
    const charsBefore = [...before.characters].sort((a, b) => a.id.localeCompare(b.id));
    const campsBefore = [...(before.campaigns ?? [])].sort((a, b) => a.id.localeCompare(b.id));

    // what restore does: replace, then the same built-in load the app runs on start
    await importBackupBundle(JSON.parse(JSON.stringify(slim)), 'replace');
    await upsertCompendiumEntities([...BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities), ...(await loadCustomRepoEntities())]);

    const after = await exportFullBundle();
    expect([...after.characters].sort((a, b) => a.id.localeCompare(b.id))).toEqual(charsBefore);
    expect([...(after.campaigns ?? [])].sort((a, b) => a.id.localeCompare(b.id))).toEqual(campsBefore);
    expect(after.compendium.find((e) => e.id === 'homebrew-test-spell')?.name).toBe('Homebrew Test Spell');
    expect(after.compendium.some((e) => e.source.startsWith('SRD'))).toBe(true);
    expect(await db.compendium.count()).toBe(before.compendium.length);
  });
});

describe('backupBannerKind', () => {
  const now = 1000 * D;
  const base = { ready: true, lastAt: null, folderNeedsClick: false, firstSeenAt: now - 2 * H, snoozedUntil: null, now };
  it('shows nothing until the saved status is read', () => {
    expect(backupBannerKind({ ...base, ready: false })).toBeNull();
  });
  it('is quiet for 30 minutes on a new install, then nags about "never"', () => {
    expect(backupBannerKind({ ...base, firstSeenAt: now - 10 * 60_000 })).toBeNull();
    expect(backupBannerKind(base)).toBe('never');
  });
  it('shows stale after a week and nothing for a fresh backup', () => {
    expect(backupBannerKind({ ...base, lastAt: now - 8 * D })).toBe('stale');
    expect(backupBannerKind({ ...base, lastAt: now - 1 * D })).toBeNull();
  });
  it('asks for a click when the folder needs it, even with a fresh backup', () => {
    expect(backupBannerKind({ ...base, lastAt: now - 1 * H, folderNeedsClick: true })).toBe('resume');
  });
  it('stays hidden while snoozed', () => {
    expect(backupBannerKind({ ...base, snoozedUntil: now + H })).toBeNull();
    expect(backupBannerKind({ ...base, snoozedUntil: now - H })).toBe('never');
  });
});
