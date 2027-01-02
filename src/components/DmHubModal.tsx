import { ReactNode, useState } from 'react';
import { type CampaignPacksApi } from './CampaignPacksPanel';
import { PartyTab } from './dm-hub/PartyTab';
import { BinderTab } from './dm-hub/BinderTab';
import { ClockTab } from './dm-hub/ClockTab';
import { LootTab } from './dm-hub/LootTab';
import { ImprovTab } from './dm-hub/ImprovTab';
import { DmScreenTab } from './dm-hub/DmScreenTab';
import { XpTab } from './dm-hub/XpTab';
import { SoundboardTab } from './dm-hub/SoundboardTab';
import { WorldMapTab } from './dm-hub/WorldMapTab';
import {
  exportCampaignToMarkdown,
  formatWorldClock,
  ShopItem,
} from '../engine/dm-tools';
import { evaluateEncounterDifficulty } from '../engine/encounter-math';
import { GeneratedEncounter } from '../engine/improv';
import { buildStarterSessionPack } from '../engine/starter-session';
import {
  BastionState,
  CampaignEntry,
  CampaignRecord,
  CampaignShop,
  DowntimeProject,
  ExternalRepoConfig,
  SharedHandoutPayload,
  ShopBuyRequest,
  WorldMapPin,
} from '../types/campaign';
import { RawCharacterState } from '../types/character';
import { CompendiumEntity } from '../types/compendium';
import { CombatEncounterState } from '../types/combat';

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
  binderJump?: { query: string; nonce: number } | null;
  onConsumeBinderJump?: () => void;
  shopJump?: { shopId: string; nonce: number } | null;
  onConsumeShopJump?: () => void;
  onJumpToBinder?: (query: string) => void;
  onJumpToShop?: (shopId: string) => void;
  scenes?: Array<{ id: string; name: string }>;
  onOpenScene?: (sceneId: string) => void;
  onOpenCharacterSheet?: (characterId: string) => void;
  campaign: CampaignRecord;
  campaignList: CampaignRecord[];
  characterList: RawCharacterState[];
  activeCharacterName: string;
  activeCharacterGp: number;
  activeCharacterItems?: CompendiumEntity[];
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
  onUpsertShop?: (shop: import('../types/campaign').CampaignShop) => void;
  onDeleteShop?: (shopId: string) => void;
  onSellInventoryItem?: (itemId: string, sellGp: number) => boolean;
  onUpdateBastion?: (updater: (prev: BastionState) => BastionState) => void;
  onAwardXp: (totalXp: number) => Promise<void>;
  onMilestoneLevelUp: () => Promise<void>;
  onRollExpression: (label: string, expr: string) => void;
  activeSharedHandout?: SharedHandoutPayload | null;
  onShareHandout?: (entry: CampaignEntry) => void;
  onHideHandout?: () => void;
  activeSharedShopId?: string | null;
  onShareShop?: (shop: CampaignShop) => void;
  onCloseSharedShop?: () => void;
  pendingShopRequests?: ShopBuyRequest[];
  onApproveShopRequest?: (requestId: string) => void;
  onDismissShopRequest?: (requestId: string) => void;
  onSetWorldMapImage?: (url: string | undefined) => void;
  onUpsertWorldMapPin?: (pin: WorldMapPin) => void;
  onDeleteWorldMapPin?: (pinId: string) => void;
  onSpawnImprovEncounter?: (enc: GeneratedEncounter) => void;
  onPrintPacket?: () => void;
  onAssignLootToCharacter?: (itemName: string, characterId: string) => Promise<void>;
  onUpsertDowntime?: (project: DowntimeProject) => void;
  onAdvanceDowntime?: (deltaDays: number) => void;
  onDeleteDowntime?: (projectId: string) => void;
  onSyncCampaignRepo?: (config?: ExternalRepoConfig) => Promise<unknown>;
  onPushCampaignRepo?: (config?: ExternalRepoConfig) => Promise<void>;
  onPromptPartyRoll?: (label: string, kind: 'check' | 'save', abilityOrSkill: string, dc?: number) => void;
  onLogBastionEvent?: (message: string) => void;
}

