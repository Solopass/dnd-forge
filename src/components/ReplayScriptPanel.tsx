import { useEffect, useMemo, useState } from 'react';
import { parseCommandScript } from '../engine/command-api';
import { formatDuration, type Timeline } from '../engine/replay';
import { extractScriptFromReplay, findTurnBounds } from '../engine/replay-to-script';
import type { CombatEncounterState } from '../types/combat';
import type { TableToolResult } from '../state/store/table-tools';

type RangeMode = 'turn' | 'upto' | 'marked' | 'all';

interface ReplayScriptPanelProps {
  timeline: Timeline;
  currentTime: number;
  shown: CombatEncounterState | null;
  playerView: boolean;
  activeCharacterName?: string;
  onAddMacro?: (label: string, expr: string) => TableToolResult;
  onAddScriptMacro?: (label: string, script: string) => TableToolResult;
  onClose: () => void;
}

/** Inline builder inside Session Replay to turn a replay slice into a reusable script macro or dice macros. */
export function ReplayScriptPanel({
  timeline,
  currentTime,
  shown,
  playerView,
  activeCharacterName,
  onAddMacro,
  onAddScriptMacro,
  onClose,
}: ReplayScriptPanelProps) {
  const [rangeMode, setRangeMode] = useState<RangeMode>('turn');
  const [markIn, setMarkIn] = useState<number>(timeline.startAt);
  const [markOut, setMarkOut] = useState<number>(timeline.endAt);
  const initialActorRef = useMemo(() => {
    if (!activeCharacterName) return '';
    const match = (shown?.combatants ?? []).find((c) => c.name.toLowerCase() === activeCharacterName.toLowerCase());
    return match ? match.id : activeCharacterName;
  }, [activeCharacterName, shown]);
  const [actorRef, setActorRef] = useState<string>(initialActorRef);
  const [actorOnly, setActorOnly] = useState<boolean>(Boolean(initialActorRef));
  const [includeRolls, setIncludeRolls] = useState(true);
  const [includeLogs, setIncludeLogs] = useState(false);
  const [collapseMoves, setCollapseMoves] = useState(true);
  const [includeWaits, setIncludeWaits] = useState(false);
  const [includeEndTurn, setIncludeEndTurn] = useState(true);

  const [scriptName, setScriptName] = useState('');
  const [draft, setDraft] = useState('');
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const visibleCombatants = useMemo(() => {
    const list = shown?.combatants ?? [];
    return playerView ? list.filter((c) => !c.hidden) : list;
  }, [shown, playerView]);

  const bounds = useMemo(() => {
    switch (rangeMode) {
      case 'turn':
        return findTurnBounds(timeline, currentTime);
      case 'upto':
        return { from: timeline.startAt, to: Math.max(timeline.startAt, currentTime) };
      case 'marked':
        return { from: Math.min(markIn, markOut), to: Math.max(markIn, markOut) };
      case 'all':
        return { from: timeline.startAt, to: timeline.endAt };
    }
  }, [rangeMode, timeline, currentTime, markIn, markOut]);

  const extracted = useMemo(
    () =>
      extractScriptFromReplay(timeline, {
        from: bounds.from,
        to: bounds.to,
        ...(actorRef ? { actorRef } : {}),
        actorOnly: Boolean(actorRef && actorOnly),
        playerView,
        includeRolls,
        includeLogs,
        collapseMoves,
        includeWaits,
        includeEndTurn,
      }),
    [timeline, bounds, actorRef, actorOnly, playerView, includeRolls, includeLogs, collapseMoves, includeWaits, includeEndTurn]
  );

  useEffect(() => {
    if (!dirty) setDraft(extracted.dsl);
  }, [extracted.dsl, dirty]);

  const parsed = useMemo(() => (draft.trim() ? parseCommandScript(draft) : null), [draft]);

  const copyText = async (text: string, label: string) => {
    setError('');
    try {
      await navigator.clipboard?.writeText(text);
      setStatus(`Copied ${label}.`);
    } catch {
      setError(`Could not copy ${label} in this browser.`);
    }
  };

  const saveScript = () => {
    if (!onAddScriptMacro) return;
    setError('');
    setStatus('');
    const res = onAddScriptMacro(scriptName.trim() || 'Replay macro', draft);
    if (res.ok) {
      setScriptName('');
      setStatus('Saved as script macro.');
    } else {
      setError(res.error);
    }
  };

  const saveDice = (label: string, expr: string) => {
    if (!onAddMacro) return;
    setError('');
    setStatus('');
    const res = onAddMacro(label, expr);
    if (res.ok) setStatus(`Saved dice macro "${label}".`);
    else setError(res.error);
  };

  return (
    <section className="subpanel forge-stack gap-2" aria-label="Create script from replay">
      <div className="forge-row-between wrap gap-2">
        <strong>Create script or macro from replay</strong>
        <button type="button" className="btn btn-sm" onClick={onClose}>
          Close
        </button>
      </div>

      <div className="forge-row wrap gap-2">
        <div className="mode-switcher" role="group" aria-label="Script time range">
          {([
            ['turn', 'Current turn'],
            ['upto', 'Up to here'],
            ['marked', 'Marked range'],
            ['all', 'Whole session'],
          ] as Array<[RangeMode, string]>).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              className={`mode-switcher-btn ${rangeMode === mode ? 'active' : ''}`}
              aria-pressed={rangeMode === mode}
              onClick={() => {
                setRangeMode(mode);
                setDirty(false);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {rangeMode === 'marked' && (
          <>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setMarkIn(currentTime);
                setDirty(false);
              }}
            >
              Mark In ({formatDuration(currentTime - timeline.startAt)})
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setMarkOut(currentTime);
                setDirty(false);
              }}
            >
              Mark Out ({formatDuration(currentTime - timeline.startAt)})
            </button>
          </>
        )}
        <span className="forge-muted text-sm tabular">
          {formatDuration(bounds.from - timeline.startAt)} → {formatDuration(bounds.to - timeline.startAt)}
        </span>
      </div>

      <div className="forge-row wrap gap-2">
        <label className="forge-row gap-2 text-sm">
          <span>Actor</span>
          <select
            className="forge-input"
            aria-label="Script actor"
            value={actorRef}
            onChange={(e) => {
              setActorRef(e.target.value);
              setDirty(false);
            }}
          >
            <option value="">All visible</option>
            {activeCharacterName && !visibleCombatants.some((c) => c.name.toLowerCase() === activeCharacterName.toLowerCase()) && (
              <option value={activeCharacterName}>{activeCharacterName} (self)</option>
            )}
            {visibleCombatants.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {actorRef && (
          <label className="forge-row gap-2 text-sm clickable">
            <input type="checkbox" checked={actorOnly} onChange={(e) => { setActorOnly(e.target.checked); setDirty(false); }} />
            <span>Only this actor</span>
          </label>
        )}
        <label className="forge-row gap-2 text-sm clickable">
          <input type="checkbox" checked={includeRolls} onChange={(e) => { setIncludeRolls(e.target.checked); setDirty(false); }} />
          <span>Rolls</span>
        </label>
        <label className="forge-row gap-2 text-sm clickable">
          <input type="checkbox" checked={includeLogs} onChange={(e) => { setIncludeLogs(e.target.checked); setDirty(false); }} />
          <span>Chat logs</span>
        </label>
        <label className="forge-row gap-2 text-sm clickable">
          <input type="checkbox" checked={collapseMoves} onChange={(e) => { setCollapseMoves(e.target.checked); setDirty(false); }} />
          <span>Collapse moves</span>
        </label>
        <label className="forge-row gap-2 text-sm clickable">
          <input type="checkbox" checked={includeWaits} onChange={(e) => { setIncludeWaits(e.target.checked); setDirty(false); }} />
          <span>Waits</span>
        </label>
        <label className="forge-row gap-2 text-sm clickable">
          <input type="checkbox" checked={includeEndTurn} onChange={(e) => { setIncludeEndTurn(e.target.checked); setDirty(false); }} />
          <span>End turn</span>
        </label>
      </div>

      <textarea
        className="forge-input tabular"
        aria-label="Generated command script"
        rows={5}
        placeholder="No actions found in this range. Try Whole session or check Chat logs."
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          setDirty(true);
        }}
      />

      <div className="forge-row wrap gap-2 text-sm">
        {parsed?.ok && <span className="forge-muted">Valid: {parsed.commands.length} command{parsed.commands.length === 1 ? '' : 's'}.</span>}
        {parsed && !parsed.ok && <span role="alert">{parsed.error}</span>}
        {extracted.truncated && !dirty && (
          <span className="forge-muted">
            Capped at {extracted.commands.length} of {extracted.totalCommands} steps. Narrow the range to keep everything.
          </span>
        )}
        {extracted.skippedHidden > 0 && (
          <span className="forge-muted">Skipped {extracted.skippedHidden} hidden/DM-only item{extracted.skippedHidden === 1 ? '' : 's'} (Player view).</span>
        )}
        {dirty && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setDraft(extracted.dsl);
              setDirty(false);
            }}
          >
            Reset to generated
          </button>
        )}
      </div>

      <div className="forge-row wrap gap-2">
        {onAddScriptMacro && (
          <>
            <input
              className="forge-input"
              aria-label="Replay script macro name"
              placeholder="Macro name…"
              value={scriptName}
              onChange={(e) => setScriptName(e.target.value)}
            />
            <button type="button" className="btn btn-primary btn-sm" disabled={!parsed?.ok} onClick={saveScript}>
              Save as Script Macro
            </button>
          </>
        )}
        <button type="button" className="btn btn-sm" disabled={!draft.trim()} onClick={() => void copyText(draft, 'DSL')}>
          Copy DSL
        </button>
        <button
          type="button"
          className="btn btn-sm"
          disabled={!parsed?.ok}
          onClick={() => void copyText(parsed?.ok ? JSON.stringify(parsed.commands, null, 2) : extracted.json, 'JSON')}
        >
          Copy JSON
        </button>
      </div>

      {onAddMacro && extracted.diceMacros.length > 0 && (
        <div className="forge-row wrap gap-2">
          <span className="forge-muted text-sm">Quick-save dice roll:</span>
          {extracted.diceMacros.map((m) => (
            <button
              key={`${m.label}|${m.expr}`}
              type="button"
              className="pill"
              onClick={() => saveDice(m.label, m.expr)}
              title={`Save "${m.label} = ${m.expr}" as a 1-click dice macro`}
            >
              + {m.label} ({m.expr})
            </button>
          ))}
        </div>
      )}

      {error && (
        <div className="forge-muted text-sm" role="alert">
          {error}
        </div>
      )}
      {status && (
        <div className="forge-muted text-sm" role="status">
          {status}
        </div>
      )}
    </section>
  );
}
