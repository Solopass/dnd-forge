import { useEffect, useMemo, useRef, useState } from 'react';
import { applyBaseWeaponToMagicItem, parseMagicWeaponChoices } from '../engine/magic-variants';
import { CompendiumEntity } from '../types/compendium';
import { defaultIconForEntity } from '../engine/icon-catalog';
import { EntityImage } from './EntityImage';
import { useContextMenu } from './ContextMenuProvider';
import { copyToClipboard, type ContextMenuItem } from './ContextMenu';
import { BUILTIN_CONTENT_PACKS } from '../engine/srd-packs';
import { extractSrdSpellcasterClasses, spellOnClassList } from '../engine/classes';
import { DuplicatesReview } from './DuplicatesReview';
import { ContentFixEditor } from './ContentFixEditor';
import { ContentFixesReview, type ContentFixApi } from './ContentFixesReview';
import { PacksPanel, type PackApi } from './PacksPanel';
import { SpellListEditor, type SpellListApi } from './SpellListEditor';
import { PackGapsPanel } from './PackGapsPanel';
import {
  DEFAULT_SOURCE_PRIORITY,
  type DuplicateAction,
  type DuplicateDecision,
  type NearDuplicateGroup,
  type SourceTier,
} from '../engine/compendium-dedupe';
import { EntityDetail } from './EntityDetail';
import { ModalDialog } from './ModalDialog';
import {
  filterQuickActions,
  readRecentQuickActionIds,
  recordRecentQuickAction,
  type QuickAction,
} from './app/quickActions';
import {
  addFavoriteRoll,
  readFavoriteRolls,
  removeFavoriteRoll,
  type FavoriteRoll,
} from '../engine/favorite-rolls';
interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  /** 'compendium' (default): look things up. 'content': packs, imports, duplicates, gaps, fixes, class spell lists. */
  section?: 'compendium' | 'content';
  /** Content & packs: the tab to open on ('packs', 'import', 'pdf', 'markdown', 'json', 'dupes', 'gaps', 'lists', 'fixes'). */
  initialContentTab?: string | null;
  isPlayerRole?: boolean;
  initialCategory?: 'all' | CompendiumEntity['category'];
  initialRuleset?: 'all' | '2014' | '2024';
  ownedItemNames?: string[];
  characterClasses?: string[];
  maxCastableSpellLevel?: number;
  searchCompendium: (query: string) => CompendiumEntity[];
  onAddCompendiumItem: (item: CompendiumEntity) => void;
  onInstallContentPack: (packId: string) => Promise<void>;
  onSyncFree5ePack?: () => Promise<void>;
  free5eSyncing?: boolean;
  free5eCount?: number;
  onImportDdbPdf: (file: File) => Promise<void>;
  /** Raw compendium + the duplicate-review state for the Duplicates tab. */
  allEntities?: readonly CompendiumEntity[];
  sourcePriority?: readonly SourceTier[];
  dupDecisions?: readonly DuplicateDecision[];
  onResolveDuplicate?: (group: NearDuplicateGroup, action: DuplicateAction, keepId?: string) => void | Promise<void>;
  onUndoDuplicate?: (groupId: string) => void | Promise<void>;
  /** Flag it, fix it, review it: the Fixes tab and the Report / fix button on entries. */
  fixApi?: ContentFixApi;
  /** Installed packs: list, add from GitHub, update, uninstall. */
  packApi?: PackApi;
  /** Class spell lists: the "Class spell lists" tab. */
  spellListApi?: SpellListApi;
  /** Opens the dialog straight on the fix editor for this entry (from the item inspector). */
  initialFixEntityId?: string | null;
  onImportHomebrew: (rawMarkdown: string) => Promise<void>;
  /** Opens the Homebrew Builder on a blank form ("New..."). */
  onNewHomebrew?: (kind: 'monster' | 'spell' | 'item' | 'feature') => void;
  /** Opens the Homebrew Builder on a copy of this entry ("Copy as homebrew"). */
  onCopyAsHomebrew?: (entityId: string) => void;
  onImportJsonText: (rawJson: string, fileName?: string) => Promise<void>;
  /** Keyboard-searchable quick actions shown when typing '>' or clicking Actions. */
  quickActions?: readonly QuickAction[];
  /** Active character ID used for per-character Favorite Roll Macros inside Actions mode. */
  activeCharacterId?: string;
}

