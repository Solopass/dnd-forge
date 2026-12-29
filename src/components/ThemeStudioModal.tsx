import { useEffect, useMemo, useRef, useState } from 'react';
import {
  autoFixContrastHex,
  BUILTIN_THEMES,
  computeContrastRatio,
  resetAllThemeOverrides,
  resetThemeOverride,
} from '../engine/themes';
import { BUILTIN_LAYOUT_PRESETS } from '../engine/layout-engine';
import { CUSTOM_REPO_LAYOUTS, CUSTOM_REPO_THEMES } from '../engine/custom-content-loader';
import {
  decodeSetupShareCode,
  DndForgeSetupBundle,
  downloadSetupJson,
  encodeSetupShareCode,
} from '../engine/setup-sharing';
import { HouseRulesConfig } from '../engine/ruleset-config';
import {
  ThemeBodyFont,
  ThemeDefinition,
  ThemeDensity,
  ThemeDisplayFont,
  ThemeElevation,
  ThemeMonoFont,
  ThemeOverrideKey,
  ThemeRadiusScale,
  ThemeTexture,
  ThemeTokens,
} from '../types/theme';
import { WorkspaceLayoutConfig } from '../types/layout';
import { ModalDialog } from './ModalDialog';
import { ThemeAiDesignerTab } from './ThemeAiDesignerTab';

interface ThemeStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeTheme: ThemeDefinition;
  customThemes: ThemeDefinition[];
  onApplyTheme: (theme: ThemeDefinition) => void;
  onSaveCustomTheme: (theme: ThemeDefinition) => void;
  onDeleteCustomTheme: (themeId: string) => void;
  activeLayout: WorkspaceLayoutConfig;
  onApplyLayout: (layout: WorkspaceLayoutConfig) => void;
  onEnterLayoutEditor: () => void;
  houseRules: HouseRulesConfig;
  onUpdateHouseRules: (next: HouseRulesConfig) => void;
  onLog: (msg: string, tone?: 'info' | 'warn') => void;
}

type StudioTab = 'gallery' | 'quick' | 'advanced' | 'ai' | 'share';

const COLOR_FIELDS: Array<{ key: keyof ThemeTokens; label: string }> = [
  { key: 'bgBase', label: 'Canvas Base' },
  { key: 'bgSurface', label: 'Card Surface' },
  { key: 'bgElevated', label: 'Elevated Surface' },
  { key: 'bgCardHeader', label: 'Card Header' },
  { key: 'borderSubtle', label: 'Borders' },
  { key: 'textPrimary', label: 'Primary Text' },
  { key: 'textSecondary', label: 'Secondary Text' },
  { key: 'textMuted', label: 'Muted Text' },
  { key: 'accentBrand', label: 'Primary Accent' },
  { key: 'accentSecondary', label: 'Gold / Secondary' },
  { key: 'accentSuccess', label: 'Success' },
  { key: 'accentDanger', label: 'Danger' },
  { key: 'accentWarning', label: 'Warning' },
];

