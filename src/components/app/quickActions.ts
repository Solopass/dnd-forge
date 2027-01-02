import { PASSIVES_STRIP_LABELS, PASSIVES_STRIP_MODES, setPassivesBar } from '../../engine/column-layout';
import { BASE_LABELS, BUILTIN_PRESETS } from '../../engine/layout-preset';
import { readFavoriteRolls } from '../../engine/favorite-rolls';
import { tabletopSoundboard, type AmbientPresetId, type SfxPresetId } from '../../engine/soundboard';
import type { DmHubTab } from '../DmHubModal';
import type { AppSectionProps } from './types';

export interface QuickAction {
  id: string;
  label: string;
  group: string;
  keywords?: string;
  shortcut?: string;
  onRun: () => void;
}

const DM_TABS: ReadonlyArray<readonly [DmHubTab | 'battlemap', string]> = [
  ['party', 'Party & Sync'],
  ['binder', 'Campaign Binder'],
  ['clock', 'World Clock'],
  ['loot', 'Loot & Shops'],
  ['dmscreen', 'DM Screen'],
  ['xp', 'Party XP & Milestones'],
  ['improv', 'Improv'],
  ['worldmap', 'World Map'],
  ['soundboard', 'Soundboard'],
  ['tools', 'Table Tools'],
  ['battlemap', 'Tactical Battlemap'],
];

/**
 * Builds keyboard-searchable quick actions for the Command Palette (`Ctrl+K` → `>`).
 */
