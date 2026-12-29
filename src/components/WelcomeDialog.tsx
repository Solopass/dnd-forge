import { useState } from 'react';
import { ModalDialog } from './ModalDialog';
import { UNOFFICIAL_DISCLAIMER } from './LegalNotice';

export type WelcomeLayout = 'classic' | 'unified' | 'modular';

interface WelcomeDialogProps {
  isOpen: boolean;
  /** Called for both "Skip" and the final choice (and Esc / Close): the welcome never comes back on its own. */
  onClose: () => void;
  onChoose: (role: 'player' | 'dm', layout: WelcomeLayout) => void;
  onSelectRole?: (role: 'player' | 'dm') => void;
}

const LAYOUTS: Array<{ id: WelcomeLayout; name: string; text: string; recommended?: boolean }> = [
  { id: 'classic', name: 'Beyond Classic', text: 'Character sheet in columns, like D&D Beyond.', recommended: true },
  { id: 'unified', name: 'Unified Command', text: 'Sheet and battlemap in one view.' },
  { id: 'modular', name: 'Modular Grid', text: 'Blocks you arrange yourself.' },
];

/** First start: who are you, and which layout. Everything here can be changed later from the header. */
export function WelcomeDialog({ isOpen, onClose, onChoose, onSelectRole }: WelcomeDialogProps) {
  const [step, setStep] = useState<'role' | 'layout'>('role');
  const [pickedRole, setPickedRole] = useState<'player' | 'dm' | null>(null);
  const handleClose = () => {
    if (pickedRole) onSelectRole?.(pickedRole);
    onClose();
  };
  return (
    <ModalDialog isOpen={isOpen} onClose={handleClose} title="Welcome to Sidereroll">
      <div className="forge-stack gap-4" data-welcome-step={step}>
        {step === 'role' ? (
          <>
            <div className="text-md">How will you use it?</div>
            <div className="forge-row wrap gap-2">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setPickedRole('player');
                  onSelectRole?.('player');
                  setStep('layout');
                }}
              >
                I&apos;m playing a character
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setPickedRole('dm');
                  onChoose('dm', 'classic');
                }}
              >
                I&apos;m the DM
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="text-md">Pick a layout for your sheet.</div>
            <div className="forge-stack gap-2">
              {LAYOUTS.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  className={`btn welcome__layout ${l.recommended ? 'btn-primary' : ''}`}
                  onClick={() => onChoose('player', l.id)}
                >
                  <strong>{l.name}</strong>
                  {l.recommended ? ' (recommended)' : ''}
                  <span className="forge-muted text-sm"> — {l.text}</span>
                </button>
              ))}
            </div>
          </>
        )}
        <ul className="forge-muted text-md welcome__tips">
          <li>Ctrl+K opens the Compendium: spells, items and monsters.</li>
          <li>Live Table connects other laptops to the same game.</li>
          <li>More in the header holds everything else.</li>
        </ul>
        <div>
          <button type="button" className="btn" onClick={handleClose}>
            Skip
          </button>
        </div>
        <p className="forge-muted text-sm">
          {UNOFFICIAL_DISCLAIMER} SRD 5.1 &amp; 5.2 content is used under CC-BY-4.0 (full notices in Settings).
        </p>
      </div>
    </ModalDialog>
  );
}
