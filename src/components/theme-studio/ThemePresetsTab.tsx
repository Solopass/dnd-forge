import { useMemo, useState } from 'react';
import { BUILTIN_THEMES } from '../../engine/themes';
import { applyUiStyleToTheme, BUILTIN_UI_STYLES } from '../../engine/ui-styles';
import { encodeSetupShareCode } from '../../engine/setup-sharing';
import { LayoutTier, WorkspaceLayoutConfig } from '../../types/layout';
import { ThemeDefinition } from '../../types/theme';
import { LayoutWireframePreview } from './LayoutWireframePreview';

type TierFilter = 'all' | LayoutTier;

const TIER_FILTERS: Array<{ id: TierFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'simple', label: 'Simple' },
  { id: 'standard', label: 'Standard' },
  { id: 'tactical', label: 'Tactical' },
  { id: 'power', label: 'Power' },
  { id: 'dm', label: 'DM' },
];

const TIER_LABELS: Record<LayoutTier, string> = {
  simple: 'Simple',
  standard: 'Standard',
  tactical: 'Tactical',
  power: 'Power',
  dm: 'DM',
};

interface CuratedSetupSpec {
  id: string;
  name: string;
  tier: LayoutTier;
  summary: string;
  themeId: string;
  layoutId: string;
  uiStyleId: string;
}

const CURATED_FULL_SETUPS: CuratedSetupSpec[] = [
  {
    id: 'setup-beyond-classic',
    name: 'D&D Beyond Classic',
    tier: 'standard',
    summary: 'Crimson-and-white light theme, Clean Sheet feel, tight 10-block grid.',
    themeId: 'beyond-classic',
    layoutId: 'layout-beyond-classic-grid',
    uiStyleId: 'clean-sheet',
  },
  {
    id: 'setup-first-time',
    name: 'First-Time Player',
    tier: 'simple',
    summary: 'Icewind Frost light palette, 115% Large & Accessible text, 6 core blocks.',
    themeId: 'icewind-frost',
    layoutId: 'layout-starter-sheet',
    uiStyleId: 'large-accessible',
  },
  {
    id: 'setup-night-tactics',
    name: 'Night Tactics',
    tier: 'tactical',
    summary: 'Obsidian Forge dark mode, Sharp Tactical grid feel, Combat & Mini VTT.',
    themeId: 'obsidian-forge',
    layoutId: 'layout-combat-vtt',
    uiStyleId: 'sharp-tactical',
  },
  {
    id: 'setup-arcane-caster',
    name: 'Arcane Caster',
    tier: 'tactical',
    summary: 'Astral Spelljammer indigo, Soft Tabletop cards, wide Spellcaster Grimoire.',
    themeId: 'astral-spelljammer',
    layoutId: 'layout-spellcaster',
    uiStyleId: 'soft-tabletop',
  },
  {
    id: 'setup-dm-screen',
    name: 'DM Screen',
    tier: 'dm',
    summary: 'Crimson Keep dark charcoal, Sharp Tactical density, DM Master Screen.',
    themeId: 'crimson-keep',
    layoutId: 'layout-dm-screen',
    uiStyleId: 'sharp-tactical',
  },
];

interface ThemePresetsTabProps {
  activeLayout: WorkspaceLayoutConfig;
  allLayoutPresets: WorkspaceLayoutConfig[];
  onApplyLayout: (layout: WorkspaceLayoutConfig) => void;
  onApplyTheme: (theme: ThemeDefinition) => void;
  onCloseAndEditLayout: () => void;
  onFlashNotice: (msg: string) => void;
}

