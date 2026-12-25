import { FormEvent, ReactNode, useState } from 'react';
import { CampaignPacksPanel, type CampaignPacksApi } from './CampaignPacksPanel';
import { ClockTab } from './dm-hub/ClockTab';
import { LootTab } from './dm-hub/LootTab';
import { ImprovTab } from './dm-hub/ImprovTab';
import { DmScreenTab } from './dm-hub/DmScreenTab';
import { XpTab } from './dm-hub/XpTab';
import { SoundboardTab } from './dm-hub/SoundboardTab';
import {
  exportCampaignToMarkdown,
  formatWorldClock,
  ShopItem,
} from '../engine/dm-tools';
import { evaluateEncounterDifficulty } from '../engine/encounter-math';
import { computeCharacterSheet } from '../engine/rules-math';
import { GeneratedEncounter } from '../engine/improv';
import { buildCampaignPackTemplate, parseRepoSlug } from '../engine/campaign-repo-sync';
import {
  CampaignCategory,
  CampaignEntry,
  CampaignRecord,
  DowntimeProject,
  ExternalRepoConfig,
  SharedHandoutPayload,
  WorldMapPin,
} from '../types/campaign';
import { RawCharacterState } from '../types/character';
import { CombatEncounterState } from '../types/combat';
import { pickImage } from '../lib/image-upload';

export type DmHubTab =
  | 'party'
  | 'binder'
  | 'clock'
  | 'loot'
  | 'dmscreen'
  | 'xp'
  | 'improv'
  | 'worldmap'
  | 'soundboard'
  | 'tools';

interface DmHubModalProps {
  /** Rollable tables and card decks (built once in app/panels.tsx). */
  tableToolsNode?: ReactNode;
  campaignPacksApi?: CampaignPacksApi;
  activeTab?: DmHubTab;
  onTabChange?: (tab: DmHubTab) => void;
  onOpenCharacterSheet?: (characterId: string) => void;
  campaign: CampaignRecord;
  campaignList: CampaignRecord[];
  characterList: RawCharacterState[];
  activeCharacterName: string;
  activeCharacterGp: number;
  encounter: CombatEncounterState;
  onCreateCampaign: (name: string, setting: string) => Promise<void>;
  onDeleteCampaign: (id: string) => Promise<void>;
  onUpsertEntry: (entry: Omit<CampaignEntry, 'updatedAt'>) => void;
  onDeleteEntry: (entryId: string) => void;
  onAdvanceClock: (deltaMinutes: number) => void;
  onAddTimer: (label: string, minutes: number) => void;
  onSetWeather: (weather: string) => void;
  onAddPartyLoot: (gp: number, items: string[]) => void;
  onDistributeGold: (totalGp: number) => Promise<void>;
  onBuyShopItem: (item: ShopItem, chargeGold: boolean) => boolean;
  onAwardXp: (totalXp: number) => Promise<void>;
  onMilestoneLevelUp: () => Promise<void>;
  onRollExpression: (label: string, expr: string) => void;
  activeSharedHandout?: SharedHandoutPayload | null;
  onShareHandout?: (entry: CampaignEntry) => void;
  onHideHandout?: () => void;
  onSetWorldMapImage?: (url: string | undefined) => void;
  onUpsertWorldMapPin?: (pin: WorldMapPin) => void;
  onDeleteWorldMapPin?: (pinId: string) => void;
  onSpawnImprovEncounter?: (enc: GeneratedEncounter) => void;
  onPrintPacket?: () => void;
  onAssignLootToCharacter?: (itemName: string, characterId: string) => Promise<void>;
  onUpsertDowntime?: (project: DowntimeProject) => void;
  onAdvanceDowntime?: (deltaDays: number) => void;
  onDeleteDowntime?: (projectId: string) => void;
  onSyncCampaignRepo?: (config?: ExternalRepoConfig) => Promise<void>;
  onPushCampaignRepo?: (config?: ExternalRepoConfig) => Promise<void>;
  onPromptPartyRoll?: (label: string, kind: 'check' | 'save', abilityOrSkill: string, dc?: number) => void;
}

