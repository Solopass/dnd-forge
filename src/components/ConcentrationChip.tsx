interface ConcentrationChipProps {
  /** From `concentrationOf`; null = not concentrating (nothing is drawn). */
  concentration: { spellName: string | null; targetNames: string[] } | null;
  onDrop: () => void;
}

/** "Concentrating: Bless" on the sheet, with a button to drop it. Built once in `panels.tsx`. */
export function ConcentrationChip({ concentration, onDrop }: ConcentrationChipProps) {
  if (!concentration) return null;
  const name = concentration.spellName ?? 'a spell';
  const on = concentration.targetNames.length > 0 ? ` on ${concentration.targetNames.join(', ')}` : '';
  return (
    <span className="conc-chip" data-concentration={name} role="status" title={`Concentrating on ${name}${on}`}>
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
