/**
 * Auto-DM store slice. TEST-ONLY: it never runs unless the app is opened with `#autodm=<scenario>` (read in live-table.ts,
 * then removed from the URL). It plays the DM for AI seats (table CLI) through the normal DM actions only, in its own fresh
 * campaign, and ends with a JSON report. Do not wire it to any button or setting. Engine: `src/engine/auto-dm.ts`.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildAutoDmReport,
  checkInvariants,
  decideMonsterTurn,
  fillSeatNames,
  initialAutoDmState,
  nextAutoDmStep,
  reduceAutoDm,
  recordAiTurn,
  rollDeathSave,
  type AiTurnRecord,
  type AutoDmOutcome,
  type AutoDmReport,
  type AutoDmReportFailure,
  type AutoDmState,
  type AutoDmStep,
  type InvariantEvent,
  type MonsterDecision,
  type Scenario,
} from '../../engine/auto-dm';
import { findScenario } from '../../engine/auto-dm-scenarios';
import { createSeededRng } from '../../engine/encounter-math';
import { extractLiveCode } from '../../engine/live-signal';
import { inviteIsStale, inviteProblem } from '../../engine/live-transport';
import type { AiMode } from '../../engine/live-sync';
import { loadReplayFrames } from '../../storage/db';
import { getStoredTurn } from '../../storage/live-turn';
import type { CombatEncounterState } from '../../types/combat';
import type { Activity } from '../../types/compendium';
import type { StoreCore } from './core';
import type { useCombatActions } from './combat';
import type { useActivitiesActions } from './activities';
import type { useBattlemapActions } from './battlemap';
import type { useCampaignActions } from './campaign';
import type { useCharacterActions } from './character';
import type { useLiveTableActions } from './live-table';
import type { useReplayActions } from './replay';
import type { useTableToolsActions } from './table-tools';

export type AutoDmDeps = Pick<ReturnType<typeof useCombatActions>, 'createEncounter' | 'spawnMonsterFromCompendium' | 'toggleCombatantHidden' | 'addPartyToEncounter' | 'rollAllInitiative' | 'stepCombatTurn' | 'adjustCombatantHp'> &
  Pick<ReturnType<typeof useActivitiesActions>, 'triggerCombatantActivity'> &
  Pick<ReturnType<typeof useBattlemapActions>, 'updateEncounterMapSettings' | 'setTerrainCell' | 'toggleMapLightAt' | 'toggleMapDoor' | 'setCombatantLight' | 'moveCombatantToken'> &
  Pick<ReturnType<typeof useCampaignActions>, 'createCampaign'> &
  Pick<ReturnType<typeof useCharacterActions>, 'switchCharacter'> &
  Pick<ReturnType<typeof useLiveTableActions>, 'createWebRtcInvite' | 'dismissInvite' | 'completeWebRtcReply' | 'setAiSeatMode' | 'decideAiProposal' | 'sendRollRequestToPeers'> &
  Pick<ReturnType<typeof useReplayActions>, 'startSession' | 'endSession'> &
  Pick<ReturnType<typeof useTableToolsActions>, 'shuffleDeck' | 'dealCard'>;

export type AutoDmStatus = 'starting' | 'waiting_seats' | 'running' | 'paused' | 'finished' | 'stopped';

export interface AutoDmInviteView {
  index: number;
  peerId: string;
  label: string;
  code: string;
  linked: boolean;
  /** When the invite was made (epoch ms). */
  createdAt: number;
  /** Older than the window in which an invite reliably links (see `INVITE_FRESH_MS`): make a new one before answering. */
  stale: boolean;
  /** Why this seat is not linked (a bad reply code, a failed or expired link, an invite that is too old). */
  error?: string;
}

/** What the banner shows. */
export interface AutoDmView {
  scenarioId: string;
  title: string;
  status: AutoDmStatus;
  step: number;
  message: string;
  campaignName: string;
  invites: AutoDmInviteView[];
  report: AutoDmReport | null;
  /** The full report as JSON (the banner puts it in `data-autodm-report`). */
  reportJson: string;
}

export interface AutoDmOptions {
  /** Milliseconds between steps (default 250). */
  tickMs?: number;
  /** How long a PC may take before the Auto-DM moves on (default 90 000). */
  pcTimeoutMs?: number;
  /** Overrides the scenario's auto-approve delay for Approve-mode seats. */
  autoApproveMs?: number;
}

