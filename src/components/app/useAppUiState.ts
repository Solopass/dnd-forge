import { useCallback, useEffect, useRef, useState } from 'react';
import { readConsoleSize, saveConsoleSize, type ConsoleSize } from '../../lib/console-size';
import type { DmHubTab } from '../DmHubModal';
import { CUSTOM_REPO_THEMES } from '../../engine/custom-content-loader';
import { readStoredLayout, saveStoredLayout } from '../../engine/layout-engine';
import { useColumnLayout } from './useColumnLayout';
import { useModularLayoutEdit } from './useModularLayoutEdit';
import { useLayoutPresets } from './useLayoutPresets';
import { useLayoutRules } from './useLayoutRules';
import { usePresetHotkeys } from './usePresetHotkeys';
import { useApplyLayoutPreset, type ApplyPresetOptions } from './useApplyLayoutPreset';
import type { HotkeySlot } from '../../storage/preset-hotkeys';
import { resolvePresetById } from '../../storage/layout-rules';
import { cleanPreset, cleanPresetName, newPresetId, type LayoutPreset, type PresetBase } from '../../engine/layout-preset';
import { readUiSize } from '../../lib/ui-size';
import {
  applyThemeToDocument,
  BUILTIN_THEMES,
  readStoredActiveThemeId,
  readStoredCustomThemes,
  saveCustomThemes,
} from '../../engine/themes';
import { applyUiMode, readStoredUiMode, UiMode } from '../../engine/ui-mode';
import { exportFullBundle } from '../../storage/db';
import { encryptArchive } from '../../engine/encrypted-archive';
import type { ThemeDefinition } from '../../types/theme';
import type { WorkspaceLayoutConfig } from '../../types/layout';
import type { ItemCategory } from '../../types/compendium';
import type { BuilderDraft, BuilderKind } from '../../engine/entity-builder';
import type { BuilderSeed } from '../HomebrewBuilderModal';
import { readTurnAssistantEnabled, saveTurnAssistantEnabled } from '../../engine/turn-assistant';
import type { PrintKind } from '../../engine/print-model';
import type { SettingsSection } from '../SettingsModal';
import { usePrintRouter } from '../print/usePrintRouter';
import type { DiceTrayRoll } from '../DiceTrayOverlay';
import { readEventSfxSettings, resolveSfxForLogLine, tabletopSoundboard } from '../../engine/soundboard';
import type { SheetStore } from './types';

const BATTLEMAP_OPEN_KEY = 'sidereroll-battlemap-open';
const DICE_TRAY_KEY = 'dnd-forge-dice-tray';

