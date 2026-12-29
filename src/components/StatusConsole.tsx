import { FormEvent, useState } from 'react';
import { ConsoleLine } from '../state/useSheetStore';
import { GameLogCard } from './GameLogCard';
import { lastRollLine, matchesLogFilter, type GameLogFilter } from '../engine/game-log';
import { DiceIcon } from './Icons';
interface StatusConsoleProps {
  lines: ConsoleLine[];
  consoleSize: 'normal' | 'expanded' | 'collapsed';
  onCycleConsoleSize: () => void;
  onClearLog: () => void;
  onRollExpression: (label: string, expr: string) => void;
  /** Who is looking: the DM (or a table-less player) sees DM-only lines and the monster-roll switch; players can whisper. */
  role: 'idle' | 'host' | 'player';
  filter: GameLogFilter;
  onFilterChange: (f: GameLogFilter) => void;
  onSendChat: (text: string) => boolean;
  onSendWhisper: (text: string) => boolean;
  /** Host only: connected players the DM can whisper to. */
  players?: Array<{ seatId: string; name: string }>;
  onSendWhisperToPlayer?: (seatId: string, text: string) => boolean;
  dmRollsHidden: boolean;
  onToggleDmRolls: () => void;
  canLoadOlder: boolean;
  onLoadOlder: () => Promise<void>;
  canSpendInspiration?: boolean;
  onSpendInspirationReroll?: (label: string, modifier: number, originalTotal?: number) => void;
}

const QUICK_DICE = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'] as const;

