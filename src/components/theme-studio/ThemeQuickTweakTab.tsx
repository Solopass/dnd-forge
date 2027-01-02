import { autoFixContrastHex } from '../../engine/themes';
import { applyUiStyleToTheme, BUILTIN_UI_STYLES, matchesUiStyle } from '../../engine/ui-styles';
import {
  ThemeBodyFont,
  ThemeDefinition,
  ThemeDensity,
  ThemeDisplayFont,
  ThemeElevation,
  ThemeMonoFont,
  ThemeRadiusScale,
  ThemeTexture,
} from '../../types/theme';
import { COLOR_FIELDS } from './themeStudioData';

interface ThemeQuickTweakTabProps {
  draft: ThemeDefinition;
  contrastLevel: 'AAA' | 'AA' | 'LOW';
  customName: string;
  onChangeCustomName: (name: string) => void;
  onUpdateDraft: (updater: (prev: ThemeDefinition) => ThemeDefinition) => void;
  onOpenAdvanced: () => void;
  onSaveDraft: () => void;
}

export function ThemeQuickTweakTab({
  draft,
  contrastLevel,
  customName,
  onChangeCustomName,
  onUpdateDraft,
  onOpenAdvanced,
  onSaveDraft,
}: ThemeQuickTweakTabProps) {
  return (
    <div className="forge-stack">
      <div className="subpanel forge-row-between theme-contrast-bar">
        <div className="forge-row gap-3 wrap">
          <span className="forge-section-label">BASE SCHEME</span>
          {contrastLevel === 'LOW' && (
            <button
              type="button"
              className="btn btn-warning btn-sm"
              onClick={() =>
                onUpdateDraft((prev) => ({
                  ...prev,
                  tokens: {
                    ...prev.tokens,
                    textPrimary: autoFixContrastHex(prev.tokens.bgSurface),
                  },
                }))
              }
            >
              Auto-Fix Text Contrast
            </button>
          )}
        </div>

        <div className="pill-row">
          <button
            type="button"
            className={`pill ${draft.colorScheme === 'dark' ? 'active' : ''}`}
            aria-pressed={draft.colorScheme === 'dark'}
            onClick={() => onUpdateDraft((prev) => ({ ...prev, colorScheme: 'dark' }))}
          >
            Dark Base
          </button>
          <button
            type="button"
            className={`pill ${draft.colorScheme === 'light' ? 'active' : ''}`}
            aria-pressed={draft.colorScheme === 'light'}
            onClick={() => onUpdateDraft((prev) => ({ ...prev, colorScheme: 'light' }))}
          >
            Light Base
          </button>
        </div>
      </div>

      <div className="card forge-stack">
        <div className="forge-row-between wrap gap-2">
          <div className="forge-section-label">CORE COLORS</div>
          <button type="button" className="btn btn-sm btn-purple" onClick={onOpenAdvanced}>
            Recolor Any Button or Element →
          </button>
        </div>
        <div className="theme-colors-grid">
          {COLOR_FIELDS.map(({ key, label }) => (
            <label key={key} className="forge-row-between subpanel theme-color-row">
              <span className="text-md">{label}</span>
              <input
                type="color"
                aria-label={label}
                className="theme-swatch-input"
                value={draft.tokens[key] ?? '#3b82f6'}
                onChange={(e) => {
                  const val = e.target.value;
                  onUpdateDraft((prev) => ({
                    ...prev,
                    tokens: { ...prev.tokens, [key]: val },
                  }));
                }}
              />
            </label>
          ))}
        </div>
      </div>

      <div className="card forge-stack">
        <div className="forge-row-between wrap gap-2">
          <div className="forge-section-label">UI FEEL (KEEPS YOUR COLORS)</div>
          <span className="forge-muted text-sm">Changes fonts, spacing, corners, and texture only</span>
        </div>
        <div className="pill-row">
          {BUILTIN_UI_STYLES.map((style) => {
            const active = matchesUiStyle(draft, style);
            return (
              <button
                key={style.id}
                type="button"
                className={`pill ${active ? 'active' : ''}`}
                aria-pressed={active}
                title={style.description}
                onClick={() => onUpdateDraft((prev) => applyUiStyleToTheme(prev, style))}
              >
                {style.name}
              </button>
            );
          })}
        </div>
      </div>

      <div className="forge-grid-2 theme-editor-grid">
        <div className="card forge-stack">
          <div className="forge-section-label">TYPOGRAPHY</div>
          <label className="forge-field">
            <span className="forge-label">HEADING FONT</span>
            <select
              className="forge-input"
              value={draft.typography.displayFont}
              onChange={(e) =>
                onUpdateDraft((prev) => ({
                  ...prev,
                  typography: { ...prev.typography, displayFont: e.target.value as ThemeDisplayFont },
                }))
              }
            >
              <option value="Inter">Inter (Clean Modern)</option>
              <option value="Cinzel">Cinzel (Classic Fantasy Serif)</option>
              <option value="Fraunces">Fraunces (Editorial Grimoire)</option>
              <option value="Space Grotesk">Space Grotesk (Sci-Fi / Tactical)</option>
              <option value="System">System UI</option>
            </select>
          </label>
          <label className="forge-field">
            <span className="forge-label">BODY FONT</span>
            <select
              className="forge-input"
              value={draft.typography.bodyFont}
              onChange={(e) =>
                onUpdateDraft((prev) => ({
                  ...prev,
                  typography: { ...prev.typography, bodyFont: e.target.value as ThemeBodyFont },
                }))
              }
            >
              <option value="Inter">Inter</option>
              <option value="Fraunces">Fraunces</option>
              <option value="System">System UI</option>
            </select>
          </label>
          <label className="forge-field">
            <span className="forge-label">DICE / MONOSPACE FONT</span>
            <select
              className="forge-input"
              value={draft.typography.monoFont}
              onChange={(e) =>
                onUpdateDraft((prev) => ({
                  ...prev,
                  typography: { ...prev.typography, monoFont: e.target.value as ThemeMonoFont },
                }))
              }
            >
              <option value="JetBrains Mono">JetBrains Mono</option>
              <option value="Fira Code">Fira Code</option>
              <option value="System Monospace">System Monospace</option>
            </select>
          </label>
          <label className="forge-field">
            <span className="forge-label">
              FONT SCALE ({Math.round(draft.typography.fontScale * 100)}%)
            </span>
            <input
              type="range"
              min={0.9}
              max={1.2}
              step={0.05}
              value={draft.typography.fontScale}
              onChange={(e) =>
                onUpdateDraft((prev) => ({
                  ...prev,
                  typography: {
                    ...prev.typography,
                    fontScale: Number.parseFloat(e.target.value) || 1,
                  },
                }))
              }
            />
          </label>
        </div>

        <div className="card forge-stack">
          <div className="forge-section-label">SURFACE, DENSITY &amp; TEXTURE</div>
          <div>
            <div className="forge-label theme-field-label">DENSITY</div>
            <div className="pill-row">
              {(['compact', 'comfortable', 'spacious'] as ThemeDensity[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  className={`pill ${draft.surface.density === d ? 'active' : ''}`}
                  aria-pressed={draft.surface.density === d}
                  onClick={() =>
                    onUpdateDraft((prev) => ({
                      ...prev,
                      surface: { ...prev.surface, density: d },
                    }))
                  }
                >
                  {d.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="forge-label theme-field-label">CORNER RADIUS</div>
            <div className="pill-row">
              {(['sharp', 'balanced', 'rounded', 'pill'] as ThemeRadiusScale[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  className={`pill ${draft.surface.radiusScale === r ? 'active' : ''}`}
                  aria-pressed={draft.surface.radiusScale === r}
                  onClick={() =>
                    onUpdateDraft((prev) => ({
                      ...prev,
                      surface: { ...prev.surface, radiusScale: r },
                    }))
                  }
                >
                  {r.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="forge-label theme-field-label">ELEVATION</div>
            <div className="pill-row">
              {(['flat', 'subtle', 'elevated', 'glass'] as ThemeElevation[]).map((el) => (
                <button
                  key={el}
                  type="button"
                  className={`pill ${draft.surface.elevation === el ? 'active' : ''}`}
                  aria-pressed={draft.surface.elevation === el}
                  onClick={() =>
                    onUpdateDraft((prev) => ({
                      ...prev,
                      surface: { ...prev.surface, elevation: el },
                    }))
                  }
                >
                  {el.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="forge-label theme-field-label">BACKGROUND TEXTURE</div>
            <div className="pill-row">
              {(['none', 'parchment', 'grid', 'noise'] as ThemeTexture[]).map((tx) => (
                <button
                  key={tx}
                  type="button"
                  className={`pill ${draft.surface.texture === tx ? 'active' : ''}`}
                  aria-pressed={draft.surface.texture === tx}
                  onClick={() =>
                    onUpdateDraft((prev) => ({
                      ...prev,
                      surface: { ...prev.surface, texture: tx },
                    }))
                  }
                >
                  {tx.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="card forge-row wrap">
        <input
          aria-label="Custom theme name"
          type="text"
          className="forge-input theme-name-input"
          value={customName}
          onChange={(e) => onChangeCustomName(e.target.value)}
          placeholder="My Custom Theme"
        />
        <button type="button" className="btn btn-success" onClick={onSaveDraft}>
          Save Custom Theme
        </button>
      </div>
    </div>
  );
}
