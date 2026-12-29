// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  folderPermission,
  folderPickerSupported,
  forgetBackupFolder,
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

  it('continues pruning remaining old backups after an individual removal failure', async () => {
    const { handle, files } = fakeFolder({
      'sidereroll-backup-2026-01-01.json': 'locked',
      'sidereroll-backup-2026-01-02.json': 'old',
      'sidereroll-backup-2026-11-29.json': 'recent',
    });
    const origRemove = handle.removeEntry.bind(handle);
    handle.removeEntry = async (name: string) => {
      if (name === 'sidereroll-backup-2026-01-01.json') throw new Error('EACCES');
      return origRemove(name);
    };
    const removed = await pruneFolder(handle, new Date(2026, 10, 30, 9), 14);
    expect(removed).toEqual(['sidereroll-backup-2026-01-02.json']);
    expect(files.has('sidereroll-backup-2026-01-01.json')).toBe(true);
    expect(files.has('sidereroll-backup-2026-11-29.json')).toBe(true);
  });

  it('reports and requests permission', async () => {
    const { handle } = fakeFolder({}, 'prompt');
    expect(await folderPermission(handle)).toBe('prompt');
    expect(await requestFolderPermission(handle)).toBe('granted');
  });

  it('has no folder picker in jsdom', () => {
    expect(folderPickerSupported()).toBe(false);
  });

  it('propagates delete errors from forgetBackupFolder', async () => {
    await saveBackupMeta({ lastBackupAt: 1 });
    const spy = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementationOnce(() => {
      throw new Error('delete boom');
    });
    try {
      await expect(forgetBackupFolder()).rejects.toThrow('delete boom');
    } finally {
      spy.mockRestore();
    }
  });

  it('aborts the writable stream when write fails mid-backup', async () => {
    const abort = vi.fn(async () => {});
    const close = vi.fn(async () => {});
    const handle: BackupDirHandle = {
      kind: 'directory',
      name: 'backups',
      getFileHandle: async () => ({
        createWritable: async () => ({
          write: async () => {
            throw new Error('Disk full');
          },
          close,
          abort,
        }),
      }),
      removeEntry: async () => {},
      entries: async function* () {},
    };
    await expect(writeBackupToFolder(handle, 'sidereroll-2026-01-02.json', '{}')).rejects.toThrow('Disk full');
    expect(abort).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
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
