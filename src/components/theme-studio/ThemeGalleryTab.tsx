import { ThemeDefinition } from '../../types/theme';

interface ThemeGalleryTabProps {
  activeThemeId: string;
  customThemes: ThemeDefinition[];
  filteredThemes: ThemeDefinition[];
  galleryFilter: 'all' | 'dark' | 'light' | 'custom';
  onChangeFilter: (filter: 'all' | 'dark' | 'light' | 'custom') => void;
  onOpenAi: () => void;
  onApply: (theme: ThemeDefinition) => void;
  onCustomize: (theme: ThemeDefinition) => void;
  onDeleteCustom: (themeId: string) => void;
}

export function ThemeGalleryTab({
  activeThemeId,
  customThemes,
  filteredThemes,
  galleryFilter,
  onChangeFilter,
  onOpenAi,
  onApply,
  onCustomize,
  onDeleteCustom,
}: ThemeGalleryTabProps) {
  return (
    <div className="forge-stack">
      <div className="theme-filter-row">
        <div className="pill-row">
          {(['all', 'dark', 'light', 'custom'] as const).map((f) => (
            <button
              key={f}
              type="button"
              className={`pill ${galleryFilter === f ? 'active' : ''}`}
              onClick={() => onChangeFilter(f)}
            >
              {f === 'all' ? 'All' : f === 'dark' ? 'Dark' : f === 'light' ? 'Light' : `Custom (${customThemes.length})`}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-purple btn-sm" onClick={onOpenAi}>
          Create with AI…
        </button>
      </div>
      <div className="theme-gallery-grid">
        {filteredThemes.map((t) => {
          const isActive = activeThemeId === t.id;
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
                  onClick={() => onApply(t)}
                >
                  {isActive ? 'Active' : 'Apply'}
                </button>
                <button type="button" className="btn btn-purple" onClick={() => onCustomize(t)}>
                  Customize
                </button>
                {isCustomLocal && (
                  <button type="button" className="btn btn-danger" onClick={() => onDeleteCustom(t.id)}>
                    Delete
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
