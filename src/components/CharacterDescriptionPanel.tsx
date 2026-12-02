import { useEffect, useState } from 'react';
import { RawCharacterState } from '../types/character';

type Details = NonNullable<RawCharacterState['details']>;
type DetailKey = keyof Details;

interface CharacterDescriptionPanelProps {
  /** Changing this (the sheet id) resets the editors to the new character's text. */
  characterId: string;
  details: RawCharacterState['details'];
  onUpdate: (patch: Partial<Details>) => void;
}

const PHYSICAL: Array<[DetailKey, string]> = [
  ['age', 'AGE'],
  ['height', 'HEIGHT'],
  ['weight', 'WEIGHT'],
  ['eyes', 'EYES'],
  ['skin', 'SKIN'],
  ['hair', 'HAIR'],
];

const LONG: Array<[DetailKey, string, string]> = [
  ['appearance', 'APPEARANCE', 'What people see: build, clothing, scars, voice, mannerisms.'],
  ['traits', 'PERSONALITY TRAITS', ''],
  ['ideals', 'IDEALS', ''],
  ['bonds', 'BONDS', ''],
  ['flaws', 'FLAWS', ''],
  ['allies', 'ALLIES & ORGANIZATIONS', ''],
  ['backstory', 'BACKSTORY', ''],
];

/** The editable Description tab: appearance, physical details and personality text, saved when a field loses focus. */
export function CharacterDescriptionPanel({ characterId, details, onUpdate }: CharacterDescriptionPanelProps) {
  const [draft, setDraft] = useState<Details>(() => ({ ...(details ?? {}) }));
  const [savedAt, setSavedAt] = useState<string | null>(null);

  useEffect(() => {
    setDraft({ ...(details ?? {}) });
    setSavedAt(null);
    // reset only when another character is shown; edits are written back on blur
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [characterId]);

  const commit = (key: DetailKey) => {
    const next = (draft[key] ?? '').trim();
    const current = (details?.[key] ?? '').trim();
    if (next === current) return;
    onUpdate({ [key]: next === '' ? undefined : next } as Partial<Details>);
    setSavedAt(new Date().toLocaleTimeString());
  };

  const set = (key: DetailKey, value: string) => setDraft((d) => ({ ...d, [key]: value }));

  return (
    <section className="card forge-stack" data-testid="description-panel">
      <div className="card-header">
        <div className="forge-section-label">DESCRIPTION</div>
        <span className="forge-muted text-sm" role="status">
          {savedAt ? `Saved ${savedAt}` : 'Saved when you leave a field'}
        </span>
      </div>
      <div className="forge-grid-3">
        {PHYSICAL.map(([key, label]) => (
          <label key={key} className="forge-field">
            <span className="forge-label">{label}</span>
            <input
              type="text"
              className="forge-input"
              value={draft[key] ?? ''}
              onChange={(e) => set(key, e.target.value)}
              onBlur={() => commit(key)}
            />
          </label>
        ))}
      </div>
      {LONG.map(([key, label, hint]) => (
        <label key={key} className="forge-field">
          <span className="forge-label">{label}</span>
          {hint && <span className="forge-muted text-sm">{hint}</span>}
          <textarea
            className="forge-input forge-textarea"
            rows={key === 'backstory' || key === 'appearance' ? 5 : 3}
            value={draft[key] ?? ''}
            onChange={(e) => set(key, e.target.value)}
            onBlur={() => commit(key)}
          />
        </label>
      ))}
    </section>
  );
}
