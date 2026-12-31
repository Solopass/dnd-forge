import { useState } from 'react';
import type { DeckState } from '../engine/card-decks';
import type { LogVisibility } from '../engine/game-log';
import { rollTableProblems } from '../engine/roll-tables';
import { textFromCards, textFromRows, type DeckEntry, type TableEntry } from '../engine/table-tools';
import type { DeckInput, RollTableInput, TableToolResult } from '../state/store/table-tools';
import { EntityImage } from './EntityImage';
import { useContextMenu } from './ContextMenuProvider';
import type { ContextMenuItem } from './ContextMenu';

export interface TableToolsPlayer {
  id: string;
  name: string;
}

interface TableToolsPanelProps {
  rollTables: readonly TableEntry[];
  decks: readonly DeckEntry[];
  deckStates: Readonly<Record<string, DeckState>>;
  /** The DM may deal cards to connected players; a player or a solo table cannot. */
  isHost: boolean;
  /** The DM and a solo table can pick who sees a roll; a player's rolls are always public. */
  canChooseVisibility: boolean;
  /** The DM "Monster rolls: hidden" switch; it is the default for a roll made here. */
  dmRollsHidden: boolean;
  players: readonly TableToolsPlayer[];
  onRollTable: (key: string, visibility?: LogVisibility) => void;
  onSaveTable: (input: RollTableInput) => Promise<TableToolResult>;
  onDeleteTable: (id: string) => Promise<TableToolResult>;
  onDraw: (key: string, visibility?: LogVisibility) => void;
  onShuffle: (key: string) => void;
  onReshuffleDiscards: (key: string) => void;
  onDeal: (key: string, seatId: string) => void;
  onSaveDeck: (input: DeckInput) => Promise<TableToolResult>;
  onDeleteDeck: (id: string) => Promise<TableToolResult>;
}

type VisChoice = '' | 'public' | 'dm_hidden';

function VisibilitySelect({ value, onChange, dmRollsHidden }: { value: VisChoice; onChange: (v: VisChoice) => void; dmRollsHidden: boolean }) {
  return (
    <select className="forge-input table-tools__vis" aria-label="Who sees the result" value={value} onChange={(e) => onChange(e.target.value as VisChoice)}>
      <option value="">Follow the DM roll switch ({dmRollsHidden ? 'hidden' : 'public'})</option>
      <option value="public">Public</option>
      <option value="dm_hidden">Hidden (DM only)</option>
    </select>
  );
}

