import { useEffect, useState } from 'react';
import { formatDuration, type SessionRecord } from '../../engine/replay';
import { useContextMenu } from '../ContextMenuProvider';

interface RecButtonProps {
  session: SessionRecord | null;
  onStart: () => void;
  onEnd: () => void;
  onOpenReplay: () => void;
}

/** Top bar: Start session, or the red REC chip with the session number and running time and an End button. */
export function RecButton({ session, onStart, onEnd, onOpenReplay }: RecButtonProps) {
  const contextMenu = useContextMenu();
  const [now, setNow] = useState(() => Date.now());
  const startedAt = session?.startedAt;
  useEffect(() => {
    if (startedAt === undefined) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [startedAt]);

  if (!session) {
    return (
      <button
        type="button"
        className="btn"
        onClick={onStart}
        title="Start recording this session for Session Replay"
        onContextMenu={(e) =>
          contextMenu.openFromEvent(e, 'Session recording', [
            { key: 'g-rec', group: 'Session Replay' },
            { key: 'start', label: 'Start recording session', onSelect: onStart },
            { key: 'replay', label: 'Open Session Replay…', onSelect: onOpenReplay },
          ])
        }
      >
        Start session
      </button>
    );
  }
  return (
    <span
      className="rec-group"
      onContextMenu={(e) =>
        contextMenu.openFromEvent(e, 'Session recording', [
          { key: 'g-rec', group: `Recording S${session.number}` },
          { key: 'replay', label: 'Open Session Replay…', onSelect: onOpenReplay },
          { key: 'end', label: 'End session', danger: true, onSelect: onEnd },
        ])
      }
    >
      <button type="button" className="rec-chip" onClick={onOpenReplay} title={`Recording ${session.title}. Open Session Replay`}>
        <span className="rec-chip__dot" aria-hidden="true" />
        REC S{session.number} <span className="tabular">{formatDuration(now - session.startedAt)}</span>
      </button>
      <button type="button" className="btn" onClick={onEnd} title="Stop recording this session">
        End session
      </button>
    </span>
  );
}
