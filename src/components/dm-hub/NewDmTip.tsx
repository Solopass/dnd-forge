import React, { useState } from 'react';

export const NEW_DM_TIPS_STORAGE_KEY = 'dnd-forge-new-dm-tips';

export interface DmJargonItem {
  term: string;
  plain: string;
}

export const DM_JARGON_GLOSSARY: ReadonlyArray<DmJargonItem> = [
  { term: 'DC (Difficulty Class)', plain: 'The target number a player needs to meet or beat on a d20 roll plus their bonus.' },
  { term: 'CR (Challenge Rating)', plain: 'A rough gauge of how tough a monster is. A CR 1 foe is a fair fight for four Level 1 heroes.' },
  { term: 'Advantage / Disadvantage', plain: 'Roll two d20s: take the higher (Advantage) or lower (Disadvantage). They cancel if both apply.' },
  { term: 'Saving Throw', plain: 'A reactive roll to dodge, resist, or shake off a trap, spell, or hazard.' },
  { term: 'Concentration', plain: 'Some spells need steady focus. Taking damage prompts a Constitution save (DC 10 or half the damage).' },
  { term: 'Opportunity Attack', plain: 'A free melee swing when a foe walks out of your reach without Disengaging.' },
];

export function readNewDmTipsEnabled(): boolean {
  try {
    return localStorage.getItem(NEW_DM_TIPS_STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setNewDmTipsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(NEW_DM_TIPS_STORAGE_KEY, enabled ? 'on' : 'off');
  } catch {
    // Ignore storage errors (private mode / SSR / test sandbox)
  }
}

interface NewDmTipProps {
  tipKey: string;
  title?: string;
  children: React.ReactNode;
}

/**
 * Compact, toggleable "What do I do next?" hint card for newer DMs.
 * Uses only existing utility classes (zero inline styles).
 */
export function NewDmTip({ tipKey, title = 'New DM Tip', children }: NewDmTipProps) {
  const [enabled, setEnabled] = useState<boolean>(() => readNewDmTipsEnabled());

  if (!enabled) return null;

  const handleHide = () => {
    setNewDmTipsEnabled(false);
    setEnabled(false);
  };

  return (
    <div className="card forge-row-between wrap gap-2" data-testid={`new-dm-tip-${tipKey}`}>
      <div className="text-sm">
        <strong>{title}:</strong> {children}
      </div>
      <button
        type="button"
        className="btn btn-sm"
        onClick={handleHide}
        aria-label="Hide new DM tips"
      >
        Hide Tips
      </button>
    </div>
  );
}

/**
 * Collapsible plain-English glossary for common D&D terms.
 */
export function DmJargonGlossary() {
  return (
    <details className="card forge-stack" data-testid="dm-jargon-glossary">
      <summary className="forge-section-label mb-0">
        D&amp;D JARGON CHEAT SHEET (PLAIN ENGLISH)
      </summary>
      <div className="forge-stack gap-2 text-sm">
        {DM_JARGON_GLOSSARY.map((item) => (
          <div key={item.term}>
            <strong>{item.term}:</strong> {item.plain}
          </div>
        ))}
      </div>
    </details>
  );
}
