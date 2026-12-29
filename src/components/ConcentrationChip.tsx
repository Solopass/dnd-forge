import { useContextMenu } from './ContextMenuProvider';
import type { ContextMenuItem } from './ContextMenu';

interface ConcentrationChipProps {
  /** From `concentrationOf`; null = not concentrating (nothing is drawn). */
  concentration: { spellName: string | null; targetNames: string[] } | null;
  onDrop: () => void;
  /** Optional quick CON save check (e.g. DC 10). */
  onRollSave?: () => void;
}

/** "Concentrating: Bless" on the sheet, with a button to drop it. Built once in `panels.tsx`. */
export function ConcentrationChip({ concentration, onDrop, onRollSave }: ConcentrationChipProps) {
  const contextMenu = useContextMenu();
  if (!concentration) return null;
  const name = concentration.spellName ?? 'a spell';
  const on = concentration.targetNames.length > 0 ? ` on ${concentration.targetNames.join(', ')}` : '';
  return (
    <span
      className="conc-chip"
      data-concentration={name}
      role="status"
      title={`Concentrating on ${name}${on}`}
      onContextMenu={(e) => {
        const items: ContextMenuItem[] = [{ key: 'g-conc', group: `Concentrating: ${name}` }];
        if (onRollSave) {
          items.push({ key: 'conc-save', label: 'Roll CON save (DC 10)', onSelect: onRollSave });
        }
        if (concentration.spellName !== null) {
          items.push({
            key: 'conc-drop',
            label: `Drop concentration on ${name}`,
            danger: true,
            onSelect: onDrop,
          });
        }
        contextMenu.openFromEvent(e, 'Concentration actions', items);
      }}
    >
      <span>Concentrating:</span>
      <span className="conc-chip__name">{name}</span>
      {/* a hand-set "concentrating" condition has no effect to drop: it is cleared from the status row */}
      {concentration.spellName !== null && (
        <button type="button" className="btn conc-chip__drop" aria-label={`Drop concentration on ${name}`} onClick={onDrop}>
          ×
        </button>
      )}
    </span>
  );
}
