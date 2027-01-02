import { decodeSetupShareCode, DndForgeSetupBundle, downloadSetupJson } from '../../engine/setup-sharing';
import { cleanPreset, cleanPresetName, MAX_PRESETS, newPresetId } from '../../engine/layout-preset';
import { readPresets, writePresets } from '../../storage/layout-presets';
import { HouseRulesConfig } from '../../engine/ruleset-config';
import { ThemeDefinition } from '../../types/theme';
import { WorkspaceLayoutConfig } from '../../types/layout';

interface ThemeShareTabProps {
  activeLayout: WorkspaceLayoutConfig;
  allLayoutPresets: WorkspaceLayoutConfig[];
  shareCodeInput: string;
  decodedPreview: DndForgeSetupBundle | null;
  onChangeShareCode: (next: string) => void;
  onSetDecodedPreview: (preview: DndForgeSetupBundle | null) => void;
  onCopyShareCode: () => Promise<void>;
  onPreviewShareInput: () => void;
  buildCurrentBundle: () => DndForgeSetupBundle;
  onCloseAndEditLayout: () => void;
  onApplyLayout: (layout: WorkspaceLayoutConfig) => void;
  onSaveCustomTheme: (theme: ThemeDefinition) => void;
  onApplyTheme: (theme: ThemeDefinition) => void;
  onUpdateHouseRules: (next: HouseRulesConfig) => void;
  onFlashNotice: (msg: string) => void;
  onLog: (msg: string, tone?: 'info' | 'warn') => void;
}

export function ThemeShareTab({
  activeLayout,
  allLayoutPresets,
  shareCodeInput,
  decodedPreview,
  onChangeShareCode,
  onSetDecodedPreview,
  onCopyShareCode,
  onPreviewShareInput,
  buildCurrentBundle,
  onCloseAndEditLayout,
  onApplyLayout,
  onSaveCustomTheme,
  onApplyTheme,
  onUpdateHouseRules,
  onFlashNotice,
  onLog,
}: ThemeShareTabProps) {
  return (
    <div className="forge-stack">
      <div className="card forge-stack">
        <div className="forge-row-between wrap gap-3">
          <div>
            <div className="forge-section-label">MODULAR BLOCK LAYOUT PRESETS</div>
            <div className="forge-muted text-md">
              Active Layout: <strong>{activeLayout.name}</strong>
            </div>
          </div>
          <button type="button" className="btn btn-purple" onClick={onCloseAndEditLayout}>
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
                onFlashNotice(`Applied layout "${preset.name}"`);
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
          <button type="button" className="btn btn-primary" onClick={() => void onCopyShareCode()}>
            Copy Share Code (FORGE-UI:...)
          </button>
          <button type="button" className="btn btn-info" onClick={() => downloadSetupJson(buildCurrentBundle())}>
            Download Setup .json
          </button>
          <button
            type="button"
            className="btn btn-gold"
            onClick={() => {
              const name = cleanPresetName(activeLayout.name, 'Saved Layout');
              const fresh = cleanPreset(
                { id: newPresetId(), name, base: 'modular', ...(activeLayout.tier ? { tier: activeLayout.tier } : {}), modular: activeLayout },
                { keepId: true }
              );
              if (!fresh) {
                onFlashNotice('Could not snapshot current layout.');
                return;
              }
              const rest = readPresets().filter((p) => p.name !== fresh.name);
              if (rest.length >= MAX_PRESETS) {
                onFlashNotice(`You can keep ${MAX_PRESETS} presets. Delete one first.`);
                return;
              }
              const err = writePresets([fresh, ...rest]);
              if (err === null) onFlashNotice(`Saved "${fresh.name}" to layout presets!`);
              else onFlashNotice(err);
            }}
          >
            Save Snapshot as Preset
          </button>
        </div>
        <textarea
          aria-label="Paste FORGE-UI share code or setup JSON"
          rows={4}
          className="forge-input tabular"
          placeholder="Paste a FORGE-UI:... share code or .dndforge-setup.json here..."
          value={shareCodeInput}
          onChange={(e) => onChangeShareCode(e.target.value)}
        />
        <div className="forge-row wrap">
          <button type="button" className="btn btn-teal" onClick={onPreviewShareInput}>
            Preview Shared Setup
          </button>
          <label className="btn btn-gold clickable">
            Load Setup .json File
            <input
              type="file"
              accept=".json,application/json"
              className="is-hidden"
              onChange={async (e) => {
                const input = e.currentTarget;
                const file = input.files?.[0];
                if (!file) return;
                try {
                  const txt = await file.text();
                  onChangeShareCode(txt);
                  const parsed = decodeSetupShareCode(txt);
                  onSetDecodedPreview(parsed);
                  onFlashNotice(`Loaded "${parsed.name}" from file!`);
                } catch (err) {
                  onSetDecodedPreview(null);
                  onLog(`Setup file error: ${String(err)}`, 'warn');
                  onFlashNotice('Invalid setup JSON file.');
                } finally {
                  input.value = '';
                }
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
                  onFlashNotice(`Applied full setup "${decodedPreview.name}"!`);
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
                  onFlashNotice(`Applied theme "${decodedPreview.theme.name}"!`);
                }}
              >
                Apply Theme Only
              </button>
              <button
                type="button"
                className="btn btn-teal"
                onClick={() => {
                  onApplyLayout(decodedPreview.layout);
                  onFlashNotice(`Applied layout "${decodedPreview.layout.name}"!`);
                }}
              >
                Apply Layout Only
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