interface Run {
  scenario: Scenario;
  opts: Required<Pick<AutoDmOptions, 'tickMs' | 'pcTimeoutMs' | 'autoApproveMs'>>;
  state: AutoDmState;
  rng: () => number;
  failures: AutoDmReportFailure[];
  aiTurns: AiTurnRecord[];
  errors: string[];
  timer: ReturnType<typeof setInterval> | null;
  busy: boolean;
  baselineRawCharId: string;
  monsterIds: Map<string, string[]>;
  spawnTries: number;
  proposalSeen: Map<string, number>;
  rejectDone: boolean;
  sessionId: string | null;
  campaignName: string;
  dealStarted: Set<string>;
  pendingDamage: { before: CombatEncounterState; targetId: string; actorName: string; lastLineId: string | undefined } | null;
  pendingAdvance: { before: CombatEncounterState } | null;
  /** Seat attacks received by the host, checked for a roll card once their lines have been rendered. */
  pendingAttacks: Array<{ attackerName: string; targetIds: string[]; lastLineId: string | undefined; render: number; at: number }>;
  gate: { render: number; skips: number } | null;
  prevEnc: CombatEncounterState | null;
  seenLineId: string | undefined;
  invites: AutoDmInviteView[];
  status: AutoDmStatus;
  message: string;
  onError: (e: ErrorEvent) => void;
  onRejection: (e: PromiseRejectionEvent) => void;
  finishing: boolean;
  viewKey: string;
}

const DAMAGE_LINE = /^(.+?) → (.+?) \(.+?\)[^\n]*? for (\d+) dmg/;

