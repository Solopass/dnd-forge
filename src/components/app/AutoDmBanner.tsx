import { useState } from 'react';
import type { AppSectionProps } from './types';

/** Test-only banner for the Auto-DM (`#autodm=<scenario>`). Renders nothing unless a run exists. */
export function AutoDmBanner({ store }: Pick<AppSectionProps, 'store'>) {
  const run = store.autoDm;
  const [replies, setReplies] = useState<Record<number, string>>({});
  const [copied, setCopied] = useState('');
  if (!run) return null;
  const active = run.status !== 'finished' && run.status !== 'stopped';
  const copy = async (what: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      setCopied('');
    }
  };
  const download = () => {
    const blob = new Blob([run.reportJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `auto-dm-${run.scenarioId}-report.json`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="subpanel autodm-banner" role="status" aria-label="Auto-DM" data-autodm-status={run.status}>
      <div className="forge-row-between wrap gap-2">
        <span>
          <strong>
            Auto-DM: {run.scenarioId} · step {run.step}
          </strong>{' '}
          <span className="badge">{run.status}</span> <span className="forge-muted text-sm">{run.message}</span>
        </span>
        {active && (
          <span className="forge-row gap-2">
            {run.status === 'paused' ? (
              <button type="button" className="btn" onClick={store.resumeAutoDm}>
                Resume
              </button>
            ) : (
              <button type="button" className="btn" onClick={store.pauseAutoDm}>
                Pause
              </button>
            )}
            <button type="button" className="btn btn-danger" onClick={store.stopAutoDm}>
              Stop
            </button>
          </span>
        )}
      </div>
      {active && run.invites.some((i) => !i.linked) && (
        <div className="autodm-banner__invites">
          <div className="forge-row wrap gap-2">
            <button type="button" className="btn" data-autodm-new-invites="" onClick={() => void store.renewAutoDmInvites()}>
              New invites
            </button>
            <span className="forge-muted text-sm">
              {run.invites.some((i) => !i.linked && i.stale)
                ? 'An invite older than a minute may not link: make new ones and answer them quickly.'
                : 'Makes fresh invites for the seats that are not linked yet.'}
            </span>
          </div>
          {run.invites.map((inv) => (
            <div key={inv.peerId} className="forge-row wrap gap-2">
              <strong>Seat {inv.index + 1}</strong>
              {inv.linked ? (
                <span className="badge">linked</span>
              ) : (
                <>
                  <input
                    className="forge-input autodm-banner__code"
                    readOnly
                    aria-label={`Invite for seat ${inv.index + 1}`}
                    value={inv.code}
                    data-autodm-invite={String(inv.index)}
                  />
                  <button type="button" className="btn" onClick={() => void copy(`invite-${inv.index}`, inv.code)}>
                    {copied === `invite-${inv.index}` ? 'Copied' : 'Copy invite'}
                  </button>
                  <input
                    className="forge-input autodm-banner__code"
                    placeholder="Paste this seat's reply code"
                    aria-label={`Reply for seat ${inv.index + 1}`}
                    value={replies[inv.index] ?? ''}
                    data-autodm-reply={String(inv.index)}
                    onChange={(e) => setReplies((r) => ({ ...r, [inv.index]: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void store.submitAutoDmReply(inv.index, replies[inv.index] ?? '');
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-primary"
                    data-autodm-reply-submit={String(inv.index)}
                    onClick={() => void store.submitAutoDmReply(inv.index, replies[inv.index] ?? '')}
                  >
                    Link seat
                  </button>
                  {inv.stale && !inv.error && <span className="badge badge--warn">old invite</span>}
                  {inv.error && (
                    <span className="badge badge--danger" role="alert" data-autodm-seat-error={String(inv.index)}>
                      {inv.error}
                    </span>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      )}
      {run.report && (
        <div className="autodm-banner__report">
          <div className="forge-row wrap gap-2">
            <span>
              Rounds {run.report.rounds} · {run.report.invariantFailures.length} invariant failure(s) · {run.report.timeouts} timeout(s) · {run.report.errors.length} error(s)
            </span>
            <button type="button" className="btn" onClick={() => void copy('report', run.reportJson)}>
              {copied === 'report' ? 'Copied' : 'Copy report'}
            </button>
            <button type="button" className="btn" onClick={download}>
              Download report
            </button>
          </div>
          <details>
            <summary>Full report (JSON)</summary>
            <pre className="autodm-banner__json" data-autodm-report="">
              {run.reportJson}
            </pre>
          </details>
        </div>
      )}
    </div>
  );
}
