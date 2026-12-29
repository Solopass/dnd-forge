import type { RollCard } from '../engine/game-log';
import { useContextMenu } from './ContextMenuProvider';
import type { ContextMenuItem } from './ContextMenu';

interface GameLogCardProps {
  card: RollCard;
  /** Who rolled and when, shown in the header. */
  who?: string;
  time: string;
  /** 'dm_hidden': only the DM sees it. */
  dmOnly?: boolean;
  whisper?: boolean;
  /** One row with no notes: the pinned "last roll" in the console bar. */
  compact?: boolean;
  /** Optional callback to re-roll this card's formula. */
  onReroll?: (label: string, expression: string) => void;
}

/**
 * One roll as a card: the d20 dice (a die thrown away on advantage / disadvantage is struck through),
 * the total, hit or miss, damage, and short notes. Crit and fumble get their own colour (CSS classes).
 */
export function GameLogCard({ card, who, time, dmOnly, whisper, compact, onReroll }: GameLogCardProps) {
  const contextMenu = useContextMenu();
  const cls = [
    'game-log-card',
    card.crit ? 'game-log-card--crit' : '',
    card.fumble ? 'game-log-card--fumble' : '',
    dmOnly ? 'game-log-card--dm-only' : '',
    whisper ? 'game-log-card--whisper' : '',
    compact ? 'game-log-card--compact' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const damageOnly = !card.d20 && card.damage && card.damage.length > 0 && !card.attack;
  const formatSummary = () => {
    const parts = [`${card.label}: ${card.total}`];
    if (card.expression) parts.push(`(${card.expression})`);
    if (card.breakdown) parts.push(card.breakdown);
    if (card.notes && card.notes.length > 0) parts.push(card.notes.join(' · '));
    return parts.join(' — ');
  };
  return (
    <div
      className={cls}
      onContextMenu={(e) => {
        const items: ContextMenuItem[] = [
          { key: 'g-roll', group: card.label },
          {
            key: 'copy-summary',
            label: 'Copy roll summary',
            onSelect: () => {
              try {
                void navigator.clipboard?.writeText(formatSummary());
              } catch {
                // ignore clipboard failure
              }
            },
          },
        ];
        if (card.expression) {
          items.push({
            key: 'copy-expr',
            label: `Copy formula (${card.expression})`,
            onSelect: () => {
              try {
                void navigator.clipboard?.writeText(card.expression!);
              } catch {
                // ignore clipboard failure
              }
            },
          });
          if (onReroll) {
            items.push({
              key: 'reroll',
              label: `Re-roll (${card.expression})`,
              onSelect: () => onReroll(card.label, card.expression!),
            });
          }
        }
        contextMenu.openFromEvent(e, `${card.label} actions`, items);
      }}
    >
      <div className="game-log-card__head">
        <span className="game-log-card__label">{card.label}</span>
        {card.mode !== 'normal' && <span className="game-log-card__mode">{card.mode === 'advantage' ? 'ADV' : 'DIS'}</span>}
        {dmOnly && <span className="game-log-card__badge">DM only</span>}
        {whisper && <span className="game-log-card__badge">whisper</span>}
        <span className="game-log-card__meta">
          {who ? `${who} · ` : ''}
          {time}
        </span>
      </div>
      <div className="game-log-card__body">
        {!damageOnly && <span className="game-log-card__total tabular">{card.total}</span>}
        {card.d20 && (
          <span className="game-log-card__dice" aria-label="d20 dice">
            {card.d20.kept.map((n, i) => (
              <span key={`k${i}`} className="game-log-die tabular">
                {n}
              </span>
            ))}
            {card.d20.dropped.map((n, i) => (
              <span key={`d${i}`} className="game-log-die game-log-die--dropped tabular" title="Dropped die">
                {n}
              </span>
            ))}
          </span>
        )}
        {!card.d20 && card.expression && <span className="game-log-card__expr tabular">{card.expression}</span>}
        {card.crit && <span className="game-log-card__flag">CRIT</span>}
        {card.fumble && <span className="game-log-card__flag">FUMBLE</span>}
        {card.attack?.hit !== undefined && (
          <span className={`game-log-card__hit ${card.attack.hit ? 'game-log-card__hit--yes' : 'game-log-card__hit--no'}`}>
            {card.attack.hit ? 'HIT' : 'MISS'}
          </span>
        )}
        {card.damage?.map((d, i) => (
          <span key={i} className={`game-log-card__damage tabular ${d.crit ? 'game-log-card__damage--crit' : ''}`} title={d.formula}>
            {d.total}
            {d.type ? ` ${d.type}` : ''}
          </span>
        ))}
      </div>
      {!compact && card.breakdown && <div className="game-log-card__notes game-log-card__breakdown">{card.breakdown}</div>}
      {!compact && card.notes && card.notes.length > 0 && <div className="game-log-card__notes">{card.notes.join(' · ')}</div>}
    </div>
  );
}