export function useAutoDmActions(core: StoreCore, deps: AutoDmDeps) {
  const { db, appendLog, pushToast, liveSessionRef, encounterRef, startupDone } = core;
  const [view, setView] = useState<AutoDmView | null>(null);
  const [requested, setRequested] = useState<{ id: string; opts: AutoDmOptions } | null>(null);
  const runRef = useRef<Run | null>(null);
  const renderRef = useRef(0);
  renderRef.current += 1;
  /** Latest actions and state, read by the timer (assigned on every render). */
  const live = useRef({ deps, core });
  live.current = { deps, core };
  const lastReport = useRef<AutoDmReport | null>(null);

  const publish = useCallback((run: Run) => {
    const rounds = run.state.encounter.round;
    const report = run.status === 'finished' || run.status === 'stopped' ? lastReport.current : null;
    const next: AutoDmView = {
      scenarioId: run.scenario.id,
      title: run.scenario.title,
      status: run.status,
      step: run.state.step,
      message: run.message,
      campaignName: run.campaignName,
      invites: run.invites.map((i) => ({ ...i, stale: !i.linked && inviteIsStale(Date.now() - i.createdAt) })),
      report,
      reportJson: report ? JSON.stringify(report, null, 2) : '',
    };
    const key = JSON.stringify([next.status, next.step, next.message, next.invites, rounds, report ? 1 : 0]);
    if (key === run.viewKey) return;
    run.viewKey = key;
    setView(next);
  }, []);
  const addFailures = (run: Run, before: CombatEncounterState, after: CombatEncounterState, event: InvariantEvent) => {
    for (const f of checkInvariants(before, after, event)) {
      run.failures.push({ step: run.state.step, invariant: f.invariant, message: f.message });
    }
  };

  const aiPeers = () => (liveSessionRef.current?.getState().peers ?? []).filter((p) => p.client === 'cli' && p.status !== 'lost');

  const cleanup = (run: Run) => {
    if (run.timer) clearInterval(run.timer);
    run.timer = null;
    if (typeof window !== 'undefined') {
      window.removeEventListener('error', run.onError);
      window.removeEventListener('unhandledrejection', run.onRejection);
    }
    core.turnDoneRef.current = () => {};
    core.targetAttackRef.current = () => {};
  };

  const finalize = useCallback(
    async (reason: string, status: 'finished' | 'stopped') => {
      const run = runRef.current;
      if (!run || run.finishing) return;
      run.finishing = true;
      if (run.timer) clearInterval(run.timer);
      run.timer = null;
      run.message = `Ending: ${reason}`;
      publish(run);
      let frames = 0;
      try {
        if (run.sessionId) {
          await live.current.deps.endSession();
          frames = (await loadReplayFrames(run.sessionId, db)).length;
          const enc = encounterRef.current;
          addFailures(run, enc, enc, { type: 'session_end', frames });
        }
      } catch (e) {
        run.errors.push(`ending the session failed: ${e instanceof Error ? e.message : String(e)}`);
      }
      cleanup(run);
      const enc = encounterRef.current;
      lastReport.current = buildAutoDmReport({
        scenario: run.scenario,
        rounds: enc.round,
        endReason: reason,
        steps: run.state.step,
        failures: run.failures,
        aiTurns: run.aiTurns,
        errors: run.errors,
        replaySessionId: run.sessionId,
        campaign: run.campaignName,
        seats: aiPeers().map((p) => ({ name: p.name, mode: p.aiMode ?? 'approve' })),
      });
      run.status = status;
      run.message = `${reason}: ${run.failures.length} invariant failure(s), ${run.aiTurns.filter((t) => t.outcome === 'timeout').length} timeout(s), ${run.errors.length} error(s), ${frames} replay frame(s)`;
      run.viewKey = '';
      publish(run);
      appendLog(`[Auto-DM] ${run.message}`, run.failures.length > 0 || run.errors.length > 0 ? 'warn' : 'info');
    },
    [appendLog, publish, encounterRef]
  );

  /** Checks started by an earlier step (damage, turn advance) once the new state has been rendered. */
  const settleChecks = (run: Run, enc: CombatEncounterState) => {
    const c = live.current.core;
    if (run.pendingDamage) {
      const p = run.pendingDamage;
      run.pendingDamage = null;
      const fresh: Array<(typeof c.consoleLines)[number]> = [];
      for (const l of c.consoleLines) {
        if (l.id === p.lastLineId) break;
        fresh.push(l);
      }
      const target = enc.combatants.find((x) => x.id === p.targetId);
      let text: number | null = null;
      let card: number | null = null;
      for (const l of fresh) {
        const m = DAMAGE_LINE.exec(l.text);
        if (!m || m[2] !== target?.name) continue;
        text = (text ?? 0) + Number(m[3]);
        const dmg = l.card?.damage?.reduce((n, d) => n + d.total, 0);
        if (dmg !== undefined) card = (card ?? 0) + dmg;
      }
      addFailures(run, p.before, enc, { type: 'damage', targetId: p.targetId, reportedByCard: card, reportedByText: text });
    }
    if (run.pendingAttacks.length > 0) {
      const now = Date.now();
      const waiting: Run['pendingAttacks'] = [];
      for (const p of run.pendingAttacks) {
        // the attack's lines appear on the render after the message; if nothing was rendered, wait a little, then judge
        if (renderRef.current <= p.render && now - p.at < 600) {
          waiting.push(p);
          continue;
        }
        const fresh: Array<(typeof c.consoleLines)[number]> = [];
        for (const l of c.consoleLines) {
          if (l.id === p.lastLineId) break;
          fresh.push(l);
        }
        const mine = fresh.filter((l) => l.text.startsWith(`${p.attackerName} → `));
        const cards = mine.filter((l) => l.kind === 'roll' && l.card);
        const refused = mine.some((l) => l.tone === 'warn') || fresh.some((l) => l.tone === 'warn' && l.text.startsWith(`${p.attackerName} (`));
        const attacker = enc.combatants.find((x) => x.name === p.attackerName);
        const hiddenInvolved = Boolean(attacker?.hidden) || p.targetIds.some((id) => enc.combatants.find((x) => x.id === id)?.hidden);
        addFailures(run, enc, enc, {
          type: 'attack_resolved',
          attackerName: p.attackerName,
          cards: cards.length,
          publicCards: cards.filter((l) => (l.visibility ?? 'public') === 'public').length,
          hiddenInvolved,
          rejected: cards.length === 0 && refused,
        });
      }
      run.pendingAttacks = waiting;
    }
    if (run.pendingAdvance) {
      const p = run.pendingAdvance;
      run.pendingAdvance = null;
      addFailures(run, p.before, enc, { type: 'advance' });
    }
  };

  /** A PC attack line (from the table's AI) while that PC was already down: flagged only if down in two views in a row. */
  const scanActors = (run: Run, enc: CombatEncounterState) => {
    const lines = live.current.core.consoleLines;
    const fresh: typeof lines = [];
    for (const l of lines) {
      if (l.id === run.seenLineId) break;
      fresh.push(l);
    }
    run.seenLineId = lines[0]?.id ?? run.seenLineId;
    const prev = run.prevEnc;
    // a seat rolls its own death saves: its card (label "Death Save", sent by the seat that holds the token) updates the tally
    const peers = aiPeers();
    for (const l of [...fresh].reverse()) {
      if (l.kind !== 'roll' || !l.remote || l.card?.label !== 'Death Save' || !l.senderId) continue;
      const tokenId = peers.find((p) => p.seatId === l.senderId)?.claimedTokenId;
      const d20 = l.card.d20?.kept[0] ?? l.card.total;
      if (tokenId && Number.isInteger(d20) && d20 >= 1 && d20 <= 20) run.state = reduceAutoDm(run.state, { type: 'seat_death_save', combatantId: tokenId, d20 });
    }
    for (const l of fresh) {
      const m = /^(.+?) → /.exec(l.text);
      if (!m) continue;
      const actor = enc.combatants.find((c) => c.kind === 'pc' && c.name === m[1]);
      const was = prev?.combatants.find((c) => c.id === actor?.id);
      if (actor && was && was.hp.current <= 0) addFailures(run, enc, enc, { type: 'actor_acted', actorId: actor.id });
    }
  };

  /** A seat whose link failed or whose invite expired says why (an old invite gets "too old", not "networks cannot reach"). */
  const refreshInviteHealth = (run: Run, now: number) => {
    const known = liveSessionRef.current?.getState().invites ?? [];
    for (const inv of run.invites) {
      const status = known.find((k) => k.peerId === inv.peerId)?.status;
      if (inv.linked) {
        // the reply was accepted, but the link never opened: the seat is not linked after all
        if (status === 'failed') {
          inv.linked = false;
          run.viewKey = '';
        } else continue;
      }
      const problem = inviteProblem(status, now - inv.createdAt, Boolean(getStoredTurn()));
      if (problem && inv.error !== problem) {
        inv.error = problem;
        run.viewKey = '';
      } else if (!problem && inv.error && inv.error.startsWith('This invite')) {
        delete inv.error;
        run.viewKey = '';
      }
    }
  };

  const perform = async (run: Run, step: AutoDmStep, enc: CombatEncounterState): Promise<AutoDmOutcome | null> => {
    const { deps: d } = live.current;
    const sc = run.scenario;
    const peers = aiPeers();
    switch (step.type) {
      case 'wait':
        run.message = step.reason;
        return null;
      case 'finish':
        await finalize(step.reason, 'finished');
        return null;
      case 'setup': {
        switch (step.what) {
          case 'map': {
            d.updateEncounterMapSettings({ cols: sc.map.cols, rows: sc.map.rows, gridFeet: sc.map.gridFeet, ambientLight: sc.map.ambient });
            for (const t of sc.map.terrain) d.setTerrainCell(t.x, t.y, t.kind);
            for (const l of sc.map.lights) d.toggleMapLightAt(l.x, l.y, l.brightFeet, l.dimFeet);
            break;
          }
          case 'monsters': {
            const made = new Map<string, string[]>();
            for (const m of sc.monsters) {
              const ids = d.spawnMonsterFromCompendium(m.name, m.count, m.at);
              if (ids.length < m.count) {
                run.spawnTries += 1;
                if (run.spawnTries > 40) {
                  run.errors.push(`could not spawn ${m.name} from the compendium`);
                  await finalize('setup_failed', 'finished');
                }
                return null;
              }
              if (m.hidden) for (const id of ids) d.toggleCombatantHidden(id);
              made.set(m.key, ids);
            }
            run.monsterIds = made;
            break;
          }
          case 'party': {
            const sharedIds = live.current.core.sharedCharIdsRef.current;
            const ids = live.current.core.characterList.map((c) => c.id).filter((id) => sharedIds.has(id));
            d.addPartyToEncounter(ids);
            // the first shared sheet became the active one; put the DM's own back so no seat's sheet is a special case
            if (run.baselineRawCharId && live.current.core.rawChar.id !== run.baselineRawCharId) await d.switchCharacter(run.baselineRawCharId);
            break;
          }
          case 'lights': {
            for (const sl of sc.seatLights) {
              const token = peers[sl.seat]?.claimedTokenId;
              if (token) d.setCombatantLight(token, sl.brightFeet, sl.dimFeet);
            }
            break;
          }
          case 'initiative':
            d.rollAllInitiative();
            break;
          case 'session': {
            const s = d.startSession(`Auto-DM ${sc.id}`);
            if (!s) run.errors.push('could not start the replay session');
            run.sessionId = s?.id ?? null;
            break;
          }
          case 'modes': {
            peers.forEach((p, i) => {
              const mode: AiMode = sc.seatModes[i % Math.max(1, sc.seatModes.length)] ?? 'auto';
              if (p.seatId) d.setAiSeatMode(p.seatId, mode);
            });
            break;
          }
        }
        return { type: 'setup_done', what: step.what };
      }
      case 'beat': {
        const b = step.beat;
        const names = peers.map((p) => p.name);
        if (b.kind === 'reveal' || b.kind === 'hide') {
          for (const id of run.monsterIds.get(b.monster) ?? []) {
            const c = enc.combatants.find((x) => x.id === id);
            if (c && Boolean(c.hidden) !== (b.kind === 'hide')) d.toggleCombatantHidden(id);
          }
          appendLog(`[Auto-DM] ${b.kind === 'reveal' ? 'Revealed' : 'Hid'} ${b.monster}.`, 'info');
        } else if (b.kind === 'door') {
          const cell = enc.map?.terrainCells?.find((t) => t.x === b.x && t.y === b.y && t.kind === 'door');
          if (cell && Boolean(cell.doorOpen) !== b.open) d.toggleMapDoor(b.x, b.y);
        } else if (b.kind === 'roll_request') {
          d.sendRollRequestToPeers(b.label, b.check, b.ability, b.dc);
        } else if (b.kind === 'deal_card') {
          const seatId = peers[b.seat]?.seatId;
          if (!seatId) run.errors.push(`deal_card: no seat ${b.seat}`);
          else if (!run.dealStarted.has(step.id)) {
            // shuffle first; the deal runs on the next step, once the shuffled pile has been rendered
            run.dealStarted.add(step.id);
            d.shuffleDeck(b.deck);
            return null;
          } else if (!d.dealCard(b.deck, seatId)) run.errors.push('deal_card: the card was not dealt');
        } else if (b.kind === 'light') {
          d.toggleMapLightAt(b.x, b.y, b.brightFeet, b.dimFeet);
        } else if (b.kind === 'ambient') {
          d.updateEncounterMapSettings({ ambientLight: b.ambient });
        } else if (b.kind === 'whisper') {
          const seatId = peers[b.seat]?.seatId;
          if (seatId) appendLog(b.text, 'info', { kind: 'whisper', visibility: 'whisper_dm', to: seatId, senderName: 'DM' });
          else run.errors.push(`whisper: no seat ${b.seat}`);
        } else {
          appendLog(fillSeatNames(b.text, names), 'info', { kind: 'chat', senderName: 'DM' });
        }
        return { type: 'beat_done', id: step.id };
      }
      case 'monster_decide': {
        const me = enc.combatants.find((c) => c.id === step.combatantId);
        if (!me) return { type: 'decided', decision: { kind: 'dodge', note: 'combatant vanished' } };
        const decision = decideMonsterTurn({ me, enc }, run.rng);
        appendLog(`[Auto-DM] ${me.name}: ${decision.note}.`, 'info');
        return { type: 'decided', decision };
      }
      case 'monster_move':
        d.moveCombatantToken(step.combatantId, step.x, step.y);
        return { type: 'moved' };
      case 'monster_act': {
        const dec: MonsterDecision = step.decision;
        if (dec.kind === 'attack') {
          const me = enc.combatants.find((c) => c.id === step.combatantId);
          const activity: Activity = dec.activity;
          run.pendingDamage = { before: enc, targetId: dec.targetId, actorName: me?.name ?? step.combatantId, lastLineId: live.current.core.consoleLines[0]?.id };
          d.triggerCombatantActivity(step.combatantId, activity, [dec.targetId]);
        }
        return { type: 'acted' };
      }
      case 'pc_begin':
        return { type: 'pc_started' };
      case 'pc_timeout': {
        const c = enc.combatants.find((x) => x.id === step.combatantId);
        if (recordAiTurn(run.aiTurns, { step: run.state.step, round: enc.round, combatantId: step.combatantId, name: c?.name ?? step.combatantId, outcome: 'timeout', ms: step.elapsedMs })) {
          addFailures(run, enc, enc, { type: 'pc_turn_end', combatantId: step.combatantId, outcome: 'timeout', elapsedMs: step.elapsedMs, limitMs: run.state.pcTimeoutMs });
        }
        appendLog(`[Auto-DM] ${c?.name ?? 'A player'} did not end their turn in time; moving on.`, 'warn');
        return { type: 'turn_done', combatantId: step.combatantId };
      }
      case 'death_save': {
        const c = enc.combatants.find((x) => x.id === step.combatantId);
        const r = rollDeathSave(run.state.deathSaves[step.combatantId], run.rng);
        appendLog(`[Auto-DM] ${c?.name ?? 'PC'} death save: ${r.text}.`, r.d20 >= 10 ? 'roll' : 'warn');
        if (r.revived) d.adjustCombatantHp(step.combatantId, 1);
        return { type: 'death_saved', combatantId: step.combatantId, saves: r.saves };
      }
      case 'advance': {
        const active = enc.combatants[enc.activeTurnIndex];
        if (active?.kind === 'pc') {
          const turn = run.state.turn && run.state.turn.combatantId === active.id ? run.state.turn : null;
          const ms = turn ? Math.max(0, run.state.now - turn.startedAt) : 0;
          if (turn?.seatDeathSave) {
            // the seat rolled its own death save this turn: one record with the result
            if (recordAiTurn(run.aiTurns, { step: run.state.step, round: enc.round, combatantId: active.id, name: active.name, outcome: 'death_save', ms, detail: turn.seatDeathSave.summary })) {
              addFailures(run, enc, enc, { type: 'pc_turn_end', combatantId: active.id, outcome: 'turn_done', elapsedMs: ms, limitMs: run.state.pcTimeoutMs });
            }
          } else if (step.reason === 'down' || active.hp.current <= 0) {
            recordAiTurn(run.aiTurns, { step: run.state.step, round: enc.round, combatantId: active.id, name: active.name, outcome: 'skipped_down', ms });
          } else {
            recordAiTurn(run.aiTurns, { step: run.state.step, round: enc.round, combatantId: active.id, name: active.name, outcome: 'turn_done', ms });
          }
        }
        run.pendingAdvance = { before: enc };
        d.stepCombatTurn();
        return { type: 'advanced' };
      }
    }
  };

  const tick = useCallback(async () => {
    const run = runRef.current;
    if (!run || run.busy || run.finishing || run.status === 'finished' || run.status === 'stopped') return;
    // after a step, wait until the app has rendered its effect (so the actions see the new state)
    if (run.gate) {
      if (renderRef.current <= run.gate.render && run.gate.skips < 3) {
        run.gate.skips += 1;
        return;
      }
      run.gate = null;
    }
    run.busy = true;
    try {
      const c = live.current.core;
      const enc = encounterRef.current;
      const now = Date.now();
      const peers = aiPeers();
      const shared = c.characterList.filter((ch) => c.sharedCharIdsRef.current.has(ch.id)).length;
      run.state = reduceAutoDm(run.state, {
        type: 'sync',
        encounter: enc,
        now,
        seats: { connected: peers.length, shared, claimed: peers.filter((p) => p.claimedTokenId).length },
        seatTokenIds: peers.flatMap((p) => (p.claimedTokenId ? [p.claimedTokenId] : [])),
      });
      settleChecks(run, enc);
      scanActors(run, enc);
      addFailures(run, enc, enc, { type: 'tick' });
      run.prevEnc = enc;

      // Approve-mode seats: approve after the delay; the first proposal of the run is rejected on purpose
      if (!run.state.paused) {
        for (const p of c.aiProposals) {
          const seen = run.proposalSeen.get(p.proposalId) ?? now;
          run.proposalSeen.set(p.proposalId, seen);
          if (now - seen < run.opts.autoApproveMs) continue;
          if (!run.rejectDone) {
            run.rejectDone = true;
            live.current.deps.decideAiProposal(p.proposalId, false, 'Auto-DM scripted rejection: choose another action.');
            appendLog('[Auto-DM] Rejected one proposal on purpose to test the reject path.', 'info');
          } else {
            live.current.deps.decideAiProposal(p.proposalId, true);
          }
          run.proposalSeen.delete(p.proposalId);
          break;
        }
      }

      refreshInviteHealth(run, now);

      const step = nextAutoDmStep(run.state);
      const outcome = await perform(run, step, enc);
      if (outcome) run.state = reduceAutoDm(run.state, outcome);
      if (step.type !== 'wait') run.gate = { render: renderRef.current, skips: 0 };
      if (!run.finishing) {
        run.status = run.state.paused ? 'paused' : run.state.setup.modes ? 'running' : step.type === 'wait' || !run.state.setup.party ? 'waiting_seats' : 'running';
        if (step.type !== 'wait') run.message = step.type === 'setup' ? `setting up: ${step.what}` : step.type.replace(/_/g, ' ');
      }
      publish(run);
    } catch (e) {
      run.errors.push(`step failed: ${e instanceof Error ? e.message : String(e)}`);
      publish(run);
    } finally {
      run.busy = false;
    }
  }, [appendLog, encounterRef, publish, finalize]);

  const begin = useCallback(
    async (scenarioId: string, options: AutoDmOptions) => {
      if (runRef.current && runRef.current.status !== 'finished' && runRef.current.status !== 'stopped') return;
      const scenario = findScenario(scenarioId);
      if (!scenario) {
        appendLog(`[Auto-DM] Unknown scenario "${scenarioId}".`, 'warn');
        pushToast(`Auto-DM: unknown scenario "${scenarioId}"`, 'warn');
        return;
      }
      const c = live.current.core;
      c.sharedCharIdsRef.current.clear(); // the party is the sheets the seats share from now on
      const opts = { tickMs: options.tickMs ?? 250, pcTimeoutMs: options.pcTimeoutMs ?? 90_000, autoApproveMs: options.autoApproveMs ?? scenario.autoApproveMs };
      const campaignName = `Auto-DM ${scenario.id} ${new Date().toISOString().slice(0, 10)}`;
      const run: Run = {
        scenario,
        opts,
        state: initialAutoDmState(scenario, encounterRef.current, Date.now(), opts.pcTimeoutMs),
        rng: createSeededRng(scenario.seed),
        failures: [],
        aiTurns: [],
        errors: [],
        timer: null,
        busy: true,
        baselineRawCharId: c.rawChar.id,
        monsterIds: new Map(),
        spawnTries: 0,
        proposalSeen: new Map(),
        rejectDone: false,
        sessionId: null,
        campaignName,
        dealStarted: new Set(),
        pendingDamage: null,
        pendingAdvance: null,
        pendingAttacks: [],
        gate: null,
        prevEnc: null,
        seenLineId: c.consoleLines[0]?.id,
        invites: [],
        status: 'starting',
        message: 'creating a fresh campaign',
        onError: (e) => {
          run.errors.push(`window.onerror: ${e.message}`);
        },
        onRejection: (e) => {
          run.errors.push(`unhandledrejection: ${e.reason instanceof Error ? e.reason.message : String(e.reason)}`);
        },
        finishing: false,
        viewKey: '',
      };
      runRef.current = run;
      lastReport.current = null;
      publish(run);
      if (typeof window !== 'undefined') {
        window.addEventListener('error', run.onError);
        window.addEventListener('unhandledrejection', run.onRejection);
      }
      core.turnDoneRef.current = ({ combatantId }) => {
        const r = runRef.current;
        if (!r || r.finishing) return;
        const enc = encounterRef.current;
        // a seat can answer before the next tick: bring the state up to date first so the right turn is matched
        r.state = reduceAutoDm(r.state, { type: 'sync', encounter: enc, now: Date.now() });
        const active = enc.combatants[enc.activeTurnIndex];
        // a fallen PC's turn (or one that was down when the last tick ran: a natural 20 brings it back) is recorded by the advance step
        const wasDown = (r.prevEnc?.combatants.find((x) => x.id === combatantId)?.hp.current ?? 1) <= 0;
        if (active?.id === combatantId && active.hp.current > 0 && !wasDown) {
          const started = r.state.turn?.startedAt ?? Date.now();
          const ms = Math.max(0, Date.now() - started);
          if (recordAiTurn(r.aiTurns, { step: r.state.step, round: enc.round, combatantId, name: active.name, outcome: 'turn_done', ms })) {
            addFailures(r, enc, enc, { type: 'pc_turn_end', combatantId, outcome: 'turn_done', elapsedMs: ms, limitMs: r.state.pcTimeoutMs });
          }
        }
        r.state = reduceAutoDm(r.state, { type: 'turn_done', combatantId });
      };
      core.targetAttackRef.current = ({ attackerName, targetIds }) => {
        const r = runRef.current;
        if (!r || r.finishing) return;
        r.pendingAttacks = [...r.pendingAttacks.slice(-19), { attackerName, targetIds, lastLineId: live.current.core.consoleLines[0]?.id, render: renderRef.current, at: Date.now() }];
      };
      try {
        await live.current.deps.createCampaign(campaignName, 'Auto-DM test');
        await live.current.deps.createEncounter(`Auto-DM ${scenario.id}`);
        for (let i = 0; i < scenario.seats; i++) {
          const inv = await live.current.deps.createWebRtcInvite();
          run.invites.push({ index: i, peerId: inv.peerId, label: inv.label, code: inv.inviteCode, linked: false, createdAt: Date.now(), stale: false });
        }
        run.status = 'waiting_seats';
        run.message = `waiting for ${scenario.seats} AI seat(s): give each invite to a seat, paste its reply back`;
        appendLog(`[Auto-DM] Started "${scenario.id}" in campaign "${campaignName}".`, 'info');
      } catch (e) {
        run.errors.push(`start failed: ${e instanceof Error ? e.message : String(e)}`);
        run.busy = false;
        await finalize('start_failed', 'finished');
        return;
      }
      run.state = reduceAutoDm(run.state, { type: 'sync', encounter: encounterRef.current, now: Date.now() });
      run.busy = false;
      publish(run);
      run.timer = setInterval(() => void tick(), opts.tickMs);
    },
    [appendLog, pushToast, publish, tick, finalize, encounterRef, core.turnDoneRef, core.targetAttackRef]
  );

  /** The fragment (or a test) asks for a run; it starts once the startup load is done. */
  const startAutoDm = useCallback((scenarioId: string, options: AutoDmOptions = {}) => {
    setRequested({ id: scenarioId, opts: options });
  }, []);
  core.autoDmStartRef.current = (id) => startAutoDm(id);

  useEffect(() => {
    if (!requested || !startupDone) return;
    setRequested(null);
    void begin(requested.id, requested.opts);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requested, startupDone]);

  const pauseAutoDm = useCallback(() => {
    const run = runRef.current;
    if (!run || run.finishing) return;
    run.state = reduceAutoDm(run.state, { type: 'pause', paused: true });
    run.status = 'paused';
    run.message = 'paused';
    publish(run);
  }, [publish]);

  const resumeAutoDm = useCallback(() => {
    const run = runRef.current;
    if (!run || run.finishing) return;
    run.state = reduceAutoDm(run.state, { type: 'pause', paused: false });
    run.status = 'running';
    run.message = 'resumed';
    publish(run);
  }, [publish]);

  const stopAutoDm = useCallback(() => {
    void finalize('stopped', 'stopped');
  }, [finalize]);

  /** Makes fresh invites for the seats that are not linked yet (linked seats are left alone). Returns how many were made. */
  const renewAutoDmInvites = useCallback(async (): Promise<number> => {
    const run = runRef.current;
    if (!run || run.finishing || run.status === 'finished' || run.status === 'stopped') return 0;
    let made = 0;
    for (const inv of run.invites) {
      if (inv.linked) continue;
      try {
        live.current.deps.dismissInvite(inv.peerId);
        const next = await live.current.deps.createWebRtcInvite();
        inv.peerId = next.peerId;
        inv.label = next.label;
        inv.code = next.inviteCode;
        inv.createdAt = Date.now();
        delete inv.error;
        made += 1;
      } catch (e) {
        inv.error = `Could not make a new invite: ${e instanceof Error ? e.message : String(e)}`;
      }
    }
    if (made > 0) appendLog(`[Auto-DM] Made ${made} new invite(s) for the seats that were not linked.`, 'info');
    run.viewKey = '';
    publish(run);
    return made;
  }, [appendLog, publish]);

  /** Pastes the reply code of one seat's invite (the same link step the Live Table dialog does). */
  const submitAutoDmReply = useCallback(
    async (index: number, replyText: string): Promise<boolean> => {
      const run = runRef.current;
      const inv = run?.invites[index];
      if (!run || !inv) return false;
      const found = extractLiveCode(replyText);
      try {
        if (found.kind !== 'reply') throw new Error('That is not a reply code (it starts with DFA).');
        await live.current.deps.completeWebRtcReply(found.code);
        inv.linked = true;
        delete inv.error;
        run.viewKey = '';
        publish(run);
        return true;
      } catch (e) {
        inv.error = e instanceof Error ? e.message : String(e);
        run.viewKey = '';
        publish(run);
        return false;
      }
    },
    [publish]
  );

  // unmount: nothing keeps running
  useEffect(
    () => () => {
      const run = runRef.current;
      if (run) cleanup(run);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  return { autoDm: view, startAutoDm, pauseAutoDm, resumeAutoDm, stopAutoDm, submitAutoDmReply, renewAutoDmInvites };
}
