import type { CompendiumEntity } from '../types/compendium';
import { sourceTierOf } from './compendium-dedupe';

/** Pure rules for automatic backups: what to save, what to call the file, when to save, what to prune. No DOM, no timers. */

const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_CHANGE_SPAN_MS = 10 * 60 * 1000;
export const BACKUP_FILE_PREFIX = 'sidereroll-backup-';
const BACKUP_FILE_RE = /^sidereroll-backup-(\d{4})-(\d{2})-(\d{2})\.json$/;

/** True for a compendium row the app puts back by itself on every start (built-in SRD) or by auto-sync (Free5e). */
export function isRebuildableEntity(e: CompendiumEntity): boolean {
  const tier = sourceTierOf(e);
  return tier === 'srd2014' || tier === 'srd2024' || tier === 'free5e';
}

/**
 * A backup without the ~4,000 rows the app re-creates itself: built-in SRD 2014/2024 rows and Free5e rows.
 * Everything else is kept (homebrew, imports, other packs' entities, fixes, decisions, packs, campaigns, scenes,
 * characters, encounters). `full: true` returns the bundle unchanged.
 */
export function slimBundle<B extends { compendium: CompendiumEntity[] }>(bundle: B, options: { full?: boolean } = {}): B {
  if (options.full) return bundle;
  return { ...bundle, compendium: bundle.compendium.filter((e) => !isRebuildableEntity(e)) };
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** One file per local day: `sidereroll-backup-YYYY-MM-DD.json` (overwritten during the day). */
export function backupFileName(date: Date): string {
  return `${BACKUP_FILE_PREFIX}${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.json`;
}

/** Names of old daily backups to delete. Only `sidereroll-backup-YYYY-MM-DD.json` files are ever returned. */
export function filesToPrune(names: readonly string[], now: Date, keepDays = 14): string[] {
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const out: string[] = [];
  for (const name of names) {
    const m = BACKUP_FILE_RE.exec(name);
    if (!m) continue;
    const day = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
    const ageDays = Math.round((todayStart - day) / DAY_MS);
    if (ageDays >= keepDays) out.push(name);
  }
  return out;
}

export interface BackupDueInput {
  /** Epoch ms of the last successful backup, or null if none. */
  lastAt: number | null;
  /** Epoch ms of the first change not yet backed up, or null if nothing changed since the last backup. */
  lastChangeAt: number | null;
  now: number;
  /** The app is being hidden or closed right now. */
  leaving?: boolean;
}

/**
 * Back up when something changed since the last backup AND (the last backup is over 24 h old, or the app is
 * being hidden/closed after at least 10 minutes of changes).
 */
export function backupDue({ lastAt, lastChangeAt, now, leaving = false }: BackupDueInput): boolean {
  if (lastChangeAt === null) return false;
  if (lastAt === null || now - lastAt > DAY_MS) return true;
  return leaving && now - lastChangeAt >= MIN_CHANGE_SPAN_MS;
}

export type BackupAgeStatus = 'ok' | 'stale' | 'never';

export function backupAgeStatus(lastAt: number | null, now: number): BackupAgeStatus {
  if (lastAt === null) return 'never';
  return now - lastAt > 7 * DAY_MS ? 'stale' : 'ok';
}

/** "2h ago" style text for the status line. */
export function backupAgeText(lastAt: number | null, now: number): string {
  if (lastAt === null) return 'never';
  const mins = Math.max(0, Math.floor((now - lastAt) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

export type BackupBannerKind = 'resume' | 'stale' | 'never' | null;

export interface BackupBannerInput {
  /** The saved backup status has been read (before that, show nothing). */
  ready: boolean;
  lastAt: number | null;
  /** A folder was chosen but the browser wants a click before it can be written again. */
  folderNeedsClick: boolean;
  /** Epoch ms when this browser first ran the app. */
  firstSeenAt: number;
  /** Banner hidden until this time (epoch ms), or null. */
  snoozedUntil: number | null;
  now: number;
}

export const BANNER_SNOOZE_MS = 3 * DAY_MS;
const NEW_INSTALL_QUIET_MS = 30 * 60 * 1000;

/** Which backup banner to show, if any. A brand-new install gets 30 quiet minutes before the "never backed up" nag. */
export function backupBannerKind(i: BackupBannerInput): BackupBannerKind {
  if (!i.ready) return null;
  if (i.snoozedUntil !== null && i.now < i.snoozedUntil) return null;
  if (i.folderNeedsClick) return 'resume';
  const age = backupAgeStatus(i.lastAt, i.now);
  if (age === 'stale') return 'stale';
  if (age === 'never' && i.now - i.firstSeenAt >= NEW_INSTALL_QUIET_MS) return 'never';
  return null;
}