export function ThemePresetsTab({
  activeLayout,
  allLayoutPresets,
  onApplyLayout,
  onApplyTheme,
  onCloseAndEditLayout,
  onFlashNotice,
}: ThemePresetsTabProps) {
  const [tierFilter, setTierFilter] = useState<TierFilter>('all');

  const curatedSetups = useMemo(() => {
    return CURATED_FULL_SETUPS.flatMap((spec) => {
      const baseTheme = BUILTIN_THEMES.find((t) => t.id === spec.themeId);
      const layout = allLayoutPresets.find((l) => l.id === spec.layoutId);
      const style = BUILTIN_UI_STYLES.find((s) => s.id === spec.uiStyleId);
      if (!baseTheme || !layout || !style) return [];
      const theme: ThemeDefinition = applyUiStyleToTheme(baseTheme, style);
      return [{ ...spec, theme, layout, styleName: style.name }];
    });
  }, [allLayoutPresets]);

  const filteredSetups = useMemo(
    () => (tierFilter === 'all' ? curatedSetups : curatedSetups.filter((s) => s.tier === tierFilter)),
    [curatedSetups, tierFilter]
  );

  const filteredLayouts = useMemo(
    () => (tierFilter === 'all' ? allLayoutPresets : allLayoutPresets.filter((l) => l.tier === tierFilter)),
    [allLayoutPresets, tierFilter]
  );

  const handleCopyCode = async (name: string, theme: ThemeDefinition, layout: WorkspaceLayoutConfig) => {
    const code = encodeSetupShareCode({
      schema: 'dnd-forge-setup-v1',
      name,
      exportedAt: new Date().toISOString(),
      theme: structuredClone(theme),
      layout: structuredClone(layout),
      layoutBase: 'modular',
    });
    try {
      await navigator.clipboard.writeText(code);
      onFlashNotice(`Copied FORGE-UI code for "${name}"!`);
    } catch {
      onFlashNotice(`Could not copy code for "${name}".`);
    }
  };

  return (
    <div className="forge-stack">
      <div className="forge-row-between wrap gap-2">
        <div className="pill-row" role="group" aria-label="Filter presets by complexity">
          {TIER_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`pill ${tierFilter === f.id ? 'active' : ''}`}
              aria-pressed={tierFilter === f.id}
              onClick={() => setTierFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-purple btn-sm" onClick={onCloseAndEditLayout}>
          Customize &amp; Resize Blocks...
        </button>
      </div>

      {filteredSetups.length > 0 && (
        <div className="card forge-stack">
          <div className="forge-section-label">CURATED FULL SETUPS (THEME + UI FEEL + GRID)</div>
          <div className="presets-grid">
            {filteredSetups.map((setup) => (
              <div key={setup.id} className="subpanel preset-card">
                <div className="forge-row-between gap-2">
                  <strong className="theme-card-title">{setup.name}</strong>
                  <span className="badge">{TIER_LABELS[setup.tier]}</span>
                </div>
                <div className="forge-muted text-sm">{setup.summary}</div>
                <LayoutWireframePreview layout={setup.layout} />
                <div className="forge-row wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-success btn-sm"
                    onClick={() => {
                      onApplyTheme(structuredClone(setup.theme));
                      onApplyLayout(structuredClone(setup.layout));
                      onFlashNotice(`Applied "${setup.name}" setup!`);
                    }}
                  >
                    Apply Full Setup
                  </button>
                  <button
                    type="button"
                    className="btn btn-info btn-sm"
                    onClick={() => {
                      onApplyLayout(structuredClone(setup.layout));
                      onFlashNotice(`Applied "${setup.layout.name}" grid`);
                    }}
                  >
                    Layout Only
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void handleCopyCode(setup.name, setup.theme, setup.layout)}
                  >
                    Copy Code
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card forge-stack">
        <div className="forge-row-between wrap gap-2">
          <div className="forge-section-label">MODULAR LAYOUT PRESETS ({filteredLayouts.length})</div>
          <span className="forge-muted text-sm">
            Active: <strong>{activeLayout.name}</strong>
          </span>
        </div>
        {filteredLayouts.length === 0 ? (
          <div className="forge-muted text-sm">No layouts match this complexity filter.</div>
        ) : (
          <div className="presets-grid">
            {filteredLayouts.map((preset) => {
              const isActive = activeLayout.id === preset.id;
              const visibleCount = preset.widgets.filter((w) => w.visible).length;
              return (
                <div key={preset.id} className={`subpanel preset-card ${isActive ? 'is-active' : ''}`}>
                  <div className="forge-row-between gap-2">
                    <strong className="theme-card-title">{preset.name}</strong>
                    <span className="badge">{preset.tier ? TIER_LABELS[preset.tier] : 'Custom'}</span>
                  </div>
                  <div className="forge-muted text-sm">
                    {visibleCount} blocks · {preset.gap} gap
                  </div>
                  {preset.description && <div className="forge-muted text-sm">{preset.description}</div>}
                  <LayoutWireframePreview layout={preset} />
                  <div className="forge-row wrap gap-2">
                    <button
                      type="button"
                      className={`btn btn-sm ${isActive ? 'btn-primary' : 'btn-info'}`}
                      aria-pressed={isActive}
                      onClick={() => {
                        onApplyLayout(structuredClone(preset));
                        onFlashNotice(`Applied layout "${preset.name}"`);
                      }}
                    >
                      {isActive ? 'Active Layout' : 'Apply Layout'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