const OVERRIDE_GROUPS: Array<{
  title: string;
  openByDefault?: boolean;
  items: Array<{ key: ThemeOverrideKey; label: string; fallback: (t: ThemeTokens) => string }>;
}> = [
  {
    title: 'Buttons & Pills',
    openByDefault: true,
    items: [
      { key: 'btnPrimaryBg', label: 'Primary Button Fill', fallback: (t) => t.accentBrand },
      { key: 'btnPrimaryBorder', label: 'Primary Button Border', fallback: (t) => t.accentBrand },
      { key: 'btnPrimaryText', label: 'Primary Button Text', fallback: (t) => t.textPrimary },
      { key: 'btnHoverBg', label: 'Button Hover Surface', fallback: (t) => t.bgElevated },
      { key: 'btnInfoAccent', label: 'Info / Compendium', fallback: (t) => t.accentBlue ?? t.accentBrand },
      { key: 'btnSuccessAccent', label: 'Success / Heal', fallback: (t) => t.accentSuccess },
      { key: 'btnWarningAccent', label: 'Warning / Reset', fallback: (t) => t.accentWarning },
      { key: 'btnDangerAccent', label: 'Danger / Damage', fallback: (t) => t.accentDanger },
      { key: 'btnPurpleAccent', label: 'Arcane / Themes', fallback: (t) => t.accentPurple ?? t.accentSecondary },
      { key: 'btnTealAccent', label: 'Teal / Live Table', fallback: (t) => t.accentTeal ?? '#2dd4bf' },
      { key: 'btnGoldAccent', label: 'Gold / Roster', fallback: (t) => t.accentGold ?? t.accentSecondary },
      { key: 'btnDiceAccent', label: 'Dice / Reroll', fallback: (t) => t.accentMagenta ?? '#d946ef' },
      { key: 'pillActiveBg', label: 'Active Pill Fill', fallback: (t) => t.accentBrand },
      { key: 'pillActiveBorder', label: 'Active Pill Border', fallback: (t) => t.accentBrand },
    ],
  },
  {
    title: 'Ability Tiles (STR – CHA)',
    items: [
      { key: 'abStr', label: 'Strength (STR)', fallback: (t) => t.accentDanger },
      { key: 'abDex', label: 'Dexterity (DEX)', fallback: (t) => t.accentSuccess },
      { key: 'abCon', label: 'Constitution (CON)', fallback: (t) => t.accentWarning },
      { key: 'abInt', label: 'Intelligence (INT)', fallback: (t) => t.accentBlue ?? t.accentBrand },
      { key: 'abWis', label: 'Wisdom (WIS)', fallback: (t) => t.accentTeal ?? '#2dd4bf' },
      { key: 'abCha', label: 'Charisma (CHA)', fallback: (t) => t.accentMagenta ?? '#d946ef' },
    ],
  },
  {
    title: 'Action Economy Bands',
    items: [
      { key: 'econAction', label: 'Action', fallback: (t) => t.accentBlue ?? t.accentBrand },
      { key: 'econBonus', label: 'Bonus Action', fallback: (t) => t.accentWarning },
      { key: 'econReaction', label: 'Reaction', fallback: (t) => t.accentDanger },
      { key: 'econFree', label: 'Free / Other', fallback: (t) => t.accentTeal ?? '#2dd4bf' },
    ],
  },
  {
    title: 'Combat Vitals & Passives',
    items: [
      { key: 'vitalAc', label: 'Armor Class (AC)', fallback: (t) => t.accentGold ?? t.accentSecondary },
      { key: 'vitalInit', label: 'Initiative', fallback: (t) => t.accentBlue ?? t.accentBrand },
      { key: 'vitalSpeed', label: 'Speed', fallback: (t) => t.accentSuccess },
      { key: 'vitalSpell', label: 'Spell Save / Atk', fallback: (t) => t.accentPurple ?? t.accentSecondary },
      { key: 'vitalHp', label: 'HP Accent', fallback: (t) => t.accentSuccess },
      { key: 'vitalTempHp', label: 'Temp HP Accent', fallback: (t) => t.accentBlue ?? t.accentBrand },
      { key: 'passivePerc', label: 'Passive Perception', fallback: (t) => t.accentTeal ?? '#2dd4bf' },
      { key: 'passiveInv', label: 'Passive Investigation', fallback: (t) => t.accentBlue ?? t.accentBrand },
      { key: 'passiveIns', label: 'Passive Insight', fallback: (t) => t.accentMagenta ?? '#d946ef' },
      { key: 'skillExpertise', label: 'Skill Expertise', fallback: (t) => t.accentGold ?? t.accentSecondary },
    ],
  },
  {
    title: 'Chrome & Regions',
    items: [
      { key: 'topbarBg', label: 'Top Bar Background', fallback: (t) => t.bgSurface },
      { key: 'topbarBorder', label: 'Top Bar Border', fallback: (t) => t.borderSubtle },
      { key: 'consoleBg', label: 'Dice Console Background', fallback: (t) => t.bgSurface },
    ],
  },
];

