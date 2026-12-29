import Dexie, { type Table } from 'dexie';
import { filesToPrune } from '../engine/backup-policy';

/**
 * Where automatic backups go. Browser-only code (File System Access API, storage persistence, downloads).
 * The chosen folder handle and the backup metadata live in their own tiny database, NOT in the main schema
 * and NOT in backups, so restoring a backup never overwrites them.
 */

/** The parts of FileSystemDirectoryHandle this module uses (the TypeScript DOM lib does not ship them all). */
export interface BackupDirHandle {
  readonly kind: 'directory';
  readonly name: string;
  queryPermission?(descriptor: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission?(descriptor: { mode: 'readwrite' }): Promise<PermissionState>;
  getFileHandle(
    name: string,
    options?: { create?: boolean }
  ): Promise<{
    createWritable(): Promise<{
      write(data: string): Promise<void>;
      close(): Promise<void>;
      abort?(): Promise<void>;
    }>;
  }>;
  removeEntry(name: string): Promise<void>;
  entries(): AsyncIterable<[string, { kind: string }]>;
}

export type BackupTargetKind = 'folder' | 'download' | 'github';
export type FolderPermission = 'granted' | 'prompt' | 'denied';

export interface BackupMeta {
  lastBackupAt?: number;
  lastBackupTarget?: BackupTargetKind;
  lastError?: string;
  /** "owner/repo" of the optional private GitHub backup repo. */
  githubRepo?: string;
  lastGithubBackupAt?: number;
  /** Put session replays in backups (default yes; only an explicit `false` leaves them out). */
  includeReplays?: boolean;
}

interface SettingRow {
  id: string;
  value: unknown;
}

class SettingsDatabase extends Dexie {
  settings!: Table<SettingRow, string>;
  constructor() {
    super('sidereroll-settings');
    this.version(1).stores({ settings: 'id' });
  }
}

let settingsDb: SettingsDatabase | null = null;
function getSettingsDb(): SettingsDatabase {
  settingsDb ??= new SettingsDatabase();
  return settingsDb;
}

export async function readBackupMeta(): Promise<BackupMeta> {
  const row = await getSettingsDb().settings.get('meta');
  return row && typeof row.value === 'object' && row.value !== null ? (row.value as BackupMeta) : {};
}

/** Merges `patch` into the stored metadata atomically. Pass `clearError: true` to drop `lastError`. */
export async function saveBackupMeta(patch: Partial<BackupMeta>, options: { clearError?: boolean } = {}): Promise<BackupMeta> {
  const sdb = getSettingsDb();
  return sdb.transaction('rw', sdb.settings, async () => {
    const row = await sdb.settings.get('meta');
    const current = row && typeof row.value === 'object' && row.value !== null ? (row.value as BackupMeta) : {};
    const next: BackupMeta = { ...current, ...patch };
    if (options.clearError) delete next.lastError;
    await sdb.settings.put({ id: 'meta', value: next });
    return next;
  });
}

// ---- folder (File System Access API: Chromium browsers only) ----

type PickerWindow = Window & {
  showDirectoryPicker?: (options?: { mode?: 'readwrite'; id?: string }) => Promise<BackupDirHandle>;
};

export function folderPickerSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as PickerWindow).showDirectoryPicker === 'function';
}

/** Must run from a click. Returns null when the person cancelled the picker. */
export async function pickBackupFolder(): Promise<BackupDirHandle | null> {
  const picker = (window as PickerWindow).showDirectoryPicker;
  if (!picker) return null;
  try {
    const handle = await picker.call(window, { mode: 'readwrite', id: 'sidereroll-backups' });
    await getSettingsDb().settings.put({ id: 'folder', value: handle });
    return handle;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null;
    throw err;
  }
}

export async function loadBackupFolder(): Promise<BackupDirHandle | null> {
  try {
    const row = await getSettingsDb().settings.get('folder');
    const v = row?.value as BackupDirHandle | undefined;
    return v && typeof v === 'object' && v.kind === 'directory' ? v : null;
  } catch {
    return null;
  }
}

export async function forgetBackupFolder(): Promise<void> {
  await getSettingsDb().settings.delete('folder');
}

/** Does not prompt. A browser restart usually drops it back to 'prompt'. */
export async function folderPermission(handle: BackupDirHandle): Promise<FolderPermission> {
  if (!handle.queryPermission) return 'granted';
  try {
    return await handle.queryPermission({ mode: 'readwrite' });
  } catch {
    return 'denied';
  }
}

/** Needs a user click. */
export async function requestFolderPermission(handle: BackupDirHandle): Promise<FolderPermission> {
  if (!handle.requestPermission) return 'granted';
  try {
    return await handle.requestPermission({ mode: 'readwrite' });
  } catch {
    return 'denied';
  }
}

export async function writeBackupToFolder(handle: BackupDirHandle, name: string, json: string): Promise<void> {
  const file = await handle.getFileHandle(name, { create: true });
  const writable = await file.createWritable();
  try {
    await writable.write(json);
    await writable.close();
  } catch (err) {
    await writable.abort?.().catch(() => {});
    throw err;
  }
}

/** Deletes daily backups older than `keepDays` from the folder. Never touches other files. Returns the removed names. */
export async function pruneFolder(handle: BackupDirHandle, now: Date, keepDays = 14): Promise<string[]> {
  const names: string[] = [];
  for await (const [name, entry] of handle.entries()) {
    if (entry.kind === 'file') names.push(name);
  }
  const doomed = filesToPrune(names, now, keepDays);
  const removed: string[] = [];
  for (const name of doomed) {
    try {
      await handle.removeEntry(name);
      removed.push(name);
    } catch {
      // Keep pruning remaining old backups even if one file cannot be removed.
    }
  }
  return removed;
}

// ---- download fallback ----

export function downloadBackupFile(name: string, json: string): void {
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- persistent storage ----

export interface StorageStatus {
  supported: boolean;
  persisted: boolean;
  usageBytes: number | null;
  quotaBytes: number | null;
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
    if (navigator.storage.persisted && (await navigator.storage.persisted())) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function storageStatus(): Promise<StorageStatus> {
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return { supported: false, persisted: false, usageBytes: null, quotaBytes: null };
  }
  let persisted = false;
  let usage: number | null = null;
  let quota: number | null = null;
  try {
    persisted = (await navigator.storage.persisted?.()) ?? false;
  } catch {
    // ignore
  }
  try {
    const est = await navigator.storage.estimate?.();
    usage = est?.usage ?? null;
    quota = est?.quota ?? null;
  } catch {
    // ignore
  }
  return { supported: true, persisted, usageBytes: usage, quotaBytes: quota };
}