export function buildQuickActions(
  store: AppSectionProps['store'],
  ui: AppSectionProps['ui'],
): QuickAction[] {
  const actions: QuickAction[] = [];

  // Role & layout switching
  if (store.liveStatus?.role !== 'player') {
    actions.push({
      id: 'role-toggle',
      label: ui.isPlayerRole ? 'Switch to DM Studio' : 'Switch to Player View',
      group: 'Workspace',
      keywords: 'role dm player mode switch',
      shortcut: 'Alt+M',
      onRun: () => ui.setTableRolePersisted(ui.isPlayerRole ? 'dm' : 'player'),
    });
  }
  actions.push(
    {
      id: 'open-battlemap',
      label: 'Open Tactical Battlemap',
      group: 'Workspace',
      keywords: 'map vtt grid tokens battlemap',
      shortcut: 'Alt+B',
      onRun: () => {
        if (!ui.isPlayerRole) ui.setDmSection('battlemap');
        else if (ui.uiMode === 'unified') ui.setUnifiedView('vtt');
        else ui.setBattlemapOpen(true);
      },
    },
    {
      id: 'open-settings',
      label: 'Open Settings',
      group: 'Workspace',
      keywords: 'preferences options settings layout',
      onRun: () => ui.openSettings(),
    },
    {
      id: 'open-themes',
      label: 'Open Theme Studio',
      group: 'Workspace',
      keywords: 'colors dark light theme appearance',
      shortcut: 'Alt+T',
      onRun: () => ui.setThemeStudioOpen(true),
    },
    {
      id: 'open-presets',
      label: 'Manage Layout Presets',
      group: 'Workspace',
      keywords: 'layout presets save share import',
      shortcut: 'Alt+P',
      onRun: () => ui.setLayoutPresetsOpen(true),
    },
    {
      id: 'toggle-zen-mode',
      label: ui.zenMode ? 'Exit Focus / Zen Mode' : 'Enter Focus / Zen Mode',
      group: 'Workspace',
      keywords: 'zen focus fullscreen hide topbar maximize',
      shortcut: 'Alt+Z',
      onRun: () => ui.toggleZenMode?.(),
    },
    {
      id: 'open-shortcuts',
      label: 'Keyboard Shortcuts & Tips',
      group: 'Workspace',
      keywords: 'help keys hotkeys shortcuts',
      shortcut: '?',
      onRun: () => ui.setShortcutsOpen(true),
    },
  );

  // Player layout switcher
  if (ui.isPlayerRole) {
    actions.push(
      {
        id: 'layout-classic',
        label: 'Layout: Beyond Classic',
        group: 'Layout',
        keywords: 'classic beyond layout',
        onRun: () => {
          ui.setModularEnabled(false);
          ui.setUiMode('classic');
        },
      },
      {
        id: 'layout-unified',
        label: 'Layout: Unified Command',
        group: 'Layout',
        keywords: 'unified command vtt layout',
        onRun: () => {
          ui.setModularEnabled(false);
          ui.setUiMode('unified');
        },
      },
      {
        id: 'layout-modular',
        label: 'Layout: Modular Grid',
        group: 'Layout',
        keywords: 'modular grid blocks widgets layout',
        onRun: () => ui.setModularEnabled(true),
      },
    );

    for (const mode of PASSIVES_STRIP_MODES) {
      actions.push({
        id: `passives-${mode}`,
        label: `Passives bar: ${PASSIVES_STRIP_LABELS[mode]}`,
        group: 'Layout',
        keywords: `ticker bar compact off passives ${mode}`,
        onRun: () => ui.columns.updateSaved((c) => setPassivesBar(c, mode)),
      });
    }

    if (ui.applyLayoutPreset) {
      const savedPresets = ui.layoutPresets?.presets ?? [];
      const seenIds = new Set<string>();
      const allPresets = [...savedPresets, ...BUILTIN_PRESETS].filter((p) => {
        if (seenIds.has(p.id)) return false;
        seenIds.add(p.id);
        return true;
      });
      for (const preset of allPresets) {
        const slot = ui.presetHotkeys?.getSlotFor(preset.id) ?? null;
        actions.push({
          id: `preset-${preset.id}`,
          label: `Preset: ${preset.name} (${BASE_LABELS[preset.base]})`,
          group: 'Layout',
          keywords: `preset layout ${preset.name} ${preset.base} ${preset.tier ?? ''} ${slot ? `alt+${slot}` : ''}`,
          ...(slot ? { shortcut: `Alt+${slot}` } : {}),
          onRun: () => ui.applyLayoutPreset(preset, slot ? { viaHotkey: `Alt+${slot}` } : undefined),
        });
      }
    }

    if (ui.cyclePinnedPreset) {
      actions.push({
        id: 'preset-cycle-next',
        label: 'Cycle Next Pinned Layout Preset',
        group: 'Layout',
        keywords: 'preset layout cycle next switch hotkey',
        shortcut: 'Alt+]',
        onRun: () => ui.cyclePinnedPreset(1),
      });
    }

    if (ui.togglePreviousPreset) {
      actions.push({
        id: 'preset-toggle-previous',
        label: 'Toggle Previous Layout Preset',
        group: 'Layout',
        keywords: 'preset layout previous back toggle swap hotkey',
        shortcut: 'Alt+`',
        onRun: () => ui.togglePreviousPreset(),
      });
    }
  }

  // Character & combat actions
  actions.push(
    {
      id: 'roll-initiative',
      label: 'Roll Initiative',
      group: 'Combat',
      keywords: 'init turn combat start roll',
      onRun: () => store.rollCharacterInitiative(),
    },
    {
      id: 'short-rest',
      label: 'Short Rest',
      group: 'Character',
      keywords: 'rest heal hit dice recovery',
      onRun: () => ui.setShortRestOpen(true),
    },
    {
      id: 'long-rest',
      label: 'Long Rest',
      group: 'Character',
      keywords: 'rest heal sleep spells slots reset',
      onRun: () => store.takeRest('long_rest'),
    },
    {
      id: 'open-roster',
      label: ui.isPlayerRole ? 'Open Character Roster' : 'Open Party Manager',
      group: 'Character',
      keywords: 'party roster switch character import',
      onRun: () => ui.setCharManagerOpen(true),
    },
  );

  if (ui.isPlayerRole) {
    actions.push({
      id: 'level-up',
      label: 'Level Up Character',
      group: 'Character',
      keywords: 'level up class subclass hp',
      onRun: () => ui.setLevelUpOpen(true),
    });
  }

  if (store.canUndo) {
    actions.push({
      id: 'undo',
      label: store.undoLabel ? `Undo: ${store.undoLabel}` : 'Undo',
      group: 'History',
      shortcut: 'Ctrl+Z',
      onRun: () => store.undo(),
    });
  }
  if (store.canRedo) {
    actions.push({
      id: 'redo',
      label: store.redoLabel ? `Redo: ${store.redoLabel}` : 'Redo',
      group: 'History',
      shortcut: 'Ctrl+Y',
      onRun: () => store.redo(),
    });
  }

  // DM Studio tab jumps & live table commands
  if (!ui.isPlayerRole) {
    for (const [key, label] of DM_TABS) {
      actions.push({
        id: `dm-tab-${key}`,
        label: `DM Studio: ${label}`,
        group: 'DM Studio',
        keywords: `dm tab ${label.toLowerCase()}`,
        onRun: () => ui.setDmSection(key),
      });
    }

    for (const weather of ['Clear', 'Rain', 'Storm', 'Fog', 'Snow'] as const) {
      actions.push({
        id: `weather-${weather.toLowerCase()}`,
        label: `Weather: ${weather}`,
        group: 'Live Table',
        keywords: `weather tv overlay ${weather.toLowerCase()}`,
        onRun: () => store.setCampaignWeather(weather),
      });
    }

    for (const [mins, label] of [
      [10, '+10 min'],
      [60, '+1 hour'],
      [480, '+8 hours'],
    ] as const) {
      actions.push({
        id: `clock-${mins}`,
        label: `Clock: Advance ${label}`,
        group: 'Live Table',
        keywords: `clock time advance ${label}`,
        onRun: () => store.advanceCampaignClock(mins),
      });
    }

    actions.push(
      {
        id: 'map-fog-all',
        label: 'Map: Fog All',
        group: 'Battlemap',
        keywords: 'fog cover map dark hide all',
        onRun: () => store.fillAllFog(),
      },
      {
        id: 'map-clear-fog',
        label: 'Map: Clear Fog',
        group: 'Battlemap',
        keywords: 'fog clear reveal map all',
        onRun: () => store.clearAllFog(),
      },
    );

    for (const entry of store.campaign?.entries ?? []) {
      actions.push({
        id: `binder-${entry.id}`,
        label: `Binder: ${entry.title}`,
        group: 'Binder',
        keywords: `binder ${entry.category} ${entry.tags.join(' ')} ${entry.summary}`.toLowerCase(),
        onRun: () => {
          if (typeof ui.jumpToBinderEntry === 'function') {
            ui.jumpToBinderEntry(entry.title);
          } else {
            ui.setDmSection('binder');
          }
        },
      });
    }

    for (const shop of store.campaign?.shops ?? []) {
      actions.push({
        id: `shop-${shop.id}`,
        label: `Shop: ${shop.name}`,
        group: 'Saved Shops',
        keywords: `shop merchant loot store buy ${shop.name}`.toLowerCase(),
        onRun: () => {
          if (typeof ui.jumpToShop === 'function') {
            ui.jumpToShop(shop.id);
          } else {
            ui.setDmSection('loot');
          }
        },
      });
    }

    for (const entry of store.rollTables ?? []) {
      actions.push({
        id: `table-roll-${entry.key}`,
        label: `Table: Roll ${entry.table.name}`,
        group: 'Roll Tables',
        keywords: `table roll random ${entry.table.name} ${entry.key}`.toLowerCase(),
        onRun: () => store.rollTable(entry.key),
      });
    }

    const ambientPresets: ReadonlyArray<readonly [AmbientPresetId, string]> = [
      ['tavern', 'Tavern'],
      ['rain', 'Rain'],
      ['dungeon', 'Dungeon'],
      ['battle', 'Battle'],
    ];
    for (const [id, label] of ambientPresets) {
      actions.push({
        id: `sound-ambient-${id}`,
        label: `Sound: Ambient ${label}`,
        group: 'Soundboard',
        keywords: `sound audio music ambient ${label.toLowerCase()}`,
        onRun: () => {
          tabletopSoundboard.toggleAmbient(id);
        },
      });
    }
    actions.push({
      id: 'sound-stop-ambient',
      label: 'Sound: Stop Ambient',
      group: 'Soundboard',
      keywords: 'sound audio stop mute silence ambient',
      onRun: () => tabletopSoundboard.stopAmbient(),
    });

    const sfxPresets: ReadonlyArray<readonly [SfxPresetId, string]> = [
      ['sword', 'Sword'],
      ['fireball', 'Fireball'],
      ['thunder', 'Thunder'],
      ['door', 'Door'],
      ['fanfare', 'Fanfare'],
      ['coins', 'Coins'],
      ['initiative', 'Initiative'],
    ];
    for (const [id, label] of sfxPresets) {
      actions.push({
        id: `sound-sfx-${id}`,
        label: `Sound: SFX ${label}`,
        group: 'Soundboard',
        keywords: `sound audio sfx effect ${label.toLowerCase()}`,
        onRun: () => tabletopSoundboard.playSfx(id),
      });
    }

    const monsterPool = (store.effectiveCompendium ?? store.compendium ?? []).filter(
      (e) => e.category === 'monster' && Boolean(e.monsterMeta)
    );
    const seenMonsters = new Set<string>();
    const spawnable = monsterPool
      .filter((m) => {
        const key = m.name.toLowerCase();
        if (seenMonsters.has(key)) return false;
        seenMonsters.add(key);
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const monster of spawnable) {
      const cr = monster.monsterMeta?.cr ?? '?';
      actions.push({
        id: `spawn-${monster.id}`,
        label: `Spawn: ${monster.name} (CR ${cr})`,
        group: 'Encounter',
        keywords: `spawn add monster enemy combat ${monster.name.toLowerCase()} cr ${cr}`,
        onRun: () => {
          store.spawnMonsterFromCompendium(monster.name, 1);
        },
      });
    }
  }

  // Favorite roll macros for active character
  for (const fav of readFavoriteRolls(store.rawChar.id)) {
    actions.push({
      id: `fav-roll-${fav.id}`,
      label: `Roll: ${fav.label} (${fav.expression})`,
      group: 'Quick Rolls',
      keywords: `roll macro favorite dice ${fav.label.toLowerCase()} ${fav.expression}`,
      onRun: () => store.rollInlineExpression(fav.label, fav.expression),
    });
  }

  // Character switching
  for (const pc of store.characterList) {
    if (pc.id === store.rawChar.id) continue;
    actions.push({
      id: `switch-pc-${pc.id}`,
      label: `Switch character: ${pc.name}`,
      group: 'Characters',
      keywords: `switch character pc ${pc.name.toLowerCase()}`,
      onRun: () => void store.switchCharacter(pc.id),
    });
  }

  return actions;
}

export const RECENT_QUICK_ACTIONS_KEY = 'dnd-forge-recent-quick-actions';
const MAX_RECENT_ACTIONS = 5;

export function readRecentQuickActionIds(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_QUICK_ACTIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function recordRecentQuickAction(id: string): string[] {
  const next = [id, ...readRecentQuickActionIds().filter((x) => x !== id)].slice(0, MAX_RECENT_ACTIONS);
  try {
    localStorage.setItem(RECENT_QUICK_ACTIONS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

/**
 * Filters quick actions by query (stripping a leading `>` prefix).
 * When the query is empty and `recentIds` are supplied, recent actions float to the top.
 */
export function filterQuickActions(
  actions: readonly QuickAction[],
  rawQuery: string,
  recentIds: readonly string[] = [],
): QuickAction[] {
  const cleaned = rawQuery.trimStart().replace(/^>\s*/, '').trim().toLowerCase();
  if (!cleaned) {
    if (recentIds.length === 0) return [...actions];
    const rank = new Map(recentIds.map((id, idx) => [id, idx]));
    return [...actions].sort((a, b) => {
      const ra = rank.get(a.id) ?? Number.MAX_SAFE_INTEGER;
      const rb = rank.get(b.id) ?? Number.MAX_SAFE_INTEGER;
      return ra - rb;
    });
  }
  const terms = cleaned.split(/\s+/);
  return actions.filter((action) => {
    const haystack = `${action.label} ${action.group} ${action.keywords ?? ''}`.toLowerCase();
    return terms.every((t) => haystack.includes(t));
  });
}
