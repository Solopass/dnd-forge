import { useCallback, useEffect, useRef, useState } from 'react';
import { backupDue, backupFileName, slimBundle } from '../../engine/backup-policy';
import { loadCustomRepoEntities } from '../../engine/custom-content-loader';
import { migrateCampaignPacks } from '../../engine/campaign-packs';
import { getStoredGithubPat, parseRepoSlug, pushBackupToPrivateRepo } from '../../engine/campaign-repo-sync';
import { BUILTIN_CONTENT_PACKS } from '../../engine/srd-packs';
import {
  downloadBackupFile,
  folderPermission,
  folderPickerSupported,
  forgetBackupFolder,
  loadBackupFolder,
  pickBackupFolder,
  pruneFolder,
  readBackupMeta,
  requestFolderPermission,
  requestPersistentStorage,
  saveBackupMeta,
  writeBackupToFolder,
  type BackupDirHandle,
  type BackupTargetKind,
  type FolderPermission,
} from '../../storage/backup-target';
import { markBackedUp, pendingChangeSince } from '../../storage/change-tracker';
import { CURRENT_SCHEMA_VERSION, exportFullBundle, importBackupBundle, saveCampaign, saveEncounter, upsertCompendiumEntities } from '../../storage/db';
import { decryptArchive, isEncryptedArchive } from '../../engine/encrypted-archive';
import type { StoreCore } from './core';
import type { useContentImportActions } from './content-import';

export type BackupReason = 'manual' | 'auto' | 'before-restore';

export interface BackupStatus {
  /** Epoch ms of the last successful backup (any target), or null. */
  lastAt: number | null;
  target: BackupTargetKind | null;
  folderName: string | null;
  /** 'none' = no folder chosen. 'prompt' = chosen, but a click is needed to resume access. */
  permission: FolderPermission | 'none';
  /** null until the browser has been asked. */
  persisted: boolean | null;
  error: string | null;
  busy: boolean;
  folderSupported: boolean;
  /** The saved status (last backup, folder) has been read after startup. */
  ready: boolean;
  /** "owner/repo" for the optional private GitHub backup, or ''. */
  githubRepo: string;
  githubLastAt: number | null;
  githubError: string | null;
  /** Session replays go into backups (the "Include replays" checkbox; on by default). */
  includeReplays: boolean;
}

export type BackupResult = { ok: true; target: BackupTargetKind; fileName: string } | { ok: false; error: string };
export type RestoreResult = { ok: true; summary: string } | { ok: false; error: string };

export type BackupDeps = Pick<ReturnType<typeof useContentImportActions>, 'syncFree5ePack'>;

const DAY_MS = 24 * 60 * 60 * 1000;

const INITIAL_STATUS: BackupStatus = {
  lastAt: null,
  target: null,
  folderName: null,
  permission: 'none',
  persisted: null,
  error: null,
  busy: false,
  folderSupported: false,
  ready: false,
  githubRepo: '',
  githubLastAt: null,
  githubError: null,
  includeReplays: true,
};

