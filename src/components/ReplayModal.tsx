import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ModalDialog } from './ModalDialog';
import { GameLogCard } from './GameLogCard';
import { ReplayScriptPanel } from './ReplayScriptPanel';
import { BattlemapModal } from './app/lazy';
import type { CampaignRecord } from '../types/campaign';
import type { CombatEncounterState } from '../types/combat';
import { eventVisibleTo, type GameLogEvent } from '../engine/game-log';
import {
  buildTimeline,
  encounterAsPlayersSaw,
  eventsUpTo,
  formatDuration,
  listSessionEntries,
  nextRollAfter,
  playbackClock,
  restoreImages,
  stateAt,
  type PlaybackSpeed,
  type SessionListEntry,
  type SessionRecord,
} from '../engine/replay';
import { autoLinkBinderEntities, buildSessionRecapMarkdown, buildTavernGazetteHtml, openTavernGazettePrint } from '../engine/session-recap';
import type { CombatLogEntry } from '../types/combat';
import type { ReplayData, ReplayListInfo } from '../state/store/replay';

/** What the dialog needs from the store (it never touches storage itself). */
export interface ReplayApi {
  campaign: CampaignRecord;
  activeSession: SessionRecord | null;
  loadList: () => Promise<ReplayListInfo>;
  loadData: (range: { sessionId?: string; campaignId: string; from: number; to: number }) => Promise<ReplayData>;
  onStart: () => void;
  onEnd: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => Promise<void>;
  autoRecord: boolean;
  onSetAutoRecord: (on: boolean) => void;
  activeCharacterName?: string;
  onAddMacro?: (label: string, expr: string) => import('../state/store/table-tools').TableToolResult;
  onAddScriptMacro?: (label: string, script: string) => import('../state/store/table-tools').TableToolResult;
  onSaveToBinder?: (entry: Omit<import('../types/campaign').CampaignEntry, 'updatedAt'>) => void;
  onShareHandout?: (entry: import('../types/campaign').CampaignEntry) => void;
}

interface ReplayModalProps {
  isOpen: boolean;
  onClose: () => void;
  api: ReplayApi;
}

const noop = () => {};
const SPEEDS: Array<{ id: PlaybackSpeed; label: string; title: string }> = [
  { id: 1, label: '1×', title: 'Real time' },
  { id: 2, label: '2×', title: 'Twice as fast' },
  { id: 8, label: '8×', title: 'Eight times as fast' },
  { id: 'fast', label: 'Fast', title: '8× and skips quiet stretches over 30 seconds' },
];

