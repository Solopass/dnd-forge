import { useState } from 'react';
import { BANNER_SNOOZE_MS, backupBannerKind } from '../../engine/backup-policy';
import type { AppSectionProps } from './types';

const SNOOZE_KEY = 'sidereroll-backup-banner-snooze';
const FIRST_SEEN_KEY = 'sidereroll-first-seen';

function readNumber(key: string): number | null {
  try {
    const v = Number(localStorage.getItem(key));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

function writeNumber(key: string, value: number): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // a private window: the banner just comes back next time
  }
}

/** First time this browser ran the app (remembered), so a new install is not nagged right away. */
function firstSeenAt(): number {
  const stored = readNumber(FIRST_SEEN_KEY);
  if (stored !== null) return stored;
  const now = Date.now();
  writeNumber(FIRST_SEEN_KEY, now);
  return now;
}

/** Dismissible strip: backups paused (folder needs a click), or no recent backup. Dismiss snoozes it for 3 days. */
export function BackupBanner({ store }: Pick<AppSectionProps, 'store'>) {
  const [firstSeen] = useState(firstSeenAt);
  const [snoozedUntil, setSnoozedUntil] = useState<number | null>(() => readNumber(SNOOZE_KEY));
  const status = store.backupStatus;
  const kind = backupBannerKind({
    ready: status.ready,
    lastAt: status.lastAt,
    folderNeedsClick: status.permission === 'prompt',
    firstSeenAt: firstSeen,
    snoozedUntil,
    now: Date.now(),
  });
  if (!kind) return null;

  const dismiss = () => {
    const until = Date.now() + BANNER_SNOOZE_MS;
    writeNumber(SNOOZE_KEY, until);
    setSnoozedUntil(until);
  };

  return (
    <div className="subpanel forge-row-between app-banner-strip--backup" role="status" aria-label="Backup reminder">
      <span>
        {kind === 'resume' ? (
          <>
            <strong>Backups paused.</strong> The browser needs a click to write to &quot;{status.folderName ?? 'your backup folder'}&quot; again.
          </>
        ) : kind === 'stale' ? (
          <>
            <strong>No backup in over a week.</strong> Your campaign only exists in this browser.
          </>
        ) : (
          <>
            <strong>Not backed up yet.</strong> Your campaign only exists in this browser.
          </>
        )}
      </span>
      <div className="forge-row gap-2 wrap">
        {kind === 'resume' ? (
          <button type="button" className="btn btn-primary" onClick={() => void store.resumeBackupFolder()}>
            Click to resume
          </button>
        ) : (
          <button type="button" className="btn btn-primary" onClick={() => void store.runBackupNow('manual')}>
            Back up now
          </button>
        )}
        {status.folderSupported && kind !== 'resume' && (
          <button type="button" className="btn" onClick={() => void store.chooseBackupFolder()}>
            Choose folder
          </button>
        )}
        <button type="button" className="btn" onClick={dismiss} title="Hide this for 3 days">
          Dismiss
        </button>
      </div>
    </div>
  );
}