/** Rollable tables and card decks: roll or draw into the game log, deal a card to one player, write your own. */
export function TableToolsPanel({
  rollTables,
  decks,
  deckStates,
  isHost,
  canChooseVisibility,
  dmRollsHidden,
  players,
  onRollTable,
  onSaveTable,
  onDeleteTable,
  onDraw,
  onShuffle,
  onReshuffleDiscards,
  onDeal,
  onSaveDeck,
  onDeleteDeck,
}: TableToolsPanelProps) {
  const contextMenu = useContextMenu();
  const [tableKey, setTableKey] = useState('');
  const [deckKey, setDeckKey] = useState('');
  const [vis, setVis] = useState<VisChoice>('');
  const [dealTo, setDealTo] = useState('');
  const [editor, setEditor] = useState<null | { kind: 'table' | 'deck'; id?: string; name: string; formula: string; text: string }>(null);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const table = rollTables.find((t) => t.key === tableKey) ?? rollTables[0];
  const deck = decks.find((d) => d.key === deckKey) ?? decks[0];
  const state = deck ? deckStates[deck.key] : undefined;
  const visibility: LogVisibility | undefined = canChooseVisibility && vis ? vis : undefined;
  const dealTarget = players.find((p) => p.id === dealTo) ?? players[0];
  const tableWarning = table ? rollTableProblems(table.table).find((p) => p.startsWith('rows cover')) : undefined;

  const save = async () => {
    if (!editor) return;
    const res =
      editor.kind === 'table'
        ? await onSaveTable({ ...(editor.id ? { id: editor.id } : {}), name: editor.name, formula: editor.formula, rowsText: editor.text })
        : await onSaveDeck({ ...(editor.id ? { id: editor.id } : {}), name: editor.name, cardsText: editor.text });
    if (res.ok) {
      setEditor(null);
      setError('');
    } else setError(res.error);
  };

  const remove = async (kind: 'table' | 'deck', id: string) => {
    const res = kind === 'table' ? await onDeleteTable(id) : await onDeleteDeck(id);
    setConfirmDelete(null);
    setError(res.ok ? '' : res.error);
  };

  return (
    <div className="table-tools forge-stack" aria-label="Table tools">
      {canChooseVisibility && (
        <label className="forge-row wrap gap-2">
          <span className="forge-label">RESULTS</span>
          <VisibilitySelect value={vis} onChange={setVis} dmRollsHidden={dmRollsHidden} />
        </label>
      )}

      <section
        className="card forge-stack"
        aria-label="Roll tables"
        onContextMenu={(e) => {
          if (!table && !deck) return;
          e.preventDefault();
          const items: ContextMenuItem[] = [];
          if (table) {
            items.push({ key: 'g-tbl', group: table.table.name });
            items.push({ key: 'roll-default', label: 'Roll table', onSelect: () => onRollTable(table.key, visibility) });
            if (canChooseVisibility) {
              items.push({ key: 'roll-public', label: 'Roll publicly', onSelect: () => onRollTable(table.key, 'public') });
              items.push({ key: 'roll-hidden', label: 'Roll hidden (DM only)', onSelect: () => onRollTable(table.key, 'dm_hidden') });
            }
          }
          if (deck) {
            items.push({ key: 'g-deck', group: deck.deck.name });
            items.push({ key: 'draw', label: 'Draw card', onSelect: () => onDraw(deck.key, visibility) });
            items.push({ key: 'shuffle', label: 'Shuffle deck', onSelect: () => onShuffle(deck.key) });
            items.push({ key: 'reshuffle', label: 'Reshuffle discards', onSelect: () => onReshuffleDiscards(deck.key) });
          }
          contextMenu.openFromEvent(e, 'Table tools actions', items);
        }}
      >
        <div className="forge-section-label">ROLL TABLES</div>
        <div className="forge-row wrap gap-2">
          {table && (
            <EntityImage src={table.table.imageUrl} icon={table.table.icon ?? 'table'} name={table.table.name} size="thumb" />
          )}
          <select className="forge-input" aria-label="Roll table" value={table?.key ?? ''} onChange={(e) => setTableKey(e.target.value)}>
            {rollTables.map((t) => (
              <option key={t.key} value={t.key}>
                {t.table.name} ({t.source})
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-primary" disabled={!table} onClick={() => table && onRollTable(table.key, visibility)}>
            Roll{table?.table.formula ? ` ${table.table.formula}` : ''}
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setEditor({ kind: 'table', name: '', formula: '', text: '' })}>
            New table
          </button>
          {table?.editable && (
            <>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setEditor({ kind: 'table', id: table.table.id, name: table.table.name, formula: table.table.formula ?? '', text: textFromRows(table.table.rows) })}
              >
                Edit
              </button>
              {confirmDelete === table.key ? (
                <>
                  <button type="button" className="btn btn-sm btn-danger" onClick={() => void remove('table', table.table.id)}>
                    Delete for good
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => setConfirmDelete(null)}>
                    Keep
                  </button>
                </>
              ) : (
                <button type="button" className="btn btn-sm" onClick={() => setConfirmDelete(table.key)}>
                  Delete
                </button>
              )}
            </>
          )}
        </div>
        {table && <div className="forge-muted text-sm">{table.table.rows.length} rows. The result goes to the game log.</div>}
        {tableWarning && <div className="forge-muted text-sm">Heads up: {tableWarning}; rolls outside the rows land on the first or last row.</div>}
      </section>

      <section className="card forge-stack" aria-label="Card decks">
        <div className="forge-section-label">CARD DECKS</div>
        <div className="forge-row wrap gap-2">
          {deck && (
            <EntityImage src={deck.deck.imageUrl} icon={deck.deck.icon ?? 'cards'} name={deck.deck.name} size="thumb" />
          )}
          <select className="forge-input" aria-label="Deck" value={deck?.key ?? ''} onChange={(e) => setDeckKey(e.target.value)}>
            {decks.map((d) => (
              <option key={d.key} value={d.key}>
                {d.deck.name} ({d.source})
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-primary" disabled={!deck} onClick={() => deck && onDraw(deck.key, visibility)}>
            Draw a card
          </button>
          <button type="button" className="btn btn-sm" disabled={!deck} onClick={() => deck && onShuffle(deck.key)}>
            Shuffle all
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={!deck || !state || state.discard.length === 0}
            onClick={() => deck && onReshuffleDiscards(deck.key)}
          >
            Reshuffle discards
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setEditor({ kind: 'deck', name: '', formula: '', text: '' })}>
            New deck
          </button>
          {deck?.editable && (
            <>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setEditor({ kind: 'deck', id: deck.deck.id, name: deck.deck.name, formula: '', text: textFromCards(deck.deck.cards) })}
              >
                Edit
              </button>
              {confirmDelete === deck.key ? (
                <>
                  <button type="button" className="btn btn-sm btn-danger" onClick={() => void remove('deck', deck.deck.id)}>
                    Delete for good
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => setConfirmDelete(null)}>
                    Keep
                  </button>
                </>
              ) : (
                <button type="button" className="btn btn-sm" onClick={() => setConfirmDelete(deck.key)}>
                  Delete
                </button>
              )}
            </>
          )}
        </div>
        {deck && (
          <div className="forge-muted text-sm tabular" data-testid="deck-counts">
            {state ? `${state.draw.length} in the deck, ${state.discard.length} drawn` : `${deck.deck.cards.length} cards, not shuffled yet (the first draw shuffles)`}
          </div>
        )}
        {isHost && (
          <div className="forge-row wrap gap-2">
            <select className="forge-input" aria-label="Deal to" disabled={players.length === 0} value={dealTarget?.id ?? ''} onChange={(e) => setDealTo(e.target.value)}>
              {players.length === 0 && <option value="">No players connected</option>}
              {players.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button type="button" className="btn" disabled={!deck || !dealTarget} onClick={() => deck && dealTarget && onDeal(deck.key, dealTarget.id)}>
              Deal a card to this player
            </button>
            <span className="forge-muted text-sm">Only they see it.</span>
          </div>
        )}
      </section>

      {editor && (
        <section className="card forge-stack" aria-label={editor.kind === 'table' ? 'Table editor' : 'Deck editor'}>
          <div className="forge-section-label">{editor.id ? 'EDIT' : 'NEW'} {editor.kind === 'table' ? 'ROLL TABLE' : 'DECK'}</div>
          <input
            className="forge-input"
            aria-label="Name"
            placeholder={editor.kind === 'table' ? 'Table name' : 'Deck name'}
            value={editor.name}
            onChange={(e) => setEditor({ ...editor, name: e.target.value })}
          />
          {editor.kind === 'table' && (
            <input
              className="forge-input"
              aria-label="Dice formula (optional)"
              placeholder="Dice formula, e.g. 1d20 (optional)"
              value={editor.formula}
              onChange={(e) => setEditor({ ...editor, formula: e.target.value })}
            />
          )}
          <textarea
            className="forge-input table-tools__text"
            aria-label={editor.kind === 'table' ? 'Rows' : 'Cards'}
            rows={8}
            placeholder={
              editor.kind === 'table'
                ? 'One row per line.\nA leading "3: " lets the row cover 3 die values.'
                : 'One card per line.\n"3x Name" makes copies; "Name | text" adds card text.'
            }
            value={editor.text}
            onChange={(e) => setEditor({ ...editor, text: e.target.value })}
          />
          <div className="forge-row gap-2">
            <button type="button" className="btn btn-primary" onClick={() => void save()}>
              Save
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setEditor(null);
                setError('');
              }}
            >
              Cancel
            </button>
          </div>
        </section>
      )}
      {error && (
        <div className="forge-muted text-sm" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
