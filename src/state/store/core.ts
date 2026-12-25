import { withScoresFromText } from '../../engine/monster-abilities';
import { createTabSync, openTabSyncChannel, type TabSync } from '../../storage/tab-sync';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

let consoleLineSeq = 0;
import { CampaignRecord, SharedHandoutPayload } from '../../types/campaign';
import { RawCharacterState, ResolvedCharacterSheet } from '../../types/character';
import { BattlemapScene, CombatEncounterState, MapPingEvent } from '../../types/combat';
import { CompendiumEntity } from '../../types/compendium';
import type { DuplicateDecision, SourceTier } from '../../engine/compendium-dedupe';
import type { ContentFix } from '../../types/content-fix';
import { applyFixesToList } from '../../engine/content-fixes';
import type { ImportPlan } from '../../engine/import-preview';
import type { ChoosableRuleset } from '../../engine/ruleset-suggestion';
import { summarizeReport, type ImportReport } from '../../engine/import-pipeline';
import { ActiveBuffState, RollMode } from '../../types/core';
import { computeCharacterSheet, syncSpellSlotPools } from '../../engine/rules-math';
import { BUILTIN_CONTENT_PACKS, RETIRED_BUILTIN_IDS } from '../../engine/srd-packs';
import { CUSTOM_REPO_CHARACTERS, loadCustomRepoEntities } from '../../engine/custom-content-loader';
import { fetchCampaignPackFromGitHub, fetchFree5eSpellClassPatch, toInstalledPack } from '../../engine/campaign-repo-sync';
import type { InstalledPack } from '../../types/pack';
import { HouseRulesConfig, readStoredHouseRules, saveHouseRules } from '../../engine/ruleset-config';
import { syncClassResourcePools } from '../../engine/classes';
import { createDefaultCampaign } from '../../engine/dm-tools';
import { migrateCampaignPacks, type TablePack, type TablePackSyncState } from '../../engine/campaign-packs';
import { getStoredTurn } from '../../storage/live-turn';
import { AiProposalEntry, LiveInviteInfo, LivePeerInfo, LiveSessionEvent, LiveTableMessage, LiveTableRole, LiveTableSession } from '../../engine/live-sync';
import { playTableSound } from '../../engine/sound';
import { buildVariantBaseIndex, migrateCharacterVariants } from '../../engine/magic-variants';
import {
  db,
  removeFree5eIndexJunk,
  saveCampaign,
  saveCharacter,
  appendGameLog,
  saveEncounter,
  savePack,
  upsertCompendiumEntities,
} from '../../storage/db';
import { readStoredSourcePriority, saveSourcePriority } from '../../storage/source-priority';
import { APP_VERSION } from '../../version';
import { entitiesWithCleanNames } from '../../engine/import-normalize';
import { BUILTIN_FINGERPRINT_KEY, builtinFingerprint } from '../../engine/builtin-fingerprint';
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
type HistoryStep = { rawChar: RawCharacterState; encounter: CombatEncounterState; sheets?: SheetVitals[] };

const vitalsOf = (c: RawCharacterState): SheetVitals => ({
  id: c.id,
  hp: { ...c.hp },
  wildShapeForm: c.wildShapeForm ? structuredClone(c.wildShapeForm) : null,
  deathSaves: { ...c.deathSaves },
  conditions: [...c.conditions],
});