type PaletteTab = 'search' | 'packs' | 'pdf' | 'markdown' | 'json' | 'dupes' | 'fixes' | 'lists' | 'gaps';
const IMPORT_TABS: readonly PaletteTab[] = ['pdf', 'markdown', 'json'];

function contentTabFrom(name: string | null | undefined): PaletteTab {
  switch (name) {
    case 'import':
    case 'pdf':
      return 'pdf';
    case 'markdown':
    case 'json':
    case 'dupes':
    case 'fixes':
    case 'lists':
    case 'gaps':
      return name;
    default:
      return 'packs';
  }
}

export function CommandPalette({
  isOpen,
  onClose,
  section: sectionProp = 'compendium',
  initialContentTab = null,
  isPlayerRole = false,
  initialCategory = 'all',
  initialRuleset = 'all',
  ownedItemNames = [],
  characterClasses = [],
  maxCastableSpellLevel = 9,
  searchCompendium,
  onAddCompendiumItem,
  onInstallContentPack,
  onSyncFree5ePack,
  free5eSyncing = false,
  free5eCount = 0,
  onImportDdbPdf,
  allEntities,
  sourcePriority,
  dupDecisions,
  onResolveDuplicate,
  onUndoDuplicate,
  fixApi,
  packApi,
  spellListApi,
  initialFixEntityId = null,
  onImportHomebrew,
  onNewHomebrew,
  onCopyAsHomebrew,
  onImportJsonText,
  quickActions,
  activeCharacterId,
}: CommandPaletteProps) {
  const [favRolls, setFavRolls] = useState<FavoriteRoll[]>(() =>
    activeCharacterId ? readFavoriteRolls(activeCharacterId) : []
  );
  const [favLabel, setFavLabel] = useState('');
  const [favExpr, setFavExpr] = useState('1d20');

  useEffect(() => {
    setFavRolls(activeCharacterId ? readFavoriteRolls(activeCharacterId) : []);
  }, [activeCharacterId, isOpen]);
  const contextMenu = useContextMenu();
  const [section, setSection] = useState<'compendium' | 'content'>(sectionProp);
  const [tab, setTab] = useState<PaletteTab>('search');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [fixTargetId, setFixTargetId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<'all' | CompendiumEntity['category']>(initialCategory);
  const [rulesetFilter, setRulesetFilter] = useState<'all' | '2014' | '2024'>(initialRuleset);
  const [customOnly, setCustomOnly] = useState(false);
  const [spellLevelFilter, setSpellLevelFilter] = useState<'all' | number>('all');
  const [spellTagFilter, setSpellTagFilter] = useState<'all' | 'conc' | 'ritual'>('all');
  const [classCastableOnly, setClassCastableOnly] = useState(false);
  const [showAllMatches, setShowAllMatches] = useState(false);
  const [query, setQuery] = useState('');
  const [actionsOnly, setActionsOnly] = useState(false);
  const [selectedActionIdx, setSelectedActionIdx] = useState(0);
  const [recentActionIds, setRecentActionIds] = useState<string[]>(() => readRecentQuickActionIds());
  const [pasteText, setPasteText] = useState('');
  const [baseWeaponId, setBaseWeaponId] = useState('');

  useEffect(() => {
    if (isOpen) {
      const sec = initialFixEntityId ? 'content' : sectionProp;
      setSection(sec);
      setTab(sec === 'content' ? (initialFixEntityId ? 'fixes' : contentTabFrom(initialContentTab)) : 'search');
      setSelectedId(null);
      setCategoryFilter(initialCategory);
      setRulesetFilter(initialRuleset);
      setCustomOnly(false);
      setSpellLevelFilter('all');
      setSpellTagFilter('all');
      setShowAllMatches(false);
      setQuery('');
      setActionsOnly(false);
      setSelectedActionIdx(0);
      setRecentActionIds(readRecentQuickActionIds());
      setBaseWeaponId('');
      setClassCastableOnly(initialCategory === 'spell' && maxCastableSpellLevel > 0);
      setFixTargetId(initialFixEntityId);
    }
  }, [isOpen, sectionProp, initialContentTab, initialCategory, initialRuleset, maxCastableSpellLevel, initialFixEntityId]);

  // showModal() puts focus on the first control (Close); a player who pressed Ctrl+K wants to type at once
  useEffect(() => {
    if (isOpen && section === 'compendium' && tab === 'search' && !fixTargetId) searchRef.current?.focus();
  }, [isOpen, section, tab, fixTargetId]);

  const charClassSet = extractSrdSpellcasterClasses(characterClasses);
  const allMatches = searchCompendium(query)
    .filter(
      (item) =>
        (categoryFilter === 'all' || item.category === categoryFilter || (categoryFilter === 'armor' && item.category === 'shield')) &&
        (rulesetFilter === 'all' || item.ruleset === rulesetFilter) &&
        (!customOnly ||
          item.ruleset === 'homebrew' ||
          (!item.source.startsWith('SRD') && !item.source.startsWith('5e'))) &&
        (categoryFilter !== 'spell' || spellLevelFilter === 'all' || (item.spellLevel ?? 0) === spellLevelFilter) &&
        (categoryFilter !== 'spell' ||
          !classCastableOnly ||
          ((item.spellLevel ?? 0) <= maxCastableSpellLevel && spellOnClassList(item, charClassSet))) &&
        (categoryFilter !== 'spell' ||
          spellTagFilter === 'all' ||
          (spellTagFilter === 'conc' && Boolean(item.concentration)) ||
          (spellTagFilter === 'ritual' && Boolean(item.ritual)))
    )
    .sort((a, b) => {
      if (categoryFilter === 'spell') {
        const lvlDiff = (a.spellLevel ?? 0) - (b.spellLevel ?? 0);
        if (lvlDiff !== 0) return lvlDiff;
      }
      return a.name.localeCompare(b.name);
    });
  const matches =
    categoryFilter === 'spell' || showAllMatches ? allMatches : allMatches.slice(0, 120);
  const ownedSet = new Set(ownedItemNames.map((n) => n.toLowerCase()));
  const selected = matches.find((m) => m.id === selectedId) ?? matches[0];
  const baseWeaponChoices = useMemo(
    () => (selected && allEntities ? parseMagicWeaponChoices(selected, allEntities) : []),
    [selected, allEntities]
  );
  const chosenBaseWeapon = baseWeaponChoices.find((w) => w.id === baseWeaponId) ?? baseWeaponChoices[0];
  const moveSelection = (delta: number) => {
    if (matches.length === 0) return;
    const at = selected ? matches.findIndex((m) => m.id === selected.id) : -1;
    const next = matches[Math.min(matches.length - 1, Math.max(0, at + delta))];
    if (!next) return;
    setSelectedId(next.id);
    document.getElementById(`cmp-row-${next.id}`)?.scrollIntoView?.({ block: 'nearest' });
  };
  const isActionsMode = Boolean(quickActions?.length && (actionsOnly || query.trimStart().startsWith('>')));
  const filteredActions = useMemo(
    () => (isActionsMode && quickActions ? filterQuickActions(quickActions, query, recentActionIds) : []),
    [isActionsMode, quickActions, query, recentActionIds],
  );
  const clampedActionIdx = filteredActions.length > 0 ? Math.min(selectedActionIdx, filteredActions.length - 1) : 0;
  const runQuickAction = (action: QuickAction) => {
    setRecentActionIds(recordRecentQuickAction(action.id));
    onClose();
    action.onRun();
  };
  const fixTarget = fixApi && fixTargetId ? fixApi.getEffective(fixTargetId) : undefined;
  const pendingFixCount = fixApi ? fixApi.fixes.filter((f) => f.status === 'proposed').length : 0;

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      className="forge-dialog-palette"
      title={section === 'compendium' ? 'Compendium' : 'Content & packs'}
    >
      {section === 'content' && (
        <>
          <div className="pill-row combat-drawer__pill-row-2">
            <button type="button" className={`pill ${tab === 'packs' ? 'active' : ''}`} onClick={() => setTab('packs')}>
              SRD &amp; DLC Packs
            </button>
            <button
              type="button"
              className={`pill ${IMPORT_TABS.includes(tab) ? 'active' : ''}`}
              onClick={() => {
                if (!IMPORT_TABS.includes(tab)) setTab('pdf');
              }}
            >
              Import
            </button>
            {onNewHomebrew && (
              <button
                type="button"
                className="pill"
                title="Build a monster, spell, item or feature with forms"
                onClick={() =>
                  onNewHomebrew(
                    categoryFilter === 'spell'
                      ? 'spell'
                      : categoryFilter === 'weapon' || categoryFilter === 'armor' || categoryFilter === 'shield' || categoryFilter === 'gear'
                        ? 'item'
                        : categoryFilter === 'feat' || categoryFilter === 'feature'
                          ? 'feature'
                          : 'monster'
                  )
                }
              >
                New…
              </button>
            )}
            {allEntities && onResolveDuplicate && onUndoDuplicate && (
              <button type="button" className={`pill ${tab === 'dupes' ? 'active' : ''}`} onClick={() => setTab('dupes')}>
                Duplicates
              </button>
            )}
            {fixApi && packApi && (
              <button type="button" className={`pill ${tab === 'gaps' ? 'active' : ''}`} onClick={() => setTab('gaps')}>
                Gaps
              </button>
            )}
            {spellListApi && (
              <button type="button" className={`pill ${tab === 'lists' ? 'active' : ''}`} onClick={() => setTab('lists')}>
                Class spell lists
              </button>
            )}
            {fixApi && (
              <button
                type="button"
                className={`pill ${tab === 'fixes' ? 'active' : ''}`}
                onClick={() => {
                  setTab('fixes');
                  setFixTargetId(null);
                }}
              >
                Fixes
                {pendingFixCount > 0 ? ` (${pendingFixCount})` : ''}
              </button>
            )}
          </div>
          {IMPORT_TABS.includes(tab) && (
            <div className="pill-row combat-drawer__pill-row-2" role="group" aria-label="Import format">
              <button type="button" className={`pill ${tab === 'pdf' ? 'active' : ''}`} onClick={() => setTab('pdf')}>
                D&amp;D Beyond PDF
              </button>
              <button type="button" className={`pill ${tab === 'markdown' ? 'active' : ''}`} onClick={() => setTab('markdown')}>
                Paste Markdown
              </button>
              <button type="button" className={`pill ${tab === 'json' ? 'active' : ''}`} onClick={() => setTab('json')}>
                5e.tools / Backup JSON
              </button>
            </div>
          )}
        </>
      )}

        {fixApi && fixTarget && (
          <ContentFixEditor
            entity={fixTarget}
            onSubmit={async (edited, note) => {
              const r = await fixApi.propose(fixTarget.id, edited, note);
              if (!r.ok) return r.error;
              setFixTargetId(null);
              setSection('content');
              setTab('fixes');
              return null;
            }}
            onCancel={() => setFixTargetId(null)}
          />
        )}

        {section === 'compendium' && tab === 'search' && !fixTarget && (
          <div
            className="compendium"
            onKeyDown={(e) => {
              const t = e.target as HTMLElement;
              const inList = t instanceof HTMLInputElement || t.classList.contains('compendium__row');
              if (!inList) return;
              if (isActionsMode) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  if (filteredActions.length === 0) return;
                  const delta = e.key === 'ArrowDown' ? 1 : -1;
                  const nextIdx = Math.min(filteredActions.length - 1, Math.max(0, clampedActionIdx + delta));
                  setSelectedActionIdx(nextIdx);
                  const nextAction = filteredActions[nextIdx];
                  if (nextAction) {
                    document.getElementById(`action-row-${nextAction.id}`)?.scrollIntoView?.({ block: 'nearest' });
                  }
                } else if (e.key === 'Enter' && t instanceof HTMLInputElement) {
                  const chosen = filteredActions[clampedActionIdx];
                  if (chosen) {
                    e.preventDefault();
                    runQuickAction(chosen);
                  }
                }
                return;
              }
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                moveSelection(e.key === 'ArrowDown' ? 1 : -1);
              }
            }}
          >
            <input
              ref={searchRef}
              aria-label="Search compendium"
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedActionIdx(0);
              }}
              placeholder={
                quickActions?.length
                  ? 'Search compendium… or type > for quick actions'
                  : 'Search local spells, weapons, armor, feats, monsters...'
              }
              className="combat-drawer__input-12"
            />
            <div className="pill-row combat-drawer__pill-row-3">
              {quickActions && quickActions.length > 0 && (
                <button
                  type="button"
                  className={`pill ${isActionsMode ? 'active' : ''}`}
                  aria-pressed={isActionsMode}
                  onClick={() => {
                    setActionsOnly((v) => !v);
                    setSelectedActionIdx(0);
                    searchRef.current?.focus();
                  }}
                  title="Switch between Compendium search and keyboard Quick Actions (or type >)"
                >
                  Actions (&gt;)
                </button>
              )}
              {!isActionsMode && (['all', 'spell', 'monster', 'weapon', 'armor', 'gear', 'feat', 'feature', 'background', 'species'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`pill ${categoryFilter === cat ? 'active' : ''}`}
                  onClick={() => setCategoryFilter(cat)}
                >
                  {cat.toUpperCase()}
                </button>
              ))}
              <span className="combat-drawer__span-2">|</span>
              {(['all', '2014', '2024'] as const).map((rs) => (
                <button
                  key={rs}
                  type="button"
                  className={`pill ${rulesetFilter === rs ? 'active' : ''}`}
                  onClick={() => setRulesetFilter(rs)}
                >
                  {rs === 'all' ? 'ALL RULES' : rs === '2024' ? '2024 (Modern)' : '2014'}
                </button>
              ))}
              <button
                type="button"
                className={`pill ${customOnly ? 'active' : ''}`}
                onClick={() => setCustomOnly((v) => !v)}
                title="Show only Homebrew, DLC, and Repo-synced content"
              >
                DLC / REPO
              </button>
              <span className="badge tabular combat-drawer__btn">
                {matches.length}/{allMatches.length}
              </span>
              <button
                type="button"
                className="pill"
                title="Packs, imports, duplicates, gaps, fixes and class spell lists"
                onClick={() => {
                  setSection('content');
                  setTab('packs');
                }}
              >
                Content &amp; packs…
              </button>
              {allMatches.length > matches.length && (
                <button
                  type="button"
                  className="pill"
                  onClick={() => setShowAllMatches(true)}
                >
                  Show all {allMatches.length}
                </button>
              )}
            </div>
            {categoryFilter === 'spell' && (
              <div className="pill-row combat-drawer__pill-row-3">
                <button
                  type="button"
                  className={`pill ${spellLevelFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setSpellLevelFilter('all')}
                >
                  All Lvls
                </button>
                {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    className={`pill tabular ${spellLevelFilter === lvl ? 'active' : ''}`}
                    onClick={() => setSpellLevelFilter(lvl)}
                  >
                    {lvl === 0 ? 'Cantrip' : `L${lvl}`}
                  </button>
                ))}
                <span className="combat-drawer__span-2">|</span>
                <button
                  type="button"
                  className={`pill ${spellTagFilter === 'conc' ? 'active' : ''}`}
                  onClick={() => setSpellTagFilter((t) => (t === 'conc' ? 'all' : 'conc'))}
                >
                  CONC
                </button>
                <button
                  type="button"
                  className={`pill ${spellTagFilter === 'ritual' ? 'active' : ''}`}
                  onClick={() => setSpellTagFilter((t) => (t === 'ritual' ? 'all' : 'ritual'))}
                >
                  RITUAL
                </button>
                {characterClasses.length > 0 && (
                  <button
                    type="button"
                    className={`pill ${classCastableOnly ? 'active' : ''}`}
                    title={`Filter to spells usable by ${characterClasses.join('/')} up to Spell Level ${maxCastableSpellLevel}`}
                    onClick={() => setClassCastableOnly((v) => !v)}
                  >
                    {characterClasses.join('/')} (≤ L{maxCastableSpellLevel})
                  </button>
                )}
              </div>
            )}
            {isActionsMode ? (
              <div className="compendium__list" role="region" aria-label="Quick actions">
                {activeCharacterId && (
                  <div className="card forge-stack" data-testid="palette-favorite-rolls">
                    <div className="forge-row wrap gap-2">
                      <span className="forge-section-label mb-0">FAVORITE ROLLS</span>
                      <input
                        type="text"
                        className="forge-input"
                        aria-label="Favorite roll label"
                        placeholder="Label (e.g. Stealth)"
                        value={favLabel}
                        onChange={(e) => setFavLabel(e.target.value)}
                      />
                      <input
                        type="text"
                        className="forge-input"
                        aria-label="Favorite roll expression"
                        placeholder="1d20+7"
                        value={favExpr}
                        onChange={(e) => setFavExpr(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={!favLabel.trim() || !favExpr.trim()}
                        onClick={() => {
                          setFavRolls(addFavoriteRoll(activeCharacterId, favLabel, favExpr));
                          setFavLabel('');
                        }}
                      >
                        + Pin Roll
                      </button>
                    </div>
                    {favRolls.length > 0 && (
                      <div className="pill-row">
                        {favRolls.map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            className="pill"
                            title={`Remove favorite roll ${r.label}`}
                            onClick={() => setFavRolls(removeFavoriteRoll(activeCharacterId, r.id))}
                          >
                            {r.label} ({r.expression}) ×
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                {filteredActions.length === 0 ? (
                  <div className="forge-muted text-sm">No matching quick actions.</div>
                ) : (
                  filteredActions.map((action, idx) => (
                    <button
                      key={action.id}
                      id={`action-row-${action.id}`}
                      type="button"
                      aria-pressed={idx === clampedActionIdx}
                      className={`compendium__row ${idx === clampedActionIdx ? 'is-selected' : ''}`}
                      onMouseEnter={() => setSelectedActionIdx(idx)}
                      onClick={() => runQuickAction(action)}
                    >
                      <div className="forge-row-between gap-2">
                        <strong>{action.label}</strong>
                        <span className="forge-row gap-2">
                          {action.shortcut && <span className="badge">{action.shortcut}</span>}
                          <span className="badge">{action.group}</span>
                        </span>
                      </div>
                    </button>
                  ))
                )}
              </div>
            ) : (
            <div className="compendium__panes">
              <div className="compendium__list" role="region" aria-label="Results">
                {matches.map((item) => (
                  <button
                    key={item.id}
                    id={`cmp-row-${item.id}`}
                    type="button"
                    tabIndex={selected?.id === item.id ? 0 : -1}
                    aria-pressed={selected?.id === item.id}
                    className={`compendium__row ${selected?.id === item.id ? 'is-selected' : ''}`}
                    onClick={() => setSelectedId(item.id)}
                    onContextMenu={(e) => {
                      const items: ContextMenuItem[] = [
                        { key: 'g-cmp', group: item.name },
                        {
                          key: 'select',
                          label: 'View details',
                          onSelect: () => setSelectedId(item.id),
                        },
                        {
                          key: 'add',
                          label: item.category === 'monster' ? 'Add to encounter' : 'Add to sheet',
                          onSelect: () => onAddCompendiumItem(item),
                        },
                      ];
                      if (onCopyAsHomebrew && (item.category === 'monster' || item.category === 'spell' || item.category === 'feature' || item.category === 'feat' || item.category === 'weapon' || item.category === 'armor' || item.category === 'shield' || item.category === 'gear')) {
                        items.push({
                          key: 'copy-hb',
                          label: 'Copy as homebrew…',
                          onSelect: () => onCopyAsHomebrew(item.id),
                        });
                      }
                      items.push({
                        key: 'copy-name',
                        label: 'Copy name',
                        onSelect: () => copyToClipboard(item.name),
                      });
                      items.push({
                        key: 'copy-id',
                        label: 'Copy entity ID',
                        onSelect: () => copyToClipboard(item.id),
                      });
                      contextMenu.openFromEvent(e, `${item.name} actions`, items);
                    }}
                  >
                    <div className="forge-row gap-2">
                      <EntityImage src={item.imageUrl} icon={item.icon ?? defaultIconForEntity(item)} name={item.name} category={item.category} size="thumb" />
                      <strong>{item.name}</strong>
                    </div>
                    {item.fixedBy && item.fixedBy.length > 0 && (
                      <span className="badge badge-fixed" title="An approved fix is applied to this entry">fixed</span>
                    )}
                    <span className="combat-drawer__span-3">
                      {item.category === 'spell'
                        ? `${(item.spellLevel ?? 0) === 0 ? 'Cantrip' : `Lvl ${item.spellLevel}`}`
                        : item.category.toUpperCase()}
                      {' • '}
                      {item.source} • {item.ruleset}
                    </span>
                    {item.alsoIn && item.alsoIn.length > 0 && (
                      <span className="forge-muted text-sm">also in: {item.alsoIn.join(', ')}</span>
                    )}
                    {item.category === 'spell' && (
                      <span className="combat-drawer__div-5">
                        {[item.castingTime, item.range, item.concentration ? 'CONC' : '', item.ritual ? 'RITUAL' : '']
                          .filter(Boolean)
                          .join(' • ')}
                      </span>
                    )}
                  </button>
                ))}
                {matches.length === 0 && <div className="forge-muted text-md">Nothing matches.</div>}
              </div>
              <div className="compendium__detail" aria-label="Details" data-compendium-detail>
                {selected ? (
                  <>
                    <div className="forge-row wrap gap-2 compendium__actions">
                      {selected.category === 'monster' && isPlayerRole ? (
                        <span className="badge" title="Switch to DM role to spawn monsters">DM Only</span>
                      ) : (
                        <>
                          {baseWeaponChoices.length > 1 && chosenBaseWeapon && (
                            <select
                              aria-label="Base weapon"
                              className="select"
                              value={chosenBaseWeapon.id}
                              onChange={(e) => setBaseWeaponId(e.target.value)}
                            >
                              {baseWeaponChoices.map((w) => (
                                <option key={w.id} value={w.id}>
                                  {w.name}
                                </option>
                              ))}
                            </select>
                          )}
                          <button
                            type="button"
                            className={`btn ${ownedSet.has(selected.name.toLowerCase()) ? '' : 'btn-primary'}`}
                            onClick={() => {
                              const toAdd =
                                baseWeaponChoices.length > 1 && chosenBaseWeapon
                                  ? applyBaseWeaponToMagicItem(selected, chosenBaseWeapon)
                                  : selected;
                              onAddCompendiumItem(toAdd);
                              if (categoryFilter !== 'spell') {
                                onClose();
                              }
                            }}
                          >
                            {selected.category === 'monster'
                              ? '+ Encounter'
                              : ownedSet.has(selected.name.toLowerCase())
                                ? 'On Sheet ✓ (+1)'
                                : '+ Sheet'}
                          </button>
                        </>
                      )}
                      {onCopyAsHomebrew && ['monster', 'spell', 'weapon', 'armor', 'shield', 'gear', 'feat', 'feature'].includes(selected.category) && (
                        <button type="button" className="btn text-sm" title="Open a copy in the Homebrew Builder" onClick={() => onCopyAsHomebrew(selected.id)}>
                          Copy as homebrew
                        </button>
                      )}
                      {fixApi && (
                        <button type="button" className="btn text-sm fix-report-btn" title="Report a mistake or propose a fix" onClick={() => setFixTargetId(selected.id)}>
                          Report / fix
                        </button>
                      )}
                    </div>
                    <EntityDetail entity={selected} />
                  </>
                ) : (
                  <div className="forge-muted text-md">Pick an entry to read it here.</div>
                )}
              </div>
            </div>
            )}
          </div>
        )}

        {section === 'content' && tab === 'packs' && (
          <div className="combat-drawer__div-6">
            {packApi && <PacksPanel api={packApi} />}
            <div className="forge-row-between combat-drawer__row-between">
              <span>All built-in SRD 5.1 / 2024 SRD 5.2 &amp; Repo content packs are automatically pre-installed.</span>
              <div className="forge-row gap-2 wrap">
                {free5eCount > 0 && (
                  <span className="badge tabular">Free5e: {free5eCount} items ✓</span>
                )}
                {onSyncFree5ePack && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={free5eSyncing}
                    onClick={async () => {
                      try {
                        await onSyncFree5ePack();
                        setSection('compendium');
                        setTab('search');
                      } catch {
                        // error is logged/toasted by the sync handler
                      }
                    }}
                    title="Pull native Markdown spells, feats, and gear directly from github.com/Solopass/free5e (CC-BY-4.0)"
                  >
                    {free5eSyncing
                      ? 'Syncing Solopass/free5e...'
                      : free5eCount > 0
                        ? 'Re-sync Free5e'
                        : 'Sync Free5e (Solopass/free5e)'}
                  </button>
                )}
                <button
                  type="button"
                  className="btn"
                  onClick={async () => {
                    try {
                      for (const p of BUILTIN_CONTENT_PACKS) {
                        await onInstallContentPack(p.id);
                      }
                      setSection('compendium');
                      setTab('search');
                    } catch {
                      // error is logged/toasted by the install handler
                    }
                  }}
                >
                  Re-sync All
                </button>
              </div>
            </div>
            {BUILTIN_CONTENT_PACKS.map((pack) => (
              <div
                key={pack.id}
                className="card combat-drawer__card"
              >
                <div>
                  <strong>{pack.name}</strong>{' '}
                  <span className="combat-drawer__span-4">
                    [{pack.ruleset.toUpperCase()} • {pack.entities.length} items]
                  </span>
                  <div className="combat-drawer__div-7">{pack.description}</div>
                </div>
                <span className="badge combat-drawer__badge">
                  Installed ✓
                </span>
              </div>
            ))}
          </div>
        )}

        {tab === 'dupes' && allEntities && onResolveDuplicate && onUndoDuplicate && (
          <DuplicatesReview
            entities={allEntities}
            priority={sourcePriority ?? DEFAULT_SOURCE_PRIORITY}
            decisions={dupDecisions ?? []}
            onResolve={onResolveDuplicate}
            onUndo={onUndoDuplicate}
          />
        )}

        {tab === 'fixes' && fixApi && !fixTarget && <ContentFixesReview api={fixApi} />}
        {tab === 'lists' && spellListApi && <SpellListEditor api={spellListApi} />}
        {tab === 'gaps' && fixApi && packApi && !fixTarget && (
          <PackGapsPanel fixApi={fixApi} packs={packApi.packs} onReportFix={(id) => setFixTargetId(id)} />
        )}

        {tab === 'pdf' && (
          <div className="combat-drawer__div-6">
            <div className="combat-drawer__div-7">
              Upload a character sheet PDF exported from <strong>D&amp;D Beyond</strong> (<em>Export to PDF</em>). Extracts character name, species, classes/levels, ability scores, HP, AC, saves, skills, weapons, and spells locally in your browser:
            </div>
            <input
              type="file"
              accept=".pdf,application/pdf"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  await onImportDdbPdf(file);
                  onClose();
                } catch {
                  // error is logged/toasted by the importer handler
                } finally {
                  e.target.value = '';
                }
              }}
              className="combat-drawer__input-13"
            />
          </div>
        )}

        {tab === 'markdown' && (
          <div>
            <textarea
              autoFocus
              rows={7}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={`### Owlbear
Armor Class: 13
Hit Points: 59
16 (+3) 12 (+1) 17 (+3) 3 (-4) 12 (+1) 7 (-2)
Claws. +7 to hit, 2d8 + 5 slashing damage`}
              className="combat-drawer__textarea"
            />
            <div className="combat-drawer__div-8">
              <button
                type="button"
                className="btn btn-primary"
                onClick={async () => {
                  if (!pasteText.trim()) return;
                  try {
                    await onImportHomebrew(pasteText);
                    setPasteText('');
                    onClose();
                  } catch {
                    // error is logged/toasted by the importer handler
                  }
                }}
              >
                Parse &amp; Add
              </button>
            </div>
          </div>
        )}

        {tab === 'json' && (
          <div>
            <input
              type="file"
              accept=".json,.csv,.tsv,.md,.markdown,.txt"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const text = await file.text();
                  await onImportJsonText(text, file.name);
                  onClose();
                } catch {
                  // error is logged/toasted by the importer handler
                } finally {
                  e.target.value = '';
                }
              }}
              className="combat-drawer__input-13"
            />
            <div className="combat-drawer__div-9">
              Supports Sidereroll backup bundles, batch JSON, 5e.tools JSON datasets (<code>spell</code>, <code>item</code>, <code>feat</code>, <code>monster</code>), Markdown pages and simple CSV tables (gear, weapons, armor, spells). Anything auto-fixed or rejected is listed before you confirm.
            </div>
          </div>
        )}
    </ModalDialog>
  );
}

