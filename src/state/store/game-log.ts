import { useCallback, useEffect, useRef, useState } from 'react';
import { LOG_PAGE, LOG_UI_LIMIT, type GameLogEvent, type GameLogFilter } from '../../engine/game-log';
import { loadGameLog } from '../../storage/db';
import type { StoreCore } from './core';
import type { ConsoleLine } from './types';

/** One saved row as a status-console line. */
export function lineFromRow(row: GameLogEvent): ConsoleLine {
  return {
    id: `g-${row.seq ?? `${row.timestamp}-${row.senderId}`}`,
    timestamp: new Date(row.timestamp).toLocaleTimeString(),
    at: row.timestamp,
    text: row.text,
    tone: row.tone,
    kind: row.kind,
    senderName: row.senderName,
    visibility: row.visibility,
    ...(row.to ? { to: row.to } : {}),
    ...(row.card ? { card: row.card } : {}),
    ...(row.remote ? { remote: true } : {}),
    ...(row.seq !== undefined ? { seq: row.seq } : {}),
  };
}

/**
 * Chat, whispers and the saved game log. The status console shows the last 200 saved lines of the current
 * campaign (newest first) and "Load older" pages further back; rows are written by `appendLog` (core.ts).
 */
export function useGameLogActions(core: StoreCore) {
  const { db, campaign, consoleLines, setConsoleLines, appendLog, flushGameLog, logKeepRef, liveStatus, dmRollsHidden, setDmRollsHidden } = core;
  const [gameLogFilter, setGameLogFilter] = useState<GameLogFilter>('all');
  const [canLoadOlderLog, setCanLoadOlderLog] = useState(false);
  const activeCampaignIdRef = useRef(campaign.id);
  activeCampaignIdRef.current = campaign.id;

  // show the last 200 saved lines of this campaign (also on a campaign switch: the log belongs to the campaign)
  useEffect(() => {
    let active = true;
    const startedAt = Date.now();
    void (async () => {
      try {
        await flushGameLog();
        const rows = await loadGameLog(campaign.id, { limit: LOG_UI_LIMIT }, db);
        if (!active) return;
        logKeepRef.current = Math.max(LOG_UI_LIMIT, rows.length);
        const seqs = new Set(rows.map((r) => r.seq));
        setConsoleLines((prev) => {
          // lines made while the log was loading stay on top; the greeting stays at the bottom
          const fresh = prev.filter((l) => l.id !== 'init-1' && (l.at ?? 0) >= startedAt && !(l.seq !== undefined && seqs.has(l.seq)));
          const greeting = prev.filter((l) => l.id === 'init-1');
          return [...fresh, ...rows.map(lineFromRow), ...greeting];
        });
        setCanLoadOlderLog(rows.length >= LOG_UI_LIMIT);
      } catch {
        // no saved log (private mode, blocked storage): the console just starts empty
      }
    })();
    return () => {
      active = false;
    };
  }, [campaign.id, flushGameLog, setConsoleLines, logKeepRef]);

  /** Adds the next 200 older saved lines below the ones shown. */
  const loadOlderLog = useCallback(async () => {
    const seqs = consoleLines.map((l) => l.seq).filter((n): n is number => n !== undefined);
    if (seqs.length === 0) {
      setCanLoadOlderLog(false);
      return;
    }
    const targetCampaignId = campaign.id;
    const oldest = Math.min(...seqs);
    const rows = await loadGameLog(targetCampaignId, { limit: LOG_PAGE, beforeSeq: oldest }, db);
    if (activeCampaignIdRef.current !== targetCampaignId) return;
    logKeepRef.current += rows.length;
    setConsoleLines((prev) => {
      const have = new Set(prev.map((l) => l.seq).filter((n): n is number => n !== undefined));
      return [...prev, ...rows.filter((r) => r.seq === undefined || !have.has(r.seq)).map(lineFromRow)];
    });
    setCanLoadOlderLog(rows.length >= LOG_PAGE);
  }, [campaign.id, consoleLines, setConsoleLines, logKeepRef]);

  /** Chat line for the whole table. */
  const sendChat = useCallback(
    (text: string): boolean => {
      const clean = text.trim();
      if (!clean) return false;
      appendLog(clean, 'info', { kind: 'chat', senderName: liveStatus.role === 'host' ? 'DM' : undefined });
      return true;
    },
    [appendLog, liveStatus.role]
  );

  /** A private line to the DM; only players at a table can send one (it returns false otherwise). */
  const sendWhisperToDm = useCallback(
    (text: string): boolean => {
      const clean = text.trim();
      if (!clean || liveStatus.role !== 'player') return false;
      appendLog(clean, 'info', { kind: 'whisper', visibility: 'whisper_dm', to: 'dm' });
      return true;
    },
    [appendLog, liveStatus.role]
  );

  /** The DM whispers to one connected player (host only). Returns false for empty text, a non-host, or an unknown seat. */
  const sendWhisperToPlayer = useCallback(
    (seatId: string, text: string): boolean => {
      const clean = text.trim();
      if (!clean || liveStatus.role !== 'host') return false;
      if (!liveStatus.peers.some((p) => (p.seatId ?? p.id) === seatId)) return false;
      appendLog(clean, 'info', { kind: 'whisper', visibility: 'whisper_dm', to: seatId, senderName: 'DM' });
      return true;
    },
    [appendLog, liveStatus.role, liveStatus.peers]
  );

  return { sendChat, sendWhisperToDm, sendWhisperToPlayer, dmRollsHidden, setDmRollsHidden, gameLogFilter, setGameLogFilter, loadOlderLog, canLoadOlderLog };
}
