import type { RestPreviews } from '../../engine/change-summary';
import { restPreviewRows, restPreviewText } from '../../engine/change-summary';
import { useContextMenu } from '../ContextMenuProvider';

export interface RestBlockProps {
  onTakeRest: (type: 'short_rest' | 'long_rest') => void;
  onOpenShortRest?: () => void;
  onSpendHitDie: () => void;
  /** What each rest would give back (`previewRest`); shown under the buttons. */
  restPreview?: RestPreviews;
}

/** Short Rest / Spend Hit Die / Long Rest buttons, with a line saying what each rest would restore. */
export function RestBlock({ onTakeRest, onOpenShortRest, onSpendHitDie, restPreview }: RestBlockProps) {
  const contextMenu = useContextMenu();
  const shortText = restPreview ? restPreviewText(restPreview.short) : undefined;
  const longText = restPreview ? restPreviewText(restPreview.long) : undefined;
  const rows = restPreview ? restPreviewRows(restPreview) : [];
  return (
    <>
      <div
        className="forge-row vitals__row-2 rest-btn-row"
        onContextMenu={(e) =>
          contextMenu.openFromEvent(e, 'Rest actions', [
            { key: 'g-rest', group: 'Rest' },
            {
              key: 'short',
              label: onOpenShortRest ? 'Short Rest…' : 'Take Short Rest',
              title: shortText,
              onSelect: () => (onOpenShortRest ? onOpenShortRest() : onTakeRest('short_rest')),
            },
            {
              key: 'hit-die',
              label: 'Spend Hit Die',
              onSelect: onSpendHitDie,
            },
            {
              key: 'long',
              label: 'Take Long Rest',
              title: longText,
              onSelect: () => onTakeRest('long_rest'),
            },
          ])
        }
      >
        <button
          type="button"
          className="btn flex-1 btn-rest-short"
          title={shortText}
          onClick={() => (onOpenShortRest ? onOpenShortRest() : onTakeRest('short_rest'))}
        >
          Short Rest
        </button>
        <button type="button" className="btn flex-1 btn-rest-hd" onClick={onSpendHitDie}>
          Hit Die
        </button>
        <button
          type="button"
          className="btn flex-1 btn-rest-long"
          title={longText}
          onClick={() => onTakeRest('long_rest')}
        >
          Long Rest
        </button>
      </div>
      {rows.length > 0 && (
        <div className="rest-preview" data-testid="rest-preview">
          {rows.map((r) => (
            <div key={r.label}>
              <strong>{r.label}:</strong> {r.text}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
