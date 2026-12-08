import { useState } from 'react';
import type { TurnStripModel } from '../engine/turn-strip';

interface TurnStripProps {
  model: TurnStripModel | null;
  /** Live Table player: tell the DM the turn is over. */
  onEndMyTurn: () => void;
  /** Advance the turn (the DM, or a player running their own fight with no table). */
  onNextTurn: () => void;
}

const PIPS = [
  { key: 'action', label: 'Action' },
  { key: 'bonusAction', label: 'Bonus' },
  { key: 'reaction', label: 'Reaction' },
] as const;

/**
 * One row that says whose turn it is. Built once in `panels.tsx` and shown above every layout (and at the top of the
 * battlemap dialog). All the deciding is in `turnStripModel`; this only draws it.
 */
export function TurnStrip({ model, onEndMyTurn, onNextTurn }: TurnStripProps) {
  // the turn this player already ended: the strip waits for the DM until the turn changes
  const [endedKey, setEndedKey] = useState<string | null>(null);
  if (!model) return null;

  const mine = model.mode === 'mine';
  const waiting = mine && model.endTurn === 'turn_done' && endedKey === model.turnKey;
  const title = mine ? 'Your turn' : `${model.activeName}'s turn`;

  return (
    <div
      className={`subpanel turn-strip turn-strip--${model.mode}`}
      role="status"
      aria-label="Turn"
      data-turn-strip={model.mode}
    >
      <div className="turn-strip__main">
        <strong className="turn-strip__title">{title}</strong>
        {mine && <span className="turn-strip__name">{model.activeName}</span>}
        <span className="badge tabular">Round {model.round}</span>
        {model.upNext && <span className="badge turn-strip__next">You're next</span>}
        {model.playerEndedTurn && (
          <span className="badge turn-strip__next" data-turn-ended>
            {model.activeName} ended their turn
          </span>
        )}
        {model.economy && (
          <span className="turn-strip__pips">
            {PIPS.map((p) => {
              const used = model.economy?.[p.key] ?? false;
              return (
                <span
                  key={p.key}
                  className={`turn-strip__pip ${used ? 'is-used' : ''}`}
                  data-turn-pip={p.key}
                  data-used={used ? 'true' : 'false'}
                  aria-label={`${p.label} ${used ? 'used' : 'available'}`}
                >
                  {p.label}
                </span>
              );
            })}
          </span>
        )}
        {model.speedFeet !== null && (
          <span className="turn-strip__speed tabular">
            Speed {model.speedFeet} ft{model.dashed ? ' (Dashed)' : ''}
          </span>
        )}
      </div>
      {waiting ? (
        <span className="forge-muted turn-strip__waiting">Turn ended, waiting for the DM</span>
      ) : model.endTurn === 'turn_done' ? (
        <button
          type="button"
          className="btn btn-primary"
          title="Tell the DM your turn is over"
          onClick={() => {
            setEndedKey(model.turnKey);
            onEndMyTurn();
          }}
        >
          End turn
        </button>
      ) : model.endTurn === 'next_turn' ? (
        <button type="button" className={`btn ${mine || model.playerEndedTurn ? 'btn-primary' : ''}`} onClick={onNextTurn}>
          {mine ? 'End turn' : 'Next Turn'}
        </button>
      ) : null}
    </div>
  );
}
