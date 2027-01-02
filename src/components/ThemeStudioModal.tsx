import { useEffect, useMemo, useRef, useState } from 'react';
import { BUILTIN_THEMES, computeContrastRatio } from '../engine/themes';
import { BUILTIN_LAYOUT_PRESETS } from '../engine/layout-engine';
import { CUSTOM_REPO_LAYOUTS, CUSTOM_REPO_THEMES } from '../engine/custom-content-loader';
import { decodeSetupShareCode, DndForgeSetupBundle, encodeSetupShareCode } from '../engine/setup-sharing';
import { HouseRulesConfig } from '../engine/ruleset-config';
import { ThemeDefinition } from '../types/theme';
import { WorkspaceLayoutConfig } from '../types/layout';
import { ModalDialog } from './ModalDialog';
import { ThemeAiDesignerTab } from './ThemeAiDesignerTab';
import { ThemePreviewSandbox } from './theme-studio/ThemePreviewSandbox';
import { ThemeGalleryTab } from './theme-studio/ThemeGalleryTab';
import { ThemeQuickTweakTab } from './theme-studio/ThemeQuickTweakTab';
import { ThemeAdvancedTab } from './theme-studio/ThemeAdvancedTab';
import { ThemeShareTab } from './theme-studio/ThemeShareTab';
import { ThemePresetsTab } from './theme-studio/ThemePresetsTab';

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

type StudioTab = 'gallery' | 'presets' | 'quick' | 'advanced' | 'ai' | 'share';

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
  const draftRef = useRef(draft);
  draftRef.current = draft;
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
  const contrastLevel: 'AAA' | 'AA' | 'LOW' =
    contrastRatio >= 7 ? 'AAA' : contrastRatio >= 4.5 ? 'AA' : 'LOW';

  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(noticeTimerRef.current), []);

  const updateDraft = (updater: (prev: ThemeDefinition) => ThemeDefinition) => {
    const next = updater(draftRef.current);
    draftRef.current = next;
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
    layoutBase: 'modular',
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
      setDecodedPreview(null);
      onLog(`Setup import failed: ${String(err)}`, 'warn');
      flashNotice('Invalid share code or JSON.');
    }
  };

  const openEditorTab = (next: 'quick' | 'advanced') => {
    if (tab !== 'quick' && tab !== 'advanced') {
      setDraft(structuredClone(activeTheme));
      setCustomName(`${activeTheme.name} Custom`);
    }
    setTab(next);
  };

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
              className={`pill ${tab === 'presets' ? 'active' : ''}`}
              onClick={() => setTab('presets')}
            >
              Presets ({allLayoutPresets.length})
            </button>
            <button
              type="button"
              className={`pill ${tab === 'quick' ? 'active' : ''}`}
              onClick={() => openEditorTab('quick')}
            >
              Quick Tweak
            </button>
            <button
              type="button"
              className={`pill ${tab === 'advanced' ? 'active' : ''}`}
              onClick={() => openEditorTab('advanced')}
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
          <ThemePreviewSandbox
            contrastRatio={contrastRatio}
            contrastLevel={contrastLevel}
            themeName={draft.name}
          />
        )}

        {tab === 'gallery' && (
          <ThemeGalleryTab
            activeThemeId={activeTheme.id}
            customThemes={customThemes}
            filteredThemes={filteredThemes}
            galleryFilter={galleryFilter}
            onChangeFilter={setGalleryFilter}
            onOpenAi={() => setTab('ai')}
            onApply={(t) => {
              onApplyTheme(t);
              setDraft(structuredClone(t));
              flashNotice(`Applied "${t.name}"`);
            }}
            onCustomize={(t) => {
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
            onDeleteCustom={onDeleteCustomTheme}
          />
        )}

        {tab === 'presets' && (
          <ThemePresetsTab
            activeLayout={activeLayout}
            allLayoutPresets={allLayoutPresets}
            onApplyLayout={onApplyLayout}
            onApplyTheme={(t) => {
              onApplyTheme(t);
              setDraft(structuredClone(t));
              setCustomName(t.name);
            }}
            onCloseAndEditLayout={() => {
              onClose();
              onEnterLayoutEditor();
            }}
            onFlashNotice={flashNotice}
          />
        )}

        {tab === 'quick' && (
          <ThemeQuickTweakTab
            draft={draft}
            contrastLevel={contrastLevel}
            customName={customName}
            onChangeCustomName={setCustomName}
            onUpdateDraft={updateDraft}
            onOpenAdvanced={() => setTab('advanced')}
            onSaveDraft={handleSaveDraft}
          />
        )}

        {tab === 'advanced' && (
          <ThemeAdvancedTab
            draft={draft}
            overrideCount={overrideCount}
            overrideSearch={overrideSearch}
            customName={customName}
            onChangeSearch={setOverrideSearch}
            onChangeCustomName={setCustomName}
            onUpdateDraft={updateDraft}
            onFlashNotice={flashNotice}
            onSaveDraft={handleSaveDraft}
          />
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
          <ThemeShareTab
            activeLayout={activeLayout}
            allLayoutPresets={allLayoutPresets}
            shareCodeInput={shareCodeInput}
            decodedPreview={decodedPreview}
            onChangeShareCode={setShareCodeInput}
            onSetDecodedPreview={setDecodedPreview}
            onCopyShareCode={handleCopyShareCode}
            onPreviewShareInput={handlePreviewShareInput}
            buildCurrentBundle={buildCurrentBundle}
            onCloseAndEditLayout={() => {
              onClose();
              onEnterLayoutEditor();
            }}
            onApplyLayout={onApplyLayout}
            onSaveCustomTheme={onSaveCustomTheme}
            onApplyTheme={onApplyTheme}
            onUpdateHouseRules={onUpdateHouseRules}
            onFlashNotice={flashNotice}
            onLog={onLog}
          />
        )}
      </div>
    </ModalDialog>
  );
}