function dateText(ms: number): string {
  return new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

function entryStart(e: SessionListEntry): number {
  return e.kind === 'recorded' ? e.session.startedAt : e.startedAt;
}

/** Session Replay: the list of sessions, and a player for one (battlemap, game log, scrubber). */
export function ReplayModal({ isOpen, onClose, api }: ReplayModalProps) {
  const { campaign, activeSession } = api;
  const [info, setInfo] = useState<ReplayListInfo | null>(null);
  const [selected, setSelected] = useState<SessionListEntry | null>(null);
  const [data, setData] = useState<ReplayData | null>(null);
  const [loading, setLoading] = useState(false);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [asPlayers, setAsPlayers] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [scriptOpen, setScriptOpen] = useState(false);
  const [recapCopied, setRecapCopied] = useState(false);
  const [binderSaved, setBinderSaved] = useState(false);
  const [gazetteShared, setGazetteShared] = useState(false);
  const recapTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const binderTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const shareTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const revokeTimersRef = useRef<number[]>([]);
  const tRef = useRef(0);
  const logEndRef = useRef<HTMLDivElement | null>(null);
  const loadSeqRef = useRef(0);

  const recorded = campaign.sessions;
  const entries = useMemo(
    () => (info ? listSessionEntries(recorded ?? [], info.logTimes.map((timestamp) => ({ timestamp }))) : []),
    [info, recorded]
  );

  // load the list whenever the dialog opens, and again when a session starts, ends or is removed
  const sessionKey = (recorded ?? []).map((s) => `${s.id}:${s.endedAt ?? ''}:${s.title}`).join('|');
  useEffect(() => {
    if (!isOpen) return;
    let live = true;
    void api.loadList().then((i) => {
      if (live) setInfo(i);
    });
    return () => {
      live = false;
    };
    // api.loadList changes identity with the store; the list only needs to follow the sessions
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, sessionKey]);

  useEffect(() => {
    if (!isOpen) {
      loadSeqRef.current += 1;
      setPlaying(false);
      setLoading(false);
      setSelected(null);
      setData(null);
      setScriptOpen(false);
      setRecapCopied(false);
      setBinderSaved(false);
      setGazetteShared(false);
      clearTimeout(recapTimerRef.current);
      clearTimeout(binderTimerRef.current);
      clearTimeout(shareTimerRef.current);
    }
  }, [isOpen]);

  useEffect(
    () => () => {
      loadSeqRef.current += 1;
      clearTimeout(recapTimerRef.current);
      clearTimeout(binderTimerRef.current);
      clearTimeout(shareTimerRef.current);
      for (const id of revokeTimersRef.current) clearTimeout(id);
      revokeTimersRef.current = [];
    },
    []
  );

  const timeline = useMemo(() => {
    if (!data || !selected) return null;
    const startAt = entryStart(selected);
    const endAt = selected.kind === 'recorded' ? selected.session.endedAt : selected.endedAt;
    return buildTimeline(data.frames, data.events, { startAt, ...(endAt !== undefined ? { endAt } : {}) });
  }, [data, selected]);

  const activity = useMemo(() => (timeline ? timeline.steps.map((s) => s.at) : []), [timeline]);

  const watch = async (entry: SessionListEntry) => {
    const reqId = ++loadSeqRef.current;
    setSelected(entry);
    setData(null);
    setPlaying(false);
    setLoading(true);
    setAsPlayers(false);
    setScriptOpen(false);
    const from = entryStart(entry);
    const to = entry.kind === 'recorded' ? (entry.session.endedAt ?? Date.now()) : entry.endedAt;
    try {
      const loaded = await api.loadData({
        ...(entry.kind === 'recorded' ? { sessionId: entry.session.id } : {}),
        campaignId: entry.kind === 'recorded' ? entry.session.campaignId : campaign.id,
        from: from - 1,
        to: to + 1000,
      });
      if (reqId !== loadSeqRef.current) return;
      setData(loaded);
      const start = loaded.frames[0]?.timestamp ?? from;
      tRef.current = start;
      setT(start);
    } catch {
      if (reqId !== loadSeqRef.current) return;
      setData(null);
    } finally {
      if (reqId === loadSeqRef.current) setLoading(false);
    }
  };

  // playback: advance session time from wall time while playing
  useEffect(() => {
    if (!playing || !timeline) return;
    let last = performance.now();
    const clock = playbackClock(speed);
    const id = window.setInterval(() => {
      const now = performance.now();
      const next = clock.advance(tRef.current, now - last, activity, timeline.endAt);
      last = now;
      tRef.current = next;
      setT(next);
      if (next >= timeline.endAt) setPlaying(false);
    }, 100);
    return () => window.clearInterval(id);
  }, [playing, speed, timeline, activity]);

  const rawState = useMemo(() => (timeline ? stateAt(timeline, t) : null), [timeline, t]);
  const recordedByPlayer = selected?.kind === 'recorded' && selected.session.recordedAs === 'player';
  const playerView = recordedByPlayer || asPlayers;

  const shown: CombatEncounterState | null = useMemo(() => {
    if (!rawState || !data) return null;
    const withImages = restoreImages(rawState, data.assets);
    // a player's own recording is already what they saw; only the DM's recording needs redacting for "Player view"
    return asPlayers && !recordedByPlayer ? encounterAsPlayersSaw(withImages) : withImages;
  }, [rawState, data, asPlayers, recordedByPlayer]);

  const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  const isVisibleToPlayersAtEvent = (e: GameLogEvent): boolean => {
    if (!eventVisibleTo(e, { isHost: false, ids: [] })) return false;
    const evState = timeline ? stateAt(timeline, e.timestamp) : rawState;
    const hiddenNames = (evState?.combatants ?? [])
      .filter((c) => c.hidden)
      .map((c) => c.name.trim())
      .filter(Boolean);
    if (hiddenNames.length === 0) return true;
    const hay = `${e.text}\n${e.card?.label ?? ''}`;
    return !hiddenNames.some((n) => new RegExp(`\\b${escapeRegex(n)}\\b`, 'i').test(hay));
  };

  const lines: GameLogEvent[] = useMemo(() => {
    if (!timeline) return [];
    const upTo = eventsUpTo(timeline, t);
    if (!playerView) return upTo;
    return upTo.filter(isVisibleToPlayersAtEvent);
  }, [timeline, t, playerView, rawState]);

  useEffect(() => {
    logEndRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [lines.length]);

  const seek = (value: number) => {
    tRef.current = value;
    setT(value);
  };

  const buildRecap = (forPlayers = playerView) => {
    const title = selected?.kind === 'recorded' ? selected.session.title : 'Session Recap';
    const sourceEvents = forPlayers
      ? (data?.events ?? []).filter(isVisibleToPlayersAtEvent)
      : (data?.events ?? []);
    const entries: CombatLogEntry[] = sourceEvents.map((e, idx) => ({
      id: `replay-${e.seq ?? idx}`,
      round: timeline ? (stateAt(timeline, e.timestamp)?.round ?? 0) : 0,
      timestamp: e.timestamp,
      message: e.text,
      severity: e.card?.crit || e.tone === 'crit' ? 'crit' : e.card?.fumble ? 'fumble' : e.tone === 'warn' ? 'warning' : 'info',
    }));
    return { title, md: buildSessionRecapMarkdown(title, entries) };
  };

  const span = timeline ? Math.max(1, timeline.endAt - timeline.startAt) : 1;
  const markerX = (at: number) => Math.round(((at - (timeline?.startAt ?? 0)) / span) * 1000);

  const controls = timeline && (
    <div className="replay__controls">
      <div className="forge-row wrap gap-2">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            if (!playing && t >= timeline.endAt) seek(timeline.startAt);
            setPlaying((p) => !p);
          }}
        >
          {playing ? 'Pause' : 'Play'}
        </button>
        <div className="mode-switcher" role="group" aria-label="Playback speed">
          {SPEEDS.map((s) => (
            <button
              key={String(s.id)}
              type="button"
              className={`mode-switcher-btn ${speed === s.id ? 'active' : ''}`}
              aria-pressed={speed === s.id}
              title={s.title}
              onClick={() => setSpeed(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn"
          disabled={nextRollAfter(timeline, t) === null}
          onClick={() => {
            const next = nextRollAfter(timeline, t);
            if (next !== null) seek(next);
          }}
        >
          Next roll
        </button>
        <span className="tabular forge-muted text-md" aria-live="off">
          {formatDuration(t - timeline.startAt)} / {formatDuration(timeline.endAt - timeline.startAt)}
        </span>
        {!recordedByPlayer && timeline.frames.length > 0 && (
          <div className="mode-switcher" role="group" aria-label="Replay view">
            <button type="button" className={`mode-switcher-btn ${!asPlayers ? 'active' : ''}`} aria-pressed={!asPlayers} onClick={() => setAsPlayers(false)}>
              DM view
            </button>
            <button type="button" className={`mode-switcher-btn ${asPlayers ? 'active' : ''}`} aria-pressed={asPlayers} onClick={() => setAsPlayers(true)}>
              Player view
            </button>
          </div>
        )}
        <button
          type="button"
          className="btn"
          aria-expanded={scriptOpen}
          onClick={() => {
            setPlaying(false);
            setScriptOpen((v) => !v);
          }}
        >
          {scriptOpen ? 'Close script' : 'Create script'}
        </button>
        <button
          type="button"
          className="btn"
          disabled={!data || data.events.length === 0}
          onClick={() => {
            const { md } = buildRecap();
            if (!navigator.clipboard?.writeText) {
              console.warn('Clipboard API unavailable for session recap copy.');
              return;
            }
            void navigator.clipboard
              .writeText(md)
              .then(() => {
                setRecapCopied(true);
                clearTimeout(recapTimerRef.current);
                recapTimerRef.current = window.setTimeout(() => setRecapCopied(false), 1800);
              })
              .catch((err) => {
                console.warn('Failed to copy session recap:', err);
              });
          }}
        >
          {recapCopied ? 'Copied recap' : 'Copy recap'}
        </button>
        <button
          type="button"
          className="btn"
          disabled={!data || data.events.length === 0}
          onClick={() => {
            const { title, md } = buildRecap();
            const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'session-recap'}.md`;
            a.click();
            const tId = window.setTimeout(() => {
              URL.revokeObjectURL(url);
              revokeTimersRef.current = revokeTimersRef.current.filter((id) => id !== tId);
            }, 1000);
            revokeTimersRef.current.push(tId);
          }}
        >
          Recap .md
        </button>
        <button
          type="button"
          className="btn"
          disabled={!data || data.events.length === 0}
          onClick={() => {
            const title = selected?.kind === 'recorded' ? selected.session.title : 'Session Chronicle';
            const sourceEvents = playerView
              ? (data?.events ?? []).filter(isVisibleToPlayersAtEvent)
              : (data?.events ?? []);
            const entries: CombatLogEntry[] = sourceEvents.map((e, idx) => ({
              id: `replay-${e.seq ?? idx}`,
              round: timeline ? (stateAt(timeline, e.timestamp)?.round ?? 0) : 0,
              timestamp: e.timestamp,
              message: e.text,
              severity: e.card?.crit || e.tone === 'crit' ? 'crit' : e.card?.fumble ? 'fumble' : e.tone === 'warn' ? 'warning' : 'info',
            }));
            const html = buildTavernGazetteHtml(title, entries);
            openTavernGazettePrint(html);
          }}
        >
          Print Gazette
        </button>
        {api.onSaveToBinder && (
          <button
            type="button"
            className="btn"
            data-testid="replay-save-binder-btn"
            disabled={!data || data.events.length === 0}
            onClick={() => {
              const { title, md } = buildRecap();
              const linkedBody = autoLinkBinderEntities(
                md,
                api.campaign.entries.map((e) => e.title)
              );
              api.onSaveToBinder?.({
                id: `recap-${selected?.kind === 'recorded' ? selected.session.id : Date.now().toString(36)}`,
                category: 'session',
                title,
                summary: `Auto-saved chronicle (${data?.events.length ?? 0} events)`,
                body: linkedBody,
                tags: ['recap', 'chronicle'],
                status: 'active',
              });
              setBinderSaved(true);
              clearTimeout(binderTimerRef.current);
              binderTimerRef.current = window.setTimeout(() => setBinderSaved(false), 1800);
            }}
          >
            {binderSaved ? 'Saved to Binder' : 'Save to Binder'}
          </button>
        )}
        {api.onShareHandout && (
          <button
            type="button"
            className="btn"
            data-testid="replay-share-gazette-btn"
            disabled={!data || data.events.length === 0}
            onClick={() => {
              const { title, md } = buildRecap(true);
              const visibleCount = (data?.events ?? []).filter(isVisibleToPlayersAtEvent).length;
              api.onShareHandout?.({
                id: `gazette-${selected?.kind === 'recorded' ? selected.session.id : Date.now().toString(36)}`,
                category: 'session',
                title,
                summary: `Tavern Gazette (${visibleCount} events)`,
                body: md,
                tags: ['gazette', 'recap'],
                status: 'active',
                updatedAt: new Date().toISOString(),
              });
              setGazetteShared(true);
              clearTimeout(shareTimerRef.current);
              shareTimerRef.current = window.setTimeout(() => setGazetteShared(false), 1800);
            }}
          >
            {gazetteShared ? 'Sent to players!' : 'Send Gazette to Players'}
          </button>
        )}
      </div>
      <div className="replay__scrub">
        <input
          type="range"
          className="replay__range"
          aria-label="Replay position"
          min={timeline.startAt}
          max={timeline.endAt}
          step={1}
          value={Math.min(Math.max(t, timeline.startAt), timeline.endAt)}
          onChange={(e) => seek(Number(e.target.value))}
        />
        <svg className="replay__markers" viewBox="0 0 1000 10" preserveAspectRatio="none" aria-hidden="true">
          {timeline.markers.map((m, i) => (
            <rect key={i} x={markerX(m.at)} y={0} width={3} height={10} className={`replay__marker replay__marker--${m.kind}`}>
              <title>{m.label}</title>
            </rect>
          ))}
        </svg>
      </div>
    </div>
  );

  return (
    <ModalDialog wide isOpen={isOpen} onClose={onClose} title={selected ? `Session Replay — ${selected.kind === 'recorded' ? selected.session.title : 'Game log'}` : 'Session Replay'}>
      <div className="forge-stack replay">
        {!selected && (
          <>
            <div className="forge-row-between wrap gap-2">
              <div className="forge-muted text-md">
                {activeSession ? (
                  <>Recording {activeSession.title}. </>
                ) : (
                  <>Not recording. </>
                )}
                Sessions are recorded in this browser; what you see here is what this browser saw.
              </div>
              <div className="forge-row wrap gap-2">
                {activeSession ? (
                  <button type="button" className="btn btn-danger" onClick={api.onEnd}>
                    End session
                  </button>
                ) : (
                  <button type="button" className="btn btn-primary" onClick={api.onStart}>
                    Start session
                  </button>
                )}
              </div>
            </div>
            <label className="forge-row gap-2 clickable">
              <input type="checkbox" checked={api.autoRecord} onChange={(e) => api.onSetAutoRecord(e.target.checked)} />
              <span>Start recording by itself at the first battlemap change</span>
            </label>
            {info === null && <div className="forge-muted">Loading...</div>}
            {info !== null && entries.length === 0 && <div className="forge-muted">Nothing recorded yet. Press Start session, then play.</div>}
            <ul className="replay__list">
              {entries.map((e) => {
                const key = e.kind === 'recorded' ? e.session.id : `log-${e.startedAt}`;
                if (e.kind === 'log') {
                  return (
                    <li key={key} className="replay__row">
                      <div>
                        <strong>Game log only</strong>
                        <div className="forge-muted text-md">
                          {dateText(e.startedAt)} · {formatDuration(e.endedAt - e.startedAt)} · {e.count} lines · no battlemap recorded
                        </div>
                      </div>
                      <button type="button" className="btn" onClick={() => void watch(e)}>
                        Watch log
                      </button>
                    </li>
                  );
                }
                const s = e.session;
                const frames = info?.frameCounts[s.id] ?? 0;
                const running = s.endedAt === undefined;
                return (
                  <li key={key} className="replay__row">
                    <div>
                      {renaming?.id === s.id ? (
                        <form
                          className="forge-row gap-2"
                          onSubmit={(ev) => {
                            ev.preventDefault();
                            api.onRename(s.id, renaming.title);
                            setRenaming(null);
                          }}
                        >
                          <input
                            className="forge-input"
                            aria-label="Session title"
                            value={renaming.title}
                            onChange={(ev) => setRenaming({ id: s.id, title: ev.target.value })}
                            autoFocus
                          />
                          <button type="submit" className="btn btn-primary">
                            Save
                          </button>
                          <button type="button" className="btn" onClick={() => setRenaming(null)}>
                            Cancel
                          </button>
                        </form>
                      ) : (
                        <strong>
                          Session {s.number}: {s.title}
                        </strong>
                      )}
                      <div className="forge-muted text-md">
                        {dateText(s.startedAt)} · {running ? 'recording now' : formatDuration((s.endedAt ?? s.startedAt) - s.startedAt)} · {frames} frame
                        {frames === 1 ? '' : 's'} · recorded on this computer{s.recordedAs === 'player' ? ' as a player' : ''}
                        {s.auto ? ' · started by itself' : ''}
                      </div>
                      {confirmDelete === s.id && (
                        <div className="subpanel forge-row wrap gap-2" role="alertdialog" aria-label="Confirm delete replay">
                          <span>Delete the replay of session {s.number}? The game log lines stay.</span>
                          <button
                            type="button"
                            className="btn btn-danger"
                            onClick={() =>
                              void api.onDelete(s.id).then(() => {
                                setConfirmDelete(null);
                              })
                            }
                          >
                            Yes, delete the replay
                          </button>
                          <button type="button" className="btn" onClick={() => setConfirmDelete(null)}>
                            Keep it
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="forge-row wrap gap-2">
                      <button type="button" className="btn btn-primary" onClick={() => void watch(e)}>
                        Watch
                      </button>
                      <button type="button" className="btn" onClick={() => setRenaming({ id: s.id, title: s.title })}>
                        Rename
                      </button>
                      <button type="button" className="btn" onClick={() => setConfirmDelete(s.id)}>
                        Delete
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        {selected && (
          <>
            <div className="forge-row gap-2">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  loadSeqRef.current += 1;
                  setPlaying(false);
                  setLoading(false);
                  setSelected(null);
                  setData(null);
                }}
              >
                ← All sessions
              </button>
              {selected.kind === 'recorded' && selected.session.endedAt === undefined && (
                <span className="forge-muted text-md">Still recording: this shows what was captured up to opening it.</span>
              )}
            </div>
            {loading && <div className="forge-muted">Loading...</div>}
            {timeline && (
              <>
                {controls}
                {scriptOpen && (
                  <ReplayScriptPanel
                    timeline={timeline}
                    currentTime={t}
                    shown={shown}
                    playerView={playerView}
                    {...(api.activeCharacterName ? { activeCharacterName: api.activeCharacterName } : {})}
                    {...(api.onAddMacro ? { onAddMacro: api.onAddMacro } : {})}
                    {...(api.onAddScriptMacro ? { onAddScriptMacro: api.onAddScriptMacro } : {})}
                    onClose={() => setScriptOpen(false)}
                  />
                )}
                <div className="replay__stage">
                  <div className="replay__map" aria-label="Replayed battlemap">
                    {shown ? (
                      <Suspense fallback={<div className="forge-muted">Loading map...</div>}>
                        <BattlemapModal
                          isOpen
                          embedded
                          encounter={shown}
                          playerView={playerView}
                          onTogglePlayerView={noop}
                          onClose={noop}
                          onMoveToken={noop}
                          onSetMapImage={noop}
                          onAddTemplate={noop}
                          onClearTemplates={noop}
                          onToggleFogCells={noop}
                          onFillAllFog={noop}
                          onClearAllFog={noop}
                          onSetTerrainCell={noop}
                          onClearTerrain={noop}
                          onUpdateMapSettings={noop}
                        />
                      </Suspense>
                    ) : (
                      <div className="forge-muted">No battlemap was recorded for this stretch. The game log is shown.</div>
                    )}
                  </div>
                  <div className="replay__log" aria-label="Replayed game log" role="log">
                    {lines.length === 0 && <div className="forge-muted">Nothing rolled or said yet.</div>}
                    {lines.map((e, i) => {
                      const time = new Date(e.timestamp).toLocaleTimeString();
                      if (e.card) {
                        return <GameLogCard key={`${e.timestamp}-${i}`} card={e.card} who={e.senderName} time={time} dmOnly={e.visibility === 'dm_hidden'} whisper={e.kind === 'whisper'} />;
                      }
                      return (
                        <div key={`${e.timestamp}-${i}`} className={`log-line ${e.kind === 'chat' ? 'log-line--chat' : ''}`}>
                          <span className="log-line__who">{e.senderName}: </span>
                          {e.text}
                          <span className="forge-muted"> {time}</span>
                        </div>
                      );
                    })}
                    <div ref={logEndRef} />
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </ModalDialog>
  );
}
