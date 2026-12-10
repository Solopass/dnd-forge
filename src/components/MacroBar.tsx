import { useState } from 'react';
import type { CharacterMacro } from '../engine/character-macros';
import type { TableToolResult } from '../state/store/table-tools';

interface MacroBarProps {
  macros: readonly CharacterMacro[];
  /** Rolls one macro through the usual dice path (a roll card in the game log). */
  onRoll: (label: string, expr: string) => void;
  onAdd: (label: string, expr: string) => TableToolResult;
  onRemove: (id: string) => void;
}

/** Quick-roll buttons for this character's macros ("Sneak attack" = 3d6), plus a small form to add one. */
export function MacroBar({ macros, onRoll, onAdd, onRemove }: MacroBarProps) {
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState('');
  const [expr, setExpr] = useState('');
  const [error, setError] = useState('');

  const add = () => {
    const res = onAdd(label, expr);
    if (res.ok) {
      setLabel('');
      setExpr('');
      setError('');
      setAdding(false);
    } else setError(res.error);
  };

  // no macros yet: just a small button, not an empty box
  if (macros.length === 0 && !adding) {
    return (
      <div className="macro-bar macro-bar--empty">
        <button
          type="button"
          className="btn btn-sm"
          aria-expanded={false}
          title="Add a macro for a roll you make often, like Sneak attack = 3d6"
          onClick={() => setAdding(true)}
        >
          + Macro
        </button>
      </div>
    );
  }

  return (
    <section className="card macro-bar" aria-label="Macros">
      <div className="card-header forge-row-between">
        <div className="forge-section-label">MACROS</div>
        <button type="button" className="btn btn-sm" aria-expanded={adding} onClick={() => setAdding(!adding)}>
          {adding ? 'Close' : '+ Macro'}
        </button>
      </div>
      <div className="forge-row wrap gap-2">
        {macros.map((m) => (
          <span key={m.id} className="macro-bar__chip">
            <button type="button" className="btn btn-sm" title={`Roll ${m.expr}`} onClick={() => onRoll(m.label, m.expr)}>
              {m.label}
              <span className="macro-bar__expr tabular">{m.expr}</span>
            </button>
            <button type="button" className="btn btn-sm" aria-label={`Remove macro ${m.label}`} onClick={() => onRemove(m.id)}>
              x
            </button>
          </span>
        ))}
      </div>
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
    </section>
  );
}
