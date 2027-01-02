import { presetsForBackup, restorePresetsFromBackup } from './layout-presets';
import { cleanPresetHotkeys, readPresetHotkeys, writePresetHotkeys } from './preset-hotkeys';
import { layoutRulesForBackup, restoreLayoutRulesFromBackup } from './layout-rules';
import Dexie, { Table } from 'dexie';
import { CampaignRecord } from '../types/campaign';
import { RawCharacterState } from '../types/character';
import { CompendiumEntity } from '../types/compendium';
import { BattlemapScene, CombatEncounterState } from '../types/combat';
import { nearGroupId, type DuplicateDecision } from '../engine/compendium-dedupe';
import type { ContentFix } from '../types/content-fix';
import type { InstalledPack } from '../types/pack';
import type { GameLogEvent } from '../engine/game-log';
import { assetHashesIn, type ReplayAsset, type ReplayFrame } from '../engine/replay';
import { noteDataChanged } from './change-tracker';

export const CURRENT_SCHEMA_VERSION = 8;

export interface IndexedCompendiumRecord extends CompendiumEntity {
  searchTokens: string;
}

export interface BackupBundle {
  app: 'dnd-forge';
  schemaVersion: number;
  exportedAt: string;
  characters: RawCharacterState[];
  compendium: CompendiumEntity[];
  encounters: CombatEncounterState[];
  campaigns?: CampaignRecord[];
  scenes?: BattlemapScene[];
  dupDecisions?: DuplicateDecision[];
  contentFixes?: ContentFix[];
  packs?: InstalledPack[];
  /** Append-only game log (rolls, chat, whispers), kept forever for a later replay. Always in slim backups. */
  gameLog?: GameLogEvent[];
  /** Session replay: encounter frames and the pictures they refer to (by hash). Left out when a backup is made without replays. */
  replayFrames?: ReplayFrame[];
  replayAssets?: ReplayAsset[];
  /** Saved layout presets (layout only, no character data). A bundle without this key leaves the local presets alone. */
  layoutPresets?: unknown[];
  /** Pinned Alt+1..9 hotkey slots for layout presets. */
  presetHotkeys?: Record<string, string>;
  /** Opt-in combat auto-switch and per-character default layout preset rules. */
  layoutRules?: unknown;
}

