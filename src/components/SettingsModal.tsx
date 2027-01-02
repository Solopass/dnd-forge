import { UI_SIZE_DEFAULT, UI_SIZE_MAX, UI_SIZE_MIN, readUiSize, writeUiSize } from '../lib/ui-size';
import { readBreakdownAudience, writeBreakdownAudience, type BreakdownAudience } from '../lib/breakdown-audience';
import { useEffect, useState } from 'react';
import { isSoundEnabled, playTableSound, setSoundEnabled } from '../engine/sound';
import {
  getCustomInitiativeSoundUrl,
  isSafeAudioUrl,
  setCustomInitiativeSoundUrl,
  tabletopSoundboard,
} from '../engine/soundboard';
import { applyUiMode, readStoredUiMode, UiMode } from '../engine/ui-mode';
import { getStoredGithubPat, setStoredGithubPat } from '../engine/campaign-repo-sync';
import { DEFAULT_SOURCE_PRIORITY, SOURCE_TIER_LABELS, type SourceTier } from '../engine/compendium-dedupe';
import { moveSourceTier } from '../storage/source-priority';
import { ModalDialog } from './ModalDialog';
import { BackupSettings, type BackupControls } from './BackupSettings';
import { LegalNotice } from './LegalNotice';

type SchemeChoice = 'system' | 'light' | 'dark';

export type SettingsSection =
  | 'layout'
  | 'sheet-size'
  | 'source-priority'
  | 'theme-layout'
  | 'ruleset'
  | 'appearance'
  | 'export'
  | 'sound'
  | 'sync'
  | 'about';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Optional section key to scroll to and briefly highlight when opening. */
  initialSection?: SettingsSection | null;
  uiMode?: UiMode;
  onChangeUiMode?: (mode: UiMode) => void;
  /** DM role always uses DM Studio, so the layout choice only applies to the Player view. */
  layoutsLocked?: boolean;
  rulesetPresetLabel?: string;
  onOpenRulesetModal?: () => void;
  activeThemeName?: string;
  /** Light / Dark / System picked: the app switches to a theme of that scheme. */
  onPickScheme?: (scheme: 'light' | 'dark') => void;
  onOpenThemeStudio?: () => void;
  onExportBackup: () => Promise<void>;
  onExportEncryptedBackup?: (passphrase: string) => Promise<void>;
  onImportBackup?: (file: File) => Promise<void>;
  /** When given, a Backups section is shown (and the plain Restore button is replaced by its merge/replace choice). */
  backup?: BackupControls;
  onExportActiveCharacter: () => void;
  /** Opens the Print dialog. */
  onOpenPrint: () => void;
  onLog?: (message: string, tone?: 'info' | 'warn') => void;
  /** Which source's copy is shown when the same entry exists in several (first = shown). */
  sourcePriority?: SourceTier[];
  onChangeSourcePriority?: (next: SourceTier[]) => void;
  /** Opens Content & packs (imports, packs, fixes). */
  onOpenContentPacks?: () => void;
  /** Shows the first-run welcome again. */
  onShowWelcome?: () => void;
  /** Optional visual dice tray overlay toggle. */
  diceTrayEnabled?: boolean;
  onToggleDiceTray?: () => void;
  /** Optional "What Can I Do?" turn assistant banner toggle (defaults to off). */
  turnAssistantEnabled?: boolean;
  onToggleTurnAssistant?: () => void;
}

function readStoredScheme(): SchemeChoice {
  try {
    const val = localStorage.getItem('color-scheme');
    if (val === 'light' || val === 'dark') return val;
  } catch {
    // ignore
  }
  return 'system';
}

function readStoredContrast(): boolean {
  try {
    return localStorage.getItem('dnd-forge-contrast') === 'high';
  } catch {
    return false;
  }
}

