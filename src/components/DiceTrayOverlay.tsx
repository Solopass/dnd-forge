import { useEffect } from 'react';

export interface DiceTrayRoll {
  id: string;
  label: string;
  total: number;
  formula?: string;
  natural?: number;
  sides?: number;
}

interface DiceTrayOverlayProps {
  roll: DiceTrayRoll | null;
  enabled: boolean;
  onDismiss: () => void;
}

/**
 * Optional, lightweight visual dice tray overlay driven by real engine roll results.
 * Respects `prefers-reduced-motion` and uses semantic theme tokens with zero inline styles.
 */
export function DiceTrayOverlay({ roll, enabled, onDismiss }: DiceTrayOverlayProps) {
  useEffect(() => {
    if (!roll || !enabled) return;
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const delayMs = reduced ? 1200 : 2200;
    const timer = window.setTimeout(onDismiss, delayMs);
    return () => window.clearTimeout(timer);
  }, [roll, enabled, onDismiss]);

  if (!enabled || !roll) return null;

  const isCrit = roll.sides === 20 && roll.natural === 20;
  const isFumble = roll.sides === 20 && roll.natural === 1;
  const moodClass = isCrit ? 'dice-tray--crit' : isFumble ? 'dice-tray--fumble' : '';

  return (
    <button
      type="button"
      className={`dice-tray-overlay ${moodClass}`}
      onClick={onDismiss}
      aria-label={`${roll.label}: ${roll.total}. Click to dismiss.`}
    >
      <span className="dice-tray__die" aria-hidden="true">
        {roll.sides ? `d${roll.sides}` : 'd20'}
      </span>
      <span className="dice-tray__meta">
        <span className="dice-tray__label">{roll.label}</span>
        {roll.formula && <span className="dice-tray__formula tabular">{roll.formula}</span>}
      </span>
      <span className="dice-tray__total tabular">{roll.total}</span>
    </button>
  );
}
