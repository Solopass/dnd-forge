import { useEffect, useMemo, useState } from 'react';
import { backupAgeText } from '../engine/backup-policy';
import { isEncryptedArchive } from '../engine/encrypted-archive';
import type { BackupResult, BackupStatus, RestoreResult } from '../state/store/backup';

/** What the Backups section needs from the store (all actions are store actions; this component never touches storage). */
export interface BackupControls {
  status: BackupStatus;
  onBackupNow: () => Promise<BackupResult>;
  onChooseFolder: () => Promise<BackupResult | null>;
  onResumeFolder: () => Promise<BackupResult | null>;
  onClearFolder: () => Promise<void>;
  onRequestPersist: () => Promise<boolean>;
  /** Private repo ("owner/repo") to also push each backup to; an empty string turns it off. */
  onSetGithubRepo: (repo: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  /** "Include replays": recorded sessions go into backups (on by default; off makes a backup much smaller). */
  onSetIncludeReplays: (on: boolean) => Promise<void>;
  /** Merge: the normal import preview. */
  onRestoreMerge: (text: string) => Promise<void>;
  /** Replace everything (the store saves a safety backup first). */
  onRestoreReplace: (text: string, passphrase?: string) => Promise<RestoreResult>;
}

function whereText(status: BackupStatus): string {
  if (status.target === 'folder') return status.folderName ? `folder "${status.folderName}"` : 'backup folder';
  if (status.target === 'download') return 'a downloaded file';
  if (status.target === 'github') return 'GitHub';
  return '';
}

export function BackupSettings({ controls }: { controls: BackupControls }) {
  const { status } = controls;
  const [now, setNow] = useState(() => Date.now());
  const [picked, setPicked] = useState<{ name: string; text: string } | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [decryptPassphrase, setDecryptPassphrase] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);
  const [working, setWorking] = useState(false);
  const [repoDraft, setRepoDraft] = useState(controls.status.githubRepo);
  const [repoNote, setRepoNote] = useState<string | null>(null);

  const pickedEncrypted = useMemo(() => {
    if (!picked) return false;
    try {
      return isEncryptedArchive(JSON.parse(picked.text));
    } catch {
      return false;
    }
  }, [picked]);

  useEffect(() => {
    setNow(Date.now());
  }, [status.lastAt, status.githubLastAt]);

  useEffect(() => {
    setRepoDraft(status.githubRepo);
  }, [status.githubRepo]);

  const run = async (fn: () => Promise<unknown>) => {
    setWorking(true);
    try {
      await fn();
    } finally {
      setWorking(false);
      setNow(Date.now());
    }
  };

  const protectedStorage = status.persisted === true;
  const folderChosen = status.permission !== 'none';