/** Sheet size, 80 to 120 %: zooms the sheet panels (not the battlemap, dialogs, top bar or touch screens). */
function UiSizeCard({ highlighted = false }: { highlighted?: boolean }) {
  const [size, setSize] = useState(readUiSize);
  return (
    <div
      className={`card forge-stack${highlighted ? ' settings-section-highlight' : ''}`}
      data-settings-section="sheet-size"
    >
      <div className="card-header">
        <div className="forge-section-label">SHEET SIZE</div>
        <span className="badge tabular">{size}%</span>
      </div>
      <div className="forge-row gap-2">
        <input
          type="range"
          aria-label="Sheet size"
          min={UI_SIZE_MIN}
          max={UI_SIZE_MAX}
          step={5}
          value={size}
          onChange={(e) => setSize(writeUiSize(Number(e.target.value)))}
        />
        <button type="button" className="btn btn-sm" disabled={size === UI_SIZE_DEFAULT} onClick={() => setSize(writeUiSize(UI_SIZE_DEFAULT))}>
          Reset
        </button>
      </div>
      <div className="forge-muted">
        Makes the character sheet and DM panels smaller or larger on a computer with a mouse. The battlemap, dialogs and touch screens stay as they are.
      </div>
    </div>
  );
}

export function SettingsModal({
  isOpen,
  onClose,
  initialSection = null,
  uiMode,
  onChangeUiMode,
  layoutsLocked = false,
  rulesetPresetLabel,
  onOpenRulesetModal,
  activeThemeName,
  onPickScheme,
  onOpenThemeStudio,
  onExportBackup,
  onExportEncryptedBackup,
  onImportBackup,
  backup,
  onExportActiveCharacter,
  onOpenPrint,
  onLog,
  sourcePriority,
  onChangeSourcePriority,
  onOpenContentPacks,
  onShowWelcome,
  diceTrayEnabled,
  onToggleDiceTray,
  turnAssistantEnabled,
  onToggleTurnAssistant,
}: SettingsModalProps) {
  const [scheme, setScheme] = useState<SchemeChoice>(readStoredScheme);
  const [localUiMode, setLocalUiMode] = useState<UiMode>(readStoredUiMode);
  const effectiveUiMode = uiMode ?? localUiMode;
  const setUiMode = (next: UiMode) => {
    setLocalUiMode(next);
    applyUiMode(next);
    onChangeUiMode?.(next);
  };
  const [highContrast, setHighContrast] = useState<boolean>(readStoredContrast);
  const [soundOn, setSoundOn] = useState<boolean>(isSoundEnabled);
  const [githubPat, setGithubPat] = useState<string>(getStoredGithubPat);
  const [patSavedNotice, setPatSavedNotice] = useState(false);
  const [initiativeSfxUrl, setInitiativeSfxUrl] = useState<string>(getCustomInitiativeSoundUrl);
  const [sfxSavedNotice, setSfxSavedNotice] = useState(false);
  const [sfxUrlError, setSfxUrlError] = useState<string | null>(null);
  const [encryptOpen, setEncryptOpen] = useState(false);
  const [encryptPassphrase, setEncryptPassphrase] = useState('');
  const [encryptError, setEncryptError] = useState<string | null>(null);
  const [encrypting, setEncrypting] = useState(false);
  useEffect(() => {
    if (!isOpen) {
      setPatSavedNotice(false);
      setSfxSavedNotice(false);
      setSfxUrlError(null);
      setEncryptOpen(false);
      setEncryptPassphrase('');
      setEncryptError(null);
      setEncrypting(false);
    }
  }, [isOpen]);
  const [audience, setAudience] = useState<BreakdownAudience>(() => readBreakdownAudience());
  const [systemIsDark, setSystemIsDark] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)').matches : true
  );

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onMqChange = (e: MediaQueryListEvent) => setSystemIsDark(e.matches);
    mq.addEventListener('change', onMqChange);

    const onStorage = (e: StorageEvent) => {
      if (e.key === 'color-scheme') {
        const next = readStoredScheme();
        setScheme(next);
        const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
        if (meta) meta.content = next === 'system' ? 'light dark' : next;
      }
      if (e.key === 'dnd-forge-contrast') {
        const hc = readStoredContrast();
        setHighContrast(hc);
        if (hc) document.documentElement.dataset.contrast = 'high';
        else delete document.documentElement.dataset.contrast;
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      mq.removeEventListener('change', onMqChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const [highlightedSection, setHighlightedSection] = useState<SettingsSection | null>(null);

  useEffect(() => {
    if (!isOpen || !initialSection) {
      setHighlightedSection(null);
      return;
    }
    setHighlightedSection(initialSection);
    const frame = requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>(`[data-settings-section="${initialSection}"]`);
      if (target && typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ block: 'nearest' });
      }
    });
    const timer = window.setTimeout(() => {
      setHighlightedSection((prev) => (prev === initialSection ? null : prev));
    }, 1800);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [isOpen, initialSection]);

  const sectionClass = (section: SettingsSection) =>
    `card forge-stack${highlightedSection === section ? ' settings-section-highlight' : ''}`;

  const applyScheme = (next: SchemeChoice) => {
    setScheme(next);
    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (meta) meta.content = next === 'system' ? 'light dark' : next;
    // the theme sets every colour, so the choice only shows by switching to a theme of that scheme
    onPickScheme?.(next === 'system' ? (systemIsDark ? 'dark' : 'light') : next);
    try {
      if (next === 'system') localStorage.removeItem('color-scheme');
      else localStorage.setItem('color-scheme', next);
    } catch (err) {
      onLog?.(`Could not save color scheme preference: ${err instanceof Error ? err.message : String(err)}`, 'warn');
    }
  };

  const toggleHighContrast = () => {
    const next = !highContrast;
    setHighContrast(next);
    if (next) document.documentElement.dataset.contrast = 'high';
    else delete document.documentElement.dataset.contrast;
    try {
      if (next) localStorage.setItem('dnd-forge-contrast', 'high');
      else localStorage.removeItem('dnd-forge-contrast');
    } catch (err) {
      onLog?.(`Could not save contrast preference: ${err instanceof Error ? err.message : String(err)}`, 'warn');
    }
  };

  return (
    <ModalDialog isOpen={isOpen} onClose={onClose} title="Appearance, Print & Backup Settings">
      <div className="forge-stack">
        {(onOpenContentPacks || onShowWelcome) && (
          <div className="card forge-row wrap gap-2">
            {onOpenContentPacks && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  onClose();
                  onOpenContentPacks();
                }}
              >
                Content &amp; packs…
              </button>
            )}
            {onShowWelcome && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  onClose();
                  onShowWelcome();
                }}
              >
                Show the welcome again
              </button>
            )}
          </div>
        )}
        <div className={sectionClass('layout')} data-settings-section="layout">
          <div className="card-header">
            <div className="forge-section-label">INTERFACE LAYOUT</div>
            <span className="badge">{effectiveUiMode === 'classic' ? 'D&D Beyond Classic' : 'Unified Command'}</span>
          </div>
          <div className="pill-row">
            <button
              type="button"
              className={`pill ${effectiveUiMode === 'classic' ? 'active' : ''}`}
              onClick={() => setUiMode('classic')}
            >
              D&amp;D Beyond Classic (Default)
            </button>
            <button
              type="button"
              className={`pill ${effectiveUiMode === 'unified' ? 'active' : ''}`}
              onClick={() => setUiMode('unified')}
            >
              Unified Command Studio
            </button>
          </div>
          {layoutsLocked && (
            <div className="forge-muted">
              Applies to Player view (you can pre-select your Player layout here before switching back to Player).
            </div>
          )}
          <div className="forge-muted">
            Classic mimics the familiar D&amp;D Beyond character sheet with modal DM/VTT tools. Unified embeds DM Studio &amp; Tactical VTT directly in the main canvas with a left workspace rail.
          </div>
        </div>

        <UiSizeCard highlighted={highlightedSection === 'sheet-size'} />

        {sourcePriority && onChangeSourcePriority && (
          <div className={sectionClass('source-priority')} data-settings-section="source-priority">
            <div className="card-header">
              <div className="forge-section-label">DUPLICATE SOURCE PRIORITY</div>
            </div>
            <div className="forge-muted">
              When the same spell, monster or item exists in several sources, the highest one here is shown and the others are folded into it (listed as &quot;also in&quot;).
            </div>
            <ol className="forge-stack" aria-label="Source priority, highest first">
              {sourcePriority.map((tier, i) => (
                <li key={tier} className="forge-row-between gap-2">
                  <span>
                    <span className="tabular">{i + 1}.</span> {SOURCE_TIER_LABELS[tier]}
                  </span>
                  <span className="forge-row gap-2">
                    <button
                      type="button"
                      className="btn"
                      aria-label={`Move ${SOURCE_TIER_LABELS[tier]} up`}
                      disabled={i === 0}
                      onClick={() => onChangeSourcePriority(moveSourceTier(sourcePriority, tier, -1))}
                    >
                      Up
                    </button>
                    <button
                      type="button"
                      className="btn"
                      aria-label={`Move ${SOURCE_TIER_LABELS[tier]} down`}
                      disabled={i === sourcePriority.length - 1}
                      onClick={() => onChangeSourcePriority(moveSourceTier(sourcePriority, tier, 1))}
                    >
                      Down
                    </button>
                  </span>
                </li>
              ))}
            </ol>
            <button
              type="button"
              className="btn"
              onClick={() => onChangeSourcePriority([...DEFAULT_SOURCE_PRIORITY])}
            >
              Reset to default
            </button>
          </div>
        )}

        {onOpenThemeStudio && (
          <div className={sectionClass('theme-layout')} data-settings-section="theme-layout">
            <div className="card-header">
              <div className="forge-section-label">THEME STUDIO &amp; MODULAR LAYOUTS</div>
              <span className="badge">{activeThemeName ?? 'Obsidian Forge'}</span>
            </div>
            <div className="forge-row-between wrap gap-3">
              <div className="forge-muted" style={{ flex: 1, minWidth: 220 }}>
                Choose from 8 built-in themes, build custom colors/fonts/surfaces with live WCAG contrast checks, or share your Theme + Layout setup.
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  onClose();
                  onOpenThemeStudio();
                }}
              >
                Open Theme Studio...
              </button>
            </div>
          </div>
        )}

        {onOpenRulesetModal && (
          <div className={sectionClass('ruleset')} data-settings-section="ruleset">
            <div className="card-header">
              <div className="forge-section-label">RULESET &amp; HOUSE RULES</div>
              <span className="badge">{rulesetPresetLabel ?? '2024 Revised'}</span>
            </div>
            <div className="forge-row-between wrap gap-3">
              <div className="forge-muted" style={{ flex: 1, minWidth: 220 }}>
                Compare 2014 vs 2024 rules (Exhaustion, Healing Potions, Weapon Mastery, Surprise, Flanking, Crits) or mix &amp; match your own custom ruleset.
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  onClose();
                  onOpenRulesetModal();
                }}
              >
                Customize Ruleset...
              </button>
            </div>
          </div>
        )}

        <div className={sectionClass('appearance')} data-settings-section="appearance">
          <div className="card-header">
            <div className="forge-section-label">COLOR THEME &amp; ACCESSIBILITY</div>
          </div>
          <div className="pill-row">
            <button
              type="button"
              className={`pill ${scheme === 'system' ? 'active' : ''}`}
              onClick={() => applyScheme('system')}
            >
              System (Currently {systemIsDark ? 'Dark' : 'Light'})
            </button>
            <button
              type="button"
              className={`pill ${scheme === 'light' ? 'active' : ''}`}
              onClick={() => applyScheme('light')}
            >
              Light
            </button>
            <button
              type="button"
              className={`pill ${scheme === 'dark' ? 'active' : ''}`}
              onClick={() => applyScheme('dark')}
            >
              Dark
            </button>
          </div>
          <div className="forge-muted text-sm">
            Light switches to the Parchment Grimoire theme and Dark to Obsidian Forge, unless your theme already is that kind. Pick any other theme in the Theme Studio.
          </div>
          <div className="forge-row-between">
            <div>
              <strong>High Contrast Borders &amp; Labels</strong>
              <div className="forge-muted">Strengthens card borders and secondary text contrast.</div>
            </div>
            <button
              type="button"
              className={`pill ${highContrast ? 'active' : ''}`}
              aria-pressed={highContrast}
              onClick={toggleHighContrast}
            >
              {highContrast ? 'Enabled' : 'Disabled'}
            </button>
          </div>
          <div className="forge-row-between">
            <div>
              <strong>Dice Roll Sound Effects</strong>
              <div className="forge-muted">Plays a subtle synthesized chime on rolls, crits, and heals.</div>
            </div>
            <button
              type="button"
              className={`pill ${soundOn ? 'active' : ''}`}
              aria-pressed={soundOn}
              onClick={() => {
                const next = !soundOn;
                setSoundOn(next);
                setSoundEnabled(next);
                if (next) playTableSound('roll', true);
              }}
            >
              {soundOn ? 'Enabled' : 'Muted'}
            </button>
          </div>
          <div className="forge-row-between">
            <div>
              <strong>Visual Dice Tray</strong>
              <div className="forge-muted">Shows a brief animated die overlay whenever a roll card is logged.</div>
            </div>
            <button
              type="button"
              className={`pill ${diceTrayEnabled ? 'active' : ''}`}
              aria-pressed={Boolean(diceTrayEnabled)}
              onClick={onToggleDiceTray}
              disabled={!onToggleDiceTray}
            >
              {diceTrayEnabled ? 'Enabled' : 'Disabled'}
            </button>
          </div>
          <div className="forge-row-between">
            <div>
              <strong>Turn Assistant (What Can I Do?)</strong>
              <div className="forge-muted">Shows legal Action, Bonus Action, and Reaction chips plus Concentration warnings. Off by default.</div>
            </div>
            <button
              type="button"
              className={`pill ${turnAssistantEnabled ? 'active' : ''}`}
              aria-pressed={Boolean(turnAssistantEnabled)}
              onClick={onToggleTurnAssistant}
              disabled={!onToggleTurnAssistant}
            >
              {turnAssistantEnabled ? 'Enabled' : 'Disabled'}
            </button>
          </div>
          <fieldset className="forge-stack settings-audience">
            <legend><strong>Show where my roll bonuses come from to</strong></legend>
            <div className="forge-muted">Adds one line under your roll cards ("+7 = DEX 4, Proficiency bonus +3"). Off for everyone by default. Applies to this browser only.</div>
            <div className="forge-row wrap gap-2">
              {([['me', 'Me'], ['dm', 'DM'], ['players', 'Other players']] as const).map(([key, label]) => (
                <label key={key} className="forge-row gap-1">
                  <input
                    type="checkbox"
                    checked={audience[key]}
                    onChange={(e) => {
                      const next = { ...audience, [key]: e.target.checked };
                      setAudience(next);
                      writeBreakdownAudience(next);
                    }}
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        <div className={sectionClass('export')} data-settings-section="export">
          <div className="card-header">
            <div className="forge-section-label">PRINT &amp; DATA EXPORT</div>
          </div>
          <div className="forge-row wrap">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                onClose();
                onOpenPrint();
              }}
            >
              Print / Save as PDF…
            </button>
            <button
              type="button"
              className="btn"
              onClick={onExportActiveCharacter}
            >
              Export Active Character (.json)
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void onExportBackup()}
            >
              Export Full Backup (.json)
            </button>
            {onExportEncryptedBackup && (
              <button
                type="button"
                className="btn"
                aria-expanded={encryptOpen}
                onClick={() => {
                  setEncryptOpen((v) => !v);
                  setEncryptError(null);
                }}
              >
                Export Encrypted Backup…
              </button>
            )}
            {onImportBackup && !backup && (
              <label className="btn clickable">
                Restore Backup (.json)
                <input
                  type="file"
                  accept=".json,application/json"
                  className="is-hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void onImportBackup(file);
                    e.target.value = '';
                  }}
                />
              </label>
            )}
          </div>
          {onExportEncryptedBackup && encryptOpen && (
            <div className="forge-row wrap gap-2">
              <input
                type="password"
                className="forge-input"
                aria-label="Encryption passphrase"
                placeholder="Passphrase (min 4 chars)"
                value={encryptPassphrase}
                onChange={(e) => {
                  setEncryptPassphrase(e.target.value);
                  setEncryptError(null);
                }}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={encrypting}
                onClick={() => {
                  if (encrypting) return;
                  setEncrypting(true);
                  void onExportEncryptedBackup(encryptPassphrase).then(
                    () => {
                      setEncryptPassphrase('');
                      setEncryptOpen(false);
                      setEncryptError(null);
                    },
                    (err: unknown) => {
                      setEncryptError(err instanceof Error ? err.message : 'Encryption failed.');
                    }
                  ).finally(() => {
                    setEncrypting(false);
                  });
                }}
              >
                {encrypting ? 'Encrypting…' : 'Download Encrypted'}
              </button>
              {encryptError && (
                <span className="forge-muted text-sm" role="alert">
                  {encryptError}
                </span>
              )}
            </div>
          )}
          <div className="forge-muted">
            All characters, custom maps, homebrew entries, and encounters are saved offline in your browser IndexedDB.
          </div>
        </div>

        {backup && <BackupSettings controls={backup} />}

        <div className={sectionClass('sound')} data-settings-section="sound">
          <div className="card-header">
            <div className="forge-section-label">INITIATIVE ALERT SOUND (OPTIONAL)</div>
          </div>
          <div className="forge-muted text-md">
            Optional audio URL (<code>.mp3</code>, <code>.wav</code>, <code>.ogg</code>) played on all connected players&apos; browsers when the DM clicks <strong>Start combat</strong>. Leave blank to use the built-in horn fanfare.
          </div>
          <div className="forge-row gap-2 wrap">
            <input
              type="text"
              className="forge-input"
              style={{ flex: '1 1 200px' }}
              placeholder="https://... or ./sounds/roll-initiative.mp3"
              value={initiativeSfxUrl}
              onChange={(e) => {
                setInitiativeSfxUrl(e.target.value);
                setSfxSavedNotice(false);
                setSfxUrlError(null);
              }}
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                const ok = setCustomInitiativeSoundUrl(initiativeSfxUrl.trim());
                setSfxSavedNotice(ok);
                if (!ok) {
                  setSfxUrlError('Use an https://, http://, ./ relative, blob:, or data:audio/ URL.');
                } else {
                  setSfxUrlError(null);
                }
              }}
            >
              {sfxSavedNotice ? 'Saved ✓' : 'Save URL'}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (initiativeSfxUrl.trim() && !isSafeAudioUrl(initiativeSfxUrl)) {
                  setSfxUrlError('Use an https://, http://, ./ relative, blob:, or data:audio/ URL.');
                  return;
                }
                setSfxUrlError(null);
                tabletopSoundboard.playInitiativeAlertSound(initiativeSfxUrl || undefined);
              }}
            >
              Test Sound
            </button>
          </div>
          {sfxUrlError && <div role="alert" className="forge-muted text-sm">{sfxUrlError}</div>}
        </div>

        <div className={sectionClass('sync')} data-settings-section="sync">
          <div className="card-header">
            <div className="forge-section-label">GITHUB CAMPAIGN REPO SYNC (OPTIONAL)</div>
          </div>
          <div className="forge-muted text-md">
            Optional fine-grained Personal Access Token (Contents: Read &amp; Write) for syncing private campaign repos or pushing characters directly from GitHub Pages. Stored <strong>only</strong> in this browser&apos;s <code>localStorage</code>.
          </div>
          <div className="forge-row gap-2">
            <input
              type="password"
              className="forge-input flex-1"
              placeholder="github_pat_..."
              value={githubPat}
              onChange={(e) => {
                setGithubPat(e.target.value);
                setPatSavedNotice(false);
              }}
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setStoredGithubPat(githubPat);
                setPatSavedNotice(true);
              }}
            >
              {patSavedNotice ? 'Saved ✓' : 'Save Token'}
            </button>
            {githubPat && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setGithubPat('');
                  setStoredGithubPat('');
                  setPatSavedNotice(false);
                }}
              >
                Clear
              </button>
            )}
          </div>
        </div>

        <div className={sectionClass('about')} data-settings-section="about">
          <div className="card-header">
            <div className="forge-section-label">ABOUT &amp; LICENSING</div>
          </div>
          <LegalNotice />
        </div>
      </div>
    </ModalDialog>
  );
}
