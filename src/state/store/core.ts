import { withScoresFromText } from '../../engine/monster-abilities';
import { createTabSync, openTabSyncChannel, type TabSync } from '../../storage/tab-sync';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

let consoleLineSeq = 0;
import { CampaignRecord, SharedHandoutPayload, SharedShopPayload, ShopBuyRequest } from '../../types/campaign';
import { RawCharacterState, ResolvedCharacterSheet } from '../../types/character';
import { BattlemapScene, CombatEncounterState, MapPingEvent } from '../../types/combat';
import { CompendiumEntity } from '../../types/compendium';
import type { DuplicateDecision, SourceTier } from '../../engine/compendium-dedupe';
import type { ContentFix } from '../../types/content-fix';
import { applyFixesToList } from '../../engine/content-fixes';
import type { ImportPlan } from '../../engine/import-preview';
import type { ChoosableRuleset } from '../../engine/ruleset-suggestion';
import { type ImportReport } from '../../engine/import-pipeline';
import { useStoreHydration } from './core-hydration';
import { AbilityKey, ActiveBuffState, RollMode, WeaponMastery } from '../../types/core';
import { computeCharacterSheet, syncSpellSlotPools } from '../../engine/rules-math';
import { BUILTIN_CONTENT_PACKS } from '../../engine/srd-packs';
import type { InstalledPack } from '../../types/pack';
import { HouseRulesConfig, readStoredHouseRules, saveHouseRules } from '../../engine/ruleset-config';
import { syncClassResourcePools } from '../../engine/classes';
import { createDefaultCampaign } from '../../engine/dm-tools';
import { type TablePack, type TablePackSyncState } from '../../engine/campaign-packs';
import { getStoredTurn } from '../../storage/live-turn';
import { AiProposalEntry, LiveInviteInfo, LivePeerInfo, LiveSessionEvent, LiveTableMessage, LiveTableRole, LiveTableSession } from '../../engine/live-sync';
import { playTableSound } from '../../engine/sound';
import {
  db as defaultDb,
  type DndForgeDatabase,
  saveCampaign,
  saveCharacter,
  appendGameLog,
  saveEncounter,
} from '../../storage/db';
import { readStoredSourcePriority, saveSourcePriority } from '../../storage/source-priority';
import { APP_VERSION } from '../../version';
import type { ConsoleLine, LogOptions, ToastMessage } from './types';
import type { SessionRecord } from '../../engine/replay';
import { readBreakdownAudience } from '../../lib/breakdown-audience';
import { endConcentrationOfFallen, endRageOfFallen } from '../../engine/combat-machine';
import { damageEndedLines, isIncapacitating, settleEffectConditions } from '../../engine/effect-conditions';
import { fightWonLine } from '../../engine/encounter-math';
import { endSpellEffects } from '../../engine/spell-effects';
import { visibilityForCombatRoll, withoutBreakdown, type GameLogEvent, type LogVisibility, type RollActor } from '../../engine/game-log';

export const DM_ROLL_VISIBILITY_KEY = 'sidereroll-dm-rolls-hidden';

/** Monster/NPC rolls the DM makes are hidden from players unless the DM switched that off (saved in this browser). */
function readDmRollsHidden(): boolean {
  try {
    return localStorage.getItem(DM_ROLL_VISIBILITY_KEY) !== '0';
  } catch {
    return true;
  }
}

/** Lines held in memory for the status console beyond the 200 shown at first; loading older lines raises it. */
export const LOG_MEMORY_BASE = 200;

/** localStorage key: id of the character sheet that is open (restored after a page reload). */
export const ACTIVE_CHARACTER_KEY = 'sidereroll-active-character';
function readActiveCharacterId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_CHARACTER_KEY);
  } catch {
    return null;
  }
}

/** What a hit or a heal can change on a saved sheet (all an undo step puts back). */
type SheetVitals = Pick<RawCharacterState, 'id' | 'hp' | 'wildShapeForm' | 'deathSaves' | 'conditions'>;
type HistoryStep = { rawChar: RawCharacterState; encounter: CombatEncounterState; sheets?: SheetVitals[]; label?: string };

const vitalsOf = (c: RawCharacterState): SheetVitals => ({
  id: c.id,
  hp: { ...c.hp },
  wildShapeForm: c.wildShapeForm ? structuredClone(c.wildShapeForm) : null,
  deathSaves: { ...c.deathSaves },
  conditions: [...c.conditions],
});

