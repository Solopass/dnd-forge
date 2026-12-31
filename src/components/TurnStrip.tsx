import { useEffect, useState } from 'react';
import type { TurnStripModel } from '../engine/turn-strip';
import { useContextMenu } from './ContextMenuProvider';
import type { ContextMenuItem } from './ContextMenu';

interface TurnStripProps {
  model: TurnStripModel | null;
  /** Live Table player: tell the DM the turn is over. */
  onEndMyTurn: () => void;
  /** Advance the turn (the DM, or a player running their own fight with no table). */
  onNextTurn: () => void;
  /** Optional post-fight or mid-fight encounter recap callback. */
  onShowSummary?: () => void;
  /** Optional deep link to Settings -> Initiative alert sound. */
  onOpenSoundSettings?: () => void;
}

const PIPS = [
  { key: 'action', label: 'Action' },
  { key: 'bonusAction', label: 'Bonus' },
  { key: 'reaction', label: 'Reaction' },
] as const;

const TIMER_PRESETS = [0, 60, 90] as const;

/**
 * One row that says whose turn it is. Built once in `panels.tsx` and shown above every layout (and at the top of the
 * battlemap dialog). All the deciding is in `turnStripModel`; this only draws it.
 */
export function TurnStrip({ model, onEndMyTurn, onNextTurn, onShowSummary, onOpenSoundSettings }: TurnStripProps) {
  const contextMenu = useContextMenu();
  // the turn this player already ended: the strip waits for the DM until the turn changes
  const [endedKey, setEndedKey] = useState<string | null>(null);
  const [timerPreset, setTimerPreset] = useState<(typeof TIMER_PRESETS)[number]>(0);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);

  const turnKey = model?.turnKey ?? '';

  useEffect(() => {
    if (timerPreset <= 0 || !turnKey) {
      setSecondsLeft(0);
      return;
    }
    setSecondsLeft(timerPreset);
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerPreset, turnKey]);

  if (!model) return null;

  const mine = model.mode === 'mine';
  const waiting = mine && model.endTurn === 'turn_done' && endedKey === model.turnKey;
  const title = mine ? 'Your turn' : `${model.activeName}'s turn`;

  const cycleTimer = () => {
    const idx = TIMER_PRESETS.indexOf(timerPreset);
    const next = TIMER_PRESETS[(idx + 1) % TIMER_PRESETS.length] ?? 0;
    setTimerPreset(next);
  };

  return (
    <div
      className={`subpanel turn-strip turn-strip--${model.mode}`}
      role="status"
      aria-label="Turn"
      data-turn-strip={model.mode}
      onContextMenu={(e) => {
        const items: ContextMenuItem[] = [];
        items.push({ key: 'g-turn', group: `${model.activeName} • Round ${model.round}` });
        if (model.endTurn === 'turn_done' && !waiting) {
          items.push({
            key: 'end-turn',
            label: 'End my turn',
            onSelect: () => {
              setEndedKey(model.turnKey);
              onEndMyTurn();
            },
          });
        } else if (model.endTurn === 'next_turn') {
          items.push({
            key: 'next-turn',
            label: mine ? 'End turn' : 'Next turn',
            onSelect: onNextTurn,
          });
          items.push({
            key: 'cycle-timer',
            label: timerPreset > 0 ? `Turn timer (${timerPreset}s) — cycle` : 'Turn timer — enable (60s)',
            onSelect: cycleTimer,
          });
          if (onShowSummary) {
            items.push({
              key: 'recap',
              label: 'Log encounter recap',
              onSelect: onShowSummary,
            });
          }
        }
        if (onOpenSoundSettings) {
          items.push({ key: 'g-settings', group: 'Settings' });
          items.push({
            key: 'sound-settings',
            label: 'Initiative alert sound…',
            onSelect: onOpenSoundSettings,
          });
        }
        contextMenu.openFromEvent(e, 'Turn actions', items);
      }}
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
      {(model.endTurn === 'next_turn' || model.endTurn === 'turn_done') && (
        <div className="forge-row gap-1">
          {model.endTurn === 'next_turn' && (
            <button
              type="button"
              className={`btn btn-sm tabular ${timerPreset > 0 && secondsLeft <= 15 ? 'btn-danger' : ''}`}
              title="Toggle optional soft turn timer (Off / 60s / 90s)"
              onClick={cycleTimer}
            >
              {timerPreset > 0 ? `⏱ ${secondsLeft}s` : '⏱ Timer'}
            </button>
          )}
          {model.endTurn === 'next_turn' && onShowSummary && (
            <button
              type="button"
              className="btn btn-sm"
              title="Log encounter summary (rounds, damage, crits, downed)"
              onClick={onShowSummary}
            >
              Recap
            </button>
          )}
          {waiting ? (
            <span className="forge-row gap-1">
              <span className="forge-muted turn-strip__waiting">Turn ended, waiting for the DM</span>
              <button
                type="button"
                className="btn btn-sm"
                title="Re-send end of turn if the DM did not receive it"
                onClick={onEndMyTurn}
              >
                Retry
              </button>
            </span>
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
          ) : (
            <button type="button" className={`btn ${mine || model.playerEndedTurn ? 'btn-primary' : ''}`} onClick={onNextTurn}>
              {mine ? 'End turn' : 'Next Turn'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
