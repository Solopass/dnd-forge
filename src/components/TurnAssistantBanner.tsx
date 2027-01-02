import { useEffect, useMemo, useState } from 'react';
import { analyzeTurnOptions, type TurnAssistantCharacterLike } from '../engine/turn-assistant';

interface TurnAssistantBannerProps {
  enabled: boolean;
  character: TurnAssistantCharacterLike | null | undefined;
  onSelectAction?: (label: string, slot: 'action' | 'bonus' | 'reaction') => void;
}

/**
 * Optional "What Can I Do?" helper strip. Defaults to OFF in Settings.
 * Displays clickable Action / Bonus Action / Reaction chips and active Concentration status.
 */
export function TurnAssistantBanner({ enabled, character, onSelectAction }: TurnAssistantBannerProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [used, setUsed] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    setUsed(new Set());
  }, [character]);
  const options = useMemo(() => (enabled ? analyzeTurnOptions(character) : null), [enabled, character]);

  if (!enabled || !options) return null;

  const pick = (label: string, slot: 'action' | 'bonus' | 'reaction') => {
    setUsed((prev) => {
      const next = new Set(prev);
      const key = `${slot}:${label}`;
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    onSelectAction?.(label, slot);
  };

  const renderGroup = (title: string, items: string[], slot: 'action' | 'bonus' | 'reaction') => (
    <div className="turn-assistant-col">
      <span className="forge-section-label">{title}</span>
      <div className="forge-row wrap gap-1">
        {items.map((item) => {
          const isUsed = used.has(`${slot}:${item}`);
          return (
            <button
              key={item}
              type="button"
              className={`pill ${isUsed ? '' : 'active'}`}
              aria-pressed={isUsed}
              onClick={() => pick(item, slot)}
            >
              {item}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <aside
      className="turn-assistant-banner card"
      data-testid="turn-assistant-banner"
      aria-label="Turn Assistant"
    >
      <div className="forge-row-between gap-2">
        <div className="forge-row wrap gap-2">
          <strong className="text-sm">What Can I Do?</strong>
          {options.concentrationSpell && (
            <span
              className="badge badge-warning"
              data-testid="turn-assistant-concentration"
              title="Casting another Concentration spell will end this one."
            >
              Concentrating: {options.concentrationSpell}
            </span>
          )}
          {options.heroicInspirationAvailable && (
            <span
              className="badge badge--accent"
              data-testid="turn-assistant-inspiration"
              title="Spend Heroic Inspiration to reroll any d20 test."
            >
              Heroic Inspiration Ready
            </span>
          )}
        </div>
        <div className="forge-row gap-1">
          {used.size > 0 && (
            <button type="button" className="btn btn-sm" onClick={() => setUsed(new Set())}>
              Reset
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((v) => !v)}
          >
            {collapsed ? 'Show' : 'Hide'}
          </button>
        </div>
      </div>

      {!collapsed && options.conditionTips.length > 0 && (
        <div
          className="forge-row wrap gap-1"
          data-testid="turn-assistant-conditions"
          aria-label="Active condition reminders"
        >
          {options.conditionTips.map((tip) => (
            <span key={tip.condition} className="badge badge-warning">
              {tip.condition}: {tip.suggestion}
            </span>
          ))}
        </div>
      )}

      {!collapsed && (
        <div className="turn-assistant-grid">
          {renderGroup('ACTION', options.actions, 'action')}
          {options.bonusActions.length > 0 && renderGroup('BONUS ACTION', options.bonusActions, 'bonus')}
          {renderGroup('REACTION', options.reactions, 'reaction')}
        </div>
      )}
    </aside>
  );
}