/** Automatic backups: slim daily files in a chosen folder, a download fallback, and replace-restore. */
export function useBackupActions(core: StoreCore, deps: BackupDeps) {
  const {
    startupDone,
    appendLog,
    pushToast,
    setCharacterList,
    setRawChar,
    setEncounterList,
    setEncounter,
    setCampaignList,
    setCampaign,
    setScenes,
    setCompendium,
    setDupDecisions,
    setContentFixes,
    setPacks,
    pastRef,
    futureRef,
    setHistoryCounts,
    bumpUndoToken,
    encounterRef,
    defaultCampaign,
    db,
  } = core;
  const { syncFree5ePack } = deps;

  const [backupStatus, setBackupStatus] = useState<BackupStatus>(() => ({ ...INITIAL_STATUS, folderSupported: folderPickerSupported() }));
  const folderRef = useRef<BackupDirHandle | null>(null);
  const permissionRef = useRef<FolderPermission | 'none'>('none');
  const lastAtRef = useRef<number | null>(null);
  const busyRef = useRef(false);

  const patchStatus = useCallback((patch: Partial<BackupStatus>) => {
    setBackupStatus((prev) => ({ ...prev, ...patch }));
  }, []);

  const setPermission = useCallback(
    (p: FolderPermission | 'none') => {
      permissionRef.current = p;
      patchStatus({ permission: p });
    },
    [patchStatus]
  );

  /** Writes one backup. `manual` and `before-restore` fall back to a download when no folder is usable; `auto` never downloads. */
  const runBackup = useCallback(
    async (reason: BackupReason): Promise<BackupResult> => {
      if (busyRef.current) return { ok: false, error: 'A backup is already running.' };
      const folder = folderRef.current;
      const folderUsable = folder !== null && permissionRef.current === 'granted';
      if (reason === 'auto' && !folderUsable) return { ok: false, error: 'No backup folder is available.' };
      busyRef.current = true;
      patchStatus({ busy: true });
      const startedAt = Date.now();
      const now = new Date(startedAt);
      try {
        const includeReplays = reason === 'before-restore' ? true : (await readBackupMeta()).includeReplays !== false;
        const json = JSON.stringify(slimBundle(await exportFullBundle({ includeReplays }, db)));
        const fileName = reason === 'before-restore' ? `sidereroll-before-restore-${startedAt}.json` : backupFileName(now);
        let target: BackupTargetKind;
        if (folder && folderUsable) {
          try {
            await writeBackupToFolder(folder, fileName, json);
            target = 'folder';
            try {
              const removed = await pruneFolder(folder, now, 14);
              if (removed.length > 0) appendLog(`Removed ${removed.length} old backup file(s) from the backup folder.`, 'info');
            } catch {
              // pruning is housekeeping; the backup itself succeeded
            }
          } catch (folderErr) {
            if (reason === 'auto') throw folderErr;
            const folderMessage = folderErr instanceof Error ? folderErr.message : String(folderErr);
            appendLog(`Could not write to backup folder "${folder.name}" (${folderMessage}); downloading backup instead.`, 'warn');
            downloadBackupFile(fileName, json);
            target = 'download';
          }
        } else {
          downloadBackupFile(fileName, json);
          target = 'download';
        }
        if (reason !== 'before-restore') {
          markBackedUp(startedAt);
          lastAtRef.current = startedAt;
          await saveBackupMeta({ lastBackupAt: startedAt, lastBackupTarget: target }, { clearError: true });
          patchStatus({ lastAt: startedAt, target, error: null });
          const meta = await readBackupMeta();
          const slug = meta.githubRepo ? parseRepoSlug(meta.githubRepo) : null;
          // by hand every time; automatic runs at most once a day
          if (slug && (reason === 'manual' || startedAt - (meta.lastGithubBackupAt ?? 0) > DAY_MS)) {
            const byteSize = new TextEncoder().encode(json).length;
            const maxGithubBytes = 25 * 1024 * 1024;
            if (byteSize > maxGithubBytes) {
              const mb = (byteSize / (1024 * 1024)).toFixed(1);
              const message = `Backup is ${mb} MB, which exceeds the 25 MB GitHub push limit. Turn off "Include replays" or rely on your local backup folder.`;
              patchStatus({ githubError: message });
              appendLog(`GitHub backup skipped: ${message}`, 'warn');
            } else {
              try {
                await pushBackupToPrivateRepo(slug, json, getStoredGithubPat(), `Sidereroll backup ${now.toISOString()}`);
                await saveBackupMeta({ lastGithubBackupAt: startedAt });
                patchStatus({ githubLastAt: startedAt, githubError: null });
                appendLog(`Pushed the backup to private repo ${slug.owner}/${slug.repo}.`, 'info');
              } catch (err) {
                const message = err instanceof Error ? err.message : String(err);
                patchStatus({ githubError: message });
                appendLog(`GitHub backup skipped: ${message}`, 'warn');
              }
            }
          }
        }
        appendLog(
          target === 'folder'
            ? `Backed up to folder "${folder?.name ?? ''}" (${fileName}).`
            : `Saved a backup file download (${fileName}).`,
          'info'
        );
        return { ok: true, target, fileName };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        try {
          await saveBackupMeta({ lastError: message });
        } catch (metaErr) {
          const metaMessage = metaErr instanceof Error ? metaErr.message : String(metaErr);
          appendLog(`Could not save backup error metadata: ${metaMessage}`, 'warn');
        }
        patchStatus({ error: message });
        appendLog(`Backup failed: ${message}`, 'warn');
        return { ok: false, error: message };
      } finally {
        busyRef.current = false;
        patchStatus({ busy: false });
      }
    },
    [appendLog, patchStatus]
  );

  const runBackupNow = useCallback(
    async (reason: BackupReason = 'manual') => {
      const res = await runBackup(reason);
      if (res.ok) {
        pushToast(res.target === 'folder' ? 'Backed up to your backup folder.' : 'Backup file downloaded.', 'info');
      } else {
        pushToast(`Backup failed: ${res.error}`, 'warn');
      }
      return res;
    },
    [runBackup, pushToast]
  );

  /** From a click: pick (or change) the backup folder and make the first backup there. */
  const chooseBackupFolder = useCallback(async (): Promise<BackupResult | null> => {
    try {
      const handle = await pickBackupFolder();
      if (!handle) return null;
      folderRef.current = handle;
      patchStatus({ folderName: handle.name });
      setPermission('granted');
      return await runBackupNow('manual');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      patchStatus({ error: message });
      appendLog(`Could not choose a backup folder: ${message}`, 'warn');
      return { ok: false, error: message };
    }
  }, [patchStatus, setPermission, runBackupNow, appendLog]);

  /** From a click: the browser asks again for access to the remembered folder, then backs up. */
  const resumeBackupFolder = useCallback(async (): Promise<BackupResult | null> => {
    const handle = folderRef.current;
    if (!handle) return null;
    const perm = await requestFolderPermission(handle);
    setPermission(perm);
    if (perm !== 'granted') return { ok: false, error: 'Access to the backup folder was not granted.' };
    return await runBackupNow('manual');
  }, [setPermission, runBackupNow]);

  const clearBackupFolder = useCallback(async () => {
    try {
      await forgetBackupFolder();
      folderRef.current = null;
      patchStatus({ folderName: null });
      setPermission('none');
      appendLog('Stopped using a backup folder. Backups will download as files instead.', 'info');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      patchStatus({ error: message });
      appendLog(`Could not forget backup folder: ${message}`, 'warn');
      throw err;
    }
  }, [patchStatus, setPermission, appendLog]);

  /** Saves (or, with an empty string, clears) the "owner/repo" of the optional private GitHub backup. */
  const setGithubBackupRepo = useCallback(
    async (input: string): Promise<{ ok: true } | { ok: false; error: string }> => {
      const trimmed = input.trim();
      try {
        if (!trimmed) {
          await saveBackupMeta({ githubRepo: undefined });
          patchStatus({ githubRepo: '', githubError: null });
          return { ok: true };
        }
        const slug = parseRepoSlug(trimmed);
        if (!slug) return { ok: false, error: 'Enter the repo as owner/repo.' };
        await saveBackupMeta({ githubRepo: `${slug.owner}/${slug.repo}` });
        patchStatus({ githubRepo: `${slug.owner}/${slug.repo}`, githubError: null });
        return { ok: true };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        patchStatus({ error: message });
        appendLog(`Could not save GitHub backup setting: ${message}`, 'warn');
        return { ok: false, error: message };
      }
    },
    [appendLog, patchStatus]
  );

  /** The "Include replays" checkbox: whether backups carry the recorded sessions. */
  const setIncludeReplays = useCallback(
    async (on: boolean) => {
      try {
        await saveBackupMeta({ includeReplays: on });
        patchStatus({ includeReplays: on });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        patchStatus({ error: message });
        appendLog(`Could not save replay backup setting: ${message}`, 'warn');
      }
    },
    [appendLog, patchStatus]
  );

  const requestPersist = useCallback(async (): Promise<boolean> => {
    const ok = await requestPersistentStorage();
    patchStatus({ persisted: ok });
    return ok;
  }, [patchStatus]);

  /**
   * Replaces everything with the contents of a backup file. First saves a safety backup of what is there now
   * (folder or download), then re-adds the built-in content that slim backups leave out and refreshes the store.
   */
  const restoreBackupReplace = useCallback(
    async (rawText: string, passphrase?: string): Promise<RestoreResult> => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        return { ok: false, error: 'That file is not valid JSON.' };
      }
      if (isEncryptedArchive(parsed)) {
        if (!passphrase || !passphrase.trim()) {
          return { ok: false, error: 'This backup is encrypted. Enter the passphrase to decrypt it.' };
        }
        try {
          parsed = await decryptArchive(parsed, passphrase);
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Could not decrypt encrypted backup.' };
        }
      }
      const bundle = parsed as { app?: unknown; schemaVersion?: unknown; characters?: unknown; packs?: unknown } | null;
      if (typeof bundle !== 'object' || bundle === null || Array.isArray(bundle) || bundle.app !== 'dnd-forge') {
        return { ok: false, error: 'That file is not a Sidereroll backup.' };
      }
      if (
        typeof bundle.schemaVersion !== 'number' ||
        !Number.isInteger(bundle.schemaVersion) ||
        bundle.schemaVersion < 1 ||
        bundle.schemaVersion > CURRENT_SCHEMA_VERSION
      ) {
        return {
          ok: false,
          error: `Unsupported backup schemaVersion (${String(bundle.schemaVersion)}). This app supports versions 1-${CURRENT_SCHEMA_VERSION}.`,
        };
      }
      const hasValidCharacter =
        Array.isArray(bundle.characters) &&
        bundle.characters.some(
          (c) =>
            typeof c === 'object' &&
            c !== null &&
            typeof (c as { id?: unknown }).id === 'string' &&
            typeof (c as { name?: unknown }).name === 'string'
        );
      if (!hasValidCharacter) {
        return { ok: false, error: 'That backup has no valid characters, so nothing was replaced.' };
      }
      const safety = await runBackup('before-restore');
      if (!safety.ok) return { ok: false, error: `Could not save a safety backup first (${safety.error}). Nothing was replaced.` };
      let summary: Awaited<ReturnType<typeof importBackupBundle>>;
      try {
        summary = await importBackupBundle(parsed, 'replace', db);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        appendLog(`Restore failed: ${message}`, 'warn');
        return { ok: false, error: message };
      }
      const followUpErrors: string[] = [];
      try {
        // slim backups leave out the rows the app rebuilds on start: put the built-in content back
        const builtins = [...BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities), ...(await loadCustomRepoEntities())];
        await upsertCompendiumEntities(builtins, { trackChange: false }, db);
        if ((await db.encounters.count()) === 0) await saveEncounter(encounterRef.current, db);
        if ((await db.campaigns.count()) === 0) await saveCampaign(defaultCampaign, db);
      } catch (err) {
        followUpErrors.push(err instanceof Error ? err.message : String(err));
      }
      try {
        const [chars, compendium, encounters, campaigns, scenes, decisions, fixes, packs] = await Promise.all([
          db.characters.toArray(),
          db.compendium.toArray(),
          db.encounters.toArray(),
          db.campaigns.toArray(),
          db.scenes.toArray(),
          db.dupDecisions.toArray(),
          db.contentFixes.toArray(),
          db.packs.toArray(),
        ]);
        setCharacterList(chars);
        if (chars[0]) setRawChar(chars[0]);
        setCompendium(compendium);
        setEncounterList(encounters);
        const nextEncounter = encounters.find((e) => e.id === encounterRef.current.id) ?? encounters[0];
        if (nextEncounter) setEncounter(nextEncounter);
        const migrated = campaigns.map(migrateCampaignPacks);
        setCampaignList(migrated);
        if (migrated[0]) setCampaign(migrated[0]);
        setScenes(scenes);
        setDupDecisions(decisions);
        setContentFixes(fixes);
        setPacks(packs);

        const hadFree5e = packs.some((p) => p.id === 'free5e');
        if (hadFree5e && !compendium.some((e) => e.id.startsWith('free5e-'))) {
          void syncFree5ePack().catch(() => {
            // the Packs dialog has a manual sync button
          });
        }
      } catch (err) {
        followUpErrors.push(err instanceof Error ? err.message : String(err));
      } finally {
        pastRef.current = [];
        futureRef.current = [];
        setHistoryCounts({ past: 0, future: 0, undoHistory: [], redoHistory: [] });
        bumpUndoToken();
      }
      const safetyNote =
        safety.target === 'folder'
          ? `Your previous data was saved first (${safety.fileName}).`
          : `A safety backup download was triggered (${safety.fileName}) — confirm it finished saving to disk.`;
      const baseText = `Restored ${summary.importedCharacters} character(s), ${summary.importedEntities} custom compendium item(s), ${summary.importedEncounters} encounter(s). ${safetyNote}`;
      for (const w of summary.warnings) appendLog(w, 'warn');
      if (followUpErrors.length > 0) {
        const detail = followUpErrors.join('; ');
        const text = `${baseText} Follow-up step(s) failed: ${detail}`;
        appendLog(`Backup restored, but follow-up failed: ${detail}`, 'warn');
        return { ok: false, error: text };
      }
      appendLog(baseText, 'info');
      return { ok: true, summary: baseText };
    },
    [
      runBackup,
      appendLog,
      encounterRef,
      defaultCampaign,
      setCharacterList,
      setRawChar,
      setCompendium,
      setEncounterList,
      setEncounter,
      setCampaignList,
      setCampaign,
      setScenes,
      setDupDecisions,
      setContentFixes,
      setPacks,
      pastRef,
      futureRef,
      setHistoryCounts,
      bumpUndoToken,
      syncFree5ePack,
    ]
  );

  // After the startup load: ask the browser to keep our data, restore the saved status, back up silently if due.
  useEffect(() => {
    if (!startupDone) return;
    let active = true;
    (async () => {
      let persisted: boolean | null = null;
      try {
        persisted = await requestPersistentStorage();
      } catch (err) {
        appendLog(`Could not request persistent storage: ${err instanceof Error ? err.message : String(err)}`, 'warn');
      }
      let meta: Awaited<ReturnType<typeof readBackupMeta>> = {};
      let metaError: string | null = null;
      try {
        meta = await readBackupMeta();
      } catch (err) {
        metaError = err instanceof Error ? err.message : String(err);
        appendLog(`Could not read backup settings: ${metaError}`, 'warn');
      }
      let handle: BackupDirHandle | null = null;
      let startupError: string | null = metaError;
      try {
        handle = await loadBackupFolder();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        startupError = startupError ?? msg;
        appendLog(`Could not load backup folder: ${msg}`, 'warn');
      }
      if (!active) return;
      lastAtRef.current = meta.lastBackupAt ?? null;
      folderRef.current = handle;
      let perm: FolderPermission | 'none' = 'none';
      if (handle) {
        try {
          perm = await folderPermission(handle);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          startupError = startupError ?? msg;
          appendLog(`Could not check backup folder permission: ${msg}`, 'warn');
        }
      }
      if (!active) return;
      permissionRef.current = perm;
      patchStatus({
        lastAt: meta.lastBackupAt ?? null,
        target: meta.lastBackupTarget ?? null,
        folderName: handle?.name ?? null,
        permission: perm,
        persisted,
        error: startupError ?? meta.lastError ?? null,
        folderSupported: folderPickerSupported(),
        ready: true,
        githubRepo: meta.githubRepo ?? '',
        githubLastAt: meta.lastGithubBackupAt ?? null,
        githubError: null,
        includeReplays: meta.includeReplays !== false,
      });
      if (perm !== 'granted') return;
      const now = Date.now();
      // changes made in an earlier session are not in memory: an old (or missing) backup counts as "changed since"
      const since = pendingChangeSince() ?? (meta.lastBackupAt === undefined || now - meta.lastBackupAt > DAY_MS ? now : null);
      if (backupDue({ lastAt: meta.lastBackupAt ?? null, lastChangeAt: since, now })) await runBackup('auto');
    })();
    return () => {
      active = false;
    };
  }, [startupDone, appendLog, patchStatus, runBackup]);

  // When the tab is hidden or closed: back up if changes have been piling up. No timers.
  useEffect(() => {
    const onLeaving = () => {
      if (permissionRef.current !== 'granted') return;
      if (backupDue({ lastAt: lastAtRef.current, lastChangeAt: pendingChangeSince(), now: Date.now(), leaving: true })) {
        void runBackup('auto');
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') onLeaving();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onLeaving);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onLeaving);
    };
  }, [runBackup]);

  return {
    backupStatus,
    chooseBackupFolder,
    resumeBackupFolder,
    clearBackupFolder,
    runBackupNow,
    restoreBackupReplace,
    requestPersist,
    setGithubBackupRepo,
    setIncludeReplays,
  };
}