  return (
    <div className="card forge-stack backup-settings">
      <div className="card-header">
        <div className="forge-section-label">BACKUPS</div>
      </div>

      <div className="forge-row wrap gap-2">
        <span className={protectedStorage ? 'badge badge--success' : 'badge badge--danger'}>
          {status.persisted === null ? 'Checking browser storage...' : protectedStorage ? 'Browser storage: Protected' : 'Browser storage: Browser may clear data'}
        </span>
        {status.persisted === false && (
          <button type="button" className="btn" onClick={() => void run(() => controls.onRequestPersist())}>
            Ask browser to protect it
          </button>
        )}
      </div>
      <div className="forge-muted text-md">
        Everything lives in this browser. Clearing site data, or the browser freeing space, would erase it. A backup file in a folder you choose
        (ideally one that syncs to the cloud) is what protects a campaign.
      </div>

      <div className="forge-stack backup-settings__block">
        <div className="muted-label">BACKUP FOLDER</div>
        {status.folderSupported ? (
          <>
            <div className="forge-muted text-md">
              {folderChosen
                ? status.permission === 'granted'
                  ? `Backing up to "${status.folderName ?? ''}". One file per day, the last 14 days are kept.`
                  : `"${status.folderName ?? ''}" is chosen, but the browser needs a click before it can write there again.`
                : 'No folder chosen yet. Pick one and a backup is saved there automatically.'}
            </div>
            <div className="forge-row wrap gap-2">
              <button type="button" className="btn btn-primary" disabled={working} onClick={() => void run(() => controls.onChooseFolder())}>
                {folderChosen ? 'Change folder...' : 'Choose backup folder...'}
              </button>
              {status.permission === 'prompt' && (
                <button type="button" className="btn btn-primary" disabled={working} onClick={() => void run(() => controls.onResumeFolder())}>
                  Resume backups
                </button>
              )}
              {folderChosen && (
                <button type="button" className="btn" disabled={working} onClick={() => void run(() => controls.onClearFolder())}>
                  Stop using this folder
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="forge-muted text-md">
            This browser cannot save to a folder by itself (Firefox and Safari), so Back up now downloads a file instead. Chrome and Edge can back up to a folder automatically.
          </div>
        )}
      </div>

      <div className="forge-row wrap gap-2 backup-settings__block">
        <button type="button" className="btn" disabled={working || status.busy} onClick={() => void run(() => controls.onBackupNow())}>
          Back up now
        </button>
        <span className="forge-muted text-md tabular" aria-live="polite">
          {status.lastAt === null
            ? 'No backup yet.'
            : `Last backup ${backupAgeText(status.lastAt, now)}${whereText(status) ? ` to ${whereText(status)}` : ''}.`}
        </span>
      </div>
      {status.error && <div className="backup-settings__error">Last backup problem: {status.error}</div>}
      <label className="forge-row gap-2 clickable backup-settings__block">
        <input
          type="checkbox"
          checked={status.includeReplays}
          disabled={working}
          onChange={(e) => void run(() => controls.onSetIncludeReplays(e.target.checked))}
        />
        <span>Include replays</span>
        <span className="forge-muted text-md">Recorded sessions (battlemap frames and pictures) go into backups. Turn off to make backups small.</span>
      </label>

      <div className="forge-stack backup-settings__block">
        <div className="muted-label">ALSO BACK UP TO A PRIVATE GITHUB REPO (OPTIONAL)</div>
        <div className="forge-muted text-md">
          Each backup is pushed to <code>backups/sidereroll-backup.json</code>, so git history keeps the versions. It needs a GitHub Sync Token (above) and refuses any repo that is not private.
        </div>
        <div className="forge-row wrap gap-2">
          <input
            type="text"
            className="forge-input backup-settings__repo"
            placeholder="owner/private-repo"
            aria-label="Private GitHub repo for backups"
            value={repoDraft}
            onChange={(e) => {
              setRepoDraft(e.target.value);
              setRepoNote(null);
            }}
          />
          <button
            type="button"
            className="btn"
            disabled={working || repoDraft.trim() === status.githubRepo}
            onClick={() =>
              void run(async () => {
                const res = await controls.onSetGithubRepo(repoDraft);
                setRepoNote(res.ok ? (repoDraft.trim() ? 'Saved. The next backup also goes to GitHub.' : 'GitHub backup is off.') : res.error);
              })
            }
          >
            Save repo
          </button>
        </div>
        {repoNote && <div className="forge-muted text-md">{repoNote}</div>}
        {status.githubRepo && status.githubLastAt !== null && (
          <div className="forge-muted text-md tabular">Last GitHub backup {backupAgeText(status.githubLastAt, now)}.</div>
        )}
        {status.githubError && <div className="backup-settings__error">GitHub backup problem: {status.githubError}</div>}
      </div>

      <div className="forge-stack backup-settings__block">
        <div className="muted-label">RESTORE FROM A BACKUP</div>
        <label className="btn clickable backup-settings__file">
          Choose backup file...
          <input
            type="file"
            accept=".json,application/json"
            className="is-hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setMessage(null);
              setConfirmReplace(false);
              setDecryptPassphrase('');
              void file
                .text()
                .then((text) => setPicked({ name: file.name, text }))
                .catch((err) => {
                  setPicked(null);
                  setMessage({
                    tone: 'warn',
                    text: `Could not read backup file: ${err instanceof Error ? err.message : String(err)}`,
                  });
                });
            }}
          />
        </label>
        {picked && !confirmReplace && (
          <div className="forge-stack">
            <div className="forge-muted text-md">
              <strong>{picked.name}</strong> is ready.{' '}
              {pickedEncrypted ? 'This backup is encrypted and restores via Replace everything.' : 'How should it be restored?'}
            </div>
            <div className="forge-row wrap gap-2">
              {!pickedEncrypted && (
                <button
                  type="button"
                  className="btn"
                  disabled={working}
                  onClick={() =>
                    void run(async () => {
                      await controls.onRestoreMerge(picked.text);
                      setPicked(null);
                    })
                  }
                >
                  Merge (add to what I have)
                </button>
              )}
              <button type="button" className="btn btn-danger" disabled={working} onClick={() => setConfirmReplace(true)}>
                {pickedEncrypted ? 'Decrypt & replace...' : 'Replace everything...'}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setPicked(null);
                  setDecryptPassphrase('');
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
        {picked && confirmReplace && (
          <div className="subpanel forge-stack backup-settings__confirm" role="alertdialog" aria-label="Confirm replace everything">
            <div>
              <strong>Replace everything?</strong> All characters, encounters, campaigns and homebrew in this browser are swapped for the ones in{' '}
              <strong>{picked.name}</strong>. What is here now is saved to a safety file first (folder, or a download).
            </div>
            {pickedEncrypted && (
              <div className="forge-row wrap gap-2">
                <input
                  type="password"
                  className="forge-input"
                  aria-label="Backup decryption passphrase"
                  placeholder="Enter backup passphrase"
                  value={decryptPassphrase}
                  onChange={(e) => setDecryptPassphrase(e.target.value)}
                />
              </div>
            )}
            <div className="forge-row wrap gap-2">
              <button
                type="button"
                className="btn btn-danger"
                disabled={working || (pickedEncrypted && !decryptPassphrase.trim())}
                onClick={() =>
                  void run(async () => {
                    const res = pickedEncrypted
                      ? await controls.onRestoreReplace(picked.text, decryptPassphrase)
                      : await controls.onRestoreReplace(picked.text);
                    setMessage(res.ok ? { tone: 'ok', text: res.summary } : { tone: 'warn', text: res.error });
                    if (res.ok) {
                      setConfirmReplace(false);
                      setPicked(null);
                      setDecryptPassphrase('');
                    } else if (!pickedEncrypted) {
                      setConfirmReplace(false);
                    }
                  })
                }
              >
                Yes, replace everything
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setConfirmReplace(false);
                  setDecryptPassphrase('');
                }}
              >
                No, go back
              </button>
            </div>
          </div>
        )}
        {message && <div className={message.tone === 'ok' ? 'forge-muted text-md' : 'backup-settings__error'}>{message.text}</div>}
      </div>
    </div>
  );
}