/** All of App's UI state (modal flags, layout mode, role, selections), its effects and derived flags. */
export function useAppUiState(store: SheetStore) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [zenMode, setZenMode] = useState(false);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [gearOpen, setGearOpen] = useState(false);
  const [newCharOpen, setNewCharOpen] = useState(false);
  const [battlemapOpen, setBattlemapOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(BATTLEMAP_OPEN_KEY) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(BATTLEMAP_OPEN_KEY, battlemapOpen ? '1' : '0');
    } catch {
      // storage can be blocked; the map just will not reopen after a reload
    }
  }, [battlemapOpen]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection | null>(null);
  /** Opens Settings, optionally scrolling straight to a specific section card. */
  const openSettings = useCallback((section?: SettingsSection) => {
    setSettingsSection(section ?? null);
    setSettingsOpen(true);
  }, []);
  const [diceTrayEnabled, setDiceTrayEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(DICE_TRAY_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggleDiceTray = () => {
    setDiceTrayEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(DICE_TRAY_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };
  const [turnAssistantEnabled, setTurnAssistantEnabled] = useState<boolean>(readTurnAssistantEnabled);
  const toggleTurnAssistant = () => {
    setTurnAssistantEnabled((prev) => {
      const next = !prev;
      saveTurnAssistantEnabled(next);
      return next;
    });
  };
  const [activeDiceRoll, setActiveDiceRoll] = useState<DiceTrayRoll | null>(null);
  // `store.consoleLines` is newest-first (prepended in store/core.ts).
  const lastRollLineIdRef = useRef<string | null>(store.consoleLines[0]?.id ?? null);
  useEffect(() => {
    const latest = store.consoleLines[0];
    if (!latest || latest.id === lastRollLineIdRef.current) return;
    lastRollLineIdRef.current = latest.id;
    const autoSfx = resolveSfxForLogLine(latest, readEventSfxSettings());
    if (autoSfx) tabletopSoundboard.playSfx(autoSfx);
    if (!diceTrayEnabled || !latest.card) return;
    const natural = latest.card.d20?.kept[0];
    setActiveDiceRoll({
      id: latest.id,
      label: latest.card.label,
      total: latest.card.total,
      ...(latest.card.expression ? { formula: latest.card.expression } : {}),
      ...(natural !== undefined ? { natural, sides: 20 } : {}),
    });
  }, [store.consoleLines, diceTrayEnabled]);
  const dismissDiceRoll = useCallback(() => setActiveDiceRoll(null), []);
  const [rulesetOpen, setRulesetOpen] = useState(false);
  const [themeStudioOpen, setThemeStudioOpen] = useState(false);
  const [layoutPresetsOpen, setLayoutPresetsOpen] = useState(false);
  const [modularMode, setModularMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dnd-forge-modular-mode') === '1';
    } catch {
      return false;
    }
  });
  const [customThemes, setCustomThemes] = useState<ThemeDefinition[]>(() => readStoredCustomThemes());
  const [activeTheme, setActiveTheme] = useState<ThemeDefinition>(() => {
    const storedId = readStoredActiveThemeId();
    const pool = [...BUILTIN_THEMES, ...CUSTOM_REPO_THEMES, ...readStoredCustomThemes()];
    return pool.find((t) => t.id === storedId) ?? BUILTIN_THEMES[0]!;
  });
  const [activeLayout, setActiveLayout] = useState<WorkspaceLayoutConfig>(() => readStoredLayout());
  const [levelUpOpen, setLevelUpOpen] = useState(false);
  /** Sheet id of the feat whose choices dialog is open. */
  const [featChoicesFor, setFeatChoicesFor] = useState<string | null>(null);
  const [shortRestOpen, setShortRestOpen] = useState(false);
  const [charManagerOpen, setCharManagerOpen] = useState(false);
  const [paletteInitialCat, setPaletteInitialCat] = useState<'all' | ItemCategory>('all');
  const [paletteInitialRuleset, setPaletteInitialRuleset] = useState<'all' | '2014' | '2024'>('all');
  const [paletteFixEntityId, setPaletteFixEntityId] = useState<string | null>(null);
  // Which half of the Ctrl+K dialog is open: the Compendium (look things up) or Content & packs (imports, packs, fixes).
  const [paletteSection, setPaletteSection] = useState<'compendium' | 'content'>('compendium');
  const [paletteContentTab, setPaletteContentTab] = useState<string | null>(null);
  const openContentPacks = (tab: string | null = null) => {
    setPaletteSection('content');
    setPaletteContentTab(tab);
    setPaletteOpen(true);
  };
  const [liveTableOpen, setLiveTableOpen] = useState(false);
  const [encounterBuilderOpen, setEncounterBuilderOpen] = useState(false);
  const [homebrewOpen, setHomebrewOpen] = useState(false);
  const [homebrewSeed, setHomebrewSeed] = useState<BuilderSeed>({ kind: 'monster', draft: null, nonce: 0 });
  /** Opens the Homebrew Builder on a tab; pass a draft to start from a copy of an existing entry. */
  const openHomebrewBuilder = (kind: BuilderKind = 'monster', draft: BuilderDraft | null = null) => {
    setHomebrewSeed((prev) => ({ kind, draft, nonce: prev.nonce + 1 }));
    setHomebrewOpen(true);
  };
  const { printRequest, printDocument } = usePrintRouter();
  const [replayOpen, setReplayOpen] = useState(false);
  const [printDialogOpen, setPrintDialogOpen] = useState(false);
  const [printSeed, setPrintSeed] = useState<{ kind: PrintKind; nonce: number }>({ kind: 'sheet', nonce: 0 });
  /** Opens the Print dialog, optionally on a document kind. */
  const openPrintDialog = (kind: PrintKind = 'sheet') => {
    setPrintSeed((prev) => ({ kind, nonce: prev.nonce + 1 }));
    setPrintDialogOpen(true);
  };
  const [selectedTargetIds, setSelectedTargetIds] = useState<string[]>([]);
  const [tableRole, setTableRole] = useState<'dm' | 'player'>(() => {
    try {
      return localStorage.getItem('dnd-forge-table-role') === 'player' ? 'player' : 'dm';
    } catch {
      return 'dm';
    }
  });
  const [centerStage, setCenterStage] = useState<'auto' | 'sheet' | 'battlemap'>('sheet');
  const [playerView, setPlayerView] = useState(false);
  const [inspectedCombatantId, setInspectedCombatantId] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<'combat' | 'inspector'>('combat');
  const [inspectedItemId, setInspectedItemId] = useState<string | null>(null);
  const [uiMode, setUiMode] = useState<UiMode>(readStoredUiMode);
  const [unifiedView, setUnifiedView] = useState<'sheet' | 'dm' | 'vtt'>('sheet');
  const [showClassicCombat, setShowClassicCombat] = useState(true);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<'vitals' | 'actions' | 'combat'>('vitals');
  const inspectedCombatant =
    inspectedCombatantId ? (store.encounter.combatants.find((c) => c.id === inspectedCombatantId) ?? null) : null;
  const [consoleSize, setConsoleSizeState] = useState<ConsoleSize>(() =>
    readConsoleSize(typeof window === 'undefined' ? 0 : window.innerHeight, typeof window === 'undefined' ? 0 : window.innerWidth)
  );
  const setConsoleSize = (next: ConsoleSize | ((prev: ConsoleSize) => ConsoleSize)) => {
    setConsoleSizeState((prev) => {
      const value = typeof next === 'function' ? next(prev) : next;
      saveConsoleSize(value);
      return value;
    });
  };
  const mobileTablistRef = useRef<HTMLDivElement | null>(null);

  const isPlayerRole = tableRole === 'player' || store.liveStatus.role === 'player';
  const [dmSection, setDmSection] = useState<DmHubTab | 'battlemap'>('party');
  const [binderJump, setBinderJump] = useState<{ query: string; nonce: number } | null>(null);
  const binderJumpNonceRef = useRef(0);
  const jumpToBinderEntry = useCallback((query: string) => {
    binderJumpNonceRef.current += 1;
    setBinderJump({ query, nonce: binderJumpNonceRef.current });
    setDmSection('binder');
  }, []);
  const clearBinderJump = useCallback(() => setBinderJump(null), []);
  const [shopJump, setShopJump] = useState<{ shopId: string; nonce: number } | null>(null);
  const shopJumpNonceRef = useRef(0);
  const jumpToShop = useCallback((shopId: string) => {
    shopJumpNonceRef.current += 1;
    setShopJump({ shopId, nonce: shopJumpNonceRef.current });
    setDmSection('loot');
  }, []);
  const clearShopJump = useCallback(() => setShopJump(null), []);
  const [inspectedPcId, setInspectedPcId] = useState<string | null>(null);
  const openPcSheetFromDm = async (characterId: string) => {
    await store.switchCharacter(characterId);
    setInspectedPcId(characterId);
  };
  const effectivePlayerView = isPlayerRole ? true : playerView;
  const columns = useColumnLayout({ kind: uiMode === 'unified' ? 'unified' : 'classic', active: isPlayerRole && !modularMode, appendLog: store.appendLog });
  const isCombatActive = store.encounter.combatants.length > 1 || store.encounter.round > 1;
  const showCenterBattlemap =
    centerStage === 'battlemap' || (centerStage === 'auto' && isCombatActive);

  const setTableRolePersisted = (next: 'dm' | 'player') => {
    setTableRole(next);
    try {
      localStorage.setItem('dnd-forge-table-role', next);
    } catch {
      // ignore
    }
  };

  // a join/reply link opened this page: show the Live Table dialog, pre-filled
  useEffect(() => {
    if (store.incomingLiveCode) setLiveTableOpen(true);
  }, [store.incomingLiveCode]);

  useEffect(() => {
    applyUiMode(uiMode);
  }, [uiMode]);

  useEffect(() => {
    applyThemeToDocument(activeTheme);
  }, [activeTheme]);

  const handleApplyTheme = (theme: ThemeDefinition) => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => {
        ready?: Promise<void>;
        finished?: Promise<void>;
      };
    };
    const isThemeSwitch = theme.id !== activeTheme.id;
    applyThemeToDocument(theme);
    if (!reduced && isThemeSwitch && typeof doc.startViewTransition === 'function') {
      const vt = doc.startViewTransition(() => setActiveTheme(theme));
      vt?.ready?.catch(() => {});
      vt?.finished?.catch(() => {});
    } else {
      setActiveTheme(theme);
    }
  };

  const handleSaveCustomTheme = (theme: ThemeDefinition) => {
    setCustomThemes((prev) => {
      const next = prev.some((t) => t.id === theme.id)
        ? prev.map((t) => (t.id === theme.id ? theme : t))
        : [theme, ...prev];
      saveCustomThemes(next);
      return next;
    });
  };

  const handleDeleteCustomTheme = (themeId: string) => {
    setCustomThemes((prev) => {
      const next = prev.filter((t) => t.id !== themeId);
      saveCustomThemes(next);
      return next;
    });
    if (activeTheme.id === themeId) {
      setActiveTheme(BUILTIN_THEMES[0]!);
    }
  };

  const handleChangeLayout = (next: WorkspaceLayoutConfig) => {
    setActiveLayout(next);
    saveStoredLayout(next);
  };

  const modularEdit = useModularLayoutEdit({ saved: activeLayout, save: handleChangeLayout, active: isPlayerRole && modularMode });

  const setModularEnabled = (enabled: boolean) => {
    setModularMode(enabled);
    try {
      localStorage.setItem('dnd-forge-modular-mode', enabled ? '1' : '0');
    } catch {
      // ignore
    }
  };

  // Layout presets: the saved list, plus capturing the layout in use and putting a preset into use.
  const layoutPresets = useLayoutPresets(store.appendLog);
  const currentPresetBase: PresetBase = modularMode ? 'modular' : uiMode === 'unified' ? 'unified' : 'classic';
  const captureLayoutPreset = (name: string): LayoutPreset | null => {
    const id = newPresetId();
    const clean = cleanPresetName(name, 'My layout');
    return cleanPreset(
      currentPresetBase === 'modular'
        ? { id, name: clean, base: 'modular', size: readUiSize(), modular: modularEdit.layout }
        : { id, name: clean, base: currentPresetBase, size: readUiSize(), columns: columns.config },
      { keepId: true }
    );
  };
  const layoutRules = useLayoutRules();
  const presetHotkeys = usePresetHotkeys(layoutPresets.presets);
  const activePresetRef = useRef<LayoutPreset | null>(null);
  const previousPresetRef = useRef<LayoutPreset | null>(null);

  const rawApplyLayoutPreset = useApplyLayoutPreset({
    modularMode,
    uiMode,
    activeLayout,
    savedColumns: columns.saved,
    applyColumns: columns.applySaved,
    changeModular: handleChangeLayout,
    cancelModularEdit: modularEdit.cancel,
    setModularEnabled,
    setUiMode,
    pushToast: store.pushToast,
  });

  const applyLayoutPreset = useCallback(
    (p: LayoutPreset, opts?: ApplyPresetOptions) => {
      const prevActive = activePresetRef.current;
      const prevPrevious = previousPresetRef.current;
      if (prevActive && prevActive.id !== p.id) {
        previousPresetRef.current = prevActive;
      }
      activePresetRef.current = p;
      const userOnUndo = opts?.onUndo;
      rawApplyLayoutPreset(p, {
        ...opts,
        onUndo: () => {
          activePresetRef.current = prevActive;
          previousPresetRef.current = prevPrevious;
          userOnUndo?.();
        },
      });
    },
    [rawApplyLayoutPreset]
  );

  const cyclePinnedPreset = useCallback(
    (direction: 1 | -1) => {
      const list = presetHotkeys.pinned;
      if (list.length === 0) {
        store.pushToast('No layout presets are pinned to hotkeys. Open Layout Presets to pin slots 1–9.', 'info');
        return;
      }
      const curId = activePresetRef.current?.id;
      const curIdx = curId ? list.findIndex((item) => item.preset.id === curId) : -1;
      const nextIdx =
        curIdx === -1
          ? direction === 1
            ? 0
            : list.length - 1
          : (curIdx + direction + list.length) % list.length;
      const picked = list[nextIdx]!;
      applyLayoutPreset(picked.preset, { viaHotkey: `Alt+${picked.slot}` });
    },
    [presetHotkeys.pinned, applyLayoutPreset, store]
  );

  const togglePreviousPreset = useCallback(() => {
    const prev = previousPresetRef.current;
    if (!prev) {
      store.pushToast('Switch to another layout preset first to toggle back with Alt+`.', 'info');
      return;
    }
    const slot = presetHotkeys.getSlotFor(prev.id);
    applyLayoutPreset(prev, { viaHotkey: slot ? `Alt+${slot}` : 'Alt+`' });
  }, [applyLayoutPreset, presetHotkeys, store]);

  // Opt-in auto-switch on combat start/end transitions (never on initial mount).
  const prevInitRolledRef = useRef<boolean | null>(null);
  useEffect(() => {
    const rolled = Boolean(store.encounter.initiativeRolled);
    const prev = prevInitRolledRef.current;
    prevInitRolledRef.current = rolled;
    if (prev === null || prev === rolled || !isPlayerRole) return;
    const targetId = rolled ? layoutRules.rules.combatPresetId : layoutRules.rules.outOfCombatPresetId;
    if (!targetId) return;
    const preset = resolvePresetById(targetId, layoutPresets.presets);
    if (!preset) return;
    if (activePresetRef.current?.id === preset.id) return;
    applyLayoutPreset(preset, { viaHotkey: rolled ? 'Combat started' : 'Combat ended' });
  }, [
    store.encounter.initiativeRolled,
    isPlayerRole,
    layoutRules.rules.combatPresetId,
    layoutRules.rules.outOfCombatPresetId,
    layoutPresets.presets,
    applyLayoutPreset,
  ]);

  // Opt-in per-character default preset when switching active character (never on initial mount).
  const prevCharIdRef = useRef<string | null>(null);
  useEffect(() => {
    const charId = store.rawChar.id;
    const prev = prevCharIdRef.current;
    prevCharIdRef.current = charId;
    if (prev === null || prev === charId || !isPlayerRole) return;
    const targetId = layoutRules.rules.characterPresetIds[charId];
    if (!targetId) return;
    const preset = resolvePresetById(targetId, layoutPresets.presets);
    if (!preset) return;
    if (activePresetRef.current?.id === preset.id) return;
    applyLayoutPreset(preset, { viaHotkey: store.rawChar.name });
  }, [
    store.rawChar.id,
    store.rawChar.name,
    isPlayerRole,
    layoutRules.rules.characterPresetIds,
    layoutPresets.presets,
    applyLayoutPreset,
  ]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      const target = e.target as HTMLElement | null;
      const isEditable =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        Boolean(target?.isContentEditable);
      if (isEditable) return;

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        if (document.querySelector('[role="dialog"], dialog[open]')) return;
        e.preventDefault();
        store.undo();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        if (document.querySelector('[role="dialog"], dialog[open]')) return;
        e.preventDefault();
        store.redo();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === '?') {
        const dialogOpen = Boolean(document.querySelector('[role="dialog"], dialog[open]'));
        if (dialogOpen && !shortcutsOpen) return;
        e.preventDefault();
        setShortcutsOpen((open) => !open);
      } else if (
        !e.repeat &&
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey &&
        !document.querySelector('[role="dialog"], dialog[open]')
      ) {
        if (e.code === 'KeyZ') {
          e.preventDefault();
          setZenMode((on) => {
            const next = !on;
            store.pushToast(
              next ? 'Zen Mode on — hover the top edge or press Alt+Z to restore the top bar.' : 'Zen Mode off.',
              'info'
            );
            return next;
          });
        } else if (e.code === 'KeyB') {
          e.preventDefault();
          if (!isPlayerRole) setDmSection('battlemap');
          else if (uiMode === 'unified') setUnifiedView('vtt');
          else setBattlemapOpen((open) => !open);
        } else if (e.code === 'KeyT') {
          e.preventDefault();
          setThemeStudioOpen(true);
        } else if (e.code === 'KeyP') {
          e.preventDefault();
          setLayoutPresetsOpen(true);
        } else if (e.code === 'KeyM') {
          e.preventDefault();
          setTableRolePersisted(isPlayerRole ? 'dm' : 'player');
        } else if (e.code === 'KeyR') {
          const rollInput = document.querySelector<HTMLInputElement>(
            'input[aria-label*="roll" i], input[placeholder*="roll" i], input[placeholder*="1d20" i]'
          );
          if (rollInput) {
            e.preventDefault();
            rollInput.focus();
            rollInput.select();
          }
        } else if (isPlayerRole && /^Digit[1-9]$/.test(e.code)) {
          const slot = Number(e.code.slice(5)) as HotkeySlot;
          const preset = presetHotkeys.resolveSlot(slot);
          if (preset) {
            e.preventDefault();
            applyLayoutPreset(preset, { viaHotkey: `Alt+${slot}` });
          }
        } else if (isPlayerRole && e.code === 'BracketRight') {
          e.preventDefault();
          cyclePinnedPreset(1);
        } else if (isPlayerRole && e.code === 'BracketLeft') {
          e.preventDefault();
          cyclePinnedPreset(-1);
        } else if (isPlayerRole && e.code === 'Backquote') {
          e.preventDefault();
          togglePreviousPreset();
        } else if (isPlayerRole && e.code === 'KeyE' && modularMode) {
          e.preventDefault();
          if (modularEdit.editing) modularEdit.done();
          else modularEdit.start();
        }
      } else if (
        !isPlayerRole &&
        !e.repeat &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        e.code === 'Space' &&
        target?.tagName !== 'BUTTON' &&
        target?.tagName !== 'A' &&
        store.encounter.initiativeRolled &&
        !document.querySelector('[role="dialog"], dialog[open]')
      ) {
        e.preventDefault();
        store.stepCombatTurn();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    store,
    shortcutsOpen,
    isPlayerRole,
    uiMode,
    presetHotkeys,
    applyLayoutPreset,
    cyclePinnedPreset,
    togglePreviousPreset,
    modularMode,
    modularEdit,
  ]);

  const handleExportActiveCharacter = () => {
    const blob = new Blob([JSON.stringify(store.rawChar, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${store.rawChar.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'character'}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    store.appendLog(`Exported single character "${store.rawChar.name}" (.json).`, 'info');
  };

  const handleExport = async () => {
    const bundle = await exportFullBundle();
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dnd-forge-backup-${Date.now()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    store.appendLog('Exported full local IndexedDB bundle (.json).', 'info');
  };

  const handleExportEncrypted = async (passphrase: string) => {
    const bundle = await exportFullBundle();
    const envelope = await encryptArchive(bundle, passphrase);
    const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dnd-forge-backup-${Date.now()}.encrypted.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    store.appendLog('Exported encrypted local backup (.encrypted.json).', 'info');
  };

  const toggleZenMode = useCallback(() => {
    setZenMode((on) => !on);
  }, []);

  const shellClass = [
    'app-shell',
    consoleSize === 'collapsed'
      ? 'console-collapsed'
      : consoleSize === 'expanded'
        ? 'console-expanded'
        : '',
    zenMode ? 'is-zen-mode' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const charLevel = store.rawChar.classes.reduce((s, x) => s + x.level, 0);
  const classSummary = store.rawChar.classes.map((c) => `${c.className} ${c.level}`).join(' / ') || 'Adventurer';

  const inspectedItem =
    inspectedItemId !== null
      ? store.rawChar.items.find((it) => it.id === inspectedItemId) ??
        store.campaign?.partyStash?.find((it) => it.id === inspectedItemId) ??
        null
      : null;

  const isInDmStudio = !modularMode && uiMode === 'unified' && unifiedView === 'dm' && !isPlayerRole;

  return {
    printRequest,
    printDocument,
    replayOpen,
    setReplayOpen,
    printDialogOpen,
    setPrintDialogOpen,
    printSeed,
    openPrintDialog,
    paletteOpen,
    setPaletteOpen,
    builderOpen,
    setBuilderOpen,
    gearOpen,
    setGearOpen,
    newCharOpen,
    setNewCharOpen,
    battlemapOpen,
    setBattlemapOpen,
    settingsOpen,
    setSettingsOpen,
    settingsSection,
    setSettingsSection,
    openSettings,
    diceTrayEnabled,
    toggleDiceTray,
    turnAssistantEnabled,
    toggleTurnAssistant,
    activeDiceRoll,
    dismissDiceRoll,
    rulesetOpen,
    setRulesetOpen,
    themeStudioOpen,
    setThemeStudioOpen,
    layoutPresetsOpen,
    setLayoutPresetsOpen,
    layoutPresets,
    currentPresetBase,
    captureLayoutPreset,
    applyLayoutPreset,
    modularMode,
    setModularMode,
    modularEdit,
    customThemes,
    setCustomThemes,
    activeTheme,
    setActiveTheme,
    activeLayout,
    setActiveLayout,
    levelUpOpen,
    setLevelUpOpen,
    shortRestOpen,
    setShortRestOpen,
    charManagerOpen,
    setCharManagerOpen,
    featChoicesFor,
    setFeatChoicesFor,
    paletteInitialCat,
    setPaletteInitialCat,
    paletteInitialRuleset,
    setPaletteInitialRuleset,
    paletteFixEntityId,
    setPaletteFixEntityId,
    paletteSection,
    setPaletteSection,
    paletteContentTab,
    setPaletteContentTab,
    openContentPacks,
    liveTableOpen,
    setLiveTableOpen,
    encounterBuilderOpen,
    setEncounterBuilderOpen,
    homebrewOpen,
    setHomebrewOpen,
    homebrewSeed,
    openHomebrewBuilder,
    selectedTargetIds,
    setSelectedTargetIds,
    tableRole,
    setTableRole,
    centerStage,
    setCenterStage,
    playerView,
    setPlayerView,
    inspectedCombatantId,
    setInspectedCombatantId,
    rightTab,
    setRightTab,
    inspectedItemId,
    setInspectedItemId,
    uiMode,
    setUiMode,
    unifiedView,
    setUnifiedView,
    showClassicCombat,
    setShowClassicCombat,
    shortcutsOpen,
    setShortcutsOpen,
    mobileTab,
    setMobileTab,
    consoleSize,
    setConsoleSize,
    dmSection,
    setDmSection,
    binderJump,
    jumpToBinderEntry,
    clearBinderJump,
    shopJump,
    jumpToShop,
    clearShopJump,
    inspectedPcId,
    setInspectedPcId,
    inspectedCombatant,
    mobileTablistRef,
    isPlayerRole,
    openPcSheetFromDm,
    effectivePlayerView,
    isCombatActive,
    showCenterBattlemap,
    setTableRolePersisted,
    handleApplyTheme,
    handleSaveCustomTheme,
    handleDeleteCustomTheme,
    handleChangeLayout,
    setModularEnabled,
    handleExportActiveCharacter,
    handleExport,
    handleExportEncrypted,
    shellClass,
    columns,
    charLevel,
    classSummary,
    inspectedItem,
    isInDmStudio,
    layoutRules,
    presetHotkeys,
    cyclePinnedPreset,
    togglePreviousPreset,
    zenMode,
    toggleZenMode,
  };
}

export type AppUi = ReturnType<typeof useAppUiState>;
