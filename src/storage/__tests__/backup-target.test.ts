// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  folderPermission,
  folderPickerSupported,
  pruneFolder,
  readBackupMeta,
  requestFolderPermission,
  saveBackupMeta,
  writeBackupToFolder,
  type BackupDirHandle,
} from '../backup-target';
import { markBackedUp, noteDataChanged, pendingChangeSince, resetChangeTracker } from '../change-tracker';
import { saveCharacter } from '../db';
import { SEED_CHARACTER } from '../../state/seed';

function fakeFolder(initial: Record<string, string> = {}, perm: PermissionState = 'granted') {
  const files = new Map(Object.entries(initial));
  const handle: BackupDirHandle = {
    kind: 'directory',
    name: 'Backups',
    queryPermission: async () => perm,
    requestPermission: async () => 'granted',
    getFileHandle: async (name) => ({
      createWritable: async () => {
        let buf = '';
        return {
          write: async (d: string) => {
            buf += d;
          },
          close: async () => {
            files.set(name, buf);
          },
        };
      },
    }),
    removeEntry: async (name) => {
      files.delete(name);
    },
    entries: async function* () {
      for (const name of files.keys()) yield [name, { kind: 'file' }] as [string, { kind: string }];
    },
  };
  return { handle, files };
}

describe('backup folder helpers', () => {
  it('writes a file and prunes only old sidereroll backups', async () => {
    const { handle, files } = fakeFolder({
      'sidereroll-backup-2026-01-01.json': 'old',
      'sidereroll-backup-2026-11-29.json': 'recent',
      'photo.png': 'keep me',
    });
    await writeBackupToFolder(handle, 'sidereroll-backup-2026-11-30.json', '{"a":1}');
    expect(files.get('sidereroll-backup-2026-11-30.json')).toBe('{"a":1}');
    const removed = await pruneFolder(handle, new Date(2026, 10, 30, 9), 14);
    expect(removed).toEqual(['sidereroll-backup-2026-01-01.json']);
    expect([...files.keys()].sort()).toEqual(['photo.png', 'sidereroll-backup-2026-11-29.json', 'sidereroll-backup-2026-11-30.json']);
  });

  it('reports and requests permission', async () => {
    const { handle } = fakeFolder({}, 'prompt');
    expect(await folderPermission(handle)).toBe('prompt');
    expect(await requestFolderPermission(handle)).toBe('granted');
  });

  it('has no folder picker in jsdom', () => {
    expect(folderPickerSupported()).toBe(false);
  });
});

describe('backup metadata', () => {
  it('merges patches and can clear the error', async () => {
    await saveBackupMeta({ lastBackupAt: 5, lastBackupTarget: 'download' });
    await saveBackupMeta({ lastError: 'boom' });
    expect(await readBackupMeta()).toMatchObject({ lastBackupAt: 5, lastBackupTarget: 'download', lastError: 'boom' });
    await saveBackupMeta({}, { clearError: true });
    const meta = await readBackupMeta();
    expect(meta.lastError).toBeUndefined();
    expect(meta.lastBackupAt).toBe(5);
  });
});

describe('change tracker', () => {
  beforeEach(() => resetChangeTracker());

  it('keeps the first change time and clears after a backup', () => {
    expect(pendingChangeSince()).toBeNull();
    noteDataChanged(100);
    noteDataChanged(200);
    expect(pendingChangeSince()).toBe(100);
    markBackedUp(250);
    expect(pendingChangeSince()).toBeNull();
  });

  it('keeps changes made while a backup was being written', () => {
    noteDataChanged(100);
    noteDataChanged(300);
    markBackedUp(250);
    expect(pendingChangeSince()).toBe(300);
  });

  it('is bumped by the storage save helpers', async () => {
    await saveCharacter(SEED_CHARACTER);
    expect(pendingChangeSince()).not.toBeNull();
  });
});
