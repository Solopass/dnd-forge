import type { ContextMenuItem } from '../ContextMenu';
import { buildPassivesStripTailItems } from './ClassicPassivesTicker';
import type { AppSectionProps } from './types';

function buildHistoryItems(store: AppSectionProps['store']): ContextMenuItem[] {
  const items: ContextMenuItem[] = [];
  if (store.canUndo) {
    items.push({
      key: 'global-undo',
      label: store.undoLabel ? `Undo: ${store.undoLabel}` : 'Undo',
      onSelect: store.undo,
    });
  }
  if (store.canRedo) {
    items.push({
      key: 'global-redo',
      label: store.redoLabel ? `Redo: ${store.redoLabel}` : 'Redo',
      onSelect: store.redo,
    });
  }
  return items.length > 0 ? [{ key: 'g-history', group: 'History' }, ...items] : [];
}

/**
 * Builds the global right-click fallback menu for unhandled empty areas in every
 * role and layout mode (Beyond Classic, Unified Command, Modular Grid, DM Studio).
 */
export function buildGlobalContextMenu(
  store: AppSectionProps['store'],
  ui: AppSectionProps['ui'],
): { label: string; items: ContextMenuItem[] } {
  const {
    isPlayerRole,
    modularMode,
    uiMode,
    columns,
    modularEdit,
    unifiedView,
    setUnifiedView,
    dmSection,
    setDmSection,
    setThemeStudioOpen,
    setLayoutPresetsOpen,
    openSettings,
  } = ui;

  const history = buildHistoryItems(store);

  if (!isPlayerRole) {
    const items: ContextMenuItem[] = [
      { key: 'g-dm', group: 'DM Studio' },
      {
        key: 'dm-jump',
        label: 'Jump to',
        closeOnSelect: true,
        pills: [
          { key: 'dm-party', label: 'Party', active: dmSection === 'party', onSelect: () => setDmSection('party') },
          { key: 'dm-map', label: 'Battlemap', active: dmSection === 'battlemap', onSelect: () => setDmSection('battlemap') },
          { key: 'dm-screen', label: 'DM Screen', active: dmSection === 'dmscreen', onSelect: () => setDmSection('dmscreen') },
          { key: 'dm-loot', label: 'Loot', active: dmSection === 'loot', onSelect: () => setDmSection('loot') },
        ],
      },
      { key: 'g-workspace', group: 'Workspace' },
      {
        key: 'dm-theme',
        label: 'Theme Studio…',
        onSelect: () => setThemeStudioOpen(true),
      },
      {
        key: 'dm-settings',
        label: 'Interface layout settings…',
        onSelect: () => openSettings('layout'),
      },
      ...history,
    ];
    return { label: 'DM Studio menu', items };
  }

  if (modularMode) {
    const items: ContextMenuItem[] = [
      { key: 'g-modular', group: 'Modular Grid' },
      {
        key: 'mod-edit',
        label: modularEdit.editing ? 'Finish editing blocks' : 'Edit blocks',
        onSelect: () => (modularEdit.editing ? modularEdit.done() : modularEdit.start()),
      },
      {
        key: 'mod-presets',
        label: 'Layout presets…',
        onSelect: () => setLayoutPresetsOpen(true),
      },
      {
        key: 'mod-theme',
        label: 'Theme Studio…',
        onSelect: () => setThemeStudioOpen(true),
      },
      {
        key: 'mod-settings',
        label: 'Interface layout settings…',
        onSelect: () => openSettings('layout'),
      },
      ...history,
    ];
    return { label: 'Modular Grid menu', items };
  }

  if (uiMode !== 'classic') {
    const items: ContextMenuItem[] = [
      { key: 'g-unified', group: 'Unified Command' },
      {
        key: 'unified-view',
        label: 'View',
        closeOnSelect: true,
        pills: [
          { key: 'uv-sheet', label: 'Play Sheet', active: unifiedView === 'sheet', onSelect: () => setUnifiedView('sheet') },
          { key: 'uv-vtt', label: 'Tactical VTT', active: unifiedView === 'vtt', onSelect: () => setUnifiedView('vtt') },
        ],
      },
      { key: 'g-more', group: 'More' },
      ...(columns.canCustomize
        ? [{ key: 'u-customize', label: 'Customize layout…', onSelect: () => columns.start() }]
        : []),
      {
        key: 'u-settings',
        label: 'Interface layout settings…',
        onSelect: () => openSettings('layout'),
      },
      ...history,
    ];
    return { label: 'Unified Command menu', items };
  }

  const label = 'Passives bar settings';
  return {
    label,
    items: [
      { key: 'g-passives', group: label },
      ...buildPassivesStripTailItems(ui),
      ...history,
    ],
  };
}