export function useStoreCore(initialCharacter: RawCharacterState, initialEncounter: CombatEncounterState) {
  const defaultCampaign = useMemo(() => createDefaultCampaign(), []);

  const [rawChar, setRawChar] = useState<RawCharacterState>(initialCharacter);

  const [characterList, setCharacterList] = useState<RawCharacterState[]>([initialCharacter]);

  const [encounter, setEncounter] = useState<CombatEncounterState>(initialEncounter);

  const [encounterList, setEncounterList] = useState<CombatEncounterState[]>([initialEncounter]);

  const [campaign, setCampaign] = useState<CampaignRecord>(defaultCampaign);

  const [campaignList, setCampaignList] = useState<CampaignRecord[]>([defaultCampaign]);

  const [scenes, setScenes] = useState<BattlemapScene[]>([]);

  const [activePings, setActivePings] = useState<MapPingEvent[]>([]);

  const [activeSharedHandout, setActiveSharedHandout] = useState<SharedHandoutPayload | null>(null);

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

  const [historyCounts, setHistoryCounts] = useState({ past: 0, future: 0 });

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

  const pushToast = useCallback((text: string, tone: ToastMessage['tone'] = 'info', undoAction?: () => void) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [{ id, text, tone, ...(undoAction ? { undoAction } : {}) }, ...prev.slice(0, 2)]);
  }, []);

  /**
   * A toast that names what was just done and offers Undo. Call it right after the `persistCharacter` /
   * `persistEncounter` call(s) of the action, in the same tick: it remembers the undo step those calls just made.
   */
  const pushUndoToast = useCallback((text: string) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    // no undo step was recorded in this tick (a change applied from the table, say): a plain toast, no button
    const undoToken = lastSnapshotTsRef.current === 1 ? undoTokenRef.current : undefined;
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
      const keys = await appendGameLog(batch.map((b) => b.event));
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

  const recordUndoSnapshot = useCallback(() => {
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
      },
    ];
    futureRef.current = [];
    setHistoryCounts({ past: pastRef.current.length, future: 0 });
    bumpUndoToken();
  }, [bumpUndoToken]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [allSaved, savedEncounters, savedCampaigns, savedScenes] = await Promise.all([
          db.characters.toArray(),
          db.encounters.toArray(),
          db.campaigns.toArray(),
          db.scenes.toArray(),
        ]);
        if (active && allSaved.length > 0) {
          const existingIds = new Set(allSaved.map((c) => c.id));
          const missingRepoChars = CUSTOM_REPO_CHARACTERS.filter((c) => !existingIds.has(c.id));
          for (const rc of missingRepoChars) {
            await saveCharacter(rc);
          }
          // Old saves hold "+1 Longsword" as its own item: turn it into the base item + magic bonus.
          const variantIdx = buildVariantBaseIndex(BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities));
          const combined: RawCharacterState[] = [];
          for (const ch of [...allSaved, ...missingRepoChars]) {
            const m = migrateCharacterVariants(ch, variantIdx);
            if (m.changed) await saveCharacter(m.character);
            combined.push(m.character);
          }
          setCharacterList(combined);
          // open the sheet that was open before the reload
          const lastId = readActiveCharacterId();
          setRawChar(combined.find((c) => c.id === lastId) ?? combined[0]!);
        } else {
          await saveCharacter(initialCharacter);
          await upsertCompendiumEntities(initialCharacter.items, { trackChange: false });
          for (const rc of CUSTOM_REPO_CHARACTERS) {
            await saveCharacter(rc);
          }
          if (active && CUSTOM_REPO_CHARACTERS.length > 0) {
            setCharacterList([initialCharacter, ...CUSTOM_REPO_CHARACTERS]);
          }
        }
        if (active && savedEncounters.length > 0) {
          setEncounterList(savedEncounters);
          const primary =
            savedEncounters.find((e) => e.id === initialEncounter.id) ?? savedEncounters[0]!;
          setEncounter(primary);
        } else {
          await saveEncounter(initialEncounter);
          if (active) setEncounterList([initialEncounter]);
        }
        if (active && savedCampaigns.length > 0) {
          // older saves have one `externalRepo` and no `packs`: it becomes packs[0]
          const campaigns: CampaignRecord[] = [];
          for (const c of savedCampaigns) {
            const m = migrateCampaignPacks(c);
            if (m !== c) await saveCampaign(m);
            campaigns.push(m);
          }
          setCampaignList(campaigns);
          setCampaign(campaigns[0]!);
        } else {
          await saveCampaign(defaultCampaign);
          if (active) setCampaignList([defaultCampaign]);
        }
        if (active && savedScenes.length > 0) {
          setScenes(savedScenes);
        }
        const savedDecisions = await db.dupDecisions.toArray();
        if (active) setDupDecisions(savedDecisions);
        const savedFixes = await db.contentFixes.toArray();
        if (active) setContentFixes(savedFixes);
        const savedPacks = await db.packs.toArray();
        if (active) setPacks(savedPacks);
        const basePackEntities = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities);
        const customRepoEntities = await loadCustomRepoEntities();
        const combinedEntities = [...basePackEntities, ...customRepoEntities];
        // built-in rows only change with a new app version: skip re-writing them when the fingerprint
        // matches and every row is still there (always write in dev, where content files change live)
        const builtinIds = combinedEntities.map((e) => e.id);
        const fingerprint = builtinFingerprint(APP_VERSION, builtinIds);
        let canSkipBuiltins = false;
        if (!import.meta.env.DEV) {
          try {
            if (localStorage.getItem(BUILTIN_FINGERPRINT_KEY) === fingerprint) {
              const have = await db.compendium.where(':id').anyOf(builtinIds).primaryKeys();
              canSkipBuiltins = have.length === new Set(builtinIds).size;
            }
          } catch {
            // no storage or a read error: just upsert
          }
        }
        if (!canSkipBuiltins) {
          await upsertCompendiumEntities(combinedEntities, { trackChange: false });
          try {
            localStorage.setItem(BUILTIN_FINGERPRINT_KEY, fingerprint);
          } catch {
            // ignore
          }
        }
        await removeFree5eIndexJunk();
        // rebuildable built-in rows that were retired (sheet copies are untouched)
        await db.compendium.bulkDelete([...RETIRED_BUILTIN_IDS]);
        let refreshed = await db.compendium.toArray();
        // old Free5e syncs stored names like "&#160;&#160;Dulcimer": clean them in place (same ids)
        const renamed = entitiesWithCleanNames(refreshed);
        if (renamed.length > 0) {
          await upsertCompendiumEntities(renamed, { trackChange: false });
          const renamedById = new Map(renamed.map((e) => [e.id, e]));
          refreshed = refreshed.map((e) => renamedById.get(e.id) ?? e);
        }
        if (active && refreshed.length > 0) {
          setCompendium(refreshed);
        } else if (active && customRepoEntities.length > 0) {
          setCompendium(combinedEntities);
        }

        const hasFree5e = refreshed.some((e) => e.id.startsWith('free5e-'));
        const alreadyAutoSynced =
          typeof localStorage !== 'undefined' &&
          localStorage.getItem('sidereroll-free5e-autosynced') === '1';
        // installs from before class spell lists were read: fetch just those pages once, quietly
        const CLASSES_FLAG = 'sidereroll-free5e-classes-v1';
        let classesDone = true;
        try {
          classesDone = typeof localStorage === 'undefined' || localStorage.getItem(CLASSES_FLAG) === '1';
        } catch {
          // no storage: skip the catch-up
        }
        if (active && hasFree5e && !classesDone) {
          void fetchFree5eSpellClassPatch(refreshed.filter((e) => e.id.startsWith('free5e-') && e.category === 'spell'))
            .then(async (changed) => {
              if (!active || changed === null) return;
              if (changed.length > 0) {
                await upsertCompendiumEntities(changed, { trackChange: false });
                setCompendium((prev) => {
                  const map = new Map(changed.map((e) => [e.id, e]));
                  return prev.map((e) => map.get(e.id) ?? e);
                });
                appendLog(`Free5e: added class spell lists to ${changed.length} spells.`, 'info');
              }
              try {
                localStorage.setItem(CLASSES_FLAG, '1');
              } catch {
                // ignore
              }
            })
            .catch(() => {
              // offline: try again next start
            });
        }
        if (active && !hasFree5e && !alreadyAutoSynced) {
          setFree5eSyncing(true);
          void fetchCampaignPackFromGitHub({ owner: 'Solopass', repo: 'free5e', branch: 'main' })
            .then(async (res) => {
              if (!active || res.entities.length === 0) return;
              await upsertCompendiumEntities(res.entities, { trackChange: false });
              const packRecord = toInstalledPack(res, { owner: 'Solopass', repo: 'free5e', branch: 'main' });
              await savePack(packRecord);
              setPacks((prev) => [...prev.filter((p) => p.id !== packRecord.id), packRecord]);
              setCompendium((prev) => {
                const map = new Map(prev.map((e) => [e.id, e]));
                for (const e of res.entities) map.set(e.id, e);
                return Array.from(map.values());
              });
              try {
                localStorage.setItem('sidereroll-free5e-autosynced', '1');
              } catch {
                // ignore
              }
              appendLog(`Auto-synced ${res.entities.length} Free5e items from Solopass/free5e (${summarizeReport(res.report)}).`, 'info');
            })
            .catch(() => {
              // manual sync button remains available in Packs / DM Hub
            })
            .finally(() => {
              if (active) setFree5eSyncing(false);
            });
        }
      } catch (err) {
        appendLog(`Storage hydration warning: ${String(err)}`, 'warn');
      } finally {
        if (active) setStartupDone(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [initialCharacter, initialEncounter, defaultCampaign, appendLog]);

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

  const persistCharacter = useCallback(
    (updater: (prev: RawCharacterState) => RawCharacterState) => {
      recordUndoSnapshot();
      setRawChar((prev) => {
        const drafted = updater(prev);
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
        void saveCharacter(next);
        tabSyncRef.current?.announceCharacter(next);
        setCharacterList((list) =>
          list.some((c) => c.id === next.id)
            ? list.map((c) => (c.id === next.id ? next : c))
            : [...list, next]
        );
        return next;
      });
    },
    [recordUndoSnapshot]
  );

  /** Said outside the state updater (React may run that twice): the set keeps one of each. */
  const fallenRef = useRef(new Map<string, string>());
  const wonRef = useRef<string | null>(null);
  const endedOnDmgRef = useRef<Set<string>>(new Set());

  const persistEncounter = useCallback(
    (updater: (prev: CombatEncounterState) => CombatEncounterState, fallenSheets?: ReadonlyArray<{ id: string; name: string }>) => {
      recordUndoSnapshot();
      setEncounter((prev) => {
        // falling to 0 HP ends concentration on every path, in the same undo step as the damage
        const { state: fallen, lines, ids } = endConcentrationOfFallen(prev, updater(prev), fallenSheets);
        // conditions come and go with the effects that own them; a player's copy is the DM's, already settled
        const next = isApplyingRemoteRef.current ? endRageOfFallen(fallen) : settleEffectConditions(prev, endRageOfFallen(fallen));
        const won = livePlayerRef.current ? null : fightWonLine(prev, next);
        if (won) {
          wonRef.current = won;
          queueMicrotask(() => {
            if (wonRef.current) appendLog(wonRef.current, 'crit');
            wonRef.current = null;
          });
        }
        const wokeLines = isApplyingRemoteRef.current ? [] : damageEndedLines(prev, next);
        if (wokeLines.length > 0) {
          wokeLines.forEach((l) => endedOnDmgRef.current.add(l));
          queueMicrotask(() => {
            for (const l of endedOnDmgRef.current) appendLog(l, 'info');
            endedOnDmgRef.current.clear();
          });
        }
        if (lines.length > 0) {
          lines.forEach((line, i) => fallenRef.current.set(line, ids[i] ?? ''));
          queueMicrotask(() => {
            for (const [line, id] of fallenRef.current) {
              appendLog(line, 'warn');
              setPendingConcDc(null, id);
            }
            fallenRef.current.clear();
          });
        }
        encounterRef.current = next;
        void saveEncounter(next);
        setEncounterList((list) =>
          list.some((e) => e.id === next.id)
            ? list.map((e) => (e.id === next.id ? next : e))
            : [...list, next]
        );
        return next;
      });
    },
    [recordUndoSnapshot, appendLog, setPendingConcDc]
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
      void saveCharacter(next);
      tabSyncRef.current?.announceCharacter(next);
    },
    [recordUndoSnapshot]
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
    void saveCharacter(next);
    tabSyncRef.current?.announceCharacter(next);
  }, []);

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
      void saveCharacter(next);
      tabSyncRef.current?.announceCharacter(next);
    }
    characterListRef.current = characterListRef.current.map((c) => changed.get(c.id) ?? c);
    setCharacterList((list) => list.map((c) => changed.get(c.id) ?? c));
    return held;
  }, []);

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

  const undo = useCallback(() => {
    const prevSnapshot = pastRef.current[pastRef.current.length - 1];
    if (!prevSnapshot) return;
    isApplyingHistoryRef.current = true;
    try {
      pastRef.current = pastRef.current.slice(0, -1);
      const held = restoreSheets(prevSnapshot.sheets);
      futureRef.current = [
        ...futureRef.current.slice(-24),
        {
          ...(held ? { sheets: held } : {}),
          rawChar: structuredClone(rawCharRef.current),
          encounter: structuredClone(encounterRef.current),
        },
      ];
      rawCharRef.current = prevSnapshot.rawChar;
      encounterRef.current = prevSnapshot.encounter;
      setRawChar(prevSnapshot.rawChar);
      setEncounter(prevSnapshot.encounter);
      void saveCharacter(prevSnapshot.rawChar);
      void saveEncounter(prevSnapshot.encounter);
      setCharacterList((list) =>
        list.map((c) => (c.id === prevSnapshot.rawChar.id ? prevSnapshot.rawChar : c))
      );
      setEncounterList((list) =>
        list.map((e) => (e.id === prevSnapshot.encounter.id ? prevSnapshot.encounter : e))
      );
      setHistoryCounts({ past: pastRef.current.length, future: futureRef.current.length });
      bumpUndoToken();
      appendLog('Undid last change.', 'info');
      pushToast('Undid last change.', 'info');
    } finally {
      isApplyingHistoryRef.current = false;
    }
  }, [appendLog, pushToast, bumpUndoToken, restoreSheets]);

  const redo = useCallback(() => {
    const nextSnapshot = futureRef.current[futureRef.current.length - 1];
    if (!nextSnapshot) return;
    isApplyingHistoryRef.current = true;
    try {
      futureRef.current = futureRef.current.slice(0, -1);
      const held = restoreSheets(nextSnapshot.sheets);
      pastRef.current = [
        ...pastRef.current.slice(-24),
        {
          ...(held ? { sheets: held } : {}),
          rawChar: structuredClone(rawCharRef.current),
          encounter: structuredClone(encounterRef.current),
        },
      ];
      rawCharRef.current = nextSnapshot.rawChar;
      encounterRef.current = nextSnapshot.encounter;
      setRawChar(nextSnapshot.rawChar);
      setEncounter(nextSnapshot.encounter);
      void saveCharacter(nextSnapshot.rawChar);
      void saveEncounter(nextSnapshot.encounter);
      setCharacterList((list) =>
        list.map((c) => (c.id === nextSnapshot.rawChar.id ? nextSnapshot.rawChar : c))
      );
      setEncounterList((list) =>
        list.map((e) => (e.id === nextSnapshot.encounter.id ? nextSnapshot.encounter : e))
      );
      setHistoryCounts({ past: pastRef.current.length, future: futureRef.current.length });
      bumpUndoToken();
      appendLog('Redid change.', 'info');
      pushToast('Redid change.', 'info');
    } finally {
      isApplyingHistoryRef.current = false;
    }
  }, [appendLog, pushToast, bumpUndoToken, restoreSheets]);

  const clearConsoleLog = useCallback(() => {
    setConsoleLines([]);
  }, []);

  const onRemoteMessageRef = useRef<(msg: LiveTableMessage) => void>(() => {});

  const onLiveEventRef = useRef<(event: LiveSessionEvent) => void>(() => {});

  const persistCampaign = useCallback((updater: (prev: CampaignRecord) => CampaignRecord) => {
    setCampaign((prev) => {
      const next = updater(prev);
      void saveCampaign(next);
      setCampaignList((list) =>
        list.some((c) => c.id === next.id)
          ? list.map((c) => (c.id === next.id ? next : c))
          : [...list, next]
      );
      return next;
    });
  }, []);

  const playerDisplayChannelRef = useRef<BroadcastChannel | null>(null);

  const sharedHandoutRef = useRef<SharedHandoutPayload | null>(null);

  sharedHandoutRef.current = activeSharedHandout;

  const activePingsRef = useRef<MapPingEvent[]>([]);

  activePingsRef.current = activePings;

  return {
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
    pendingSentinelPrompt,
    setPendingSentinelPrompt,
    clearPendingSentinelPrompt,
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
