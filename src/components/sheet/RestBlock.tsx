export interface RestBlockProps {
  onTakeRest: (type: 'short_rest' | 'long_rest') => void;
  onOpenShortRest?: () => void;
  onSpendHitDie: () => void;
}

/** Short Rest / Spend Hit Die / Long Rest buttons. */
export function RestBlock({ onTakeRest, onOpenShortRest, onSpendHitDie }: RestBlockProps) {
  return (
      <div className="forge-row vitals__row-2">
        <button
          type="button"
          className="btn flex-1"
          onClick={() => (onOpenShortRest ? onOpenShortRest() : onTakeRest('short_rest'))}
        >
          Short Rest
        </button>
        <button type="button" className="btn flex-1" onClick={onSpendHitDie}>
          Spend Hit Die
        </button>
        <button type="button" className="btn flex-1" onClick={() => onTakeRest('long_rest')}>
          Long Rest
        </button>
      </div>
  );
}
