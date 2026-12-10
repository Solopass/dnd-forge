import type { RestPreviews } from '../../engine/change-summary';
import { restPreviewText } from '../../engine/change-summary';

export interface RestBlockProps {
  onTakeRest: (type: 'short_rest' | 'long_rest') => void;
  onOpenShortRest?: () => void;
  onSpendHitDie: () => void;
  /** What each rest would give back (`previewRest`); shown under the buttons. */
  restPreview?: RestPreviews;
}

/** Short Rest / Spend Hit Die / Long Rest buttons, with a line saying what each rest would restore. */
export function RestBlock({ onTakeRest, onOpenShortRest, onSpendHitDie, restPreview }: RestBlockProps) {
  const shortText = restPreview ? restPreviewText(restPreview.short) : undefined;
  const longText = restPreview ? restPreviewText(restPreview.long) : undefined;
  return (
    <>
      <div className="forge-row vitals__row-2">
        <button
          type="button"
          className="btn flex-1"
          title={shortText}
          onClick={() => (onOpenShortRest ? onOpenShortRest() : onTakeRest('short_rest'))}
        >
          Short Rest
        </button>
        <button type="button" className="btn flex-1" onClick={onSpendHitDie}>
          Spend Hit Die
        </button>
        <button
          type="button"
          className="btn flex-1"
          title={longText}
          onClick={() => onTakeRest('long_rest')}
        >
          Long Rest
        </button>
      </div>
      {restPreview && (
        <div className="rest-preview" data-testid="rest-preview">
          <div>
            <strong>Short:</strong> {shortText}
          </div>
          <div>
            <strong>Long:</strong> {longText}
          </div>
        </div>
      )}
    </>
  );
}
