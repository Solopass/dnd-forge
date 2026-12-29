import { useState } from 'react';

interface ThemePreviewSandboxProps {
  contrastRatio: number;
  contrastLevel: 'AAA' | 'AA' | 'LOW';
  themeName: string;
}

const SAMPLE_ROLLS = [17, 20, 8, 1, 14];

/**
 * Interactive live preview sandbox inside Theme Studio.
 * Uses only semantic theme CSS variables and classes (zero inline styles).
 */
export function ThemePreviewSandbox({ contrastRatio, contrastLevel, themeName }: ThemePreviewSandboxProps) {
  const [rollIdx, setRollIdx] = useState(0);
  const sampleDie = SAMPLE_ROLLS[rollIdx % SAMPLE_ROLLS.length] ?? 17;

  return (
    <div className="theme-preview-strip" aria-label="Live theme preview">
      <div className="forge-row-between wrap gap-2">
        <span className="forge-section-label">LIVE PREVIEW SANDBOX — {themeName.toUpperCase()}</span>
        <span
          className={`badge tabular ${
            contrastLevel === 'LOW' ? 'theme-contrast--low' : 'theme-contrast--ok'
          }`}
        >
          Contrast {contrastRatio}:1 ({contrastLevel})
        </span>
      </div>

      <div className="theme-preview-sandbox-card card forge-stack">
        <div className="forge-row-between wrap gap-2">
          <div>
            <strong>Lyra the Duskwarden</strong>
            <div className="forge-muted text-sm">Level 5 Ranger · Longbow +7 (1d8+4 piercing)</div>
          </div>
          <div className="forge-row gap-2 wrap">
            <span className="badge tabular">AC 16</span>
            <span className="badge tabular">HP 28/32</span>
            <span className="badge tabular">INIT +3</span>
            <button
              type="button"
              className="btn btn-sm btn-dice tabular"
              onClick={() => setRollIdx((i) => (i + 1) % SAMPLE_ROLLS.length)}
              aria-label="Cycle sample d20 roll preview"
            >
              d20: {sampleDie}
            </button>
          </div>
        </div>

        <div className="theme-preview-row">
          <button type="button" className="btn btn-sm btn-primary">Primary</button>
          <button type="button" className="btn btn-sm btn-brand">Brand</button>
          <button type="button" className="btn btn-sm btn-info">Info</button>
          <button type="button" className="btn btn-sm btn-success">Heal</button>
          <button type="button" className="btn btn-sm btn-warning">Warn</button>
          <button type="button" className="btn btn-sm btn-danger">Damage</button>
          <button type="button" className="btn btn-sm btn-purple">Arcane</button>
          <button type="button" className="btn btn-sm btn-teal">Live</button>
          <button type="button" className="btn btn-sm btn-gold">Gold</button>
          <span className="pill active">Active Pill</span>
        </div>
      </div>
    </div>
  );
}