function isValidHex(val: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(val.trim());
}

function HexOverrideInput({
  label,
  value,
  onCommit,
  onClear,
}: {
  label: string;
  value: string;
  onCommit: (hex: string) => void;
  onClear: () => void;
}) {
  const [text, setText] = useState(value);
  useEffect(() => {
    setText(value);
  }, [value]);

  return (
    <input
      type="text"
      aria-label={`${label} hex`}
      className="forge-input theme-hex-input"
      value={text}
      placeholder="auto"
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        const trimmed = next.trim();
        if (!trimmed) onClear();
        else if (isValidHex(trimmed)) onCommit(trimmed);
      }}
      onBlur={() => {
        const trimmed = text.trim();
        if (!trimmed) onClear();
        else if (isValidHex(trimmed)) onCommit(trimmed);
        else setText(value);
      }}
    />
  );
}

export function ThemeStudioModal({
  isOpen,
  onClose,
  activeTheme,
  customThemes,
  onApplyTheme,
  onSaveCustomTheme,
  onDeleteCustomTheme,
  activeLayout,
  onApplyLayout,
  onEnterLayoutEditor,
  houseRules,
  onUpdateHouseRules,
  onLog,
}: ThemeStudioModalProps) {
  const [tab, setTab] = useState<StudioTab>('gallery');
  const [draft, setDraft] = useState<ThemeDefinition>(() => structuredClone(activeTheme));
  const [customName, setCustomName] = useState(() => `${activeTheme.name} Custom`);
  const [galleryFilter, setGalleryFilter] = useState<'all' | 'dark' | 'light' | 'custom'>('all');
  const [overrideSearch, setOverrideSearch] = useState('');
  const [shareCodeInput, setShareCodeInput] = useState('');
  const [decodedPreview, setDecodedPreview] = useState<DndForgeSetupBundle | null>(null);
  const [notice, setNotice] = useState('');

  const allGalleryThemes = useMemo(
    () => [...BUILTIN_THEMES, ...CUSTOM_REPO_THEMES, ...customThemes],
    [customThemes]
  );
  const filteredThemes = useMemo(() => {
    return allGalleryThemes.filter((t) => {
      if (galleryFilter === 'dark') return t.colorScheme === 'dark';
      if (galleryFilter === 'light') return t.colorScheme === 'light';
      if (galleryFilter === 'custom') return !t.builtIn;
      return true;
    });
  }, [allGalleryThemes, galleryFilter]);

  const allLayoutPresets = [...BUILTIN_LAYOUT_PRESETS, ...CUSTOM_REPO_LAYOUTS];
  const overrideCount = draft.overrides ? Object.keys(draft.overrides).length : 0;

  const contrastRatio = computeContrastRatio(draft.tokens.textPrimary, draft.tokens.bgSurface);
  const contrastLevel = contrastRatio >= 7 ? 'AAA' : contrastRatio >= 4.5 ? 'AA' : 'LOW';

  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(noticeTimerRef.current), []);

  const updateDraft = (updater: (prev: ThemeDefinition) => ThemeDefinition) => {
    const next = updater(draft);
    setDraft(next);
    onApplyTheme(next);
  };

  const flashNotice = (msg: string) => {
    setNotice(msg);
    clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setNotice(''), 2600);
  };

  const handleSaveDraft = () => {
    const saved: ThemeDefinition = {
      ...structuredClone(draft),
      id:
        draft.builtIn || !draft.id.startsWith('custom-')
          ? `custom-${Date.now().toString(36)}`
          : draft.id,
      name: customName.trim() || 'My Custom Theme',
      builtIn: false,
    };
    onSaveCustomTheme(saved);
    onApplyTheme(saved);
    setDraft(structuredClone(saved));
    flashNotice(`Saved "${saved.name}"!`);
  };

  const buildCurrentBundle = (): DndForgeSetupBundle => ({
    schema: 'dnd-forge-setup-v1',
    name: `${activeTheme.name} + ${activeLayout.name}`,
    exportedAt: new Date().toISOString(),
    theme: activeTheme,
    layout: activeLayout,
    houseRules,
  });

  const handleCopyShareCode = async () => {
    const code = encodeSetupShareCode(buildCurrentBundle());
    try {
      await navigator.clipboard.writeText(code);
      flashNotice('Copied FORGE-UI share code to clipboard!');
    } catch {
      setShareCodeInput(code);
      flashNotice('Generated share code in the box below.');
    }
  };

  const handlePreviewShareInput = () => {
    try {
      const parsed = decodeSetupShareCode(shareCodeInput);
      setDecodedPreview(parsed);
      flashNotice(`Decoded "${parsed.name}"!`);
    } catch (err) {
      onLog(`Setup import failed: ${String(err)}`, 'warn');
      flashNotice('Invalid share code or JSON.');
    }
  };

  const searchLower = overrideSearch.trim().toLowerCase();

  return (
    <ModalDialog isOpen={isOpen} onClose={onClose} title="Theme Studio, AI Designer & Layouts" wide>
      <div className="forge-stack">
        <div className="forge-row-between wrap gap-3">
          <div className="pill-row">
            <button
              type="button"
              className={`pill ${tab === 'gallery' ? 'active' : ''}`}
              onClick={() => setTab('gallery')}
            >
              Gallery ({allGalleryThemes.length})
            </button>
            <button
              type="button"
              className={`pill ${tab === 'quick' ? 'active' : ''}`}
              onClick={() => {
                setDraft(structuredClone(activeTheme));
                setCustomName(`${activeTheme.name} Custom`);
                setTab('quick');
              }}
            >
              Quick Tweak
            </button>
            <button
              type="button"
              className={`pill ${tab === 'advanced' ? 'active' : ''}`}
              onClick={() => {
                setDraft(structuredClone(activeTheme));
                setCustomName(`${activeTheme.name} Custom`);
                setTab('advanced');
              }}
            >
              Customize Anything{overrideCount > 0 ? ` (${overrideCount})` : ''}
            </button>
            <button
              type="button"
              className={`pill ${tab === 'ai' ? 'active' : ''}`}
              onClick={() => setTab('ai')}
            >
              AI Designer
            </button>
            <button
              type="button"
              className={`pill ${tab === 'share' ? 'active' : ''}`}
              onClick={() => setTab('share')}
            >
              Layouts &amp; Share
            </button>
          </div>
          {notice && <span className="badge theme-notice-badge">{notice}</span>}
        </div>

        {(tab === 'quick' || tab === 'advanced') && (
          <div className="theme-preview-strip" aria-label="Live theme preview">
            <div className="forge-row-between wrap gap-2">
              <span className="forge-section-label">LIVE PREVIEW</span>
              <span
                className={`badge tabular ${
                  contrastLevel === 'LOW' ? 'theme-contrast--low' : 'theme-contrast--ok'
                }`}
              >
                Contrast {contrastRatio}:1 ({contrastLevel})
              </span>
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
              <button type="button" className="btn btn-sm btn-dice">d20</button>
              <span className="pill active">Active Pill</span>
            </div>
          </div>
        )}

        {tab === 'gallery' && (
          <div className="forge-stack">
            <div className="theme-filter-row">
              <div className="pill-row">
                {(['all', 'dark', 'light', 'custom'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={`pill ${galleryFilter === f ? 'active' : ''}`}
                    onClick={() => setGalleryFilter(f)}
                  >
                    {f === 'all' ? 'All' : f === 'dark' ? 'Dark' : f === 'light' ? 'Light' : `Custom (${customThemes.length})`}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="btn btn-purple btn-sm"
                onClick={() => setTab('ai')}
              >
                Create with AI…
              </button>
            </div>
            <div className="theme-gallery-grid">
              {filteredThemes.map((t) => {
                const isActive = activeTheme.id === t.id;
                const isCustomLocal = !t.builtIn && customThemes.some((c) => c.id === t.id);
                return (
                  <div
                    key={t.id}
                    className="card forge-stack"
                    style={{
                      borderColor: isActive ? 'var(--accent-brand)' : 'var(--border-subtle)',
                      background: t.tokens.bgSurface,
                      color: t.tokens.textPrimary,
                    }}
                  >
                    <div className="forge-row-between">
                      <strong className="theme-card-title">{t.name}</strong>
                      <span className="badge" style={{ color: t.tokens.textSecondary, borderColor: t.tokens.borderSubtle }}>
                        {t.colorScheme.toUpperCase()}
                      </span>
                    </div>
                    {t.description && (
                      <div style={{ fontSize: 11, color: t.tokens.textSecondary }}>{t.description}</div>
                    )}
                    <div className="forge-row theme-swatch-row">
                      {[
                        t.tokens.bgBase,
                        t.tokens.bgElevated,
                        t.tokens.accentBrand,
                        t.tokens.accentSecondary,
                        t.tokens.accentSuccess,
                      ].map((hex, i) => (
                        <span
                          key={i}
                          style={{
                            width: 18,
                            height: 18,
                            borderRadius: 4,
                            background: hex,
                            border: `1px solid ${t.tokens.borderSubtle}`,
                            forcedColorAdjust: 'none',
                          }}
                        />
                      ))}
                    </div>
                    <div className="forge-row wrap gap-2">
                      <button
                        type="button"
                        className={`btn ${isActive ? 'btn-primary' : 'btn-info'}`}
                        aria-label={`${isActive ? 'Active theme' : 'Apply'} ${t.name}`}
                        onClick={() => {
                          onApplyTheme(t);
                          setDraft(structuredClone(t));
                          flashNotice(`Applied "${t.name}"`);
                        }}
                      >
                        {isActive ? 'Active' : 'Apply'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-purple"
                        onClick={() => {
                          const clone: ThemeDefinition = {
                            ...structuredClone(t),
                            id: `custom-${Date.now().toString(36)}`,
                            name: `${t.name} Remix`,
                            builtIn: false,
                          };
                          setDraft(clone);
                          setCustomName(clone.name);
                          onApplyTheme(clone);
                          setTab('quick');
                        }}
                      >
                        Customize
                      </button>
                      {isCustomLocal && (
                        <button
                          type="button"
                          className="btn btn-danger"
                          onClick={() => onDeleteCustomTheme(t.id)}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'quick' && (
          <div className="forge-stack">
            <div className="subpanel forge-row-between theme-contrast-bar">
              <div className="forge-row gap-3 wrap">
                <span className="forge-section-label">BASE SCHEME</span>
                {contrastLevel === 'LOW' && (
                  <button
                    type="button"
                    className="btn btn-warning btn-sm"
                    onClick={() =>
                      updateDraft((prev) => ({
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
                  onClick={() => updateDraft((prev) => ({ ...prev, colorScheme: 'dark' }))}
                >
                  Dark Base
                </button>
                <button
                  type="button"
                  className={`pill ${draft.colorScheme === 'light' ? 'active' : ''}`}
                  onClick={() => updateDraft((prev) => ({ ...prev, colorScheme: 'light' }))}
                >
                  Light Base
                </button>
              </div>
            </div>

            <div className="card forge-stack">
              <div className="forge-row-between wrap gap-2">
                <div className="forge-section-label">CORE COLORS</div>
                <button
                  type="button"
                  className="btn btn-sm btn-purple"
                  onClick={() => setTab('advanced')}
                >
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
                        updateDraft((prev) => ({
                          ...prev,
                          tokens: { ...prev.tokens, [key]: val },
                        }));
                      }}
                    />
                  </label>
                ))}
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
                      updateDraft((prev) => ({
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
                      updateDraft((prev) => ({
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
                      updateDraft((prev) => ({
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
                      updateDraft((prev) => ({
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
                        onClick={() =>
                          updateDraft((prev) => ({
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
                        onClick={() =>
                          updateDraft((prev) => ({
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
                        onClick={() =>
                          updateDraft((prev) => ({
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
                        onClick={() =>
                          updateDraft((prev) => ({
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
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="My Custom Theme"
              />
              <button type="button" className="btn btn-success" onClick={handleSaveDraft}>
                Save Custom Theme
              </button>
            </div>
          </div>
        )}

        {tab === 'advanced' && (
          <div className="forge-stack">
            <div className="forge-row-between wrap gap-2">
              <input
                type="search"
                aria-label="Filter customizable colors"
                className="forge-input theme-name-input"
                placeholder="Filter elements (e.g. button, str, action, ac, top bar)…"
                value={overrideSearch}
                onChange={(e) => setOverrideSearch(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-warning btn-sm"
                disabled={overrideCount === 0}
                onClick={() => {
                  updateDraft((prev) => resetAllThemeOverrides(prev));
                  flashNotice('Reset all element overrides.');
                }}
              >
                Reset All Overrides ({overrideCount})
              </button>
            </div>

            {OVERRIDE_GROUPS.map((group) => {
              const items = group.items.filter(
                (item) =>
                  !searchLower ||
                  item.label.toLowerCase().includes(searchLower) ||
                  group.title.toLowerCase().includes(searchLower)
              );
              if (items.length === 0) return null;
              const activeCount = items.filter((it) => draft.overrides?.[it.key]).length;
              return (
                <details
                  key={group.title}
                  className="theme-override-group"
                  open={group.openByDefault || Boolean(searchLower) || activeCount > 0}
                >
                  <summary>
                    <span>{group.title}</span>
                    {activeCount > 0 && <span className="badge">{activeCount} custom</span>}
                  </summary>
                  <div className="theme-override-group-body">
                    <div className="theme-colors-grid">
                      {items.map(({ key, label, fallback }) => {
                        const overrideVal = draft.overrides?.[key];
                        const effectiveVal = overrideVal ?? fallback(draft.tokens);
                        const pickerVal = isValidHex(effectiveVal) ? effectiveVal : '#3b82f6';
                        return (
                          <div key={key} className="forge-row-between subpanel theme-color-row">
                            <span className="text-sm">{label}</span>
                            <span className="theme-color-row-controls">
                              <input
                                type="color"
                                aria-label={label}
                                className="theme-swatch-input"
                                value={pickerVal}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  updateDraft((prev) => ({
                                    ...prev,
                                    overrides: { ...(prev.overrides ?? {}), [key]: val },
                                  }));
                                }}
                              />
                              <HexOverrideInput
                                label={label}
                                value={overrideVal ?? ''}
                                onCommit={(hex) =>
                                  updateDraft((prev) => ({
                                    ...prev,
                                    overrides: { ...(prev.overrides ?? {}), [key]: hex },
                                  }))
                                }
                                onClear={() => updateDraft((prev) => resetThemeOverride(prev, key))}
                              />
                              {overrideVal && (
                                <button
                                  type="button"
                                  className="btn theme-reset-btn"
                                  title={`Reset ${label}`}
                                  aria-label={`Reset ${label}`}
                                  onClick={() => updateDraft((prev) => resetThemeOverride(prev, key))}
                                >
                                  ↺
                                </button>
                              )}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </details>
              );
            })}

            <div className="card forge-row wrap">
              <input
                aria-label="Custom theme name"
                type="text"
                className="forge-input theme-name-input"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="My Custom Theme"
              />
              <button type="button" className="btn btn-success" onClick={handleSaveDraft}>
                Save Custom Theme
              </button>
            </div>
          </div>
        )}

        {tab === 'ai' && (
          <ThemeAiDesignerTab
            activeTheme={activeTheme}
            activeLayout={activeLayout}
            onSaveCustomTheme={onSaveCustomTheme}
            onApplyTheme={(t) => {
              onApplyTheme(t);
              setDraft(structuredClone(t));
              setCustomName(t.name);
            }}
            onApplyLayout={onApplyLayout}
            onFlashNotice={flashNotice}
            onLog={onLog}
          />
        )}

        {tab === 'share' && (
          <div className="forge-stack">
            <div className="card forge-stack">
              <div className="forge-row-between wrap gap-3">
                <div>
                  <div className="forge-section-label">MODULAR BLOCK LAYOUT PRESETS</div>
                  <div className="forge-muted text-md">
                    Active Layout: <strong>{activeLayout.name}</strong>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-purple"
                  onClick={() => {
                    onClose();
                    onEnterLayoutEditor();
                  }}
                >
                  Customize &amp; Resize Blocks...
                </button>
              </div>
              <div className="pill-row">
                {allLayoutPresets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className={`pill ${activeLayout.id === preset.id ? 'active' : ''}`}
                    onClick={() => {
                      onApplyLayout(structuredClone(preset));
                      flashNotice(`Applied layout "${preset.name}"`);
                    }}
                  >
                    {preset.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="card forge-stack">
              <div className="forge-section-label">SHARE OR IMPORT SETUP (THEME + LAYOUT)</div>
              <div className="forge-row wrap">
                <button type="button" className="btn btn-primary" onClick={() => void handleCopyShareCode()}>
                  Copy Share Code (FORGE-UI:...)
                </button>
                <button
                  type="button"
                  className="btn btn-info"
                  onClick={() => downloadSetupJson(buildCurrentBundle())}
                >
                  Download Setup .json
                </button>
              </div>
              <textarea
                aria-label="Paste FORGE-UI share code or setup JSON"
                rows={4}
                className="forge-input tabular"
                placeholder="Paste a FORGE-UI:... share code or .dndforge-setup.json here..."
                value={shareCodeInput}
                onChange={(e) => setShareCodeInput(e.target.value)}
              />
              <div className="forge-row wrap">
                <button type="button" className="btn btn-teal" onClick={handlePreviewShareInput}>
                  Preview Shared Setup
                </button>
                <label className="btn btn-gold clickable">
                  Load Setup .json File
                  <input
                    type="file"
                    accept=".json,application/json"
                    className="is-hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const txt = await file.text();
                      setShareCodeInput(txt);
                      try {
                        const parsed = decodeSetupShareCode(txt);
                        setDecodedPreview(parsed);
                        flashNotice(`Loaded "${parsed.name}" from file!`);
                      } catch (err) {
                        onLog(`Setup file error: ${String(err)}`, 'warn');
                      }
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              {decodedPreview && (
                <div className="subpanel forge-stack theme-preview-box">
                  <div>
                    <strong>{decodedPreview.name}</strong>{' '}
                    <span className="badge">Theme: {decodedPreview.theme.name}</span>{' '}
                    <span className="badge">Layout: {decodedPreview.layout.name}</span>
                  </div>
                  <div className="forge-row wrap">
                    <button
                      type="button"
                      className="btn btn-success"
                      onClick={() => {
                        onSaveCustomTheme(decodedPreview.theme);
                        onApplyTheme(decodedPreview.theme);
                        onApplyLayout(decodedPreview.layout);
                        if (decodedPreview.houseRules) {
                          onUpdateHouseRules(decodedPreview.houseRules);
                        }
                        flashNotice(`Applied full setup "${decodedPreview.name}"!`);
                      }}
                    >
                      Apply Theme + Layout
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => {
                        onSaveCustomTheme(decodedPreview.theme);
                        onApplyTheme(decodedPreview.theme);
                        flashNotice(`Applied theme "${decodedPreview.theme.name}"!`);
                      }}
                    >
                      Apply Theme Only
                    </button>
                    <button
                      type="button"
                      className="btn btn-teal"
                      onClick={() => {
                        onApplyLayout(decodedPreview.layout);
                        flashNotice(`Applied layout "${decodedPreview.layout.name}"!`);
                      }}
                    >
                      Apply Layout Only
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </ModalDialog>
  );
}