export function useStoreCore(
  initialCharacter: RawCharacterState,
  initialEncounter: CombatEncounterState,
  customDb?: DndForgeDatabase
) {
  const db = customDb ?? defaultDb;
  const defaultCampaign = useMemo(() => createDefaultCampaign(), []);

  const [rawChar, setRawChar] = useState<RawCharacterState>(initialCharacter);

  const [characterList, setCharacterList] = useState<RawCharacterState[]>([initialCharacter]);

  const [encounter, setEncounter] = useState<CombatEncounterState>(initialEncounter);

  const [encounterList, setEncounterList] = useState<CombatEncounterState[]>([initialEncounter]);

  const [campaign, setCampaign] = useState<CampaignRecord>(defaultCampaign);
  const campaignRef = useRef(campaign);
  campaignRef.current = campaign;

  const [campaignList, setCampaignList] = useState<CampaignRecord[]>([defaultCampaign]);

  const [scenes, setScenes] = useState<BattlemapScene[]>([]);

  const [activePings, setActivePings] = useState<MapPingEvent[]>([]);

  const [activeSharedHandout, setActiveSharedHandout] = useState<SharedHandoutPayload | null>(null);

  const [activeSharedShop, setActiveSharedShop] = useState<SharedShopPayload | null>(null);

  const [pendingShopRequests, setPendingShopRequests] = useState<ShopBuyRequest[]>([]);

  const [activeBuffs, setActiveBuffs] = useState<ActiveBuffState>({
    bless: false,
    rage: false,
    sneakAttack: false,
  });

  /** Rider toggles other than the built-in Bless / Rage / Sneak (those live in `activeBuffs`). Not saved. */
  const [activeRiders, setActiveRiders] = useState<Record<string, boolean>>({});
  // Toggles belong to the character they were turned on for: switching sheets turns them off (flanking stays).
  const togglesCharIdRef = useRef(rawChar.id);
  useEffect(() => {
    if (togglesCharIdRef.current === rawChar.id) return;
    togglesCharIdRef.current = rawChar.id;
    setActiveRiders({});
    // Rage is not reset here: it belongs to each character (their token, or `ragingSheets`)
    setActiveBuffs((prev) => ({ ...prev, bless: false, sneakAttack: false }));
  }, [rawChar.id]);

  /** Rage of characters who have no token; a token carries its own flag, saved with the encounter. Not saved. */
  const [ragingSheets, setRagingSheets] = useState<Readonly<Record<string, boolean>>>({});
  const ragingSheetsRef = useRef(ragingSheets);
  ragingSheetsRef.current = ragingSheets;

  const [pendingRollRequest, setPendingRollRequest] = useState<{
    id: string;
    senderName: string;
    label: string;
    kind: 'check' | 'save';
    abilityOrSkill: string;
    dc?: number;
  } | null>(null);

  type PendingMasteryPrompt = {
    id: string;
    mastery: WeaponMastery;
    attackerId?: string;
    attackerName: string;
    targetId: string;
    targetName: string;
    prompt: string;
    saveDc?: number;
  };
  const [pendingMasteryQueue, setPendingMasteryQueue] = useState<PendingMasteryPrompt[]>([]);
  const pendingMasteryPrompt = pendingMasteryQueue[0] ?? null;
  const setPendingMasteryPrompt = useCallback((next: PendingMasteryPrompt | null) => {
    setPendingMasteryQueue(next ? [next] : []);
  }, []);
  const enqueueMasteryPrompts = useCallback((prompts: PendingMasteryPrompt[]) => {
    if (prompts.length === 0) return;
    setPendingMasteryQueue((prev) => [...prev, ...prompts]);
  }, []);
  const shiftMasteryPrompt = useCallback(() => {
    setPendingMasteryQueue((prev) => prev.slice(1));
  }, []);
  const clearMasteryPrompts = useCallback(() => {
    setPendingMasteryQueue([]);
  }, []);

  const [claimedTokenId, setClaimedTokenId] = useState<string | null>(null);
  /** Host: AI proposals waiting for Approve / Reject. */
  const [aiProposals, setAiProposals] = useState<AiProposalEntry[]>([]);

  const [compendium, setCompendium] = useState<CompendiumEntity[]>(() => {
    const map = new Map<string, CompendiumEntity>();
    for (const p of BUILTIN_CONTENT_PACKS) {
      for (const e of p.entities) map.set(e.id, e);
    }
    for (const e of initialCharacter.items) {
      if (!map.has(e.id)) map.set(e.id, e);
    }
    return Array.from(map.values());
  });

  const [rollMode, setRollMode] = useState<RollMode>('normal');

  const [free5eSyncing, setFree5eSyncing] = useState(false);
  /** True once the startup load from Dexie / built-in content has finished (or failed). Backups wait for it. */
  const [startupDone, setStartupDone] = useState(false);
  // Remember which sheet is open, so a page reload comes back to it. Only after the startup load: before that
  // `rawChar` is still the built-in demo character.
  useEffect(() => {
    if (!startupDone) return;
    try {
      localStorage.setItem(ACTIVE_CHARACTER_KEY, rawChar.id);
    } catch {
      // storage full or blocked: the reload just opens the first sheet
    }
  }, [startupDone, rawChar.id]);
  const [sourcePriority, setSourcePriority] = useState<SourceTier[]>(() => readStoredSourcePriority());
  const updateSourcePriority = useCallback((next: SourceTier[]) => {
    setSourcePriority(next);
    saveSourcePriority(next);
  }, []);
  const [dupDecisions, setDupDecisions] = useState<DuplicateDecision[]>([]);
  const [contentFixes, setContentFixes] = useState<ContentFix[]>([]);
  const [packs, setPacks] = useState<InstalledPack[]>([]);
  const packsRef = useRef<InstalledPack[]>([]);
  packsRef.current = packs;
  /** Outcome of the last "campaign packs" sync from a Live Table host (null until one ran). */
  const [tablePackSync, setTablePackSync] = useState<TablePackSyncState | null>(null);
  const tablePackRequestRef = useRef<{ wanted: TablePack[]; campaignId: string } | null>(null);
  const tablePackChainRef = useRef<Promise<unknown>>(Promise.resolve());
  /** The compendium with approved content fixes applied (fixes are a separate layer; `compendium` stays the stored data). */
  const effectiveCompendium = useMemo(() => withScoresFromText(applyFixesToList(compendium, contentFixes)), [compendium, contentFixes]);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);

  /** Concentration checks still to be rolled, per character: a hit can land on a sheet that is not open. */
  const [concChecks, setConcChecks] = useState<Readonly<Record<string, number>>>({});
  const setPendingConcDc = useCallback((dc: number | null, characterId: string = rawCharRef.current.id) => {
    setConcChecks((prev) => {
      if (dc !== null) return { ...prev, [characterId]: dc };
      if (!(characterId in prev)) return prev;
      const { [characterId]: _done, ...rest } = prev;
      return rest;
    });
  }, []);
  const clearConcChecks = useCallback(() => setConcChecks({}), []);

  /** Live combat reaction prompt (e.g., Shield on hit, Counterspell on cast) matched from a combatant's sheet. */
  const [pendingReactionPrompt, setPendingReactionPrompt] = useState<{
    combatantId: string;
    combatantName: string;
    event: import('../../engine/reactions').CombatReactionEvent;
    prompts: import('../../engine/reactions').ReactionPrompt[];
  } | null>(null);
  const clearPendingReactionPrompt = useCallback(() => setPendingReactionPrompt(null), []);

  /** Sentinel (3rd bullet): hostile attacked an adjacent ally within 5 ft of one or more Sentinel combatants. */
  const [pendingSentinelPrompt, setPendingSentinelPrompt] = useState<{
    attackerId: string;
    attackerName: string;
    targetName: string;
    triggers: { attackerId: string; attackerName: string; reachFeet: number }[];
  } | null>(null);
  const clearPendingSentinelPrompt = useCallback((attackerId?: string) => {
    if (!attackerId) {
      setPendingSentinelPrompt(null);
      return;
    }
    setPendingSentinelPrompt((prev) => {
      if (!prev) return null;
      const remaining = prev.triggers.filter((t) => t.attackerId !== attackerId);
      return remaining.length > 0 ? { ...prev, triggers: remaining } : null;
    });
  }, []);

  /** Host: Opportunity Attack prompt triggered by a remote player's `token_move`. */
  const [pendingOaPrompt, setPendingOaPrompt] = useState<{
    moverId: string;
    moverName: string;
    triggers: { attackerId: string; attackerName: string; reachFeet: number }[];
  } | null>(null);
  const clearPendingOaPrompt = useCallback((attackerId?: string) => {
    if (!attackerId) {
      setPendingOaPrompt(null);
      return;
    }
    setPendingOaPrompt((prev) => {
      if (!prev) return null;
      const remaining = prev.triggers.filter((t) => t.attackerId !== attackerId);
      return remaining.length > 0 ? { ...prev, triggers: remaining } : null;
    });
  }, []);

  /** Repeat condition saves held back for manual confirmation before rolling. */
  const [pendingRepeatSavePrompts, setPendingRepeatSavePrompts] = useState<Array<{
    id: string;
    combatantId: string;
    combatantName: string;
    effectId: string;
    effectName: string;
    conditions: string[];
    ability: AbilityKey;
    dc: number;
    when: 'start' | 'end';
    spell?: boolean;
  }>>([]);
  const clearPendingRepeatSavePrompt = useCallback((promptId?: string) => {
    if (!promptId) {
      setPendingRepeatSavePrompts([]);
      return;
    }
    setPendingRepeatSavePrompts((prev) => prev.filter((p) => p.id !== promptId));
  }, []);

  /** Host: the player whose token is active said their turn is over (the turn strip shows it for that round only). */
  const [lastTurnDone, setLastTurnDone] = useState<{ combatantId: string; round: number } | null>(null);

  const [initiativeAlert, setInitiativeAlert] = useState<{
    senderName: string;
    encounterName: string;
    timestamp: number;
  } | null>(null);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [liveStatus, setLiveStatus] = useState<{
    role: LiveTableRole;
    roomCode: string;
    peers: LivePeerInfo[];
    invites: LiveInviteInfo[];
    /** A link could not be made at all (the networks could not reach each other). */
    failed: boolean;
  }>({ role: 'idle', roomCode: '', peers: [], invites: [], failed: false });

  /** What the Live Table dialog may show of the optional TURN relay (the password itself never leaves storage). */
  const [liveTurn, setLiveTurn] = useState<{ url: string; username: string; hasCredential: boolean } | null>(() => {
    const t = getStoredTurn();
    return t ? { url: t.url, username: t.username, hasCredential: t.credential !== '' } : null;
  });

  /** An invite or reply code that arrived in the page link (#join= / #reply=): the Live Table dialog opens with it pre-filled. */
  const [incomingLiveCode, setIncomingLiveCode] = useState<{ kind: 'invite' | 'reply'; code: string } | null>(null);

  const [historyCounts, setHistoryCounts] = useState<{
    past: number;
    future: number;
    undoLabel?: string;
    redoLabel?: string;
    undoHistory: string[];
    redoHistory: string[];
  }>({ past: 0, future: 0, undoHistory: [], redoHistory: [] });

  const syncHistoryCounts = useCallback(() => {
    const past = pastRef.current;
    const future = futureRef.current;
    const nextUndoLabel = past[past.length - 1]?.label;
    const nextRedoLabel = future[future.length - 1]?.label;
    const undoHistory = past
      .slice(-15)
      .reverse()
      .map((s) => s.label || 'Edit');
    const redoHistory = future
      .slice(-15)
      .reverse()
      .map((s) => s.label || 'Edit');
    setHistoryCounts({
      past: past.length,
      future: future.length,
      ...(nextUndoLabel ? { undoLabel: nextUndoLabel } : {}),
      ...(nextRedoLabel ? { redoLabel: nextRedoLabel } : {}),
      undoHistory,
      redoHistory,
    });
  }, []);

  /**
   * Changes every time the undo history does (a new step, an undo, a redo, a restore). A toast with an Undo button
   * remembers the value from when it was made; the button only shows while the value is still the same, so it can
   * never undo some later change.
   */
  const undoTokenRef = useRef(0);
  const [undoToken, setUndoToken] = useState(0);
  const bumpUndoToken = useCallback(() => {
    undoTokenRef.current += 1;
    setUndoToken(undoTokenRef.current);
  }, []);

  const [consoleLines, setConsoleLines] = useState<ConsoleLine[]>([
    {
      id: 'init-1',
      timestamp: new Date().toLocaleTimeString(),
      text: `Sidereroll ${APP_VERSION} ready. Press Ctrl+K for Compendium Packs, D&D Beyond PDF Import, or JSON/Markdown ingestion.`,
      tone: 'info',
    },
  ]);

  const [dmRollsHidden, setDmRollsHiddenState] = useState<boolean>(readDmRollsHidden);

  const dmRollsHiddenRef = useRef(dmRollsHidden);

  dmRollsHiddenRef.current = dmRollsHidden;

  /** How many lines the console keeps in memory (grows when older lines are loaded). */
  const logKeepRef = useRef(LOG_MEMORY_BASE);

  const pendingLogRef = useRef<Array<{ lineId: string; event: GameLogEvent }>>([]);

  const logFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const campaignIdRef = useRef('');
  /** The replay session that is recording right now (set by the replay slice); game-log rows carry its id. */
  const replaySessionRef = useRef<SessionRecord | null>(null);
  /** Set by the replay slice: a player opens or closes their own session when the DM's `session_marker` arrives. */
  const sessionMarkerRef = useRef<(msg: Extract<LiveTableMessage, { type: 'session_marker' }>) => void>(() => {});

  /**
   * Host: called when the seat holding the active token sends `turn_done` (the engine already checked the seat).
   * Normal play only logs it and the DM passes the turn; a later Auto-DM replaces this handler to advance the turn.
   */
  const turnDoneRef = useRef<(info: { seatId: string; name: string; combatantId: string }) => void>(() => {});

  /**
   * Host: called when a seat's `target_attack` arrives, just before the host resolves it. Normal play ignores it;
   * the Auto-DM sets a handler that checks the attack produced a roll card.
   */
  const targetAttackRef = useRef<(info: { attackerName: string; targetIds: string[]; activityName: string }) => void>(() => {});

  /** Set by the Auto-DM slice (test-only): the `#autodm=<scenario>` fragment asks it to start. */
  const autoDmStartRef = useRef<(scenarioId: string) => void>(() => {});

  /** Ids of characters received through Live Table `character_share` since the page loaded (the Auto-DM builds its party from these). */
  const sharedCharIdsRef = useRef<Set<string>>(new Set());

  const rawCharRef = useRef(rawChar);
  const characterListRef = useRef(characterList);
  characterListRef.current = characterList;

  rawCharRef.current = rawChar;

  const encounterRef = useRef(encounter);

  encounterRef.current = encounter;

  const pastRef = useRef<HistoryStep[]>([]);

  const futureRef = useRef<HistoryStep[]>([]);

  const lastSnapshotTsRef = useRef(0);

  const isApplyingHistoryRef = useRef(false);

  const isApplyingRemoteRef = useRef(false);

  const lastBroadcastDigestRef = useRef('');

  const liveSessionRef = useRef<LiveTableSession | null>(null);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((text: string, tone: ToastMessage['tone'] = 'info', undoAction?: () => void, action?: ToastMessage['action']) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => {
      if (!undoAction && !action) {
        const idx = prev.findIndex((t) => !t.undoAction && !t.action && t.undoToken === undefined && t.text === text && t.tone === tone);
        if (idx >= 0) {
          const hit = prev[idx]!;
          const merged: ToastMessage = { ...hit, count: (hit.count ?? 1) + 1 };
          const rest = prev.filter((_, i) => i !== idx);
          return [merged, ...rest].slice(0, 3);
        }
      }
      return [{ id, text, tone, ...(undoAction ? { undoAction } : {}), ...(action ? { action } : {}) }, ...prev.slice(0, 2)];
    });
  }, []);

  /**
   * A toast that names what was just done and offers Undo. Call it right after the `persistCharacter` /
   * `persistEncounter` call(s) of the action, in the same tick: it remembers the undo step those calls just made.
   */
  const pushUndoToast = useCallback((text: string) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    // no undo step was recorded in this tick (a change applied from the table, say): a plain toast, no button
    const recordedInTick = lastSnapshotTsRef.current === 1;
    const undoToken = recordedInTick ? undoTokenRef.current : undefined;
    // Stamp the toast label onto the undo step just pushed so TopBar tooltips & logs name the action.
    if (recordedInTick && pastRef.current.length > 0) {
      const last = pastRef.current[pastRef.current.length - 1]!;
      if (!last.label) {
        last.label = text;
        syncHistoryCounts();
      }
    }
    // one Undo offer at a time: an older one is stale as soon as this action is recorded
    setToasts((prev) => [
      { id, text, tone: 'info', ...(undoToken !== undefined ? { undoToken } : {}) },
      ...prev.filter((t) => t.undoToken === undefined).slice(0, 2),
    ]);
  }, []);

  campaignIdRef.current = campaign.id;

  /** Writes the waiting game-log lines in one batch and marks the console lines with their row number. */
  const flushGameLog = useCallback(async () => {
    if (logFlushTimerRef.current !== null) {
      clearTimeout(logFlushTimerRef.current);
      logFlushTimerRef.current = null;
    }
    const batch = pendingLogRef.current;
    if (batch.length === 0) return;
    pendingLogRef.current = [];
    try {
      const keys = await appendGameLog(batch.map((b) => b.event), db);
      const seqById = new Map(batch.map((b, i) => [b.lineId, keys[i]] as const));
      setConsoleLines((prev) => prev.map((l) => (seqById.has(l.id) ? { ...l, seq: seqById.get(l.id) } : l)));
    } catch {
      // the log is a convenience: a failed write must never break a roll
    }
  }, []);

  const appendLog = useCallback(
    (text: string, tone: ConsoleLine['tone'] = 'info', opts: LogOptions = {}) => {
      const at = opts.at ?? Date.now();
      const kind = opts.kind ?? (tone === 'roll' || tone === 'crit' ? 'roll' : 'system');
      const visibility = opts.visibility ?? 'public';
      const session = liveSessionRef.current;
      const senderName = opts.senderName ?? rawCharRef.current.name;
      const senderId = opts.senderId ?? session?.senderId ?? 'local';
      // where the bonus came from: the roller picks who sees it (default nobody; remote cards keep what they arrived with)
      const audience = readBreakdownAudience();
      const hasLine = Boolean(opts.card?.breakdown) && !opts.remote;
      const localCard = opts.card && hasLine && !audience.me ? withoutBreakdown(opts.card) : opts.card;
      const sentCard = opts.card && hasLine && !audience.players ? withoutBreakdown(opts.card) : opts.card;
      const lineId = `c-${at}-${(++consoleLineSeq).toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      setConsoleLines((prev) => [
        {
          id: lineId,
          timestamp: new Date(at).toLocaleTimeString(),
          at,
          text,
          tone,
          kind,
          senderName,
          visibility,
          ...(opts.to ? { to: opts.to } : {}),
          ...(localCard ? { card: localCard } : {}),
          ...(opts.remote ? { remote: true, ...(opts.senderId ? { senderId: opts.senderId } : {}) } : {}),
        },
        ...prev.slice(0, Math.max(LOG_MEMORY_BASE, logKeepRef.current) - 1),
      ]);

      if (!opts.remote) {
        if (tone === 'roll' || tone === 'crit') {
          const snd = text.includes('[FUMBLE]') || opts.card?.fumble ? 'fumble' : tone === 'crit' ? 'crit' : 'roll';
          playTableSound(snd);
          pushToast(text, tone);
        }
        const live = session && !opts.localOnly && session.getState().role !== 'idle' ? session : null;
        if (live) {
          const isHost = live.getState().role === 'host';
          // every public roll line goes out, whatever its tone: a MISS or a passed save is 'info' but players still need to see it
          if (kind === 'roll' && visibility === 'public') {
            live.broadcast({
              type: 'roll',
              senderId,
              senderName,
              text: opts.publicText ?? text,
              tone,
              timestamp: at,
              ...(sentCard ? { card: sentCard } : {}),
            });
            // DM only: the table sees the plain card, the DM gets the line as a whisper (the host never relays whispers)
            if (!isHost && audience.dm && !audience.players && hasLine && opts.card?.breakdown) {
              live.broadcast({ type: 'whisper', senderId, senderName, to: 'dm', text: `${opts.card.label}: ${opts.card.breakdown}`, timestamp: at });
            }
          } else if (kind === 'chat' && visibility === 'public') {
            live.broadcast({ type: 'chat', senderId, senderName, text, timestamp: at });
          } else if (kind === 'whisper' && opts.to) {
            const whisper = { type: 'whisper' as const, senderId, senderName, to: opts.to, text, timestamp: at, ...(sentCard ? { card: sentCard } : {}) };
            // the DM addresses one player directly; a player's whisper to the DM goes out on their own links only (the host never relays it)
            if (isHost && opts.to !== 'dm') live.sendTo(opts.to, whisper);
            else live.broadcast(whisper);
          }
        }
      }

      // the game log keeps play (rolls, chat, whispers this browser can see), not system chatter
      if (kind !== 'system' && campaignIdRef.current) {
        pendingLogRef.current.push({
          lineId,
          event: {
            campaignId: campaignIdRef.current,
            timestamp: at,
            kind,
            senderId,
            senderName,
            visibility,
            tone,
            text,
            ...(localCard ? { card: localCard } : {}),
            ...(opts.to ? { to: opts.to } : {}),
            ...(opts.remote ? { remote: true } : {}),
            ...(replaySessionRef.current ? { sessionId: replaySessionRef.current.id } : {}),
          },
        });
        if (logFlushTimerRef.current === null) {
          logFlushTimerRef.current = setTimeout(() => {
            void flushGameLog();
          }, 300);
        }
      }
    },
    [pushToast, flushGameLog]
  );

  useEffect(() => {
    const flushNow = () => {
      void flushGameLog();
    };
    const onHidden = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onHidden);
      flushNow();
    };
  }, [flushGameLog]);

  /** Who sees a roll the DM makes for `attacker` against `targets` (see `visibilityForCombatRoll`). */
  const rollVisibility = useCallback(
    (attacker?: RollActor, targets: readonly RollActor[] = []): LogVisibility =>
      visibilityForCombatRoll({
        attacker,
        targets,
        dmHidesMonsterRolls: dmRollsHiddenRef.current,
        isHost: (liveSessionRef.current?.getState().role ?? 'idle') !== 'player',
      }),
    []
  );

  const setDmRollsHidden = useCallback((hidden: boolean) => {
    setDmRollsHiddenState(hidden);
    try {
      localStorage.setItem(DM_ROLL_VISIBILITY_KEY, hidden ? '1' : '0');
    } catch {
      // storage can be blocked; the switch still works for this session
    }
  }, []);

  const recordUndoSnapshot = useCallback((label?: string) => {
    if (isApplyingHistoryRef.current || isApplyingRemoteRef.current) return;
    if (lastSnapshotTsRef.current === 1) return;
    lastSnapshotTsRef.current = 1;
    queueMicrotask(() => {
      lastSnapshotTsRef.current = 0;
    });
    pastRef.current = [
      ...pastRef.current.slice(-24),
      {
        rawChar: structuredClone(rawCharRef.current),
        encounter: structuredClone(encounterRef.current),
        ...(label ? { label } : {}),
      },
    ];
    futureRef.current = [];
    syncHistoryCounts();
    bumpUndoToken();
  }, [bumpUndoToken, syncHistoryCounts]);

  useStoreHydration({
    db,
    initialCharacter,
    initialEncounter,
    defaultCampaign,
    readActiveCharacterId,
    appendLog,
    setRawChar,
    setCharacterList,
    setEncounter,
    setEncounterList,
    setCampaign,
    setCampaignList,
    setScenes,
    setDupDecisions,
    setContentFixes,
    setPacks,
    setCompendium,
    setFree5eSyncing,
    setStartupDone,
  });

  const [houseRules, setHouseRules] = useState<HouseRulesConfig>(() => readStoredHouseRules());

  const updateHouseRules = useCallback((next: HouseRulesConfig) => {
    setHouseRules(next);
    saveHouseRules(next);
  }, []);

  const resolvedSheet: ResolvedCharacterSheet = useMemo(
    () => computeCharacterSheet(rawChar, houseRules),
    [rawChar, houseRules]
  );

  // Another tab of this browser saved a character: take its copy, so this tab's next save does not write an
  // old sheet over the newer one. Nothing is saved or added to undo here; the other tab already saved it.
  const tabSyncRef = useRef<TabSync | null>(null);
  useEffect(() => {
    const sync = createTabSync(openTabSyncChannel(), (incoming) => {
      setCharacterList((list) => (list.some((c) => c.id === incoming.id) ? list.map((c) => (c.id === incoming.id ? incoming : c)) : [...list, incoming]));
      if (rawCharRef.current.id === incoming.id) {
        rawCharRef.current = incoming;
        setRawChar(incoming);
      }
    });
    tabSyncRef.current = sync;
    return () => {
      tabSyncRef.current = null;
      sync.close();
    };
  }, []);

  const persistSafely = useCallback(
    (label: string, write: () => Promise<void>) => {
      const attempt = () => {
        void write().catch((err) => {
          const reason = err instanceof Error ? err.message : 'Storage write failed';
          const msg = `Could not save ${label}: ${reason}`;
          appendLog(msg, 'warn');
          pushToast(msg, 'warn', undefined, {
            label: 'Retry save',
            onClick: () => {
              attempt();
            },
          });
        });
      };
      attempt();
    },
    [appendLog, pushToast]
  );

  const persistCharacter = useCallback(
    (updater: (prev: RawCharacterState) => RawCharacterState) => {
      recordUndoSnapshot();
      const drafted = updater(rawCharRef.current);
      const totalAbilities = {
        str: drafted.baseAbilities.str + drafted.bonusAbilities.str,
        dex: drafted.baseAbilities.dex + drafted.bonusAbilities.dex,
        con: drafted.baseAbilities.con + drafted.bonusAbilities.con,
        int: drafted.baseAbilities.int + drafted.bonusAbilities.int,
        wis: drafted.baseAbilities.wis + drafted.bonusAbilities.wis,
        cha: drafted.baseAbilities.cha + drafted.bonusAbilities.cha,
      };
      const withClassPools = syncClassResourcePools(drafted.classes, drafted.resources, totalAbilities, packsRef.current, drafted.ruleset);
      const syncedResources = syncSpellSlotPools(drafted.classes, withClassPools, drafted.ruleset);
      const next = { ...drafted, resources: syncedResources };
      rawCharRef.current = next;
      setRawChar(next);
      setCharacterList((list) =>
        list.some((c) => c.id === next.id)
          ? list.map((c) => (c.id === next.id ? next : c))
          : [...list, next]
      );
      persistSafely(next.name || 'character', () => saveCharacter(next, db));
      tabSyncRef.current?.announceCharacter(next);
    },
    [recordUndoSnapshot, persistSafely]
  );

  const persistEncounter = useCallback(
    (updater: (prev: CombatEncounterState) => CombatEncounterState, fallenSheets?: ReadonlyArray<{ id: string; name: string }>) => {
      recordUndoSnapshot();
      const prev = encounterRef.current;
      // falling to 0 HP ends concentration on every path, in the same undo step as the damage
      const { state: fallen, lines, ids } = endConcentrationOfFallen(prev, updater(prev), fallenSheets);
      // conditions come and go with the effects that own them; a player's copy is the DM's, already settled
      const next = isApplyingRemoteRef.current ? endRageOfFallen(fallen) : settleEffectConditions(prev, endRageOfFallen(fallen));
      encounterRef.current = next;
      setEncounter(next);
      setEncounterList((list) =>
        list.some((e) => e.id === next.id)
          ? list.map((e) => (e.id === next.id ? next : e))
          : [...list, next]
      );
      persistSafely(next.name || 'encounter', () => saveEncounter(next, db));
      const won = livePlayerRef.current ? null : fightWonLine(prev, next);
      if (won) appendLog(won, 'crit');
      const wokeLines = isApplyingRemoteRef.current ? [] : damageEndedLines(prev, next);
      for (const l of wokeLines) appendLog(l, 'info');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line) appendLog(line, 'warn');
        setPendingConcDc(null, ids[i] ?? '');
      }
    },
    [recordUndoSnapshot, appendLog, setPendingConcDc, persistSafely]
  );

  /**
   * A change to a saved sheet that is not the open one (a hit on another party member). It is part of the same
   * undo step as the token's change, so the two cannot drift apart.
   */
  const persistSavedCharacter = useCallback(
    (characterId: string, updater: (prev: RawCharacterState) => RawCharacterState) => {
      const prev = characterListRef.current.find((c) => c.id === characterId);
      if (!prev) return;
      const next = updater(prev);
      recordUndoSnapshot();
      const step = pastRef.current[pastRef.current.length - 1];
      if (step && !isApplyingRemoteRef.current && !step.sheets?.some((s) => s.id === characterId)) {
        step.sheets = [...(step.sheets ?? []), vitalsOf(prev)];
      }
      characterListRef.current = characterListRef.current.map((c) => (c.id === characterId ? next : c));
      setCharacterList((list) => list.map((c) => (c.id === characterId ? next : c)));
      persistSafely(next.name || 'character', () => saveCharacter(next, db));
      tabSyncRef.current?.announceCharacter(next);
    },
    [recordUndoSnapshot, persistSafely]
  );

  /**
   * The sheet behind a token takes over the conditions an effect put on the token or took off it. Part of the token's
   * change, so it is no undo step of its own.
   */
  const followTokenConditions = useCallback((characterId: string, added: readonly string[], removed: readonly string[]) => {
    const current = rawCharRef.current.id === characterId ? rawCharRef.current : characterListRef.current.find((c) => c.id === characterId);
    if (!current) return;
    const arriving = added.filter((x) => !current.conditions.includes(x));
    if (arriving.length === 0 && !removed.some((x) => current.conditions.includes(x))) return;
    const next: RawCharacterState = {
      ...current,
      conditions: [...current.conditions.filter((x) => !removed.includes(x)), ...arriving],
      ...(arriving.some(isIncapacitating) ? { items: endSpellEffects(current.items, 'concentration') } : {}),
    };
    if (rawCharRef.current.id === characterId) {
      rawCharRef.current = next;
      setRawChar(next);
    }
    characterListRef.current = characterListRef.current.map((c) => (c.id === characterId ? next : c));
    setCharacterList((list) => list.map((c) => (c.id === characterId ? next : c)));
    persistSafely(next.name || 'character', () => saveCharacter(next, db));
    tabSyncRef.current?.announceCharacter(next);
  }, [persistSafely]);

  /** Puts a history step's saved sheets back and returns what they held, for the way back. */
  const restoreSheets = useCallback((sheets: SheetVitals[] | undefined): SheetVitals[] | undefined => {
    if (!sheets?.length) return undefined;
    const held: SheetVitals[] = [];
    const changed = new Map<string, RawCharacterState>();
    for (const vitals of sheets) {
      const current = characterListRef.current.find((c) => c.id === vitals.id);
      if (!current) continue;
      held.push(vitalsOf(current));
      const next = { ...current, ...vitals };
      changed.set(next.id, next);
      persistSafely(next.name || 'character', () => saveCharacter(next, db));
      tabSyncRef.current?.announceCharacter(next);
    }
    characterListRef.current = characterListRef.current.map((c) => changed.get(c.id) ?? c);
    setCharacterList((list) => list.map((c) => changed.get(c.id) ?? c));
    return held;
  }, [persistSafely]);

  /** A Live Table player's claimed token stands for their open sheet; otherwise the character's own token. */
  const rageTokenOf = useCallback((enc: CombatEncounterState, characterId: string, player: { claimed: string | null } | null) => {
    // unclaimed, the DM would not take the switch and the next update would undo it: it waits in `ragingSheets`
    if (player && characterId === rawCharRef.current.id) return enc.combatants.find((c) => c.id === player.claimed);
    return enc.combatants.find((c) => c.kind === 'pc' && (c.characterId ?? c.id) === characterId);
  }, []);

  const livePlayer = useMemo(() => (liveStatus.role === 'player' ? { claimed: claimedTokenId } : null), [liveStatus.role, claimedTokenId]);
  const livePlayerRef = useRef(livePlayer);
  livePlayerRef.current = livePlayer;

  /** Switches Rage for one character: on their token when they have one, which every attacker reads. */
  const setRage = useCallback(
    (on: boolean, characterId: string = rawCharRef.current.id) => {
      const player = livePlayerRef.current;
      const token = rageTokenOf(encounterRef.current, characterId, player);
      setRagingSheets((prev) => {
        const { [characterId]: _had, ...rest } = prev;
        return token || !on ? rest : { ...rest, [characterId]: true };
      });
      if (!token) {
        if (on && player && characterId === rawCharRef.current.id) appendLog('Rage is on. The DM sees it once you have claimed your token.', 'info');
        return;
      }
      if (Boolean(token.raging) === on) return;
      persistEncounter((prev) => ({ ...prev, combatants: prev.combatants.map((c) => (c.id === token.id ? { ...c, raging: on } : c)) }));
      const session = liveSessionRef.current;
      if (session && player?.claimed === token.id) {
        session.broadcast({ type: 'token_rage', senderId: session.senderId, senderName: rawCharRef.current.name, combatantId: token.id, on });
      }
    },
    [persistEncounter, rageTokenOf, appendLog]
  );

  // a player who switched Rage on before they had a token: it goes to the DM as soon as they hold one
  const heldRageToken = livePlayer?.claimed && ragingSheets[rawChar.id] ? encounter.combatants.some((c) => c.id === livePlayer.claimed) : false;
  useEffect(() => {
    if (heldRageToken) setRage(true);
  }, [heldRageToken, setRage]);

  // anyone else: once a token is there (added, or a removal undone) it alone says whether they rage
  useEffect(() => {
    if (livePlayer) return;
    const onToken = Object.keys(ragingSheets).filter((id) => rageTokenOf(encounter, id, null));
    if (onToken.length > 0) setRagingSheets((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !onToken.includes(id))));
  }, [livePlayer, encounter, ragingSheets, rageTokenOf]);

  /** Host: checks handed to players and not yet settled, by token. Player: the check the DM asked for, by character. */
  const seatChecksRef = useRef(new Map<string, { holder: string; characterId: string }>());
  const hostCheckRef = useRef(new Map<string, string>());

  /** Host: a damaged character who has a player gets the check in that player's browser, concentrating or not (only they know). */
  const promptSeatConcentration = useCallback((combatantId: string, dc: number) => {
    const session = liveSessionRef.current;
    if (!session || session.getState().role !== 'host') return;
    const holder = session.holderOfToken(combatantId);
    const node = encounterRef.current.combatants.find((c) => c.id === combatantId);
    if (!holder || !node || node.kind !== 'pc') return;
    seatChecksRef.current.set(combatantId, { holder, characterId: node.characterId ?? node.id });
    session.sendTo(holder, { type: 'conc_check', senderId: session.senderId, to: holder, combatantId, dc });
  }, []);

  /** The same for death saves: the count is on the player's own sheet. Nothing happens without a seat on the token. */
  const sendSeatDeathHit = useCallback((combatantId: string, failures: number) => {
    const session = liveSessionRef.current;
    if (!session || failures <= 0 || session.getState().role !== 'host') return;
    const holder = session.holderOfToken(combatantId);
    if (holder) session.sendTo(holder, { type: 'death_hit', senderId: session.senderId, to: holder, combatantId, failures });
  }, []);

  /** A check was rolled or given up on this side: tell the other one, so only one roll counts. */
  const settleConcentration = useCallback((characterId: string, passed: boolean) => {
    const session = liveSessionRef.current;
    if (!session) return;
    const asked = hostCheckRef.current.get(characterId);
    if (asked !== undefined) {
      hostCheckRef.current.delete(characterId);
      session.broadcast({ type: 'conc_result', senderId: session.senderId, senderName: rawCharRef.current.name, combatantId: asked, passed });
    }
    for (const [combatantId, check] of seatChecksRef.current) {
      if (check.characterId !== characterId) continue;
      seatChecksRef.current.delete(combatantId);
      session.sendTo(check.holder, { type: 'conc_settled', senderId: session.senderId, to: check.holder, combatantId, passed });
    }
  }, []);

  const rageToken = rageTokenOf(encounter, rawChar.id, livePlayer);
  const raging = rageToken ? Boolean(rageToken.raging) : Boolean(ragingSheets[rawChar.id]);
  const shownBuffs = useMemo(() => ({ ...activeBuffs, rage: raging }), [activeBuffs, raging]);

  const undoSteps = useCallback((count = 1) => {
    if (!Number.isFinite(count) || count < 1 || pastRef.current.length === 0) return;
    const steps = Math.min(Math.floor(count), pastRef.current.length);
    isApplyingHistoryRef.current = true;
    try {
      let lastSnapshot = pastRef.current[pastRef.current.length - 1]!;
      let held: ReturnType<typeof restoreSheets> = undefined;
      for (let i = 0; i < steps; i++) {
        const prevSnapshot = pastRef.current[pastRef.current.length - 1];
        if (!prevSnapshot) break;
        pastRef.current = pastRef.current.slice(0, -1);
        held = restoreSheets(prevSnapshot.sheets);
        futureRef.current = [
          ...futureRef.current.slice(-24),
          {
            ...(held ? { sheets: held } : {}),
            ...(prevSnapshot.label ? { label: prevSnapshot.label } : {}),
            rawChar: structuredClone(rawCharRef.current),
            encounter: structuredClone(encounterRef.current),
          },
        ];
        rawCharRef.current = prevSnapshot.rawChar;
        encounterRef.current = prevSnapshot.encounter;
        lastSnapshot = prevSnapshot;
      }
      setRawChar(lastSnapshot.rawChar);
      setEncounter(lastSnapshot.encounter);
      persistSafely(lastSnapshot.rawChar.name || 'character', () => saveCharacter(lastSnapshot.rawChar, db));
      persistSafely(lastSnapshot.encounter.name || 'encounter', () => saveEncounter(lastSnapshot.encounter, db));
      setCharacterList((list) =>
        list.map((c) => (c.id === lastSnapshot.rawChar.id ? lastSnapshot.rawChar : c))
      );
      setEncounterList((list) =>
        list.map((e) => (e.id === lastSnapshot.encounter.id ? lastSnapshot.encounter : e))
      );
      syncHistoryCounts();
      bumpUndoToken();
      setPendingMasteryQueue([]);
      const undoMsg = steps > 1
        ? `Undid ${steps} steps (to before: ${lastSnapshot.label || 'Edit'})`
        : lastSnapshot.label
          ? `Undid: ${lastSnapshot.label}`
          : 'Undid last change.';
      appendLog(undoMsg, 'info');
      pushToast(undoMsg, 'info');
    } finally {
      isApplyingHistoryRef.current = false;
    }
  }, [appendLog, pushToast, bumpUndoToken, restoreSheets, syncHistoryCounts, persistSafely]);

  const redoSteps = useCallback((count = 1) => {
    if (!Number.isFinite(count) || count < 1 || futureRef.current.length === 0) return;
    const steps = Math.min(Math.floor(count), futureRef.current.length);
    isApplyingHistoryRef.current = true;
    try {
      let lastSnapshot = futureRef.current[futureRef.current.length - 1]!;
      let held: ReturnType<typeof restoreSheets> = undefined;
      for (let i = 0; i < steps; i++) {
        const nextSnapshot = futureRef.current[futureRef.current.length - 1];
        if (!nextSnapshot) break;
        futureRef.current = futureRef.current.slice(0, -1);
        held = restoreSheets(nextSnapshot.sheets);
        pastRef.current = [
          ...pastRef.current.slice(-24),
          {
            ...(held ? { sheets: held } : {}),
            ...(nextSnapshot.label ? { label: nextSnapshot.label } : {}),
            rawChar: structuredClone(rawCharRef.current),
            encounter: structuredClone(encounterRef.current),
          },
        ];
        rawCharRef.current = nextSnapshot.rawChar;
        encounterRef.current = nextSnapshot.encounter;
        lastSnapshot = nextSnapshot;
      }
      setRawChar(lastSnapshot.rawChar);
      setEncounter(lastSnapshot.encounter);
      persistSafely(lastSnapshot.rawChar.name || 'character', () => saveCharacter(lastSnapshot.rawChar, db));
      persistSafely(lastSnapshot.encounter.name || 'encounter', () => saveEncounter(lastSnapshot.encounter, db));
      setCharacterList((list) =>
        list.map((c) => (c.id === lastSnapshot.rawChar.id ? lastSnapshot.rawChar : c))
      );
      setEncounterList((list) =>
        list.map((e) => (e.id === lastSnapshot.encounter.id ? lastSnapshot.encounter : e))
      );
      syncHistoryCounts();
      bumpUndoToken();
      const redoMsg = steps > 1
        ? `Redid ${steps} steps (to: ${lastSnapshot.label || 'Edit'})`
        : lastSnapshot.label
          ? `Redid: ${lastSnapshot.label}`
          : 'Redid change.';
      appendLog(redoMsg, 'info');
      pushToast(redoMsg, 'info');
    } finally {
      isApplyingHistoryRef.current = false;
    }
  }, [appendLog, pushToast, bumpUndoToken, restoreSheets, syncHistoryCounts, persistSafely]);

  const undo = useCallback(() => {
    undoSteps(1);
  }, [undoSteps]);

  const redo = useCallback(() => {
    redoSteps(1);
  }, [redoSteps]);

  const clearConsoleLog = useCallback(() => {
    setConsoleLines([]);
  }, []);

  const onRemoteMessageRef = useRef<(msg: LiveTableMessage) => void>(() => {});

  const onLiveEventRef = useRef<(event: LiveSessionEvent) => void>(() => {});

  const persistCampaign = useCallback(
    (updater: (prev: CampaignRecord) => CampaignRecord) => {
      const next = updater(campaignRef.current);
      campaignRef.current = next;
      setCampaign(next);
      setCampaignList((list) =>
        list.some((c) => c.id === next.id)
          ? list.map((c) => (c.id === next.id ? next : c))
          : [...list, next]
      );
      persistSafely(next.name || 'campaign', () => saveCampaign(next, db));
    },
    [persistSafely]
  );

  const playerDisplayChannelRef = useRef<BroadcastChannel | null>(null);

  const sharedHandoutRef = useRef<SharedHandoutPayload | null>(null);

  sharedHandoutRef.current = activeSharedHandout;

  const activePingsRef = useRef<MapPingEvent[]>([]);

  activePingsRef.current = activePings;

  return {
    db,
    defaultCampaign,
    rawChar,
    setRawChar,
    characterList,
    setCharacterList,
    encounter,
    setEncounter,
    encounterList,
    setEncounterList,
    campaign,
    setCampaign,
    campaignList,
    setCampaignList,
    scenes,
    setScenes,
    activePings,
    setActivePings,
    activeSharedHandout,
    setActiveSharedHandout,
    activeSharedShop,
    setActiveSharedShop,
    pendingShopRequests,
    setPendingShopRequests,
    activeBuffs: shownBuffs,
    setActiveBuffs,
    setRage,
    seatChecksRef,
    hostCheckRef,
    promptSeatConcentration,
    sendSeatDeathHit,
    settleConcentration,
    ragingSheetsRef,
    setRagingSheets,
    activeRiders,
    setActiveRiders,
    pendingRollRequest,
    setPendingRollRequest,
    pendingMasteryPrompt,
    setPendingMasteryPrompt,
    enqueueMasteryPrompts,
    shiftMasteryPrompt,
    clearMasteryPrompts,
    claimedTokenId,
    setClaimedTokenId,
    aiProposals,
    setAiProposals,
    compendium,
    setCompendium,
    rollMode,
    setRollMode,
    free5eSyncing,
    setFree5eSyncing,
    startupDone,
    sourcePriority,
    updateSourcePriority,
    dupDecisions,
    setDupDecisions,
    contentFixes,
    setContentFixes,
    packs,
    setPacks,
    tablePackSync,
    setTablePackSync,
    tablePackRequestRef,
    tablePackChainRef,
    effectiveCompendium,
    pendingImport,
    setPendingImport,
    pendingConcDc: concChecks[rawChar.id] ?? null,
    setPendingConcDc,
    clearConcChecks,
    pendingReactionPrompt,
    setPendingReactionPrompt,
    clearPendingReactionPrompt,
    pendingSentinelPrompt,
    setPendingSentinelPrompt,
    clearPendingSentinelPrompt,
    pendingOaPrompt,
    setPendingOaPrompt,
    clearPendingOaPrompt,
    pendingRepeatSavePrompts,
    setPendingRepeatSavePrompts,
    clearPendingRepeatSavePrompt,
    lastTurnDone,
    setLastTurnDone,
    initiativeAlert,
    setInitiativeAlert,
    toasts,
    setToasts,
    liveStatus,
    setLiveStatus,
    incomingLiveCode,
    setIncomingLiveCode,
    liveTurn,
    setLiveTurn,
    historyCounts,
    setHistoryCounts,
    undoToken,
    bumpUndoToken,
    pushUndoToast,
    consoleLines,
    setConsoleLines,
    rawCharRef,
    encounterRef,
    pastRef,
    futureRef,
    lastSnapshotTsRef,
    isApplyingHistoryRef,
    isApplyingRemoteRef,
    lastBroadcastDigestRef,
    liveSessionRef,
    dismissToast,
    pushToast,
    appendLog,
    flushGameLog,
    rollVisibility,
    dmRollsHidden,
    dmRollsHiddenRef,
    setDmRollsHidden,
    logKeepRef,
    campaignIdRef,
    replaySessionRef,
    sessionMarkerRef,
    turnDoneRef,
    targetAttackRef,
    autoDmStartRef,
    sharedCharIdsRef,
    recordUndoSnapshot,
    houseRules,
    setHouseRules,
    updateHouseRules,
    resolvedSheet,
    persistCharacter,
    persistSavedCharacter,
    followTokenConditions,
    persistEncounter,
    undo,
    redo,
    undoSteps,
    redoSteps,
    clearConsoleLog,
    onRemoteMessageRef,
    onLiveEventRef,
    persistCampaign,
    playerDisplayChannelRef,
    sharedHandoutRef,
    activePingsRef,
  };
}

/** An import waiting behind the preview dialog: nothing is written until `commit` runs. */
export interface PendingImport {
  label: string;
  plan: ImportPlan;
  /** What the import pipeline repaired / rejected (shown, expandable, in the preview). */
  report?: ImportReport;
  commit: () => Promise<void>;
  /** A character import whose file names no rules: the player picks 2014 or 2024 in the preview. */
  rulesetChoice?: RulesetChoice;
  /** Builds the preview again for the picked rules (from the file that is already read). */
  reStage?: (ruleset: ChoosableRuleset) => void;
}

export interface RulesetChoice {
  /** What the file's content suggests (null = no clear sign) and why. */
  suggested: ChoosableRuleset | null;
  reason: string;
  /** The pick; null = nothing picked yet (Import waits). */
  selected: ChoosableRuleset | null;
  /** How many characters this one answer covers. */
  characters: number;
}

export type StoreCore = ReturnType<typeof useStoreCore>;
