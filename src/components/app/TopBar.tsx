import { peerStatusText } from '../liveTableText';
import { APP_VERSION } from '../../version';
import { PaletteIcon, RedoIcon, UndoIcon } from '../Icons';
import { RecButton } from './RecButton';
import { MoreMenu, type MoreMenuItem } from './MoreMenu';
import { detectRulesetPreset } from '../../engine/ruleset-config';
import { BUILTIN_PRESETS, standardPreset, BASE_LABELS } from '../../engine/layout-preset';
import type { AppSectionProps } from './types';
import { handleContextMenuKey, useContextMenu } from '../ContextMenuProvider';

export function TopBar({ store, ui }: AppSectionProps) {
  const contextMenu = useContextMenu();
  const {
    setPaletteOpen,
    openContentPacks,
    setNewCharOpen,
    setBattlemapOpen,
    setSettingsOpen,
    openSettings,
    setRulesetOpen,
    setThemeStudioOpen,
    modularMode,
    modularEdit,
    columns,
    setLevelUpOpen,
    setCharManagerOpen,
    setLiveTableOpen,
    setEncounterBuilderOpen,
    openHomebrewBuilder,
    openPrintDialog,
    setReplayOpen,
    uiMode,
    setUiMode,
    setShortcutsOpen,
    isPlayerRole,
    setTableRolePersisted,
    setModularEnabled,
    setLayoutPresetsOpen,
    layoutPresets,
    applyLayoutPreset,
  } = ui;
  const standardIds = new Set((['classic', 'unified', 'modular'] as const).map((b) => standardPreset(b).id));
  const listedBuiltIns = BUILTIN_PRESETS.filter((p) => !standardIds.has(p.id));
  const rulesetPreset = detectRulesetPreset(store.houseRules);
  const moreItems: MoreMenuItem[] = [
    { key: 'group-character', group: 'Character' },
    {
      key: 'print',
      label: 'Print…',
      title: 'Print a character sheet, spell, item or monster cards, or the session packet',
      onSelect: () => openPrintDialog(),
    },
    { key: 'sep-table', group: 'Table' },
    {
      key: 'replay',
      label: 'Session Replay…',
      title: 'Watch a recorded session: battlemap, rolls and chat',
      onSelect: () => setReplayOpen(true),
    },
    {
      key: 'content',
      label: 'Content & packs…',
      title: 'Install packs, import files, fix and review content',
      onSelect: () => openContentPacks(),
    },
    {
      key: 'homebrew',
      label: 'Homebrew Builder',
      title: 'Build a monster, spell or item with forms',
      onSelect: () => openHomebrewBuilder(),
    },
    // In DM role the DM Studio tabs already cover the battlemap and the DM hub.
    ...(isPlayerRole
      ? [{ key: 'battlemap', label: 'Battlemap', onSelect: () => setBattlemapOpen(true) }]
      : []),
    ...(modularMode && isPlayerRole
      ? [
          {
            key: 'edit-blocks',
            label: modularEdit.editing ? 'Done Editing Blocks' : 'Edit Blocks',
            title: 'Reorder, resize, hide, or restore workspace blocks',
            onSelect: () => (modularEdit.editing ? modularEdit.done() : modularEdit.start()),
          },
        ]
      : []),
    { key: 'sep-app', group: 'App' },
    {
      key: 'themes',
      label: 'Themes',
      title: 'Open Theme Studio, Custom Theme Editor & Setup Sharing',
      onSelect: () => setThemeStudioOpen(true),
    },
    {
      key: 'rules',
      label: `Rules: ${rulesetPreset === '2014' ? '2014' : rulesetPreset === '2024' ? '2024' : 'Custom'}`,
      title: 'View 2014 vs 2024 rule differences & customize house rules',
      onSelect: () => setRulesetOpen(true),
    },
    {
      key: 'shortcuts',
      label: 'Keyboard Shortcuts & Tips',
      onSelect: () => setShortcutsOpen(true),
    },
    { key: 'settings', label: 'Settings', title: 'Settings & Theme', onSelect: () => setSettingsOpen(true) },
  ];
  return (
    <header
      className="topbar"
      onContextMenu={(e) =>
        contextMenu.openFromEvent(e, 'App shortcuts', [
          { key: 'g-app', group: 'Workspace' },
          { key: 'presets', label: 'Manage layout presets…', onSelect: () => setLayoutPresetsOpen(true) },
          { key: 'themes', label: 'Open Theme Studio…', onSelect: () => setThemeStudioOpen(true) },
          { key: 'rules', label: 'Ruleset & house rules…', onSelect: () => setRulesetOpen(true) },
          { key: 'print', label: 'Print / Save as PDF…', onSelect: () => openPrintDialog() },
          { key: 'g-settings', group: 'Settings' },
          { key: 's-layout', label: 'Interface layout…', onSelect: () => openSettings('layout') },
          { key: 's-size', label: 'Sheet size…', onSelect: () => openSettings('sheet-size') },
          { key: 's-priority', label: 'Duplicate source priority…', onSelect: () => openSettings('source-priority') },
          { key: 's-theme-layout', label: 'Theme & modular layouts…', onSelect: () => openSettings('theme-layout') },
          { key: 's-ruleset', label: 'Ruleset & house rules…', onSelect: () => openSettings('ruleset') },
          { key: 's-appearance', label: 'Theme & accessibility…', onSelect: () => openSettings('appearance') },
          { key: 's-export', label: 'Backup & export…', onSelect: () => openSettings('export') },
          { key: 's-sound', label: 'Initiative alert sound…', onSelect: () => openSettings('sound') },
          { key: 's-sync', label: 'GitHub repo sync…', onSelect: () => openSettings('sync') },
        ])
      }
    >
      <a
        className="skip-link"
        href="#sheet"
        onClick={(e) => {
          // jump past the top bar and the ability tiles to the sheet itself
          e.preventDefault();
          const shown = (el: HTMLElement) => el.getClientRects().length > 0;
          const stops = [...document.querySelectorAll<HTMLElement>('main [role="tab"][aria-selected="true"], main button, main a[href], main input, main select')].filter(shown);
          const target = stops.find((el) => el.getAttribute('role') === 'tab') ?? stops[0];
          target?.focus();
        }}
      >
        Skip to the sheet
      </a>
      <div className="topbar-brand">
        <h1 className="topbar-brand-badge">
          <span className="topbar-brand-title">
            <span className="topbar-brand-dot" aria-hidden="true" />
            SIDEREROLL
          </span>
          <span className="tabular topbar-brand-version">
            {APP_VERSION}
          </span>
        </h1>
        {!isPlayerRole ? (
          <>
            <select
              aria-label="Active campaign"
              className="topbar-select topbar-select--campaign"
              value={store.campaign.id}
              onChange={(e) => void store.switchCampaign(e.target.value)}
            >
              {store.campaignList.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.entries.length} notes)
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-gold"
              onClick={() => setCharManagerOpen(true)}
              title="Manage Party Characters, Import PDFs, or Open a Sheet"
            >
              Party ({store.startupDone ? store.characterList.length : '…'})
            </button>
            <button type="button" className="btn btn-brand" onClick={() => setNewCharOpen(true)} title="Create a new character">
              + New
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setEncounterBuilderOpen(true)}
              title="Build & Launch Encounters"
            >
              Encounter Forge
            </button>
          </>
        ) : (
          <>
            <select
              hidden={!store.startupDone}
              aria-label="Active character"
              className="topbar-select"
              value={store.rawChar.id}
              onChange={(e) => void store.switchCharacter(e.target.value)}
            >
              {store.characterList.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} (Lvl {c.classes.reduce((s, x) => s + x.level, 0)})
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-gold"
              onClick={() => setCharManagerOpen(true)}
              title="Open Character Manager (switch, import, export, duplicate, delete)"
              onContextMenu={(e) =>
                contextMenu.openFromEvent(e, 'Character actions', [
                  { key: 'g-char', group: store.rawChar.name },
                  { key: 'switch', label: 'Manage / switch character…', onSelect: () => setCharManagerOpen(true) },
                  { key: 'new', label: 'New character…', onSelect: () => setNewCharOpen(true) },
                  { key: 'level', label: 'Level up…', onSelect: () => setLevelUpOpen(true) },
                  { key: 'print', label: 'Print character sheet…', onSelect: () => openPrintDialog('sheet') },
                  { key: 'export', label: 'Backup & export settings…', onSelect: () => openSettings('export') },
                ])
              }
            >
              Roster ({store.startupDone ? store.characterList.length : '…'})
            </button>
            <button
              type="button"
              className="btn btn-brand"
              onClick={() => setNewCharOpen(true)}
            >
              + New
            </button>
            <button type="button" className="btn btn-primary" onClick={() => setLevelUpOpen(true)}>
              Level Up
            </button>
          </>
        )}
      </div>

      <div className="topbar-center">
        <div className="mode-switcher" role="group" aria-label="Table role">
          <button
            type="button"
            className={`mode-switcher-btn ${!isPlayerRole ? 'active' : ''}`}
            aria-pressed={!isPlayerRole}
            disabled={store.liveStatus.role === 'player'}
            onClick={() => setTableRolePersisted('dm')}
            title="DM View: full encounter, monster, and campaign controls"
          >
            DM
          </button>
          <button
            type="button"
            className={`mode-switcher-btn ${isPlayerRole ? 'active' : ''}`}
            aria-pressed={isPlayerRole}
            onClick={() => setTableRolePersisted('player')}
            title="Player View: sheet, dice, and your own token only (hides monster tools)"
          >
            Player
          </button>
        </div>
        {isPlayerRole && (
          <select
            className="forge-input topbar-layout-select"
            aria-label="Interface layout"
            value={modularMode ? 'modular' : uiMode}
            onChange={(e) => {
              const v = e.target.value;
              if (v === '__manage') {
                setLayoutPresetsOpen(true);
              } else if (v.startsWith('preset:')) {
                const p = [...listedBuiltIns, ...layoutPresets.presets].find((x) => `preset:${x.id}` === v);
                if (p) applyLayoutPreset(p);
              } else if (v === 'modular') {
                setModularEnabled(true);
              } else {
                setModularEnabled(false);
                setUiMode(v === 'unified' ? 'unified' : 'classic');
              }
            }}
          >
            <option value="classic">Layout: Beyond Classic</option>
            <option value="unified">Layout: Unified Command</option>
            <option value="modular">Layout: Modular Grid</option>
            {(['simple', 'standard', 'tactical', 'power', 'dm'] as const).map((tier) => {
              const items = listedBuiltIns.filter((p) => (p.tier ?? 'standard') === tier);
              if (items.length === 0) return null;
              const label =
                tier === 'simple'
                  ? 'Simple'
                  : tier === 'standard'
                    ? 'Standard'
                    : tier === 'tactical'
                      ? 'Tactical'
                      : tier === 'power'
                        ? 'Power'
                        : 'DM';
              return (
                <optgroup key={tier} label={label}>
                  {items.map((p) => (
                    <option key={p.id} value={`preset:${p.id}`}>
                      {BASE_LABELS[p.base]}: {p.name}
                    </option>
                  ))}
                </optgroup>
              );
            })}
            <optgroup label="Saved">
              {layoutPresets.presets.map((p) => (
                <option key={p.id} value={`preset:${p.id}`}>
                  Saved: {p.name}
                </option>
              ))}
              <option value="__manage">Manage presets…</option>
            </optgroup>
          </select>
        )}
        {isPlayerRole && (modularMode || columns.canCustomize) && (
          <button
            type="button"
            className={`btn btn-purple topbar-customize ${modularMode ? (modularEdit.editing ? 'active' : '') : columns.editing ? 'active' : ''}`}
            aria-pressed={modularMode ? modularEdit.editing : columns.editing}
            title={modularMode ? 'Reorder, resize, hide, or restore workspace blocks' : 'Resize columns, move, hide and resize blocks'}
            onClick={() => {
              if (modularMode) (modularEdit.editing ? modularEdit.done() : modularEdit.start());
              else if (columns.editing) columns.done();
              else columns.start();
            }}
          >
            {modularMode ? (modularEdit.editing ? 'Customizing…' : 'Customize') : columns.editing ? 'Customizing…' : 'Customize'}
          </button>
        )}
      </div>

      <div className="topbar-actions">
        <RecButton
          session={store.activeSession}
          onStart={() => store.startSession()}
          onEnd={() => void store.endSession()}
          onOpenReplay={() => setReplayOpen(true)}
        />
        <button type="button" className="btn btn-info" onClick={() => setPaletteOpen(true)} title="Look up spells, items, monsters and rules (Ctrl+K)">
          Compendium<span className="topbar-shortcut-hint"> (Ctrl+K)</span>
        </button>
        <button
          type="button"
          className={`btn ${store.liveStatus.role !== 'idle' ? 'btn-success' : 'btn-teal'}`}
          onClick={() => setLiveTableOpen(true)}
          title={store.liveStatus.role !== 'idle' ? 'Open Live Table' : undefined}
        >
          Live Table{store.liveStatus.role !== 'idle' ? ` (${store.liveStatus.peers.filter((p) => p.status !== 'lost').length + 1})` : ''}
          {store.liveStatus.role !== 'idle' && (
            <span className="live-chip" aria-label="Live Table players">
              {store.liveStatus.roomCode && <span className="live-chip__room">{store.liveStatus.roomCode}</span>}
              {store.liveStatus.peers.map((p) => (
                <span key={p.id} className="live-chip__peer" title={`${p.name}: ${peerStatusText(p, store.liveStatus.role)}`}>
                  <span className={`live-dot live-dot--${p.status ?? 'good'}`} aria-hidden="true" />
                  <span className="live-chip__name">{p.name}</span>
                </span>
              ))}
            </span>
          )}
        </button>
        <button
          type="button"
          className="btn btn-purple"
          onClick={() => setThemeStudioOpen(true)}
          title="Theme Studio, Custom Colors & AI Designer"
          aria-label="Themes"
        >
          <PaletteIcon size={14} /> <span className="topbar-themes-label">Themes</span>
        </button>
        <button
          type="button"
          className="btn btn-icon btn-subtle-tinted"
          disabled={!store.canUndo}
          onClick={store.undo}
          onContextMenu={(e) => {
            if (!store.canUndo || store.undoHistory.length === 0) return;
            contextMenu.openFromEvent(
              e,
              'Undo History',
              store.undoHistory.map((label, idx) => ({
                key: `undo-${idx}`,
                label: idx === 0 ? label : `${idx + 1}. ${label}`,
                onSelect: () => store.undoSteps(idx + 1),
              }))
            );
          }}
          onKeyDown={(e) => {
            handleContextMenuKey(e, contextMenu, 'Undo History', () =>
              store.undoHistory.map((label, idx) => ({
                key: `undo-${idx}`,
                label: idx === 0 ? label : `${idx + 1}. ${label}`,
                onSelect: () => store.undoSteps(idx + 1),
              }))
            );
          }}
          title={store.undoLabel ? `Undo: ${store.undoLabel} (Ctrl+Z) — right-click for history` : 'Undo (Ctrl+Z)'}
          aria-label={store.undoLabel ? `Undo: ${store.undoLabel}` : 'Undo'}
        >
          <UndoIcon />
        </button>
        <button
          type="button"
          className="btn btn-icon btn-subtle-tinted"
          disabled={!store.canRedo}
          onClick={store.redo}
          onContextMenu={(e) => {
            if (!store.canRedo || store.redoHistory.length === 0) return;
            contextMenu.openFromEvent(
              e,
              'Redo History',
              store.redoHistory.map((label, idx) => ({
                key: `redo-${idx}`,
                label: idx === 0 ? label : `${idx + 1}. ${label}`,
                onSelect: () => store.redoSteps(idx + 1),
              }))
            );
          }}
          onKeyDown={(e) => {
            handleContextMenuKey(e, contextMenu, 'Redo History', () =>
              store.redoHistory.map((label, idx) => ({
                key: `redo-${idx}`,
                label: idx === 0 ? label : `${idx + 1}. ${label}`,
                onSelect: () => store.redoSteps(idx + 1),
              }))
            );
          }}
          title={store.redoLabel ? `Redo: ${store.redoLabel} (Ctrl+Y) — right-click for history` : 'Redo (Ctrl+Y)'}
          aria-label={store.redoLabel ? `Redo: ${store.redoLabel}` : 'Redo'}
        >
          <RedoIcon />
        </button>
        <MoreMenu items={moreItems} />
      </div>
    </header>
  );
}