export function normalizeSearchQuery(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\{@\w+\s+([^}]+)\}/g, '$1')
    .replace(/[^\p{L}\p{N}\s+-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildSearchTokens(entity: CompendiumEntity): string {
  const entriesText = Array.isArray(entity.entries) ? entity.entries.join(' ') : '';
  return normalizeSearchQuery(
    `${entity.name} ${entity.category} ${entity.source} ${entity.ruleset} ${entriesText}`
  );
}

export class DndForgeDatabase extends Dexie {
  characters!: Table<RawCharacterState, string>;
  compendium!: Table<IndexedCompendiumRecord, string>;
  encounters!: Table<CombatEncounterState, string>;
  campaigns!: Table<CampaignRecord, string>;
  scenes!: Table<BattlemapScene, string>;
  dupDecisions!: Table<DuplicateDecision, string>;
  contentFixes!: Table<ContentFix, string>;
  packs!: Table<InstalledPack, string>;
  gameLog!: Table<GameLogEvent, number>;
  replayFrames!: Table<ReplayFrame, number>;
  replayAssets!: Table<ReplayAsset, string>;

  constructor(name = 'dnd-forge-local-db') {
    super(name);

    this.version(1).stores({
      characters: 'id, name, ruleset',
      compendium: 'id, name, category, source, ruleset, searchTokens',
      encounters: 'id, name',
    });

    this.version(2).stores({
      characters: 'id, name, ruleset',
      compendium: 'id, name, category, source, ruleset, searchTokens',
      encounters: 'id, name',
      campaigns: 'id, name',
    });

    this.version(3).stores({
      characters: 'id, name, ruleset',
      compendium: 'id, name, category, source, ruleset, searchTokens',
      encounters: 'id, name',
      campaigns: 'id, name',
      scenes: 'id, name',
    });

    // v4: the Duplicates review decisions. Existing tables are untouched, so no data migration is needed.
    this.version(4).stores({
      characters: 'id, name, ruleset',
      compendium: 'id, name, category, source, ruleset, searchTokens',
      encounters: 'id, name',
      campaigns: 'id, name',
      scenes: 'id, name',
      dupDecisions: 'id',
    });

    // v5: content fixes (reviewable corrections to compendium entries), a separate layer so that
    // re-imports and resyncs never touch them. Only a new table; every existing record is kept.
    this.version(5).stores({
      characters: 'id, name, ruleset',
      compendium: 'id, name, category, source, ruleset, searchTokens',
      encounters: 'id, name',
      campaigns: 'id, name',
      scenes: 'id, name',
      dupDecisions: 'id',
      contentFixes: 'id, entityId, status',
    });

    // v6: installed packs (a `packs` table) and a `packId` index on the compendium. Nothing is removed.
    // Entries that older Free5e syncs wrote (ids `free5e-*`) get stamped as belonging to the `free5e` pack.
    this.version(6)
      .stores({
        characters: 'id, name, ruleset',
        compendium: 'id, name, category, source, ruleset, searchTokens, packId',
        encounters: 'id, name',
        campaigns: 'id, name',
        scenes: 'id, name',
        dupDecisions: 'id',
        contentFixes: 'id, entityId, status',
        packs: 'id',
      })
      .upgrade(async (tx) => {
        let legacyFree5e = 0;
        await tx
          .table('compendium')
          .toCollection()
          .modify((e: { id?: unknown; packId?: string }) => {
            if (!e.packId && typeof e.id === 'string' && e.id.startsWith('free5e-')) {
              e.packId = 'free5e';
              legacyFree5e++;
            }
          });
        if (legacyFree5e > 0) {
          await tx.table('packs').put({
            id: 'free5e',
            name: 'Free5e',
            version: 'unknown',
            repo: 'Solopass/free5e',
            ref: 'main',
            license: 'CC-BY-4.0',
            entityCount: legacyFree5e,
            installedAt: new Date().toISOString(),
          } satisfies InstalledPack);
        }
      });

    // v7: the game log (`gameLog`): one append-only row per roll / chat / whisper, `seq` auto-numbered.
    // Only a new table; every existing record is kept. Rows are never edited or pruned (a replay feature reads them later).
    this.version(7).stores({
      characters: 'id, name, ruleset',
      compendium: 'id, name, category, source, ruleset, searchTokens, packId',
      encounters: 'id, name',
      campaigns: 'id, name',
      scenes: 'id, name',
      dupDecisions: 'id',
      contentFixes: 'id, entityId, status',
      packs: 'id',
      gameLog: '++seq, campaignId, [campaignId+timestamp]',
    });

    // v8: session replay. `replayFrames` holds the recorded encounter (keyframes and diffs, one row each, `seq` auto-numbered)
    // and `replayAssets` the map / token pictures, stored once by hash. Only new tables; every existing record is kept.
    // Sessions themselves live in `CampaignRecord.sessions`, and `gameLog` rows may carry a `sessionId` (no index change).
    this.version(CURRENT_SCHEMA_VERSION).stores({
      characters: 'id, name, ruleset',
      compendium: 'id, name, category, source, ruleset, searchTokens, packId',
      encounters: 'id, name',
      campaigns: 'id, name',
      scenes: 'id, name',
      dupDecisions: 'id',
      contentFixes: 'id, entityId, status',
      packs: 'id',
      gameLog: '++seq, campaignId, [campaignId+timestamp]',
      replayFrames: '++seq, sessionId, campaignId, [sessionId+timestamp]',
      replayAssets: 'hash',
    });

    this.on('versionchange', () => {
      this.close();
    });
  }
}

export const db = new DndForgeDatabase();

export async function saveCharacter(character: RawCharacterState): Promise<void> {
  const cleanPayload = structuredClone(character);
  await db.characters.put(cleanPayload);
  noteDataChanged();
}

export async function saveEncounter(encounter: CombatEncounterState): Promise<void> {
  const cleanPayload = structuredClone(encounter);
  await db.encounters.put(cleanPayload);
  noteDataChanged();
}

export async function saveCampaign(campaign: CampaignRecord): Promise<void> {
  const cleanPayload = structuredClone(campaign);
  await db.campaigns.put(cleanPayload);
  noteDataChanged();
}

export async function saveScene(scene: BattlemapScene): Promise<void> {
  const cleanPayload = structuredClone(scene);
  await db.scenes.put(cleanPayload);
  noteDataChanged();
}

export async function saveDuplicateDecision(decision: DuplicateDecision): Promise<void> {
  await db.dupDecisions.put(structuredClone(decision));
  noteDataChanged();
}

export async function deleteDuplicateDecision(id: string): Promise<void> {
  await db.dupDecisions.delete(id);
  noteDataChanged();
}

export async function saveContentFix(fix: ContentFix): Promise<void> {
  await db.contentFixes.put(structuredClone(fix));
  noteDataChanged();
}

export async function saveContentFixes(fixes: ContentFix[]): Promise<void> {
  if (fixes.length > 0) await db.contentFixes.bulkPut(structuredClone(fixes));
  noteDataChanged();
}

export async function deleteContentFix(id: string): Promise<void> {
  await db.contentFixes.delete(id);
  noteDataChanged();
}

export async function savePack(pack: InstalledPack): Promise<void> {
  await db.packs.put(structuredClone(pack));
  noteDataChanged();
}

/**
 * Removes exactly the compendium entries that belong to a pack (by provenance) and the pack record.
 * Content fixes and duplicate decisions that point at them are kept but marked `orphaned`.
 * Returns the removed entity ids.
 */
export async function removePackFromDb(packId: string): Promise<string[]> {
  const removed: string[] = [];
  await db.transaction('rw', [db.compendium, db.packs, db.contentFixes, db.dupDecisions], async () => {
    const owned = await db.compendium.where('packId').equals(packId).primaryKeys();
    removed.push(...owned);
    await db.compendium.bulkDelete(owned);
    await db.packs.delete(packId);
    if (owned.length > 0) await markOrphans(new Set(owned), true);
  });
  noteDataChanged();
  return removed;
}

/**
 * Re-points everything that referred to an entry by its old id at its new id (a legacy repo entry that
 * a pack adopted): content fixes, duplicate decisions and the copies on character sheets (whose ids are
 * the entry id plus a "-<time>" suffix). `map` is old id -> new id.
 */
export async function adoptEntityIds(map: ReadonlyMap<string, string>): Promise<{ fixes: number; decisions: number; characterItems: number }> {
  const done = { fixes: 0, decisions: 0, characterItems: 0 };
  if (map.size === 0) return done;
  const prefixes = [...map.keys()].sort((a, b) => b.length - a.length);
  const remap = (id: string): string => {
    const direct = map.get(id);
    if (direct) return direct;
    const hit = prefixes.find((old) => id.startsWith(`${old}-`) && /^[a-z0-9]+$/i.test(id.slice(old.length + 1)));
    return hit ? `${map.get(hit)!}${id.slice(hit.length)}` : id;
  };
  await db.transaction('rw', [db.contentFixes, db.dupDecisions, db.characters], async () => {
    const fixes = (await db.contentFixes.toArray()).filter((f) => map.has(f.entityId));
    for (const f of fixes) f.entityId = map.get(f.entityId)!;
    if (fixes.length > 0) await db.contentFixes.bulkPut(fixes);
    done.fixes = fixes.length;
    const allDecisions = await db.dupDecisions.toArray();
    const existingDecisionIds = new Set(allDecisions.map((d) => d.id));
    const decisions = allDecisions.filter((d) => d.memberIds.some((m) => map.has(m)) || (d.keepId !== undefined && map.has(d.keepId)));
    const staleDecisionIds: string[] = [];
    const toPut: DuplicateDecision[] = [];
    for (const d of decisions) {
      const oldGroupId = nearGroupId(d.memberIds);
      const nextMemberIds = d.memberIds.map((m) => map.get(m) ?? m);
      const nextKeepId = d.keepId !== undefined && map.has(d.keepId) ? map.get(d.keepId)! : d.keepId;
      d.memberIds = nextMemberIds;
      d.keepId = nextKeepId;
      if (d.id === oldGroupId) {
        const nextId = nearGroupId(nextMemberIds);
        if (nextId !== d.id) {
          staleDecisionIds.push(d.id);
          existingDecisionIds.delete(d.id);
          if (existingDecisionIds.has(nextId)) {
            console.warn(`adoptEntityIds: decision "${d.id}" collided with existing "${nextId}" after remapping; keeping existing.`);
            continue;
          }
          d.id = nextId;
          existingDecisionIds.add(nextId);
        }
      }
      toPut.push(d);
    }
    if (staleDecisionIds.length > 0) await db.dupDecisions.bulkDelete(staleDecisionIds);
    if (toPut.length > 0) await db.dupDecisions.bulkPut(toPut);
    done.decisions = toPut.length;
    const characters = await db.characters.toArray();
    const changed: RawCharacterState[] = [];
    for (const ch of characters) {
      if (!Array.isArray(ch.items)) continue;
      let touched = false;
      const items = ch.items.map((it) => {
        const next = remap(it.id);
        if (next === it.id) return it;
        touched = true;
        done.characterItems++;
        return { ...it, id: next };
      });
      if (touched) changed.push({ ...ch, items });
    }
    if (changed.length > 0) await db.characters.bulkPut(changed);
  });
  if (done.fixes > 0 || done.decisions > 0 || done.characterItems > 0) {
    noteDataChanged();
  }
  return done;
}

/** Sets or clears `orphaned` on fixes / duplicate decisions that point at the given entity ids. */
export async function markOrphans(entityIds: ReadonlySet<string>, orphaned: boolean): Promise<void> {
  const fixes = (await db.contentFixes.toArray()).filter((f) => entityIds.has(f.entityId) && !!f.orphaned !== orphaned);
  for (const f of fixes) {
    if (orphaned) f.orphaned = true;
    else delete f.orphaned;
  }
  if (fixes.length > 0) await db.contentFixes.bulkPut(fixes);
  const decisions = (await db.dupDecisions.toArray()).filter(
    (d) => d.memberIds.some((m) => entityIds.has(m)) && !!d.orphaned !== orphaned
  );
  for (const d of decisions) {
    if (orphaned) d.orphaned = true;
    else delete d.orphaned;
  }
  if (decisions.length > 0) await db.dupDecisions.bulkPut(decisions);
}

export async function deleteSceneRecord(sceneId: string): Promise<void> {
  await db.scenes.delete(sceneId);
  noteDataChanged();
}

/** `trackChange: false` for rebuildable writes (built-in content, Free5e auto-sync) that must not count as the person's edits. */
export async function upsertCompendiumEntities(entities: CompendiumEntity[], options: { trackChange?: boolean } = {}): Promise<number> {
  const indexed: IndexedCompendiumRecord[] = entities.map((item) => ({
    ...structuredClone(item),
    searchTokens: buildSearchTokens(item),
  }));
  await db.compendium.bulkPut(indexed);
  if (options.trackChange !== false) noteDataChanged();
  return indexed.length;
}

/**
 * Removes the fake one-letter spells ("A".."Z", ids `free5e-spl-a`..) that older Free5e syncs
 * created from the repo's alphabetical index pages (audit item C2). Safe to run on every start.
 */
export async function removeFree5eIndexJunk(): Promise<number> {
  const junkIds = 'abcdefghijklmnopqrstuvwxyz'.split('').map((letter) => `free5e-spl-${letter}`);
  const existing = await db.compendium.bulkGet(junkIds);
  const toDelete = junkIds.filter((_, i) => existing[i] !== undefined);
  if (toDelete.length > 0) await db.compendium.bulkDelete(toDelete);
  return toDelete.length;
}

/** Appends events to the game log (one batch write; counts as a change for backups). Rows get their `seq` from the database. */
export async function appendGameLog(events: GameLogEvent[]): Promise<number[]> {
  if (events.length === 0) return [];
  const keys = await db.gameLog.bulkAdd(
    events.map(({ seq: _seq, ...rest }) => rest as GameLogEvent),
    { allKeys: true }
  );
  noteDataChanged();
  return keys;
}

/** Newest-first page of one campaign's log: the last `limit` rows, or the `limit` rows older than `beforeSeq`. */
export async function loadGameLog(campaignId: string, options: { limit: number; beforeSeq?: number }): Promise<GameLogEvent[]> {
  // timestamp order (via [campaignId+timestamp] index) newest first, with `seq` breaking ties so merged rows appear chronologically without renumbering existing `seq`s
  const rows = await db.gameLog
    .where('[campaignId+timestamp]')
    .between([campaignId, Dexie.minKey], [campaignId, Dexie.maxKey], true, true)
    .toArray();
  rows.sort((a, b) => b.timestamp - a.timestamp || (b.seq ?? 0) - (a.seq ?? 0));
  if (options.beforeSeq === undefined) return rows.slice(0, options.limit);
  const pivot = await db.gameLog.get(options.beforeSeq);
  const filtered =
    pivot && pivot.campaignId === campaignId
      ? rows.filter(
          (r) =>
            r.timestamp < pivot.timestamp ||
            (r.timestamp === pivot.timestamp && (r.seq ?? 0) < (pivot.seq ?? 0))
        )
      : rows.filter((r) => (r.seq ?? 0) < options.beforeSeq!);
  return filtered.slice(0, options.limit);
}

/** Time-ordered log rows of one campaign between two moments (both included); `seq` breaks ties. Uses the `[campaignId+timestamp]` index. */
export async function loadGameLogRange(campaignId: string, from: number, to: number): Promise<GameLogEvent[]> {
  return db.gameLog.where('[campaignId+timestamp]').between([campaignId, from], [campaignId, to], true, true).toArray();
}

/** Every log timestamp of a campaign, oldest first (for listing log-only sessions without keeping the rows). */
export async function loadGameLogTimes(campaignId: string): Promise<number[]> {
  const times = await db.gameLog.where('campaignId').equals(campaignId).toArray((rows) => rows.map((r) => r.timestamp));
  return times.sort((a, b) => a - b);
}

/** Writes replay frames (one batch) and any new pictures they refer to. Pictures already stored are not written again. */
export async function appendReplayFrames(frames: ReplayFrame[], assets: Record<string, string> = {}): Promise<void> {
  const hashes = Object.keys(assets);
  if (frames.length === 0 && hashes.length === 0) return;
  await db.transaction('rw', [db.replayFrames, db.replayAssets], async () => {
    if (hashes.length > 0) {
      const have = new Set((await db.replayAssets.bulkGet(hashes)).filter((a): a is ReplayAsset => a !== undefined).map((a) => a.hash));
      const fresh = hashes.filter((h) => !have.has(h)).map((hash): ReplayAsset => ({ hash, dataUrl: assets[hash]! }));
      if (fresh.length > 0) await db.replayAssets.bulkPut(fresh);
    }
    if (frames.length > 0) await db.replayFrames.bulkAdd(frames.map(({ seq: _seq, ...rest }) => rest as ReplayFrame));
  });
  noteDataChanged();
}

/** All frames of one session in time order. */
export async function loadReplayFrames(sessionId: string): Promise<ReplayFrame[]> {
  return db.replayFrames.where('[sessionId+timestamp]').between([sessionId, Dexie.minKey], [sessionId, Dexie.maxKey]).toArray();
}

export async function countReplayFrames(sessionId: string): Promise<number> {
  return db.replayFrames.where('sessionId').equals(sessionId).count();
}

/** Time of the newest frame of a session, or null when it has none. */
export async function lastReplayFrameTime(sessionId: string): Promise<number | null> {
  const row = await db.replayFrames.where('[sessionId+timestamp]').between([sessionId, Dexie.minKey], [sessionId, Dexie.maxKey]).last();
  return row ? row.timestamp : null;
}

/** The pictures (data URLs) for a list of hashes, by hash. A hash that is not stored is left out. */
export async function getReplayAssets(hashes: string[]): Promise<Record<string, string>> {
  const rows = await db.replayAssets.bulkGet(hashes);
  const out: Record<string, string> = {};
  for (const r of rows) if (r) out[r.hash] = r.dataUrl;
  return out;
}

/**
 * Removes one session's frames, then the pictures nothing refers to any more. The game log is not touched.
 * Returns how many frames and pictures were removed.
 */
export async function deleteReplaySession(sessionId: string): Promise<{ frames: number; assets: number }> {
  const result = await db.transaction('rw', [db.replayFrames, db.replayAssets], async () => {
    const frames = await db.replayFrames.where('sessionId').equals(sessionId).delete();
    const stillUsed = new Set<string>();
    await db.replayFrames.each((f) => {
      for (const h of assetHashesIn(f.data)) stillUsed.add(h);
    });
    const unused = (await db.replayAssets.toCollection().primaryKeys()).filter((h) => !stillUsed.has(h));
    if (unused.length > 0) await db.replayAssets.bulkDelete(unused);
    return { frames, assets: unused.length };
  });
  noteDataChanged();
  return result;
}

export async function exportFullBundle(options: { includeReplays?: boolean } = {}): Promise<BackupBundle> {
  const includeReplays = options.includeReplays !== false;
  const tables = includeReplays
    ? [
        db.characters,
        db.compendium,
        db.encounters,
        db.campaigns,
        db.scenes,
        db.dupDecisions,
        db.contentFixes,
        db.packs,
        db.gameLog,
        db.replayFrames,
        db.replayAssets,
      ]
    : [
        db.characters,
        db.compendium,
        db.encounters,
        db.campaigns,
        db.scenes,
        db.dupDecisions,
        db.contentFixes,
        db.packs,
        db.gameLog,
      ];
  const [characters, compendiumRecords, encounters, campaigns, scenes, dupDecisions, contentFixes, packs, gameLog, replayFrames, replayAssets] =
    await db.transaction('r', tables, async () =>
      Promise.all([
        db.characters.toArray(),
        db.compendium.toArray(),
        db.encounters.toArray(),
        db.campaigns.toArray(),
        db.scenes.toArray(),
        db.dupDecisions.toArray(),
        db.contentFixes.toArray(),
        db.packs.toArray(),
        db.gameLog.orderBy('seq').toArray(),
        includeReplays ? db.replayFrames.orderBy('seq').toArray() : Promise.resolve(undefined),
        includeReplays ? db.replayAssets.toArray() : Promise.resolve(undefined),
      ])
    );

  const compendium: CompendiumEntity[] = compendiumRecords.map(({ searchTokens: _omit, ...rest }) => rest);

  return {
    app: 'dnd-forge',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    characters,
    compendium,
    encounters,
    campaigns,
    scenes,
    dupDecisions,
    contentFixes,
    packs,
    gameLog,
    ...(replayFrames ? { replayFrames } : {}),
    ...(replayAssets ? { replayAssets } : {}),
    layoutPresets: presetsForBackup(),
    presetHotkeys: readPresetHotkeys() as Record<string, string>,
    layoutRules: layoutRulesForBackup(),
  };
}

export async function importBackupBundle(
  rawJson: unknown,
  mode: 'merge' | 'replace'
): Promise<{ importedCharacters: number; importedEntities: number; importedEncounters: number; warnings: string[] }> {
  if (typeof rawJson !== 'object' || rawJson === null || Array.isArray(rawJson)) {
    throw new Error('Invalid JSON payload: expected a root object.');
  }

  const candidate = rawJson as Partial<BackupBundle>;
  if (candidate.app !== 'dnd-forge') {
    throw new Error('Invalid backup bundle: expected app "dnd-forge".');
  }
  const version = candidate.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new Error(`Invalid backup bundle schemaVersion: expected an integer between 1 and ${CURRENT_SCHEMA_VERSION}.`);
  }
  if (version > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported backup bundle schemaVersion ${version} (this app supports up to version ${CURRENT_SCHEMA_VERSION}).`
    );
  }
  const warnings: string[] = [];

  const validCharacters = Array.isArray(candidate.characters)
    ? candidate.characters.filter(
        (c): c is RawCharacterState =>
          typeof c === 'object' && c !== null && typeof c.id === 'string' && typeof c.name === 'string'
      )
    : [];

  const validCompendium = Array.isArray(candidate.compendium)
    ? candidate.compendium.filter(
        (e): e is CompendiumEntity =>
          typeof e === 'object' && e !== null && typeof e.id === 'string' && typeof e.name === 'string'
      )
    : [];

  const validEncounters = Array.isArray(candidate.encounters)
    ? candidate.encounters.filter(
        (enc): enc is CombatEncounterState =>
          typeof enc === 'object' && enc !== null && typeof enc.id === 'string' && typeof enc.name === 'string'
      )
    : [];

  const validCampaigns = Array.isArray(candidate.campaigns)
    ? candidate.campaigns.filter(
        (camp): camp is CampaignRecord =>
          typeof camp === 'object' && camp !== null && typeof camp.id === 'string' && typeof camp.name === 'string'
      )
    : [];

  const validScenes = Array.isArray(candidate.scenes)
    ? candidate.scenes.filter(
        (sc): sc is BattlemapScene =>
          typeof sc === 'object' && sc !== null && typeof sc.id === 'string' && typeof sc.name === 'string'
      )
    : [];

  const validDecisions = Array.isArray(candidate.dupDecisions)
    ? candidate.dupDecisions.filter(
        (d): d is DuplicateDecision =>
          typeof d === 'object' && d !== null && typeof d.id === 'string' && Array.isArray(d.memberIds)
      )
    : [];

  const validFixes = Array.isArray(candidate.contentFixes)
    ? candidate.contentFixes.filter(
        (f): f is ContentFix =>
          typeof f === 'object' && f !== null && typeof f.id === 'string' && typeof f.entityId === 'string' && f.patch !== null && typeof f.patch === 'object'
      )
    : [];

  const validPacks = Array.isArray(candidate.packs)
    ? candidate.packs.filter(
        (p): p is InstalledPack =>
          typeof p === 'object' && p !== null && typeof p.id === 'string' && typeof p.name === 'string' && typeof p.repo === 'string'
      )
    : [];

  const validGameLog = Array.isArray(candidate.gameLog)
    ? candidate.gameLog.filter(
        (e): e is GameLogEvent =>
          typeof e === 'object' &&
          e !== null &&
          typeof e.campaignId === 'string' &&
          typeof e.timestamp === 'number' &&
          typeof e.text === 'string' &&
          typeof e.senderName === 'string' &&
          typeof e.senderId === 'string' &&
          typeof e.kind === 'string' &&
          typeof e.visibility === 'string'
      )
    : [];

  const validReplayFrames = Array.isArray(candidate.replayFrames)
    ? candidate.replayFrames.filter(
        (f): f is ReplayFrame =>
          typeof f === 'object' &&
          f !== null &&
          typeof f.sessionId === 'string' &&
          typeof f.campaignId === 'string' &&
          typeof f.timestamp === 'number' &&
          (f.kind === 'key' || f.kind === 'diff') &&
          typeof f.data === 'object' &&
          f.data !== null
      )
    : [];

  const validReplayAssets = Array.isArray(candidate.replayAssets)
    ? candidate.replayAssets.filter(
        (a): a is ReplayAsset =>
          typeof a === 'object' &&
          a !== null &&
          typeof a.hash === 'string' &&
          typeof a.dataUrl === 'string' &&
          a.dataUrl.startsWith('data:image/')
      )
    : [];

  const pushSkippedWarning = (raw: unknown, validCount: number, label: string): void => {
    if (Array.isArray(raw) && validCount < raw.length) {
      warnings.push(`Skipped ${raw.length - validCount} malformed ${label} record(s).`);
    } else if (raw !== undefined && !Array.isArray(raw)) {
      warnings.push(`Ignored invalid ${label} field: expected an array.`);
    }
  };
  pushSkippedWarning(candidate.characters, validCharacters.length, 'character');
  pushSkippedWarning(candidate.compendium, validCompendium.length, 'compendium');
  pushSkippedWarning(candidate.encounters, validEncounters.length, 'encounter');
  pushSkippedWarning(candidate.campaigns, validCampaigns.length, 'campaign');
  pushSkippedWarning(candidate.scenes, validScenes.length, 'scene');
  pushSkippedWarning(candidate.dupDecisions, validDecisions.length, 'duplicate decision');
  pushSkippedWarning(candidate.contentFixes, validFixes.length, 'content fix');
  pushSkippedWarning(candidate.packs, validPacks.length, 'pack');
  pushSkippedWarning(candidate.gameLog, validGameLog.length, 'game log');
  pushSkippedWarning(candidate.replayFrames, validReplayFrames.length, 'replay frame');
  pushSkippedWarning(candidate.replayAssets, validReplayAssets.length, 'replay asset');

  if (mode === 'replace') {
    if (!Array.isArray(candidate.characters)) {
      throw new Error('Invalid backup bundle: missing characters array; refusing to replace existing data.');
    }
    if (candidate.characters.length > 0 && validCharacters.length === 0) {
      throw new Error('Invalid backup bundle: no valid characters found; refusing to replace existing data.');
    }
  }

  const pickNewerByUpdatedAt = async <T extends { id: string; updatedAt?: string }>(
    table: { bulkGet: (ids: string[]) => Promise<(T | undefined)[]> },
    incoming: T[]
  ): Promise<T[]> => {
    const existing = await table.bulkGet(incoming.map((r) => r.id));
    return incoming.filter((item, idx) => {
      const local = existing[idx];
      if (!local) return true;
      const incMs = item.updatedAt ? Date.parse(item.updatedAt) : Number.NaN;
      const locMs = local.updatedAt ? Date.parse(local.updatedAt) : Number.NaN;
      if (Number.isFinite(incMs) && Number.isFinite(locMs)) return incMs >= locMs;
      return true;
    });
  };

  await db.transaction('rw', [db.characters, db.compendium, db.encounters, db.campaigns, db.scenes, db.dupDecisions, db.contentFixes, db.packs, db.gameLog, db.replayFrames, db.replayAssets], async () => {
    if (mode === 'replace') {
      const shouldClearTable = (raw: unknown, validCount: number): boolean =>
        Array.isArray(raw) && (raw.length === 0 || validCount > 0);
      await db.characters.clear();
      if (shouldClearTable(candidate.compendium, validCompendium.length)) await db.compendium.clear();
      if (shouldClearTable(candidate.encounters, validEncounters.length)) await db.encounters.clear();
      if (shouldClearTable(candidate.campaigns, validCampaigns.length)) await db.campaigns.clear();
      if (shouldClearTable(candidate.scenes, validScenes.length)) await db.scenes.clear();
      if (shouldClearTable(candidate.dupDecisions, validDecisions.length)) await db.dupDecisions.clear();
      if (shouldClearTable(candidate.contentFixes, validFixes.length)) await db.contentFixes.clear();
      if (shouldClearTable(candidate.packs, validPacks.length)) await db.packs.clear();
      if (shouldClearTable(candidate.gameLog, validGameLog.length)) await db.gameLog.clear();
      // a backup made without replays (or with assets and no frames) must not wipe the replays that are here
      if (validReplayFrames.length > 0) {
        await db.replayFrames.clear();
        if (shouldClearTable(candidate.replayAssets, validReplayAssets.length)) {
          await db.replayAssets.clear();
        }
      }
    }
    if (validCharacters.length > 0) {
      const rows = mode === 'merge' ? await pickNewerByUpdatedAt(db.characters, validCharacters) : validCharacters;
      if (rows.length > 0) await db.characters.bulkPut(structuredClone(rows));
    }
    if (validCompendium.length > 0) {
      await upsertCompendiumEntities(validCompendium);
    }
    if (validEncounters.length > 0) {
      const rows = mode === 'merge' ? await pickNewerByUpdatedAt(db.encounters, validEncounters) : validEncounters;
      if (rows.length > 0) await db.encounters.bulkPut(structuredClone(rows));
    }
    if (validCampaigns.length > 0) {
      const rows = mode === 'merge' ? await pickNewerByUpdatedAt(db.campaigns, validCampaigns) : validCampaigns;
      if (rows.length > 0) await db.campaigns.bulkPut(structuredClone(rows));
    }
    if (validScenes.length > 0) {
      const rows = mode === 'merge' ? await pickNewerByUpdatedAt(db.scenes, validScenes) : validScenes;
      if (rows.length > 0) await db.scenes.bulkPut(structuredClone(rows));
    }
    if (validDecisions.length > 0) {
      await db.dupDecisions.bulkPut(structuredClone(validDecisions));
    }
    if (validFixes.length > 0) {
      await db.contentFixes.bulkPut(structuredClone(validFixes));
    }
    if (validPacks.length > 0) {
      await db.packs.bulkPut(structuredClone(validPacks));
    }
    if (validGameLog.length > 0) {
      if (mode === 'replace') {
        // keep the original `seq` so the order of play is exactly as it was
        await db.gameLog.bulkPut(structuredClone(validGameLog));
      } else {
        // merge: keep existing rows and seq intact, appending only new rows (sorted by timestamp for tidy new seqs)
        const gameLogKey = (r: GameLogEvent): string =>
          JSON.stringify([r.campaignId, r.timestamp, r.kind, r.visibility, r.senderId, r.tone, r.text]);
        const existing = await db.gameLog.toArray();
        const have = new Set(existing.map(gameLogKey));
        const fresh = validGameLog
          .filter((r) => !have.has(gameLogKey(r)))
          .sort((a, b) => a.timestamp - b.timestamp || (a.seq ?? Number.MAX_SAFE_INTEGER) - (b.seq ?? Number.MAX_SAFE_INTEGER));
        if (fresh.length > 0) {
          await db.gameLog.bulkAdd(fresh.map(({ seq: _seq, ...rest }) => structuredClone(rest) as GameLogEvent));
        }
      }
    }
    if (validReplayAssets.length > 0) {
      await db.replayAssets.bulkPut(structuredClone(validReplayAssets));
    }
    if (validReplayFrames.length > 0) {
      if (mode === 'replace') {
        await db.replayFrames.bulkPut(structuredClone(validReplayFrames));
      } else {
        // merge: a frame already stored (same session, time, kind, and payload) is not added twice; new `seq` numbers
        const frameKey = (f: ReplayFrame) => `${f.sessionId}|${f.timestamp}|${f.kind}|${JSON.stringify(f.data)}`;
        const have = new Set((await db.replayFrames.toArray()).map(frameKey));
        const fresh = validReplayFrames.filter((f) => {
          const key = frameKey(f);
          if (have.has(key)) return false;
          have.add(key);
          return true;
        });
        await db.replayFrames.bulkAdd(fresh.map(({ seq: _seq, ...rest }) => structuredClone(rest) as ReplayFrame));
      }
    }
  });
  if (candidate.layoutPresets !== undefined) {
    if (Array.isArray(candidate.layoutPresets)) {
      const presetRes = restorePresetsFromBackup(candidate.layoutPresets, mode);
      if (presetRes.skipped > 0) {
        warnings.push(`Skipped ${presetRes.skipped} malformed or excess layout preset record(s).`);
      }
      if (presetRes.error !== null) {
        warnings.push(`Could not restore layout presets: ${presetRes.error}`);
      }
    } else {
      warnings.push('Ignored invalid layoutPresets field: expected an array.');
    }
  }
  if (candidate.presetHotkeys !== undefined && typeof candidate.presetHotkeys === 'object' && candidate.presetHotkeys !== null) {
    const incomingHotkeys = cleanPresetHotkeys(candidate.presetHotkeys);
    if (mode === 'replace') {
      writePresetHotkeys(incomingHotkeys);
    } else {
      const existingHotkeys = readPresetHotkeys();
      const existingPresetIds = new Set(Object.values(existingHotkeys));
      const merged = { ...existingHotkeys };
      for (const [slotStr, presetId] of Object.entries(incomingHotkeys)) {
        const slot = Number(slotStr) as keyof typeof merged;
        if (!merged[slot] && presetId && !existingPresetIds.has(presetId)) {
          merged[slot] = presetId;
          existingPresetIds.add(presetId);
        }
      }
      writePresetHotkeys(merged);
    }
  }
  if (candidate.layoutRules !== undefined) {
    restoreLayoutRulesFromBackup(candidate.layoutRules, mode);
  }
  noteDataChanged();

  return {
    importedCharacters: validCharacters.length,
    importedEntities: validCompendium.length,
    importedEncounters: validEncounters.length,
    warnings,
  };
}
