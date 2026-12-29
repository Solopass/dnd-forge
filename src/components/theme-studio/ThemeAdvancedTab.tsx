import { resetAllThemeOverrides, resetThemeOverride } from '../../engine/themes';
import { ThemeDefinition } from '../../types/theme';
import { HexOverrideInput } from './HexOverrideInput';
import { isValidHex, OVERRIDE_GROUPS } from './themeStudioData';

interface ThemeAdvancedTabProps {
  draft: ThemeDefinition;
  overrideCount: number;
  overrideSearch: string;
  customName: string;
  onChangeSearch: (next: string) => void;
  onChangeCustomName: (name: string) => void;
  onUpdateDraft: (updater: (prev: ThemeDefinition) => ThemeDefinition) => void;
  onFlashNotice: (msg: string) => void;
  onSaveDraft: () => void;
}

export function ThemeAdvancedTab({
  draft,
  overrideCount,
  overrideSearch,
  customName,
  onChangeSearch,
  onChangeCustomName,
  onUpdateDraft,
  onFlashNotice,
  onSaveDraft,
}: ThemeAdvancedTabProps) {
  const searchLower = overrideSearch.trim().toLowerCase();

  return (
    <div className="forge-stack">
      <div className="forge-row-between wrap gap-2">
        <input
          type="search"
          aria-label="Filter customizable colors"
          className="forge-input theme-name-input"
          placeholder="Filter elements (e.g. button, str, action, ac, top bar)…"
          value={overrideSearch}
          onChange={(e) => onChangeSearch(e.target.value)}
        />
        <button
          type="button"
          className="btn btn-warning btn-sm"
          disabled={overrideCount === 0}
          onClick={() => {
            onUpdateDraft((prev) => resetAllThemeOverrides(prev));
            onFlashNotice('Reset all element overrides.');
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
                            onUpdateDraft((prev) => ({
                              ...prev,
                              overrides: { ...(prev.overrides ?? {}), [key]: val },
                            }));
                          }}
                        />
                        <HexOverrideInput
                          label={label}
                          value={overrideVal ?? ''}
                          onCommit={(hex) =>
                            onUpdateDraft((prev) => ({
                              ...prev,
                              overrides: { ...(prev.overrides ?? {}), [key]: hex },
                            }))
                          }
                          onClear={() => onUpdateDraft((prev) => resetThemeOverride(prev, key))}
                        />
                        {overrideVal && (
                          <button
                            type="button"
                            className="btn theme-reset-btn"
                            title={`Reset ${label}`}
                            aria-label={`Reset ${label}`}
                            onClick={() => onUpdateDraft((prev) => resetThemeOverride(prev, key))}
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