export function DmHubModal({
  tableToolsNode,
  campaignPacksApi,
  activeTab: activeTabProp,
  onTabChange,
  binderJump,
  onConsumeBinderJump,
  shopJump,
  onConsumeShopJump,
  onJumpToBinder,
  onJumpToShop,
  scenes,
  onOpenScene,
  onOpenCharacterSheet,
  campaign,
  campaignList,
  characterList,
  activeCharacterName,
  activeCharacterGp,
  activeCharacterItems,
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
  onUpsertShop,
  onDeleteShop,
  onSellInventoryItem,
  onUpdateBastion,
  onAwardXp,
  onMilestoneLevelUp,
  onRollExpression,
  activeSharedHandout,
  onShareHandout,
  onHideHandout,
  activeSharedShopId,
  onShareShop,
  onCloseSharedShop,
  pendingShopRequests,
  onApproveShopRequest,
  onDismissShopRequest,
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
  onLogBastionEvent,
}: DmHubModalProps) {
  const [internalTab, setInternalTab] = useState<DmHubTab>('party');
  const tab = activeTabProp ?? internalTab;
  const setTab = (next: DmHubTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };
  const [newCampName, setNewCampName] = useState('');
  const [confirmDeleteCampId, setConfirmDeleteCampId] = useState<string | null>(null);

  const monsterCrs = encounter.combatants
    .filter((c) => c.kind === 'monster')
    .map((c) => c.cr ?? '1');
  const partyLevels = characterList.map((c) => c.classes.reduce((s, cl) => s + cl.level, 0));
  const encDiff = evaluateEncounterDifficulty(partyLevels, monsterCrs);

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
        {campaignList.length > 1 &&
          (confirmDeleteCampId === campaign.id ? (
            <>
              <button
                type="button"
                className="btn btn-danger"
                onClick={async () => {
                  try {
                    await onDeleteCampaign(campaign.id);
                  } finally {
                    setConfirmDeleteCampId(null);
                  }
                }}
              >
                Confirm Del
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setConfirmDeleteCampId(null)}
              >
                Cancel
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => setConfirmDeleteCampId(campaign.id)}
            >
              Del
            </button>
          ))}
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
        <PartyTab
          campaign={campaign}
          characterList={characterList}
          campaignPacksApi={campaignPacksApi}
          onOpenCharacterSheet={onOpenCharacterSheet}
          onPromptPartyRoll={onPromptPartyRoll}
          onSyncCampaignRepo={onSyncCampaignRepo}
          onPushCampaignRepo={onPushCampaignRepo}
        />
      )}

      {tab === 'binder' && (
        <BinderTab
          campaign={campaign}
          activeSharedHandout={activeSharedHandout}
          initialSearch={binderJump}
          onConsumeInitialSearch={onConsumeBinderJump}
          onJumpToShop={onJumpToShop}
          scenes={scenes}
          onOpenScene={onOpenScene}
          onUpsertEntry={onUpsertEntry}
          onDeleteEntry={onDeleteEntry}
          onShareHandout={onShareHandout}
          onHideHandout={onHideHandout}
        />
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
          onLogBastionEvent={onLogBastionEvent}
          onUpdateBastion={onUpdateBastion}
        />
      )}

      {tab === 'loot' && (
        <LootTab
          campaign={campaign}
          characterList={characterList}
          activeCharacterName={activeCharacterName}
          activeCharacterGp={activeCharacterGp}
          activeCharacterItems={activeCharacterItems}
          initialShopId={shopJump}
          onConsumeInitialShop={onConsumeShopJump}
          onDistributeGold={onDistributeGold}
          onAddPartyLoot={onAddPartyLoot}
          onAssignLootToCharacter={onAssignLootToCharacter}
          onBuyShopItem={onBuyShopItem}
          onUpsertShop={onUpsertShop}
          onDeleteShop={onDeleteShop}
          onSellInventoryItem={onSellInventoryItem}
          activeSharedShopId={activeSharedShopId}
          onShareShop={onShareShop}
          onCloseSharedShop={onCloseSharedShop}
          pendingShopRequests={pendingShopRequests}
          onApproveShopRequest={onApproveShopRequest}
          onDismissShopRequest={onDismissShopRequest}
        />
      )}

      {tab === 'dmscreen' && (
        <DmScreenTab
          campaignId={campaign.id}
          onRollExpression={onRollExpression}
          onBuildStarterSession={() => {
            const pack = buildStarterSessionPack({ partyLevels, seed: 'session-1' });
            for (const entry of pack.entries) {
              onUpsertEntry(entry);
            }
            onSpawnImprovEncounter?.(pack.encounter);
          }}
        />
      )}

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
          campaignName={campaign.name}
          binderEntries={campaign.entries}
          onUpsertEntry={onUpsertEntry}
          onSpawnImprovEncounter={onSpawnImprovEncounter}
        />
      )}

      {tab === 'worldmap' && (
        <WorldMapTab
          campaign={campaign}
          onSetWorldMapImage={onSetWorldMapImage}
          onUpsertWorldMapPin={onUpsertWorldMapPin}
          onDeleteWorldMapPin={onDeleteWorldMapPin}
          onAdvanceClock={onAdvanceClock}
          onSetWeather={onSetWeather}
          onJumpToBinder={onJumpToBinder}
          onJumpToShop={onJumpToShop}
        />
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
      <div
        className="dm-tabs-bar"
        role="tablist"
        aria-label="DM Hub Sections"
        onKeyDown={(e) => {
          const idx = dmTabs.findIndex(([k]) => k === tab);
          if (idx < 0) return;
          let nextIdx = -1;
          if (e.key === 'ArrowRight') nextIdx = (idx + 1) % dmTabs.length;
          else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + dmTabs.length) % dmTabs.length;
          else if (e.key === 'Home') nextIdx = 0;
          else if (e.key === 'End') nextIdx = dmTabs.length - 1;
          if (nextIdx >= 0) {
            e.preventDefault();
            const nextKey = dmTabs[nextIdx]![0];
            setTab(nextKey);
            const btn = e.currentTarget.querySelector<HTMLButtonElement>(`#dm-hub-tab-${nextKey}`);
            btn?.focus();
          }
        }}
      >
        {dmTabs.map(([k, label]) => (
          <button
            key={k}
            id={`dm-hub-tab-${k}`}
            role="tab"
            type="button"
            aria-selected={tab === k}
            aria-controls={`dm-hub-panel-${k}`}
            tabIndex={tab === k ? 0 : -1}
            className={`unified-rail-btn ${tab === k ? 'active' : ''}`}
            onClick={() => setTab(k)}
          >
            {label}
          </button>
        ))}
      </div>
      <div id={`dm-hub-panel-${tab}`} role="tabpanel" aria-labelledby={`dm-hub-tab-${tab}`}>
        {hubContent}
      </div>
    </div>
  );
}