const CATEGORIES: Array<{ key: 'all' | CampaignCategory; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'session', label: 'Sessions' },
  { key: 'npc', label: 'NPCs' },
  { key: 'location', label: 'Locations' },
  { key: 'quest', label: 'Quests' },
  { key: 'faction', label: 'Factions' },
  { key: 'handout', label: 'Handouts' },
];

export function DmHubModal({
  tableToolsNode,
  campaignPacksApi,
  activeTab: activeTabProp,
  onTabChange,
  onOpenCharacterSheet,
  campaign,
  campaignList,
  characterList,
  activeCharacterName,
  activeCharacterGp,
  encounter,
  onCreateCampaign,
  onDeleteCampaign,
  onUpsertEntry,
  onDeleteEntry,
  onAdvanceClock,
  onAddTimer,
  onSetWeather,
  onAddPartyLoot,
  onDistributeGold,
  onBuyShopItem,
  onAwardXp,
  onMilestoneLevelUp,
  onRollExpression,
  activeSharedHandout,
  onShareHandout,
  onHideHandout,
  onSetWorldMapImage,
  onUpsertWorldMapPin,
  onDeleteWorldMapPin,
  onSpawnImprovEncounter,
  onPrintPacket,
  onAssignLootToCharacter,
  onUpsertDowntime,
  onAdvanceDowntime,
  onDeleteDowntime,
  onSyncCampaignRepo,
  onPushCampaignRepo,
  onPromptPartyRoll,
}: DmHubModalProps) {
  const [internalTab, setInternalTab] = useState<DmHubTab>('party');
  const tab = activeTabProp ?? internalTab;
  const setTab = (next: DmHubTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };
  const [promptDc, setPromptDc] = useState('12');

  // Campaign Binder State
  const [newCampName, setNewCampName] = useState('');
  const [catFilter, setCatFilter] = useState<'all' | CampaignCategory>('all');
  const [entrySearch, setEntrySearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [entryCat, setEntryCat] = useState<CampaignCategory>('npc');
  const [entryTitle, setEntryTitle] = useState('');
  const [entrySummary, setEntrySummary] = useState('');
  const [entryBody, setEntryBody] = useState('');
  const [entryImage, setEntryImage] = useState<string | undefined>(undefined);
  const [entryStatus, setEntryStatus] = useState<CampaignEntry['status']>('active');

  // World Map State
  const [pinLabel, setPinLabel] = useState('');
  const [pinKind, setPinKind] = useState<WorldMapPin['kind']>('location');
  const [pinEntryId, setPinEntryId] = useState('');
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);

  const monsterCrs = encounter.combatants
    .filter((c) => c.kind === 'monster')
    .map((c) => c.cr ?? '1');
  const partyLevels = characterList.map((c) => c.classes.reduce((s, cl) => s + cl.level, 0));
  const encDiff = evaluateEncounterDifficulty(partyLevels, monsterCrs);

  const filteredEntries = campaign.entries.filter((e) => {
    if (catFilter !== 'all' && e.category !== catFilter) return false;
    const q = entrySearch.trim().toLowerCase();
    if (!q) return true;
    return `${e.title} ${e.summary} ${e.body} ${e.tags.join(' ')}`.toLowerCase().includes(q);
  });

  const handleSaveEntry = (ev: FormEvent) => {
    ev.preventDefault();
    if (!entryTitle.trim()) return;
    onUpsertEntry({
      id: editingId ?? `entry-${Date.now().toString(36)}`,
      category: entryCat,
      title: entryTitle.trim(),
      summary: entrySummary.trim() || entryTitle.trim(),
      body: entryBody.trim(),
      tags: [],
      status: entryStatus,
      imageDataUrl: entryImage,
    });
    setEditingId(null);
    setEntryTitle('');
    setEntrySummary('');
    setEntryBody('');
    setEntryImage(undefined);
  };

  const dmTabs = [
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
  ] as const;

  // The app header already has the campaign picker, so this bar omits it.
  const renderCampaignBar = () => (
    <div className="card forge-row-between wrap gap-3">
      <div className="forge-row wrap">
        <input
          aria-label="New campaign name"
          type="text"
          className="forge-input dm-hub__input-2"
          value={newCampName}
          onChange={(e) => setNewCampName(e.target.value)}
          placeholder="New campaign name..."
        />
        <button
          type="button"
          className="btn"
          onClick={() => {
            if (!newCampName.trim()) return;
            void onCreateCampaign(newCampName, 'Homebrew');
            setNewCampName('');
          }}
        >
          + New Campaign
        </button>
        {campaignList.length > 1 && (
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => void onDeleteCampaign(campaign.id)}
          >
            Del
          </button>
        )}
      </div>
      <div className="forge-row wrap">
        <span className="tabular forge-muted text-md">
          {formatWorldClock(campaign.clock)} • {campaign.clock.weather}
        </span>
        <button
          type="button"
          className="btn"
          onClick={() => {
            const md = exportCampaignToMarkdown(campaign);
            const blob = new Blob([md], { type: 'text/markdown' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${campaign.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'campaign'}.md`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }}
        >
          Export .md
        </button>
        {onPrintPacket && (
          <button type="button" className="btn" onClick={onPrintPacket}>
            Print Session Packet
          </button>
        )}
      </div>
    </div>
  );

  const hubContent = (
    <div className="forge-stack">

        {tab === 'party' && (
          <div className="forge-stack">
            <div className="card forge-stack">
              <div className="forge-row-between wrap gap-2">
                <span className="forge-section-label mb-0">
                  PARTY CHEAT SHEET ({characterList.length} PCs)
                </span>
                <span className="forge-muted text-sm">
                  Passive Perception, Insight, AC, HP &amp; Spell Save DC at a glance
                </span>
              </div>
              {characterList.length === 0 ? (
                <div className="forge-muted text-md">No player characters saved yet.</div>
              ) : (
                <div className="dm-hub__div">
                  <table className="dm-hub__table">
                    <thead>
                      <tr className="dm-hub__tr">
                        <th className="dm-hub__th">Character</th>
                        <th className="dm-hub__th">AC</th>
                        <th className="dm-hub__th">HP</th>
                        <th className="dm-hub__th">Pass. Perc</th>
                        <th className="dm-hub__th">Pass. Insight</th>
                        <th className="dm-hub__th">Spell DC</th>
                        {onOpenCharacterSheet && <th className="dm-hub__th">Sheet</th>}
                      </tr>
                    </thead>
                    <tbody className="tabular">
                      {characterList.map((pc) => {
                        const resolved = computeCharacterSheet(pc);
                        return (
                          <tr key={pc.id} className="dm-hub__tr-2">
                            <td className="dm-hub__td">
                              <strong>{pc.name}</strong>{' '}
                              <span className="forge-muted text-sm">
                                ({pc.classes.map((c) => `${c.className} ${c.level}`).join('/')})
                              </span>
                            </td>
                            <td className="dm-hub__td">{resolved.ac.final}</td>
                            <td className="dm-hub__td">{resolved.hp.current}/{resolved.hp.max}</td>
                            <td className="dm-hub__td">{resolved.passivePerception}</td>
                            <td className="dm-hub__td">{resolved.passiveInsight}</td>
                            <td className="dm-hub__td">
                              {resolved.spellcasting.primaryAbility ? resolved.spellcasting.saveDc.final : '—'}
                            </td>
                            {onOpenCharacterSheet && (
                              <td className="dm-hub__td">
                                <button
                                  type="button"
                                  className="btn"
                                  onClick={() => onOpenCharacterSheet(pc.id)}
                                >
                                  Open Sheet
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {onPromptPartyRoll && (
              <div className="card forge-stack">
                <div className="forge-row-between wrap gap-2">
                  <span className="forge-section-label mb-0">
                    ONE-CLICK LIVE TABLE ROLL PROMPTS
                  </span>
                  <label className="forge-row gap-2 text-sm">
                    <span className="forge-muted">DC:</span>
                    <input
                      type="number"
                      className="forge-input tabular dm-hub__input-3"
                      value={promptDc}
                      onChange={(e) => setPromptDc(e.target.value)}
                    />
                  </label>
                </div>
                <div className="pill-row">
                  {(
                    [
                      { label: 'Perception Check', kind: 'check', key: 'perception' },
                      { label: 'Stealth Check', kind: 'check', key: 'stealth' },
                      { label: 'Insight Check', kind: 'check', key: 'insight' },
                      { label: 'Investigation Check', kind: 'check', key: 'investigation' },
                      { label: 'CON Save', kind: 'save', key: 'con' },
                      { label: 'DEX Save', kind: 'save', key: 'dex' },
                      { label: 'WIS Save', kind: 'save', key: 'wis' },
                    ] as const
                  ).map((p) => {
                    const dcNum = Number.parseInt(promptDc, 10);
                    return (
                      <button
                        key={p.label}
                        type="button"
                        className="btn"
                        onClick={() =>
                          onPromptPartyRoll(
                            p.label,
                            p.kind,
                            p.key,
                            !Number.isNaN(dcNum) && dcNum > 0 ? dcNum : undefined
                          )
                        }
                      >
                        Prompt: {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {campaignPacksApi && <CampaignPacksPanel api={campaignPacksApi} />}

            {onSyncCampaignRepo && (
              <div className="card forge-stack">
                <div className="forge-row-between wrap gap-2">
                  <span className="forge-section-label mb-0">
                    EXTERNAL GITHUB REPO (<code>campaign-pack.json</code>)
                  </span>
                  {campaign.externalRepo?.lastSyncedAt && (
                    <span className="badge tabular">
                      Synced {new Date(campaign.externalRepo.lastSyncedAt).toLocaleTimeString()}
                    </span>
                  )}
                </div>
                <div className="forge-muted text-md">
                  Link a GitHub repo (<code>owner/repo</code>) for this campaign&apos;s binder entries, custom DLC, and characters. Use Pack Path to keep multiple campaigns in one shared repo.
                </div>
                <form
                  key={`${campaign.id}-${campaign.externalRepo?.lastSyncedAt ?? 'unsynced'}`}
                  className="forge-row wrap gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const fd = new FormData(e.currentTarget);
                    const slug = parseRepoSlug(String(fd.get('repoSlug') || ''));
                    const branch = String(fd.get('repoBranch') || 'main').trim() || 'main';
                    const packPath = String(fd.get('repoPath') || 'campaign-pack.json').trim() || 'campaign-pack.json';
                    if (!slug) return;
                    void onSyncCampaignRepo({ owner: slug.owner, repo: slug.repo, branch, packPath });
                  }}
                >
                  <input
                    name="repoSlug"
                    type="text"
                    className="forge-input dm-hub__input-4"
                    defaultValue={
                      campaign.externalRepo
                        ? `${campaign.externalRepo.owner}/${campaign.externalRepo.repo}`
                        : ''
                    }
                    placeholder="Solopass/dnd-campaign-vault"
                  />
                  <input
                    name="repoBranch"
                    type="text"
                    className="forge-input dm-hub__input-5"
                    defaultValue={campaign.externalRepo?.branch ?? 'main'}
                    placeholder="main"
                  />
                  <input
                    name="repoPath"
                    type="text"
                    className="forge-input dm-hub__input-6"
                    defaultValue={campaign.externalRepo?.packPath ?? 'campaign-pack.json'}
                    placeholder="campaign-pack.json"
                    title="Manifest path inside the repo (e.g. campaign-pack.json or campaigns/strahd/campaign-pack.json)"
                  />
                  <button type="submit" className="btn btn-primary">
                    Sync Repo
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() =>
                      void onSyncCampaignRepo({
                        owner: 'Solopass',
                        repo: 'free5e',
                        branch: 'main',
                      })
                    }
                    title="Pull native Free5e Markdown spells & feats directly from Solopass/free5e"
                  >
                    Sync Solopass/free5e
                  </button>
                  {onPushCampaignRepo && (
                    <button
                      type="button"
                      className="btn"
                      onClick={(e) => {
                        const form = e.currentTarget.closest('form');
                        if (!form) {
                          void onPushCampaignRepo();
                          return;
                        }
                        const fd = new FormData(form);
                        const slug = parseRepoSlug(String(fd.get('repoSlug') || ''));
                        const branch = String(fd.get('repoBranch') || 'main').trim() || 'main';
                        const packPath = String(fd.get('repoPath') || 'campaign-pack.json').trim() || 'campaign-pack.json';
                        if (!slug) {
                          void onPushCampaignRepo();
                          return;
                        }
                        void onPushCampaignRepo({ owner: slug.owner, repo: slug.repo, branch, packPath });
                      }}
                      title="Commit this campaign's binder entries and custom DLC back to GitHub (requires PAT in Settings)"
                    >
                      Push Pack
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      const blob = new Blob([buildCampaignPackTemplate(campaign.name)], {
                        type: 'application/json',
                      });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = 'campaign-pack.json';
                      a.click();
                      setTimeout(() => URL.revokeObjectURL(url), 1000);
                    }}
                  >
                    Template
                  </button>
                </form>
              </div>
            )}
          </div>
        )}

        {tab === 'binder' && (
          <div className="forge-grid-2 dm-hub__grid-2">
            <div className="card forge-stack">
              <div className="forge-row-between">
                <div className="pill-row">
                  {CATEGORIES.map((c) => (
                    <button
                      key={c.key}
                      type="button"
                      className={`pill ${catFilter === c.key ? 'active' : ''}`}
                      onClick={() => setCatFilter(c.key)}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>
              <input
                aria-label="Search campaign binder"
                type="text"
                className="forge-input"
                placeholder="Search NPCs, sessions, locations, quests..."
                value={entrySearch}
                onChange={(e) => setEntrySearch(e.target.value)}
              />
              <section className="dm-accordion" aria-label="Campaign binder entries">
                {filteredEntries.length === 0 ? (
                  <div className="forge-muted">No matching entries in this folder.</div>
                ) : (
                  filteredEntries.map((entry) => (
                    <details key={entry.id} open={entry.pinned}>
                      <summary>
                        <span>
                          [{entry.category.toUpperCase()}] <strong>{entry.title}</strong>{' '}
                          <span className="forge-muted text-sm">
                            — {entry.summary}
                          </span>
                        </span>
                      </summary>
                      <div className="forge-stack dm-hub__stack">
                        {entry.imageDataUrl && (
                          <img
                            src={entry.imageDataUrl}
                            alt={entry.title}
                            className="dm-hub__img"
                          />
                        )}
                        <div className="pre-wrap text-md">
                          {entry.body || entry.summary}
                        </div>
                        <div className="forge-row wrap">
                          {onShareHandout && (
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={() => onShareHandout(entry)}
                            >
                              Show to Players
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn"
                            onClick={() => {
                              setEditingId(entry.id);
                              setEntryCat(entry.category);
                              setEntryTitle(entry.title);
                              setEntrySummary(entry.summary);
                              setEntryBody(entry.body);
                              setEntryImage(entry.imageDataUrl);
                              setEntryStatus(entry.status);
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger"
                            onClick={() => onDeleteEntry(entry.id)}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    </details>
                  ))
                )}
              </section>
            </div>

            <form onSubmit={handleSaveEntry} className="card forge-stack">
              <div className="forge-section-label">
                {editingId ? 'EDIT BINDER ENTRY' : 'NEW BINDER ENTRY'}
              </div>
              <div className="forge-grid-2">
                <label className="forge-field">
                  <span className="forge-label">FOLDER</span>
                  <select
                    className="forge-input"
                    value={entryCat}
                    onChange={(e) => setEntryCat(e.target.value as CampaignCategory)}
                  >
                    <option value="session">Session Recap</option>
                    <option value="npc">NPC</option>
                    <option value="location">Location</option>
                    <option value="quest">Quest</option>
                    <option value="faction">Faction</option>
                    <option value="handout">Player Handout</option>
                  </select>
                </label>
                <label className="forge-field">
                  <span className="forge-label">STATUS</span>
                  <select
                    className="forge-input"
                    value={entryStatus}
                    onChange={(e) => setEntryStatus(e.target.value as CampaignEntry['status'])}
                  >
                    <option value="active">Active</option>
                    <option value="completed">Completed</option>
                    <option value="secret">DM Secret</option>
                  </select>
                </label>
              </div>
              <label className="forge-field">
                <span className="forge-label">TITLE</span>
                <input
                  required
                  type="text"
                  className="forge-input"
                  value={entryTitle}
                  onChange={(e) => setEntryTitle(e.target.value)}
                  placeholder="Captain Vane, Harbor Tavern..."
                />
              </label>
              <label className="forge-field">
                <span className="forge-label">SHORT SUMMARY</span>
                <input
                  type="text"
                  className="forge-input"
                  value={entrySummary}
                  onChange={(e) => setEntrySummary(e.target.value)}
                  placeholder="Harbormaster who knows about the smuggling cove"
                />
              </label>
              <label className="forge-field">
                <span className="forge-label">DETAILS / DM NOTES</span>
                <textarea
                  rows={5}
                  className="forge-input"
                  value={entryBody}
                  onChange={(e) => setEntryBody(e.target.value)}
                  placeholder="Motivations, clues, secret doors, box text..."
                />
              </label>
              <div className="forge-row wrap">
                <label className="btn clickable">
                  Attach Handout / Portrait Image
                  <input
                    type="file"
                    accept="image/*"
                    className="is-hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      pickImage(file, 'map', (url) => setEntryImage(url));
                      e.target.value = '';
                    }}
                  />
                </label>
                {entryImage && (
                  <button type="button" className="btn" onClick={() => setEntryImage(undefined)}>
                    Clear Image
                  </button>
                )}
              </div>
              {activeSharedHandout && onHideHandout && (
                <div className="subpanel forge-row-between dm-hub__subpanel">
                  <span className="badge">Showing to Players: {activeSharedHandout.title}</span>
                  <button type="button" className="btn" onClick={onHideHandout}>
                    Hide Handout
                  </button>
                </div>
              )}
              <div className="forge-row">
                <button type="submit" className="btn btn-primary">
                  {editingId ? 'Save Changes' : 'Add to Campaign Binder'}
                </button>
                {editingId && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setEditingId(null);
                      setEntryTitle('');
                      setEntrySummary('');
                      setEntryBody('');
                      setEntryImage(undefined);
                    }}
                  >
                    Cancel Edit
                  </button>
                )}
              </div>
            </form>
          </div>
        )}

        {tab === 'clock' && (
          <ClockTab
            campaign={campaign}
            activeCharacterName={activeCharacterName}
            onAdvanceClock={onAdvanceClock}
            onAddTimer={onAddTimer}
            onSetWeather={onSetWeather}
            onUpsertDowntime={onUpsertDowntime}
            onDeleteDowntime={onDeleteDowntime}
            onAdvanceDowntime={onAdvanceDowntime}
          />
        )}

        {tab === 'loot' && (
          <LootTab
            campaign={campaign}
            characterList={characterList}
            activeCharacterName={activeCharacterName}
            activeCharacterGp={activeCharacterGp}
            onDistributeGold={onDistributeGold}
            onAddPartyLoot={onAddPartyLoot}
            onAssignLootToCharacter={onAssignLootToCharacter}
            onBuyShopItem={onBuyShopItem}
          />
        )}

        {tab === 'dmscreen' && <DmScreenTab onRollExpression={onRollExpression} />}

        {tab === 'xp' && (
          <XpTab
            characterList={characterList}
            encounterRawXp={encDiff.rawXp}
            partyXpTotal={campaign.partyXpTotal}
            onAwardXp={onAwardXp}
            onMilestoneLevelUp={onMilestoneLevelUp}
          />
        )}

        {tab === 'improv' && (
          <ImprovTab
            characterList={characterList}
            onUpsertEntry={onUpsertEntry}
            onSpawnImprovEncounter={onSpawnImprovEncounter}
          />
        )}

        {tab === 'worldmap' && (
          <div className="forge-stack">
            <div className="card forge-row-between wrap gap-3">
              <div className="forge-row wrap">
                <label className="btn clickable">
                  Upload World / Region Map
                  <input
                    type="file"
                    accept="image/*"
                    className="is-hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      pickImage(file, 'map', (url) => onSetWorldMapImage?.(url));
                      e.target.value = '';
                    }}
                  />
                </label>
                {campaign.worldMapImageDataUrl && (
                  <button type="button" className="btn" onClick={() => onSetWorldMapImage?.(undefined)}>
                    Clear World Map
                  </button>
                )}
              </div>
              <div className="forge-row wrap">
                <input
                  type="text"
                  className="forge-input dm-hub__input-12"
                  placeholder="Next pin label..."
                  value={pinLabel}
                  onChange={(e) => setPinLabel(e.target.value)}
                />
                <select
                  aria-label="World map pin type"
                  className="forge-input"
                  value={pinKind}
                  onChange={(e) => setPinKind(e.target.value as WorldMapPin['kind'])}
                >
                  <option value="location">Location</option>
                  <option value="quest">Quest</option>
                  <option value="npc">NPC</option>
                  <option value="danger">Danger</option>
                </select>
                <select
                  aria-label="Link pin to binder entry"
                  className="forge-input"
                  value={pinEntryId}
                  onChange={(e) => setPinEntryId(e.target.value)}
                >
                  <option value="">Link Binder Note (optional)</option>
                  {campaign.entries.map((ent) => (
                    <option key={ent.id} value={ent.id}>
                      {ent.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div
              className="card dm-hub__card-3"
              onClick={(e) => {
                if (!onUpsertWorldMapPin) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const xPct = Math.max(2, Math.min(98, ((e.clientX - rect.left) / rect.width) * 100));
                const yPct = Math.max(2, Math.min(98, ((e.clientY - rect.top) / rect.height) * 100));
                const newPin: WorldMapPin = {
                  id: `pin-${Date.now().toString(36)}`,
                  xPct: Number(xPct.toFixed(1)),
                  yPct: Number(yPct.toFixed(1)),
                  label: pinLabel.trim() || `Pin ${(campaign.worldMapPins?.length ?? 0) + 1}`,
                  kind: pinKind,
                  entryId: pinEntryId || undefined,
                };
                onUpsertWorldMapPin(newPin);
                setSelectedPinId(newPin.id);
                setPinLabel('');
              }}
            >
              {campaign.worldMapImageDataUrl ? (
                <img
                  src={campaign.worldMapImageDataUrl}
                  alt="Campaign World Map"
                  className="dm-hub__img-2"
                />
              ) : (
                <div className="forge-muted dm-hub__muted">
                  Upload a region/world map above, or click anywhere on this canvas to drop interactive campaign pins.
                </div>
              )}

              {(campaign.worldMapPins ?? []).map((pin) => {
                const bg =
                  pin.kind === 'danger'
                    ? 'var(--accent-red-dark)'
                    : pin.kind === 'quest'
                      ? 'var(--accent-amber-dark)'
                      : pin.kind === 'npc'
                        ? 'var(--accent-purple-dark)'
                        : 'var(--accent-blue-dark)';
                return (
                  <button
                    key={pin.id}
                    type="button"
                    className="dm-hub__button" style={{ left: `${pin.xPct}%`, top: `${pin.yPct}%`, background: bg, border: selectedPinId === pin.id ? '2px solid var(--text-primary-dark)' : '1px solid var(--bg-base-dark)' }}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setSelectedPinId(pin.id);
                    }}
                  >
                    {pin.label}
                  </button>
                );
              })}
            </div>

            {selectedPinId && (() => {
              const activePin = (campaign.worldMapPins ?? []).find((p) => p.id === selectedPinId);
              if (!activePin) return null;
              const linked = activePin.entryId
                ? campaign.entries.find((e) => e.id === activePin.entryId)
                : undefined;
              return (
                <div className="card forge-row-between wrap gap-3">
                  <div>
                    <strong>{activePin.label}</strong>{' '}
                    <span className="badge">{activePin.kind.toUpperCase()}</span>
                    {linked && (
                      <div className="muted-label">
                        Linked Binder Note: <strong>{linked.title}</strong> — {linked.summary}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => {
                      onDeleteWorldMapPin?.(activePin.id);
                      setSelectedPinId(null);
                    }}
                  >
                    Remove Pin
                  </button>
                </div>
              );
            })()}
          </div>
        )}

        {tab === 'tools' && tableToolsNode}

        {tab === 'soundboard' && <SoundboardTab />}
    </div>
  );

  if (activeTabProp) {
    return (
      <div className="forge-stack">
        {tab === 'binder' && renderCampaignBar()}
        {hubContent}
      </div>
    );
  }
  return (
    <div className="forge-stack">
      {tab === 'binder' && renderCampaignBar()}
      <div className="dm-studio-shell">
        <nav className="card dm-studio-nav" aria-label="DM Studio sections">
          {dmTabs.map(([k, label]) => (
            <button
              key={k}
              type="button"
              className={`unified-rail-btn ${tab === k ? 'active' : ''}`}
              onClick={() => setTab(k)}
            >
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <div>{hubContent}</div>
      </div>
    </div>
  );
}