export function StatusConsole({
  lines,
  consoleSize,
  onCycleConsoleSize,
  onClearLog,
  onRollExpression,
  role,
  filter,
  onFilterChange,
  onSendChat,
  onSendWhisper,
  players = [],
  onSendWhisperToPlayer,
  dmRollsHidden,
  onToggleDmRolls,
  canLoadOlder,
  onLoadOlder,
  canSpendInspiration = false,
  onSpendInspirationReroll,
}: StatusConsoleProps) {
  const [diceInput, setDiceInput] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [toDm, setToDm] = useState(false);
  const [toSeat, setToSeat] = useState('');
  const [loadingOlder, setLoadingOlder] = useState(false);
  // the pinned last roll the user closed; the next roll has a new id and shows again
  const [hiddenPinId, setHiddenPinId] = useState<string | null>(null);
  const pinned = lastRollLine(lines);

  const loadOlder = async () => {
    if (loadingOlder) return;
    setLoadingOlder(true);
    try {
      await onLoadOlder();
    } finally {
      setLoadingOlder(false);
    }
  };

  // a seat that left the table falls back to Everyone
  const whisperTarget = role === 'host' ? players.find((p) => p.seatId === toSeat) : undefined;

  const handleChatSubmit = (e: FormEvent) => {
    e.preventDefault();
    const sent =
      whisperTarget && onSendWhisperToPlayer
        ? onSendWhisperToPlayer(whisperTarget.seatId, chatInput)
        : toDm && role === 'player'
          ? onSendWhisper(chatInput)
          : onSendChat(chatInput);
    if (sent) setChatInput('');
  };

  const handleRollSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!diceInput.trim()) return;
    onRollExpression('Custom Roll', diceInput.trim());
    setDiceInput('');
  };

  return (
    <footer className="status-console-shell">
      <div className="status-console-bar">
        <form className="forge-row" onSubmit={handleRollSubmit}>
          <label htmlFor="dice-console-input" className="forge-label combat-drawer__label">
            <DiceIcon size={14} /> DICE TRAY
          </label>
          <input
            id="dice-console-input"
            type="text"
            value={diceInput}
            onChange={(e) => setDiceInput(e.target.value)}
            placeholder="2d6+4, 4d6kh3, 1d20+9..."
            className="forge-input tabular combat-drawer__input-14"
          />
          <button type="submit" className="btn btn-brand">
            Roll
          </button>
        </form>

        <div className="dice-tray" aria-label="Quick dice tray">
          {QUICK_DICE.map((die) => (
            <button
              key={die}
              type="button"
              className="btn btn-dice tabular"
              onClick={() => onRollExpression(`Quick ${die}`, `1${die}`)}
            >
              {die}
            </button>
          ))}
          <button
            type="button"
            className="btn btn-success tabular"
            title="Roll d20 with Advantage"
            onClick={() => onRollExpression('Quick d20 (Adv)', '2d20kh1')}
          >
            d20 Adv
          </button>
          <button
            type="button"
            className="btn btn-danger tabular"
            title="Roll d20 with Disadvantage"
            onClick={() => onRollExpression('Quick d20 (Dis)', '2d20kl1')}
          >
            d20 Dis
          </button>
        </div>

        {pinned?.card && pinned.id !== hiddenPinId && (
          <div className="status-console-pin" data-last-roll={pinned.id} role="group" aria-label="Last roll">
            <span className="forge-label combat-drawer__label">LAST ROLL</span>
            <GameLogCard card={pinned.card} time={pinned.timestamp} dmOnly={pinned.visibility === 'dm_hidden'} compact onReroll={onRollExpression} />
            {canSpendInspiration &&
              onSpendInspirationReroll &&
              !pinned.remote &&
              pinned.card.d20 &&
              pinned.card.d20.kept.length > 0 &&
              !pinned.card.label.includes('Heroic Inspiration Reroll') && (
              <button
                type="button"
                className="btn btn-gold"
                title="Spend Heroic Inspiration to reroll this d20"
                onClick={() => {
                  const kept = pinned.card!.d20!.kept[0] ?? 0;
                  const mod = pinned.card!.total - kept;
                  onSpendInspirationReroll(pinned.card!.label, mod, pinned.card!.total);
                }}
              >
                ★ Reroll
              </button>
            )}
            <button type="button" className="btn status-console-pin__close" aria-label="Hide last roll" onClick={() => setHiddenPinId(pinned.id)}>
              ×
            </button>
          </div>
        )}

        <div className="forge-row">
          <button type="button" className="btn btn-danger" onClick={onClearLog}>
            Clear
          </button>
          <button
            type="button"
            className="btn btn-info"
            onClick={onCycleConsoleSize}
            title="Cycle the dice tray and log height (one line / normal / expanded)"
          >
            {consoleSize === 'expanded' ? 'Collapse' : 'Expand'}
          </button>
        </div>
      </div>
      <div className="status-console-chat">
        <span className="status-console-filter">
          <label htmlFor="game-log-filter" className="forge-label combat-drawer__label">
            Log
          </label>
          <select id="game-log-filter" className="forge-input" value={filter} onChange={(e) => onFilterChange(e.target.value as GameLogFilter)}>
            <option value="all">All</option>
            <option value="chat">Rolls &amp; chat</option>
            <option value="system">System</option>
          </select>
        </span>
        {role !== 'player' && (
          <button
            type="button"
            className={`btn ${dmRollsHidden ? 'btn-purple' : 'btn-teal'}`}
            aria-pressed={dmRollsHidden}
            title="Monster and NPC rolls you make: hidden from players, or shown to everyone. Rolls from a player character sheet are always shown."
            onClick={onToggleDmRolls}
          >
            Monster rolls: {dmRollsHidden ? 'hidden' : 'public'}
          </button>
        )}
        <form className="forge-row status-console-chat__form" onSubmit={handleChatSubmit}>
          <input
            type="text"
            aria-label={whisperTarget ? `Whisper to ${whisperTarget.name}` : toDm && role === 'player' ? 'Whisper to the DM' : 'Chat message'}
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            maxLength={500}
            placeholder={
              whisperTarget ? `Whisper to ${whisperTarget.name}...` : toDm && role === 'player' ? 'Whisper to the DM...' : 'Say something to the table...'
            }
            className="forge-input"
          />
          {role === 'host' && (
            <select
              aria-label="Send to"
              className="forge-input"
              value={whisperTarget ? whisperTarget.seatId : ''}
              onChange={(e) => setToSeat(e.target.value)}
            >
              <option value="">Everyone</option>
              {players.map((p) => (
                <option key={p.seatId} value={p.seatId}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          {role === 'player' && (
            <label className="forge-label">
              <input type="checkbox" checked={toDm} onChange={(e) => setToDm(e.target.checked)} /> to DM
            </label>
          )}
          <button type="submit" className="btn btn-brand">
            Send
          </button>
        </form>
      </div>
      <div
        className="status-console-log"
        aria-live="polite"
        onScroll={(e) => {
          const el = e.currentTarget;
          if (canLoadOlder && el.scrollTop + el.clientHeight >= el.scrollHeight - 24) void loadOlder();
        }}
      >
        {lines
          .filter((line) => matchesLogFilter(line.kind, filter))
          .map((line) => {
            const dmOnly = line.visibility === 'dm_hidden';
            const whisper = line.kind === 'whisper';
            if (line.card) {
              return (
                <GameLogCard
                  key={line.id}
                  card={line.card}
                  who={line.remote || whisper ? line.senderName : undefined}
                  time={line.timestamp}
                  dmOnly={dmOnly}
                  whisper={whisper}
                  onReroll={onRollExpression}
                />
              );
            }
            const toneCls = line.tone === 'crit' ? 'log-line--crit' : line.tone === 'warn' ? 'log-line--warn' : line.tone === 'roll' ? 'log-line--roll' : '';
            const cls = ['log-line', toneCls, line.kind === 'chat' ? 'log-line--chat' : '', whisper ? 'log-line--whisper' : '', dmOnly ? 'log-line--dm-only' : '']
              .filter(Boolean)
              .join(' ');
            const showWho = line.kind === 'chat' || whisper || line.remote;
            return (
              <div key={line.id} className={cls}>
                [{line.timestamp}]{' '}
                {showWho && line.senderName ? <span className="log-line__who">{whisper ? `${line.senderName} (whisper): ` : `${line.senderName}: `}</span> : null}
                {line.text}
              </div>
            );
          })}
        {canLoadOlder && (
          <button type="button" className="btn btn-subtle-tinted" disabled={loadingOlder} onClick={() => void loadOlder()}>
            {loadingOlder ? 'Loading...' : 'Load older'}
          </button>
        )}
      </div>
    </footer>
  );
}

