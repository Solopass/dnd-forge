import { useCallback, useEffect, useRef, useState } from 'react';
import type { CampaignRecord } from '../../types/campaign';
import type { CombatEncounterState } from '../../types/combat';
import type { GameLogEvent } from '../../engine/game-log';
import {
  MIN_FRAME_GAP_MS,
  SESSION_GAP_MS,
  assetHashesIn,
  frameFor,
  nextSessionNumber,
  stripImages,
  type ReplayFrame,
  type SessionRecord,
} from '../../engine/replay';
import {
  appendReplayFrames,
  deleteReplaySession,
  getReplayAssets,
  lastReplayFrameTime,
  loadGameLogRange,
  loadGameLogTimes,
  loadReplayFrames,
  saveCampaign,
} from '../../storage/db';
import type { StoreCore } from './core';

export const REPLAY_AUTO_KEY = 'sidereroll-replay-auto';

function readAutoRecord(): boolean {
  try {
    return localStorage.getItem(REPLAY_AUTO_KEY) !== '0';
  } catch {
    return true;
  }
}

function newSessionId(): string {
  return `ses-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Everything one replay needs, loaded from storage. */
export interface ReplayData {
  frames: ReplayFrame[];
  events: GameLogEvent[];
  /** Picture data URLs by hash. */
  assets: Record<string, string>;
}

export interface ReplayListInfo {
  /** Frames stored for each session id. */
  frameCounts: Record<string, number>;
  /** Every game-log timestamp of the active campaign (log-only sessions are split from these). */
  logTimes: number[];
}

/**
 * Session replay recording. Every change of the encounter state (a DM edit, an undo, or the redacted state a player
 * received) is noted by an effect, so no write path can be missed. Changes are coalesced to at most one frame a second
 * (the newest state wins), turned into keyframes and diffs (`engine/replay.ts`), and written in batches like the game log.
 * A session is open between Start and End (or opened by the first change when "record automatically" is on, and split
 * after a 4-hour gap); it lives in `CampaignRecord.sessions`.
 */
export function useReplayActions(core: StoreCore) {
  const {
    encounter,
    campaign,
    startupDone,
    persistCampaign,
    setCampaignList,
    campaignIdRef,
    liveSessionRef,
    replaySessionRef,
    sessionMarkerRef,
    flushGameLog,
    appendLog,
    db,
  } = core;

  const [activeSession, setActiveSessionState] = useState<SessionRecord | null>(null);
  const [autoRecord, setAutoRecordState] = useState<boolean>(() => readAutoRecord());
  const autoRef = useRef(autoRecord);
  autoRef.current = autoRecord;
  const encounterNowRef = useRef<CombatEncounterState>(encounter);
  encounterNowRef.current = encounter;
  const campaignRef = useRef<CampaignRecord>(campaign);
  campaignRef.current = campaign;

  const rec = useRef({
    last: null as CombatEncounterState | null,
    sinceKey: 0,
    pending: null as { enc: CombatEncounterState; at: number } | null,
    captureTimer: null as ReturnType<typeof setTimeout> | null,
    flushTimer: null as ReturnType<typeof setTimeout> | null,
    lastCaptureAt: 0,
    lastActivity: 0,
    frames: [] as ReplayFrame[],
    assets: {} as Record<string, string>,
    written: new Set<string>(),
  });

  const setActive = useCallback(
    (s: SessionRecord | null) => {
      replaySessionRef.current = s;
      setActiveSessionState(s);
    },
    [replaySessionRef]
  );

  /** Writes the waiting frames (and their new pictures) in one batch. */
  const flushFrames = useCallback(async () => {
    const r = rec.current;
    if (r.flushTimer !== null) {
      clearTimeout(r.flushTimer);
      r.flushTimer = null;
    }
    if (r.frames.length === 0) return;
    const frames = r.frames;
    const assets = r.assets;
    r.frames = [];
    r.assets = {};
    try {
      await appendReplayFrames(frames, assets, db);
    } catch {
      for (const hash of Object.keys(assets)) r.written.delete(hash);
      r.frames = [...frames, ...r.frames];
      r.assets = { ...assets, ...r.assets };
      // replay is a convenience: a failed write must never break play
    }
  }, []);

  /** Turns the newest waiting state into a frame (a keyframe or a diff). */
  const capture = useCallback(() => {
    const r = rec.current;
    if (r.captureTimer !== null) {
      clearTimeout(r.captureTimer);
      r.captureTimer = null;
    }
    const p = r.pending;
    r.pending = null;
    const s = replaySessionRef.current;
    if (!p || !s) return;
    const { encounter: stripped, assets } = stripImages(p.enc);
    const f = frameFor(r.last, stripped, r.sinceKey);
    if (!f) return;
    r.last = stripped;
    r.sinceKey = f.kind === 'key' ? 0 : r.sinceKey + 1;
    r.lastCaptureAt = Date.now();
    r.frames.push({ sessionId: s.id, campaignId: s.campaignId, timestamp: p.at, kind: f.kind, data: f.data });
    for (const [hash, url] of Object.entries(assets)) {
      if (r.written.has(hash)) continue;
      r.written.add(hash);
      r.assets[hash] = url;
    }
    if (r.flushTimer === null) {
      r.flushTimer = setTimeout(() => {
        void flushFrames();
      }, 300);
    }
  }, [replaySessionRef, flushFrames]);

  /** Changes a session record: through the campaign state when it is the open campaign, else straight in storage. */
  const patchSession = useCallback(
    (campaignId: string, sessionId: string, patch: Partial<SessionRecord> | null) => {
      const apply = (c: CampaignRecord): CampaignRecord => ({
        ...c,
        sessions: patch === null ? (c.sessions ?? []).filter((x) => x.id !== sessionId) : (c.sessions ?? []).map((x) => (x.id === sessionId ? { ...x, ...patch } : x)),
      });
      if (campaignIdRef.current === campaignId) {
        persistCampaign(apply);
        return;
      }
      void db.campaigns
        .get(campaignId)
        .then(async (c) => {
          if (!c) return;
          const next = apply(c);
          await saveCampaign(next, db);
          setCampaignList((list) => list.map((x) => (x.id === campaignId ? next : x)));
        })
        .catch((err) => {
          const reason = err instanceof Error ? err.message : 'Storage write failed';
          appendLog(`Could not save session update: ${reason}`, 'warn');
        });
    },
    [campaignIdRef, persistCampaign, setCampaignList, appendLog]
  );

  const currentRole = useCallback((): 'host' | 'player' | 'idle' => liveSessionRef.current?.getState().role ?? 'idle', [liveSessionRef]);

  const broadcastMarker = useCallback(
    (action: 'start' | 'end', s: SessionRecord) => {
      const live = liveSessionRef.current;
      if (!live || live.getState().role !== 'host') return;
      live.broadcast({ type: 'session_marker', senderId: live.senderId, action, sessionId: s.id, number: s.number, title: s.title, timestamp: Date.now() });
    },
    [liveSessionRef]
  );

  /** Opens a session for the current campaign and starts it with a keyframe of the encounter as it is now. */
  const openSession = useCallback(
    (opts: { title?: string; auto?: boolean; id?: string; number?: number; recordedAs?: 'dm' | 'player'; quiet?: boolean } = {}): SessionRecord => {
      const camp = campaignRef.current;
      const number = opts.number ?? nextSessionNumber(camp.sessions);
      const now = Date.now();
      const s: SessionRecord = {
        id: opts.id ?? newSessionId(),
        campaignId: camp.id,
        number,
        title: opts.title?.trim() || `Session ${number}`,
        startedAt: now,
        ...(opts.auto ? { auto: true } : {}),
        recordedAs: opts.recordedAs ?? (currentRole() === 'player' ? 'player' : 'dm'),
      };
      persistCampaign((prev) => ({ ...prev, sessions: [...(prev.sessions ?? []), s] }));
      const r = rec.current;
      r.last = null;
      r.sinceKey = 0;
      r.pending = null;
      r.lastActivity = now;
      setActive(s);
      r.pending = { enc: encounterNowRef.current, at: now };
      capture();
      broadcastMarker('start', s);
      if (!opts.quiet) appendLog(`Recording ${s.title} (session ${s.number}).`, 'info');
      return s;
    },
    [persistCampaign, setActive, capture, broadcastMarker, appendLog, currentRole]
  );

  /** Closes the open session: the waiting state becomes a frame, everything is written, the record gets its end time. */
  const closeActive = useCallback(
    async (endedAt = Date.now(), quiet = false): Promise<void> => {
      const s = replaySessionRef.current;
      if (!s) return;
      capture();
      setActive(null);
      rec.current.last = null;
      patchSession(s.campaignId, s.id, { endedAt });
      broadcastMarker('end', { ...s, endedAt });
      if (!quiet) appendLog(`Stopped recording ${s.title}.`, 'info');
      await flushFrames();
    },
    [replaySessionRef, capture, setActive, patchSession, broadcastMarker, appendLog, flushFrames]
  );

  const startSession = useCallback(
    (title?: string): SessionRecord | null => {
      if (replaySessionRef.current) return replaySessionRef.current;
      return openSession({ title });
    },
    [replaySessionRef, openSession]
  );

  const endSession = useCallback(async (): Promise<void> => {
    await closeActive();
  }, [closeActive]);

  const setAutoRecord = useCallback((on: boolean) => {
    setAutoRecordState(on);
    try {
      localStorage.setItem(REPLAY_AUTO_KEY, on ? '1' : '0');
    } catch {
      // storage can be blocked; the switch still works for this visit
    }
  }, []);

  /** A change of the encounter: becomes a frame (at most one a second) while a session is open; may open one. */
  const noteEncounter = useCallback(
    (enc: CombatEncounterState, at = Date.now()) => {
      const r = rec.current;
      let s = replaySessionRef.current;
      if (s && r.lastActivity > 0 && at - r.lastActivity > SESSION_GAP_MS) {
        // forgotten End button: close the old session where it went quiet, start a new one
        void closeActive(r.lastActivity, true);
        s = null;
      }
      if (!s) {
        if (!autoRef.current) return;
        encounterNowRef.current = enc;
        const opened = openSession({ auto: true, quiet: true });
        // say so: a REC chip that appears with no word looks like a bug
        if (opened) {
          appendLog(
            `Recording started by itself (${opened.title}) because the encounter changed. End session stops it; "Start recording by itself" in Session Replay switches this off.`,
            'info'
          );
        }
        return;
      }
      r.lastActivity = at;
      r.pending = { enc, at };
      const wait = r.lastCaptureAt + MIN_FRAME_GAP_MS - Date.now();
      if (wait <= 0) capture();
      else if (r.captureTimer === null) r.captureTimer = setTimeout(capture, wait);
    },
    [replaySessionRef, closeActive, openSession, capture]
  );

  // every encounter change, from any write path (a DM edit, undo/redo, a received state), after the startup load
  const baselineRef = useRef<CombatEncounterState | null>(null);
  useEffect(() => {
    if (!startupDone) return;
    if (baselineRef.current === null) {
      baselineRef.current = encounter;
      return;
    }
    if (baselineRef.current === encounter) return;
    baselineRef.current = encounter;
    noteEncounter(encounter);
  }, [encounter, startupDone, noteEncounter]);

  // a session left open (page reload) goes on if it is recent, else it is closed where it went quiet; a campaign switch closes the old one
  const resumedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!startupDone) return;
    const open = replaySessionRef.current;
    if (open && open.campaignId !== campaign.id) void closeActive(Date.now(), true);
    if (resumedForRef.current === campaign.id) return;
    resumedForRef.current = campaign.id;
    const stale = (campaignRef.current.sessions ?? []).filter((x) => x.endedAt === undefined);
    if (stale.length === 0 || replaySessionRef.current) return;
    let active = true;
    void (async () => {
      const now = Date.now();
      const sorted = [...stale].sort((a, b) => b.startedAt - a.startedAt);
      for (const [i, s] of sorted.entries()) {
        const last = (await lastReplayFrameTime(s.id, db)) ?? s.startedAt;
        if (i === 0 && now - last <= SESSION_GAP_MS && active && !replaySessionRef.current) {
          const r = rec.current;
          r.last = null;
          r.sinceKey = 0;
          r.lastActivity = now;
          setActive(s);
          r.pending = { enc: encounterNowRef.current, at: now };
          capture();
        } else {
          patchSession(s.campaignId, s.id, { endedAt: last });
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [startupDone, campaign.id, replaySessionRef, closeActive, setActive, capture, patchSession]);

  // write what is waiting when the tab is hidden or closed
  useEffect(() => {
    const flushNow = () => {
      capture();
      void flushFrames();
    };
    const onHidden = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onHidden);
      flushNow();
    };
  }, [capture, flushFrames]);

  // a player follows the DM's Start / End
  sessionMarkerRef.current = (msg) => {
    if (currentRole() !== 'player') return;
    const open = replaySessionRef.current;
    if (msg.action === 'start') {
      if (open?.id === msg.sessionId) return;
      if ((campaignRef.current.sessions ?? []).some((x) => x.id === msg.sessionId)) return; // already recorded (and ended) here
      const begin = () => openSession({ id: msg.sessionId, number: msg.number, title: msg.title, recordedAs: 'player', quiet: true });
      if (open) {
        void closeActive(Date.now(), true)
          .then(begin)
          .catch((err) => {
            const reason = err instanceof Error ? err.message : 'Replay close failed';
            appendLog(`Could not close previous replay session: ${reason}`, 'warn');
          });
      } else {
        begin();
      }
    } else if (open?.id === msg.sessionId) {
      void closeActive(Date.now(), true).catch((err) => {
        const reason = err instanceof Error ? err.message : 'Replay close failed';
        appendLog(`Could not close replay session: ${reason}`, 'warn');
      });
    }
  };

  const renameSession = useCallback(
    (id: string, title: string) => {
      const clean = title.trim();
      if (!clean) return;
      patchSession(campaignRef.current.id, id, { title: clean });
      if (replaySessionRef.current?.id === id) setActive({ ...replaySessionRef.current, title: clean });
    },
    [patchSession, replaySessionRef, setActive]
  );

  /** Removes the recorded frames of a session (and pictures nothing else uses) and its entry. The game log stays. */
  const deleteSessionReplay = useCallback(
    async (id: string): Promise<void> => {
      if (replaySessionRef.current?.id === id) await closeActive(Date.now(), true);
      await flushFrames();
      await deleteReplaySession(id, db);
      rec.current.written.clear();
      patchSession(campaignRef.current.id, id, null);
    },
    [replaySessionRef, closeActive, flushFrames, patchSession]
  );

  /** Frame counts per session and the campaign's log times: what the Session Replay list needs. */
  const loadReplayList = useCallback(async (): Promise<ReplayListInfo> => {
    capture();
    await flushFrames();
    await flushGameLog();
    const frameCounts: Record<string, number> = {};
    for (const s of campaignRef.current.sessions ?? []) frameCounts[s.id] = await db.replayFrames.where('sessionId').equals(s.id).count();
    return { frameCounts, logTimes: await loadGameLogTimes(campaignRef.current.id, db) };
  }, [capture, flushFrames, flushGameLog]);

  /** Frames, log rows and pictures for one replay (a recorded session, or only a time range of the log). */
  const loadReplayData = useCallback(
    async (range: { sessionId?: string; campaignId: string; from: number; to: number }): Promise<ReplayData> => {
      capture();
      await flushFrames();
      await flushGameLog();
      const frames = range.sessionId ? await loadReplayFrames(range.sessionId, db) : [];
      const hashes = new Set<string>();
      for (const f of frames) for (const h of assetHashesIn(f.data)) hashes.add(h);
      const assets = hashes.size > 0 ? await getReplayAssets([...hashes], db) : {};
      const events = await loadGameLogRange(range.campaignId, range.from, range.to, db);
      return { frames, events, assets };
    },
    [capture, flushFrames, flushGameLog]
  );

  return {
    activeSession,
    startSession,
    endSession,
    renameSession,
    deleteSessionReplay,
    autoRecord,
    setAutoRecord,
    loadReplayList,
    loadReplayData,
  };
}
