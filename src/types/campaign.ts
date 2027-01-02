export type CampaignCategory = 'session' | 'npc' | 'location' | 'quest' | 'faction' | 'handout';

export interface CampaignEntry {
  id: string;
  category: CampaignCategory;
  title: string;
  summary: string;
  body: string;
  tags: string[];
  status: 'active' | 'completed' | 'secret';
  pinned?: boolean;
  imageDataUrl?: string;
  /** Optional linked Battlemap scene ID for `location` entries. */
  sceneId?: string;
  updatedAt: string;
}

export interface WorldMapPin {
  id: string;
  xPct: number;
  yPct: number;
  label: string;
  kind: 'location' | 'quest' | 'npc' | 'danger';
  entryId?: string;
  notes?: string;
}

export interface SharedHandoutPayload {
  id: string;
  title: string;
  summary: string;
  body: string;
  imageDataUrl?: string;
  senderName: string;
}

export interface SharedShopItem {
  id: string;
  name: string;
  category: string;
  priceGp: number;
  stock: number;
  rarity?: string;
  notes?: string;
}

export interface SharedShopPayload {
  shopId: string;
  name: string;
  priceModPct: number;
  items: SharedShopItem[];
  senderName: string;
}

export interface ShopBuyRequest {
  id: string;
  senderId: string;
  senderName: string;
  shopId: string;
  itemId: string;
  itemName: string;
  priceGp: number;
}

export interface ClockTimer {
  id: string;
  label: string;
  remainingMinutes: number;
}

export interface WorldClockState {
  day: number;
  hour: number;
  minute: number;
  calendarName: string;
  weather: string;
  activeTimers: ClockTimer[];
}

export interface DowntimeProject {
  id: string;
  ownerName: string;
  title: string;
  kind: 'craft' | 'scribe' | 'train' | 'bastion';
  /** Optional 2024 Bastion order when `kind === 'bastion'`. */
  bastionOrder?: 'craft' | 'empower' | 'harvest' | 'maintain' | 'recruit' | 'research' | 'trade';
  daysDone: number;
  daysTotal: number;
  notes?: string;
}

export interface BastionFacility {
  id: string;
  name: string;
  kind: 'basic' | 'special';
  size: 'cramped' | 'roomy' | 'vast';
  order?: 'craft' | 'empower' | 'harvest' | 'maintain' | 'recruit' | 'research' | 'trade';
  notes?: string;
}

export interface BastionState {
  name: string;
  ownerName: string;
  level: number;
  defenders: number;
  bastionPoints: number;
  facilities: BastionFacility[];
}

export interface ExternalRepoConfig {
  owner: string;
  repo: string;
  branch?: string;
  packPath?: string;
  lastSyncedAt?: string;
}

/** A pack the DM linked to this campaign. `sha` is the pinned commit players are synced to ("" = not pinned yet). */
export interface CampaignPack {
  owner: string;
  repo: string;
  ref: string;
  sha: string;
  enabled: boolean;
}

export interface CampaignRecord {
  id: string;
  name: string;
  setting: string;
  clock: WorldClockState;
  partyXpTotal: number;
  partyLootGp: number;
  partyLootItems: string[];
  partyStash?: import('./compendium').CompendiumEntity[];
  /** When true, players send stash requests to the host instead of mutating the shared stash directly. */
  hostAuthoritativeStash?: boolean;
  entries: CampaignEntry[];
  worldMapImageDataUrl?: string;
  worldMapPins?: WorldMapPin[];
  downtimeProjects?: DowntimeProject[];
  /** 2024 Bastion stronghold state (facilities, defenders, bastion points). */
  bastion?: BastionState;
  /** Packs linked to this campaign; the Live Table syncs the enabled, pinned ones to players. */
  packs: CampaignPack[];
  /** Older single-repo link (campaign-pack.json). Still read for old backups: it is migrated into `packs` on load. */
  externalRepo?: ExternalRepoConfig;
  /** Where the cards of each deck are in this campaign (draw and discard piles), keyed by deck key (see `engine/table-tools.ts`). */
  deckStates?: Record<string, import('../engine/card-decks').DeckState>;
  /** Saved location-linked merchant shops with persistent stock and price modifiers. */
  shops?: CampaignShop[];
  /** Replay sessions recorded in this browser for this campaign (the frames are in the `replayFrames` table). */
  sessions?: import('../engine/replay').SessionRecord[];
  createdAt: string;
}

export interface CampaignShopItem {
  id: string;
  name: string;
  category: string;
  rarity: string;
  notes: string;
  priceGp: number;
  stock: number;
  /** Optional baseline stock used by Restock All (defaults to 3 when unset). */
  restockTo?: number;
}

export interface CampaignShop {
  id: string;
  name: string;
  locationEntryId?: string;
  priceModPct: number;
  items: CampaignShopItem[];
}
