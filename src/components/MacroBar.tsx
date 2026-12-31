import { useEffect, useRef, useState } from 'react';
import type { CharacterMacro } from '../engine/character-macros';
import {
  COMMAND_EXAMPLES,
  parseCommandScript,
  type CommandRunResult,
  type CommandStepLog,
} from '../engine/command-api';
import type { TableToolResult } from '../state/store/table-tools';
import { useContextMenu } from './ContextMenuProvider';
import { copyToClipboard } from './ContextMenu';

interface MacroBarProps {
  macros: readonly CharacterMacro[];
  /** Rolls one dice macro through the usual dice path (a roll card in the game log). */
  onRoll: (label: string, expr: string) => void;
  onAdd: (label: string, expr: string) => TableToolResult;
  onRemove: (id: string) => void;
  /** Optional Phase 1 command script runner. */
  onRunScript?: (script: string, opts?: { onStep?: (entry: CommandStepLog) => void }) => Promise<CommandRunResult>;
  onCancelScript?: () => void;
  runningScript?: boolean;
  onAddScript?: (label: string, script: string) => TableToolResult;
}

/** Quick-roll buttons for this character's macros ("Sneak attack" = 3d6) and optional multi-step command scripts. */
export function MacroBar({
  macros,
  onRoll,
  onAdd,
  onRemove,
  onRunScript,
  onCancelScript,
  runningScript = false,
  onAddScript,
}: MacroBarProps) {
  const contextMenu = useContextMenu();
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState('');
  const [expr, setExpr] = useState('');
  const [error, setError] = useState('');

  const [scripting, setScripting] = useState(false);
  const [scriptText, setScriptText] = useState('');
  const [scriptName, setScriptName] = useState('');
  const [scriptError, setScriptError] = useState('');
  const [scriptInfo, setScriptInfo] = useState('');
  const [stepLogs, setStepLogs] = useState<CommandStepLog[]>([]);
  const mountedRef = useRef(true);
  const runSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const add = () => {
    const res = onAdd(label, expr);
    if (res.ok) {
      setLabel('');
      setExpr('');
      setError('');
      setAdding(false);
    } else setError(res.error);
  };

  const validateScript = () => {
    const parsed = parseCommandScript(scriptText);
    if (!parsed.ok) {
      setScriptError(parsed.error);
      setScriptInfo('');
      return;
    }
    setScriptError('');
    setScriptInfo(`Valid: ${parsed.commands.length} command${parsed.commands.length === 1 ? '' : 's'}.`);
  };

  const runScript = async (raw: string) => {
    if (!onRunScript) return;
    const seq = ++runSeqRef.current;
    setScriptError('');
    setScriptInfo('');
    setStepLogs([]);
    const res = await onRunScript(raw, {
      onStep: (entry) => {
        if (!mountedRef.current || runSeqRef.current !== seq) return;
        setStepLogs((prev) => [...prev, entry]);
      },
    });
    if (!mountedRef.current || runSeqRef.current !== seq) return;
    if (res.ok) {
      setScriptInfo(`Done: ${res.executed} step${res.executed === 1 ? '' : 's'}.`);
    } else {
      setScriptError(res.error ?? (res.aborted ? 'Cancelled.' : 'Script failed.'));
    }
  };

  const saveScriptMacro = () => {
    if (!onAddScript) return;
    const res = onAddScript(scriptName, scriptText);
    if (res.ok) {
      setScriptName('');
      setScriptError('');
      setScriptInfo('Saved as script macro.');
    } else {
      setScriptError(res.error);
      setScriptInfo('');
    }
  };

  // no macros yet: just compact buttons, not an empty box
  if (macros.length === 0 && !adding && !scripting) {
    return (
      <div className="macro-bar macro-bar--empty forge-row gap-2">
        <button
          type="button"
          className="btn btn-sm"
          aria-expanded={false}
          title="Add a macro for a roll you make often, like Sneak attack = 3d6"
          onClick={() => setAdding(true)}
        >
          + Macro
        </button>
        {onRunScript && (
          <button
            type="button"
            className="btn btn-sm"
            aria-expanded={false}
            title="Run or save a multi-step command script"
            onClick={() => setScripting(true)}
          >
            Run Script
          </button>
        )}
      </div>
    );
  }

  return (
    <section className="card macro-bar" aria-label="Macros">
      <div className="card-header forge-row-between">
        <div className="forge-section-label">MACROS</div>
        <div className="forge-row gap-2">
          {onRunScript && (
            <button type="button" className="btn btn-sm" aria-expanded={scripting} onClick={() => setScripting(!scripting)}>
              {scripting ? 'Close Script' : 'Run Script'}
            </button>
          )}
          <button type="button" className="btn btn-sm" aria-expanded={adding} onClick={() => setAdding(!adding)}>
            {adding ? 'Close' : '+ Macro'}
          </button>
        </div>
      </div>
      {macros.length > 0 && (
        <div className="forge-row wrap gap-2">
          {macros.map((m) => (
            <span
              key={m.id}
              className="macro-bar__chip"
              onContextMenu={(e) =>
                contextMenu.openFromEvent(e, `${m.label} macro`, [
                  { key: 'g-macro', group: m.label },
                  {
                    key: 'run',
                    label: m.script ? 'Run script' : `Roll (${m.expr})`,
                    onSelect: () => {
                      if (m.script && onRunScript) {
                        setScripting(true);
                        setScriptText(m.script);
                        void runScript(m.script);
                      } else {
                        onRoll(m.label, m.expr);
                      }
                    },
                  },
                  {
                    key: 'copy',
                    label: m.script ? 'Copy script' : `Copy formula (${m.expr})`,
                    onSelect: () => copyToClipboard(m.script ?? m.expr),
                  },
                  {
                    key: 'delete',
                    label: 'Delete macro',
                    danger: true,
                    onSelect: () => onRemove(m.id),
                  },
                ])
              }
            >
              <button
                type="button"
                className="btn btn-sm"
                title={m.script ? `Run script macro (${m.label})` : `Roll ${m.expr}`}
                disabled={Boolean(m.script && runningScript)}
                onClick={() => {
                  if (m.script && onRunScript) {
                    setScripting(true);
                    setScriptText(m.script);
                    void runScript(m.script);
                  } else {
                    onRoll(m.label, m.expr);
                  }
                }}
              >
                {m.label}
                <span className="macro-bar__expr tabular">{m.script ? 'script' : m.expr}</span>
              </button>
              <button type="button" className="btn btn-sm" aria-label={`Remove macro ${m.label}`} onClick={() => onRemove(m.id)}>
                x
              </button>
            </span>
          ))}
        </div>
      )}
      {adding && (
        <form
          className="forge-row wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <input className="forge-input" aria-label="Macro name" placeholder="Name" value={label} onChange={(e) => setLabel(e.target.value)} />
          <input className="forge-input tabular macro-bar__add" aria-label="Macro dice" placeholder="2d6+3" value={expr} onChange={(e) => setExpr(e.target.value)} />
          <button type="submit" className="btn btn-primary btn-sm">
            Add
          </button>
          {error && (
            <span className="forge-muted text-sm" role="alert">
              {error}
            </span>
          )}
        </form>
      )}
      {scripting && onRunScript && (
        <div className="forge-stack gap-2">
          <div className="forge-row wrap gap-2">
            {COMMAND_EXAMPLES.map((ex) => (
              <button
                key={ex.name}
                type="button"
                className="pill"
                onClick={() => {
                  setScriptText(ex.script);
                  setScriptName(ex.name);
                  setScriptError('');
                  setScriptInfo('');
                }}
              >
                {ex.name}
              </button>
            ))}
          </div>
          <textarea
            className="forge-input"
            aria-label="Command script"
            rows={4}
            placeholder={'hold_breath self\ndodge self\nroll 1d20+5 "Stealth"'}
            value={scriptText}
            onChange={(e) => setScriptText(e.target.value)}
          />
          <div className="forge-row wrap gap-2">
            <button type="button" className="btn btn-sm" onClick={validateScript} disabled={runningScript}>
              Validate
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void runScript(scriptText)} disabled={runningScript}>
              Run
            </button>
            {runningScript && onCancelScript && (
              <button type="button" className="btn btn-sm" onClick={onCancelScript}>
                Stop
              </button>
            )}
            {onAddScript && (
              <>
                <input
                  className="forge-input"
                  aria-label="Script macro name"
                  placeholder="Save as name…"
                  value={scriptName}
                  onChange={(e) => setScriptName(e.target.value)}
                />
                <button type="button" className="btn btn-sm" onClick={saveScriptMacro} disabled={runningScript}>
                  Save as Macro
                </button>
              </>
            )}
          </div>
          {scriptError && (
            <span className="forge-muted text-sm" role="alert">
              {scriptError}
            </span>
          )}
          {scriptInfo && (
            <span className="forge-muted text-sm" role="status">
              {scriptInfo}
            </span>
          )}
          {stepLogs.length > 0 && (
            <ul className="forge-stack text-sm" aria-label="Script execution log">
              {stepLogs.map((s) => (
                <li key={`${s.index}-${s.type}`}>
                  {s.ok ? '✓' : '✕'} {s.index + 1}. {s.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
