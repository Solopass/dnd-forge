import { redactEncounterForPlayers } from '../../engine/live-redact';
import { useCallback, useEffect, useRef } from 'react';
import { ActiveEffect, CombatEncounterState, MapPingEvent } from '../../types/combat';
import { computeVisibleCells, visionOptionsOf } from '../../engine/vtt-vision';
import { computeMoveCostFeet } from '../../engine/vtt-aoe';
import { dropConcentrationForCombatant } from '../../engine/combat-machine';
import { computeGrappleDragAlong, buildManeuverActor, effectiveSpeedFeet, releaseGrapplesHeldBy, releaseOutOfReachGrapples, resolveGrappleEscape, standUpBlockedReason } from '../../engine/combat-maneuvers';
import { applySentinelStop, hasSentinelTrait } from '../../engine/opportunity-attack';
import { isIncapacitating, mergePlayerConditions, replaceConcentration } from '../../engine/effect-conditions';
import { needsDeathSave } from '../../engine/hp-change';
import { addDeathFailures, deathFailureLine } from '../../engine/hp-change';
import { endSpellEffects, shieldIsUp } from '../../engine/spell-effects';
import { readLiveFragment } from '../../engine/live-signal';
import { readAutoDmFragment } from '../../engine/auto-dm';
import { buildIceServers, createWebRtcTransport } from '../../engine/live-transport';
import { clearTurn, getStoredTurn, saveTurn } from '../../storage/live-turn';
import { decodeCharacterShareCode, type AiMode, LiveSessionEvent, LiveTableMessage, LiveTableSession } from '../../engine/live-sync';
import { playTableSound } from '../../engine/sound';
import { tabletopSoundboard } from '../../engine/soundboard';
import { saveContentFix, saveEncounter } from '../../storage/db';
import { parseFixesFile } from '../../engine/content-fixes';
import { packsToRemove, parseTablePacks, toTablePacks } from '../../engine/campaign-packs';
import type { StoreCore } from './core';
import type { useContentImportActions } from './content-import';
import type { useCombatActions } from './combat';

const LIVE_SIGNAL_CHANNEL = 'dnd-forge-live-signal';

export const LIVE_PLAYER_ID_KEY = 'sidereroll-live-player-id';

/** This browser's stable Live Table player id (a random id, kept in localStorage), so a reload or rejoin gets the same seat back. */
export function getOrCreateLivePlayerId(): string {
  try {
    const existing = localStorage.getItem(LIVE_PLAYER_ID_KEY);
    if (existing && existing.length >= 8 && existing.length <= 100) return existing;
    const fresh = `pl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(LIVE_PLAYER_ID_KEY, fresh);
    return fresh;
  } catch {
    return `pl-${Math.random().toString(36).slice(2, 12)}`;
  }
}

export type LiveTableDeps = Pick<ReturnType<typeof useContentImportActions>, 'importSingleCharacter' | 'syncTablePacks' | 'uninstallPack'> & Pick<ReturnType<typeof useCombatActions>, 'targetAttackCombatants' | 'targetSaveCombatants' | 'targetAutoCombatants' | 'healCombatants'>;

export function useLiveTableActions(core: StoreCore, deps: LiveTableDeps) {
  /** Player: the claim this browser last told the host about (session sender id + token), so it is sent once. */
  const announcedClaimRef = useRef<{ session: string; tokenId: string } | null>(null);
  /** Player: the conditions of the own token as the DM last sent them (or as last told to the DM). */
  const knownConditionsRef = useRef<string[] | undefined>(undefined);
  const {
    onRemoteMessageRef,
    onLiveEventRef,
    appendLog,
    pushToast,
    liveStatus,
    setIncomingLiveCode,
    setLiveTurn,
    isApplyingRemoteRef,
    setEncounter,
    setEncounterList,
    setClaimedTokenId,
    aiProposals,
    setAiProposals,
    rawChar,
    persistEncounter,
    setActivePings,
    setActiveSharedHandout,
    setPendingRollRequest,
    setInitiativeAlert,
    persistCampaign,
    liveSessionRef,
    setLiveStatus,
    rawCharRef,
    encounterRef,
    encounter,
    lastBroadcastDigestRef,
    resolvedSheet,
    compendium,
    contentFixes,
    setContentFixes,
    campaign,
    sharedHandoutRef,
  } = core;
  const { importSingleCharacter, syncTablePacks, uninstallPack, targetAttackCombatants, targetSaveCombatants, targetAutoCombatants, healCombatants } = deps;

  /** Host: tells the table which packs (enabled and pinned only) this campaign uses. Players' own packs are never sent. */
  const sendCampaignPacks = (onlyIfAny: boolean) => {
    const session = liveSessionRef.current;
    if (!session || liveStatus.role !== 'host') return;
    const packs = toTablePacks(campaign.packs);
    if (onlyIfAny && packs.length === 0) return;
    session.broadcast({ type: 'campaign_packs', senderId: session.senderId, senderName: rawChar.name, campaignId: campaign.id, packs });
  };

  /**
   * Player: installs the host's pinned packs (see syncTablePacks) and uninstalls table-installed packs the host no longer lists.
   * Packs the player installed themselves are never touched.
   */
  const applyCampaignPacks = (rawPacks: Array<{ owner: string; repo: string; sha: string }>, campaignId: string, fromName: string) => {
    const wanted = parseTablePacks(rawPacks);
    if (wanted.length > 0) {
      appendLog(`[LIVE] ${fromName} sent ${wanted.length} campaign pack${wanted.length === 1 ? '' : 's'}.`, 'info');
      void syncTablePacks(wanted, campaignId);
    }
    for (const gone of packsToRemove(core.packs, wanted)) {
      appendLog(`[LIVE] ${fromName} removed "${gone.name}" from the table.`, 'info');
      void uninstallPack(gone.id);
    }
  };

  /** Player: takes the DM's encounter as the table's state (and finds or restores this player's token). */
  /**
   * A player's own concentration that the DM may never have heard of (a spell on themselves) stays when the DM's
   * state arrives, unless the DM knows of a concentration of theirs or their token is down.
   */
  const withOwnConcentration = (remote: CombatEncounterState, claim: string | null): CombatEncounterState => {
    const local = encounterRef.current;
    if (local.id !== remote.id) return remote;
    const own = new Set([rawCharRef.current.id, claim].filter(Boolean) as string[]);
    const token = remote.combatants.find((c) => own.has(c.id));
    if (token && (token.hp.current <= 0 || token.conditions.some(isIncapacitating))) {
      core.hostCheckRef.current.delete(rawCharRef.current.id);
      core.setPendingConcDc(null, rawCharRef.current.id);
      return remote;
    }
    const kept = local.activeEffects.filter((e) => e.localOnly && e.isConcentration && own.has(e.sourceCombatantId));
    if (kept.length === 0 || remote.activeEffects.some((e) => e.isConcentration && own.has(e.sourceCombatantId))) return remote;
    return { ...remote, activeEffects: [...remote.activeEffects, ...kept] };
  };

  const applyRemoteEncounter = (received: CombatEncounterState, fromName: string, restoredClaim: string | null) => {
    isApplyingRemoteRef.current = true;
    try {
      const remote = withOwnConcentration(received, core.claimedTokenId ?? restoredClaim);
      const turnOf = (e: CombatEncounterState) => `${e.round}:${e.combatants[e.activeTurnIndex]?.id}`;
      const newTurn = Boolean(remote.initiativeRolled) && turnOf(encounterRef.current) !== turnOf(remote);
      // the DM took this player's raging token off the map: the switch stays with the character
      const held = encounterRef.current.combatants.find((c) => c.id === core.claimedTokenId);
      if (held?.raging && !remote.combatants.some((c) => c.id === held.id)) core.setRagingSheets((prev) => ({ ...prev, [rawCharRef.current.id]: true }));
      encounterRef.current = remote;
      setEncounter(remote);
      void saveEncounter(remote);
      setEncounterList((list) =>
        list.some((e) => e.id === remote.id) ? list.map((e) => (e.id === remote.id ? remote : e)) : [...list, remote]
      );
      const curChar = rawCharRef.current ?? rawChar;
      const curClaim = core.claimedTokenId;
      const resolvedClaim =
        curClaim && remote.combatants.some((c) => c.id === curClaim)
          ? curClaim
          : restoredClaim && remote.combatants.some((c) => c.id === restoredClaim)
            ? restoredClaim
            : null;
      const matched =
        (resolvedClaim ? remote.combatants.find((c) => c.id === resolvedClaim) : undefined) ??
        remote.combatants.find(
          (c) =>
            c.kind === 'pc' &&
            (c.id === curChar.id ||
              c.characterId === curChar.id ||
              c.name.toLowerCase() === curChar.name.toLowerCase())
        );
      if (matched) {
        if (newTurn && remote.combatants[remote.activeTurnIndex]?.id === matched.id && matched.hp.current <= 0 && needsDeathSave(curChar.deathSaves)) {
          pushToast('You are at 0 HP: roll a death save.', 'warn');
        }
        if (matched.id !== curClaim) setClaimedTokenId(matched.id);
        // the host only accepts moves and attacks through the token a seat claimed, so tell it about a token found by id or name
        const live = liveSessionRef.current;
        const told = announcedClaimRef.current;
        if (live && live.getState().role === 'player' && (told?.session !== live.senderId || told.tokenId !== matched.id)) {
          announcedClaimRef.current = { session: live.senderId, tokenId: matched.id };
          if (restoredClaim !== matched.id) {
            live.broadcast({ type: 'claim_token', senderId: live.senderId, senderName: curChar.name, combatantId: matched.id });
          }
        }
        knownConditionsRef.current = [...matched.conditions];
        core.persistCharacter((prevChar) => {
          const hpChanged =
            prevChar.hp.current !== matched.hp.current ||
            prevChar.hp.temp !== matched.hp.temp;
          const condChanged =
            prevChar.conditions.length !== matched.conditions.length ||
            prevChar.conditions.some((cond, idx) => matched.conditions[idx] !== cond);
          // Shield lasts until their own turn starts; concentration is over at 0 HP
          let items = newTurn && remote.combatants[remote.activeTurnIndex]?.id === matched.id ? endSpellEffects(prevChar.items, 'turn') : prevChar.items;
          if ((prevChar.hp.current > 0 && matched.hp.current <= 0) || matched.conditions.some((x) => isIncapacitating(x) && !prevChar.conditions.includes(x))) items = endSpellEffects(items, 'concentration');
          if (!hpChanged && !condChanged) return items === prevChar.items ? prevChar : { ...prevChar, items };
          return {
            ...prevChar,
            items,
            // healed by the DM: the count starts over
            ...(prevChar.hp.current <= 0 && matched.hp.current > 0 ? { deathSaves: { successes: 0, failures: 0 } } : {}),
            hp: { ...prevChar.hp, current: matched.hp.current, temp: matched.hp.temp },
            conditions: [...matched.conditions],
          };
        });
      }
      appendLog(`[LIVE] Encounter synced from DM (${fromName}).`, 'info');
    } finally {
      setTimeout(() => {
        isApplyingRemoteRef.current = false;
      }, 40);
    }
  };

  /** Ends one character's concentration here: its effects, and the hand-set condition on token and sheet. */
  const endConcentration = (combatantId: string, characterId: string) => {
    const unmarked = (conditions: string[]) => conditions.filter((c) => c.toLowerCase() !== 'concentrating');
    persistEncounter((prev) => {
      const ended = dropConcentrationForCombatant(dropConcentrationForCombatant(prev, combatantId, 'Failed concentration save'), characterId, 'Failed concentration save');
      return { ...ended, combatants: ended.combatants.map((c) => (c.id === combatantId ? { ...c, conditions: unmarked(c.conditions) } : c)) };
    });
    const clean = (c: typeof rawChar) => ({ ...c, conditions: unmarked(c.conditions), items: endSpellEffects(c.items, 'concentration') });
    if (rawCharRef.current.id === characterId) core.persistCharacter(clean);
    else core.persistSavedCharacter(characterId, clean);
  };

  /** Host: everything a player needs to be level with the table (the claim is that player's own seat). */
  const buildSnapshot = (session: LiveTableSession, yourClaim: string | null): LiveTableMessage => {
    const handout = sharedHandoutRef.current;
    return {
      type: 'snapshot',
      senderId: session.senderId,
      senderName: rawCharRef.current.name,
      encounter: redactEncounterForPlayers(encounterRef.current),
      campaignId: campaign.id,
      packs: toTablePacks(campaign.packs),
      partyLootGp: campaign.partyLootGp ?? 0,
      partyStash: campaign.partyStash ?? [],
      handout: handout
        ? { id: handout.id, title: handout.title, summary: handout.summary, body: handout.body, ...(handout.imageDataUrl ? { imageDataUrl: handout.imageDataUrl } : {}) }
        : null,
      yourClaim,
    };
  };

  const sendSnapshotTo = (peerId: string) => {
    const session = liveSessionRef.current;
    if (!session || session.getState().role !== 'host') return;
    session.sendTo(peerId, buildSnapshot(session, session.getSeat(peerId)?.claimedTokenId ?? null));
  };

  const tell = (text: string, tone: 'info' | 'warn') => {
    appendLog(`[LIVE] ${text}`, tone);
    pushToast(text, tone);
  };

  onLiveEventRef.current = (event: LiveSessionEvent) => {
    if (event.type === 'peer_joined') {
      // a player who joins mid-session starts recording the same session first (before the snapshot arrives)
      const live = liveSessionRef.current;
      const open = core.replaySessionRef.current;
      if (live && open && !open.endedAt) {
        live.sendTo(event.peerId, { type: 'session_marker', senderId: live.senderId, action: 'start', sessionId: open.id, number: open.number, title: open.title, timestamp: Date.now() });
      }
      sendSnapshotTo(event.peerId);
      tell(`${event.name} ${event.rejoined ? 'rejoined' : 'joined'} the table.`, 'info');
    } else if (event.type === 'claim_refused') {
      tell(`${event.name} tried to claim token "${event.combatantId}", but another connected player holds it.`, 'warn');
    } else if (event.type === 'resync_requested') {
      sendSnapshotTo(event.peerId);
      appendLog(`[LIVE] ${event.name} asked for a resync.`, 'info');
    } else if (event.type === 'peer_lost') {
      tell(`${event.name} lost connection. Open Live Table and use "Rejoin invite" to bring them back.`, 'warn');
    } else if (event.type === 'peer_recovered') {
      tell(`${event.name} reconnected.`, 'info');
    } else if (event.type === 'host_lost') {
      tell('Lost connection to the DM. Ask them for a rejoin invite (Live Table).', 'warn');
    } else if (event.type === 'host_recovered') {
      tell('Reconnected to the DM.', 'info');
    } else if (event.type === 'kicked') {
      tell('The DM removed you from the table.', 'warn');
    }
  };

  onRemoteMessageRef.current = (msg: LiveTableMessage) => {
    const role = liveSessionRef.current?.getState().role ?? liveStatus.role;
    if (msg.type === 'hello') {
      // joining is handled by the session (seat) and onLiveEventRef (snapshot)
      return;
    }

    if (msg.type === 'snapshot') {
      if (role !== 'player') return;
      applyRemoteEncounter(msg.encounter, msg.senderName, msg.yourClaim);
      applyCampaignPacks(msg.packs, msg.campaignId, msg.senderName);
      persistCampaign((prev) => ({ ...prev, partyLootGp: msg.partyLootGp, partyStash: msg.partyStash }));
      setActiveSharedHandout(msg.handout ? { ...msg.handout, senderName: msg.senderName } : null);
      appendLog(`[LIVE] Table state synced from ${msg.senderName}.`, 'info');
      return;
    }

    if (msg.type === 'seat_notice') {
      // the host answers a refused move/action/claim; claim_ok is only for CLI seats, so a browser stays quiet
      if (msg.code !== 'claim_ok') tell(msg.message, 'warn');
      return;
    }

    if (msg.type === 'turn_done') {
      if (role !== 'host') return;
      // senderId is the seat id (the session stamps it); the session already checked that it is the active token's seat
      const name = encounterRef.current.combatants.find((c) => c.id === msg.combatantId)?.name ?? msg.senderName;
      appendLog(`${name} ended their turn.`, 'info');
      core.setLastTurnDone({ combatantId: msg.combatantId, round: encounterRef.current.round });
      core.turnDoneRef.current({ seatId: msg.senderId, name, combatantId: msg.combatantId });
      return;
    }

    if (msg.type === 'session_marker') {
      core.sessionMarkerRef.current(msg);
      return;
    }

    if (msg.type === 'campaign_packs') {
      if (role !== 'player') return;
      applyCampaignPacks(msg.packs, String(msg.campaignId ?? ''), msg.senderName);
      return;
    }

    if (msg.type === 'roll') {
      appendLog(msg.text, msg.tone, { kind: 'roll', remote: true, senderName: msg.senderName, senderId: msg.senderId, ...(msg.card ? { card: msg.card } : {}) });
      if (msg.tone === 'roll' || msg.tone === 'crit') {
        playTableSound(msg.card?.fumble || msg.text.includes('[FUMBLE]') ? 'fumble' : msg.tone === 'crit' ? 'crit' : 'roll');
        pushToast(`[${msg.senderName}] ${msg.text}`, msg.tone);
      }
      return;
    }

    if (msg.type === 'chat') {
      appendLog(msg.text, 'info', { kind: 'chat', remote: true, senderName: msg.senderName, senderId: msg.senderId });
      return;
    }

    if (msg.type === 'whisper') {
      // the session already dropped whispers that are not for this browser; this is only shown to the DM or the named player
      appendLog(msg.text, 'info', {
        kind: 'whisper',
        visibility: 'whisper_dm',
        to: msg.to,
        remote: true,
        senderName: msg.senderName,
        senderId: msg.senderId,
        ...(msg.card ? { card: msg.card } : {}),
      });
      pushToast(`Whisper from ${msg.senderName}: ${msg.text}`, 'info');
      return;
    }

    if (msg.type === 'card_dealt') {
      // the session already dropped cards addressed to someone else; only a player's own browser gets here
      if (role !== 'player') return;
      const detail = msg.card.text ? ` ${msg.card.text}` : '';
      appendLog(`${msg.senderName} dealt you ${msg.card.name} from ${msg.deckName}.${detail}`, 'info', {
        kind: 'whisper',
        visibility: 'whisper_dm',
        to: msg.to,
        remote: true,
        senderName: msg.senderName,
        senderId: msg.senderId,
        at: msg.timestamp,
      });
      pushToast(`${msg.senderName} dealt you ${msg.card.name}`, 'info');
      return;
    }

    if (msg.type === 'encounter_state' && role === 'player') {
      applyRemoteEncounter(msg.encounter, msg.senderName, null);
      return;
    }

    if (msg.type === 'player_sync' && role === 'host') {
      persistEncounter((prev) => {
        const exists = prev.combatants.some((c) => c.id === msg.characterId);
        if (!exists) return prev;
        return {
          ...prev,
          combatants: prev.combatants.map((c) =>
            c.id === msg.characterId
              ? { ...c, hp: msg.hp, ac: msg.ac, conditions: mergePlayerConditions(c.conditions, msg.conditions, msg.knownConditions), shielded: msg.shielded }
              : c
          ),
        };
      });
      return;
    }

    if (msg.type === 'character_share') {
      core.sharedCharIdsRef.current.add(msg.character.id);
      void importSingleCharacter(msg.character, { replaceSameId: true });
      return;
    }

    if (msg.type === 'ping') {
      const ping: MapPingEvent = {
        id: `ping-${msg.timestamp}`,
        x: msg.x,
        y: msg.y,
        color: msg.color,
        senderName: msg.senderName,
        timestamp: msg.timestamp,
      };
      setActivePings((prev) => [...prev.filter((p) => Date.now() - p.timestamp < 3200), ping]);
      setTimeout(() => {
        setActivePings((prev) => prev.filter((p) => p.id !== ping.id));
      }, 3300);
      return;
    }

    if (msg.type === 'handout_show' && role === 'player') {
      setActiveSharedHandout({
        id: msg.id,
        title: msg.title,
        summary: msg.summary,
        body: msg.body,
        imageDataUrl: msg.imageDataUrl,
        senderName: msg.senderName,
      });
      return;
    }

    if (msg.type === 'handout_hide' && role === 'player') {
      setActiveSharedHandout(null);
      return;
    }

    if (msg.type === 'roll_request' && role === 'player') {
      setPendingRollRequest({
        id: msg.id,
        senderName: msg.senderName,
        label: msg.label,
        kind: msg.kind,
        abilityOrSkill: msg.abilityOrSkill,
        dc: msg.dc,
      });
      pushToast(`DM Roll Request: ${msg.label}${msg.dc ? ` (DC ${msg.dc})` : ''}`, 'info');
      return;
    }

    if (msg.type === 'initiative_alert') {
      tabletopSoundboard.playInitiativeAlertSound(msg.soundUrl);
      setInitiativeAlert({
        senderName: msg.senderName,
        encounterName: msg.encounterName,
        timestamp: msg.timestamp,
      });
      appendLog(`${msg.senderName} signaled: ROLL INITIATIVE for "${msg.encounterName}"!`, 'warn');
      return;
    }

    if (msg.type === 'token_move' && role === 'host') {
      const currentEnc = encounterRef.current;
      const previewMover = currentEnc.combatants.find((c) => c.id === msg.combatantId && c.kind === 'pc');
      const previewDx = previewMover && previewMover.x !== undefined ? msg.x - previewMover.x : 0;
      const previewDy = previewMover && previewMover.y !== undefined ? msg.y - previewMover.y : 0;
      const previewMoved = currentEnc.combatants.map((c) =>
        c.id === msg.combatantId && c.kind === 'pc' ? { ...c, x: msg.x, y: msg.y } : c
      );
      const releasedNames =
        previewMover && msg.releaseGrapples
          ? releaseGrapplesHeldBy(previewMoved, msg.combatantId).releasedNames
          : [];
      const draggedPreview =
        previewMover && !msg.releaseGrapples
          ? computeGrappleDragAlong(previewMoved, msg.combatantId, previewDx, previewDy, currentEnc.map)
          : { draggedNames: [] as string[], combatants: previewMoved };
      const brokenNames =
        previewMover && !msg.releaseGrapples
          ? releaseOutOfReachGrapples(draggedPreview.combatants, currentEnc.map?.gridFeet ?? 5).releasedNames
          : [];
      persistEncounter((prev) => {
        const mover = prev.combatants.find((c) => c.id === msg.combatantId && c.kind === 'pc');
        const dx = mover && mover.x !== undefined ? msg.x - mover.x : 0;
        const dy = mover && mover.y !== undefined ? msg.y - mover.y : 0;
        const moveCost =
          mover && mover.x !== undefined && mover.y !== undefined && (mover.x !== msg.x || mover.y !== msg.y)
            ? computeMoveCostFeet(
                { x: mover.x, y: mover.y },
                { x: msg.x, y: msg.y },
                prev.map?.terrainCells ?? [],
                prev.map?.gridFeet ?? 5
              )
            : { costFeet: 0, difficultSquares: 0 };
        const moved = prev.combatants.map((c) =>
          c.id === msg.combatantId && c.kind === 'pc'
            ? {
                ...c,
                x: msg.x,
                y: msg.y,
                ...(moveCost.costFeet > 0
                  ? { movementUsedFeet: (c.movementUsedFeet ?? 0) + moveCost.costFeet }
                  : {}),
              }
            : c
        );
        const nextCombatants = !mover
          ? moved
          : msg.releaseGrapples
            ? releaseGrapplesHeldBy(moved, msg.combatantId).combatants
            : releaseOutOfReachGrapples(
                computeGrappleDragAlong(moved, msg.combatantId, dx, dy, prev.map).combatants,
                prev.map?.gridFeet ?? 5
              ).combatants;
        if (prev.map?.dynamicVision && prev.map?.autoRevealFog && prev.map.fogCells?.length) {
          const visible = computeVisibleCells(
            nextCombatants,
            prev.map.cols,
            prev.map.rows,
            prev.map.gridFeet,
            prev.map.terrainCells,
            visionOptionsOf(prev.map)
          );
          const nextFog = prev.map.fogCells.filter((cell) => !visible.has(cell));
          return {
            ...prev,
            combatants: nextCombatants,
            map: { ...prev.map, fogCells: nextFog },
          };
        }
        return { ...prev, combatants: nextCombatants };
      });
      if (previewMover && releasedNames.length > 0) {
        appendLog(`${previewMover.name} released ${releasedNames.join(', ')} before moving (full speed).`, 'info');
      }
      if (previewMover) {
        const moveCost =
          previewMover.x !== undefined && previewMover.y !== undefined
            ? computeMoveCostFeet(
                { x: previewMover.x, y: previewMover.y },
                { x: msg.x, y: msg.y },
                currentEnc.map?.terrainCells ?? [],
                currentEnc.map?.gridFeet ?? 5
              )
            : { costFeet: 0, difficultSquares: 0 };
        const isDragging = !msg.releaseGrapples && draggedPreview.draggedNames.length > 0;
        const baseSpeed =
          effectiveSpeedFeet(previewMover, previewMover.speedFeet, currentEnc.activeEffects) *
          (previewMover.dashed ? 2 : 1);
        const budget = isDragging ? Math.floor(baseSpeed / 2) : baseSpeed;
        const hitDifficultTerrain = (previewMover.elevationFeet ?? 0) === 0 && moveCost.difficultSquares > 0;
        const usedSoFar = previewMover.movementUsedFeet ?? 0;
        const totalMovedFeet = usedSoFar + moveCost.costFeet;
        const overSpeed = totalMovedFeet > budget;
        const costLabel = totalMovedFeet > moveCost.costFeet
          ? `${totalMovedFeet} ft total (${moveCost.costFeet}+${usedSoFar})`
          : `${moveCost.costFeet} ft cost`;
        if (isDragging) {
          const dtSuffix = hitDifficultTerrain
            ? ` across ${moveCost.difficultSquares} difficult terrain square${moveCost.difficultSquares === 1 ? '' : 's'}`
            : '';
          const dragMsg = overSpeed
            ? `${previewMover.name} drags ${draggedPreview.draggedNames.join(', ')}${dtSuffix} (${costLabel}, exceeds ${budget} ft drag speed).`
            : `${previewMover.name} drags ${draggedPreview.draggedNames.join(', ')}${dtSuffix} (grapple: half speed, ${budget} ft budget).`;
          appendLog(dragMsg, overSpeed ? 'warn' : 'info');
          if (overSpeed) pushToast(dragMsg, 'warn');
        } else if (hitDifficultTerrain) {
          const dtMsg = `${previewMover.name} moved across ${moveCost.difficultSquares} difficult terrain square${moveCost.difficultSquares === 1 ? '' : 's'} (${costLabel}${overSpeed ? `, exceeds ${budget} ft speed` : ''}).`;
          appendLog(dtMsg, overSpeed ? 'warn' : 'info');
          if (overSpeed) pushToast(dtMsg, 'warn');
        } else if (overSpeed) {
          const overMsg = `${previewMover.name} moved ${costLabel} (exceeds ${budget} ft speed).`;
          appendLog(overMsg, 'warn');
          pushToast(overMsg, 'warn');
        }
      }
      if (brokenNames.length > 0) {
        appendLog(`Grapple broken (out of reach): ${brokenNames.join(', ')}.`, 'info');
      }
      return;
    }

    if (msg.type === 'door_toggle' && role === 'player') {
      if (typeof msg.x !== 'number' || typeof msg.y !== 'number') return;
      persistEncounter((prev) => {
        const currentCells = prev.map?.terrainCells ?? [];
        const hasDoor = currentCells.some((t) => t.x === msg.x && t.y === msg.y && t.kind === 'door');
        if (!hasDoor) return prev;
        const nextTerrain = currentCells.map((t) =>
          t.x === msg.x && t.y === msg.y && t.kind === 'door' ? { ...t, doorOpen: Boolean(msg.doorOpen) } : t
        );
        const nextMap = {
          cols: 20,
          rows: 12,
          gridFeet: 5,
          templates: [],
          ...(prev.map ?? {}),
          terrainCells: nextTerrain,
        };
        if (nextMap.dynamicVision && nextMap.autoRevealFog && nextMap.fogCells?.length) {
          const visible = computeVisibleCells(
            prev.combatants,
            nextMap.cols,
            nextMap.rows,
            nextMap.gridFeet,
            nextTerrain,
            visionOptionsOf(nextMap)
          );
          nextMap.fogCells = nextMap.fogCells.filter((cell) => !visible.has(cell));
        }
        return { ...prev, map: nextMap };
      });
      return;
    }

    if (msg.type === 'conc_check' && role === 'player') {
      // prompt only if this character is concentrating, which may be known to this browser alone
      if (msg.combatantId !== core.claimedTokenId) return;
      const token = encounterRef.current.combatants.find((c) => c.id === msg.combatantId);
      const characterId = rawCharRef.current.id;
      const concentrating =
        encounterRef.current.activeEffects.some((e) => e.isConcentration && (e.sourceCombatantId === msg.combatantId || e.sourceCombatantId === characterId)) ||
        [...rawCharRef.current.conditions, ...(token?.conditions ?? [])].some((c) => c.toLowerCase() === 'concentrating');
      if (!concentrating) return;
      core.hostCheckRef.current.set(characterId, msg.combatantId);
      core.setPendingConcDc(msg.dc, characterId);
      appendLog(`Concentration Check required: DC ${msg.dc} CON save!`, 'warn');
      return;
    }

    if (msg.type === 'death_hit' && role === 'player') {
      if (msg.combatantId !== core.claimedTokenId) return;
      const total = addDeathFailures(rawCharRef.current.deathSaves, msg.failures).failures;
      core.persistCharacter((prev) => ({ ...prev, deathSaves: addDeathFailures(prev.deathSaves, msg.failures) }));
      appendLog(deathFailureLine(rawCharRef.current.name, msg.failures, total), 'warn');
      return;
    }

    if (msg.type === 'conc_settled' && role === 'player') {
      if (msg.combatantId !== core.claimedTokenId) return;
      const characterId = rawCharRef.current.id;
      const wasAsked = core.hostCheckRef.current.delete(characterId);
      core.setPendingConcDc(null, characterId);
      if (!msg.passed) endConcentration(msg.combatantId, characterId);
      if (wasAsked) appendLog(`The DM rolled your concentration check: ${msg.passed ? 'maintained' : 'lost'}.`, msg.passed ? 'info' : 'warn');
      return;
    }

    if (msg.type === 'conc_result' && role === 'host') {
      // accepted once, from the player the check was sent to
      const check = core.seatChecksRef.current.get(msg.combatantId);
      if (!check || check.holder !== msg.senderId) return;
      core.seatChecksRef.current.delete(msg.combatantId);
      core.setPendingConcDc(null, check.characterId);
      const name = encounterRef.current.combatants.find((c) => c.id === msg.combatantId)?.name ?? msg.senderName;
      if (msg.passed) appendLog(`${name} kept concentration (their own save).`, 'info');
      else {
        endConcentration(msg.combatantId, check.characterId);
        appendLog(`${name} lost concentration (failed save).`, 'warn');
      }
      return;
    }

    if (msg.type === 'token_rage' && role === 'host') {
      // the session already checked that the seat owns this token; only a character can rage
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) => (c.id === msg.combatantId && c.kind === 'pc' && c.hp.current > 0 ? { ...c, raging: msg.on } : c)),
      }));
      return;
    }

    if (msg.type === 'combat_action' && role === 'host') {
      // the session already verified the seat owns msg.combatantId
      const actor = encounterRef.current.combatants.find((c) => c.id === msg.combatantId);
      if (!actor || actor.hp.current <= 0) return;
      if (msg.action === 'dash') {
        const baseSpeed =
          actor.speedFeet ??
          ((actor.characterId ?? actor.id) === rawChar.id ? resolvedSheet.speed.final : 30);
        const speed = effectiveSpeedFeet(actor, baseSpeed, encounterRef.current.activeEffects);
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) =>
            c.id === actor.id ? { ...c, dashed: true, turnEconomyUsed: { ...c.turnEconomyUsed, action: true } } : c
          ),
        }));
        appendLog(`${actor.name} takes the Dash action (movement doubled to ${speed * 2} ft).`, 'info');
      } else if (msg.action === 'disengage') {
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) =>
            c.id === actor.id ? { ...c, disengaged: true, turnEconomyUsed: { ...c.turnEconomyUsed, action: true } } : c
          ),
        }));
        appendLog(`${actor.name} takes the Disengage action.`, 'info');
      } else if (msg.action === 'dodge') {
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) =>
            c.id === actor.id ? { ...c, dodging: true, turnEconomyUsed: { ...c.turnEconomyUsed, action: true } } : c
          ),
        }));
        appendLog(`${actor.name} takes the Dodge action.`, 'info');
      } else if (msg.action === 'help') {
        const target = msg.targetId ? encounterRef.current.combatants.find((c) => c.id === msg.targetId) : undefined;
        const isHostile = Boolean(target && (actor.kind === 'monster' ? target.kind === 'pc' : target.kind === 'monster'));
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) => {
            if (c.id === actor.id) return { ...c, turnEconomyUsed: { ...c.turnEconomyUsed, action: true } };
            if (isHostile && target && c.id === target.id) return { ...c, helped: true };
            return c;
          }),
        }));
        appendLog(
          isHostile && target
            ? `${actor.name} takes the Help action against ${target.name} (next attack roll has advantage).`
            : target
              ? `${actor.name} helps ${target.name} (advantage on their next ability check).`
              : `${actor.name} takes the Help action (ally gains advantage on their next ability check).`,
          'info'
        );
      } else if (msg.action === 'ready') {
        const trigger = msg.trigger ?? 'When an enemy moves or acts';
        const description = msg.description ?? 'Readied attack or spell';
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) =>
            c.id === actor.id
              ? { ...c, readiedAction: { trigger, description }, turnEconomyUsed: { ...c.turnEconomyUsed, action: true } }
              : c
          ),
        }));
        appendLog(`${actor.name} readies an action: "${description}" (Trigger: ${trigger}).`, 'info');
      } else if (msg.action === 'trigger_ready' && actor.readiedAction) {
        if (actor.turnEconomyUsed?.reaction) {
          const refusedMsg = `${actor.name} cannot trigger their Readied action: Reaction already used this round.`;
          appendLog(refusedMsg, 'warn');
          const session = liveSessionRef.current;
          if (session && msg.senderId) {
            session.sendTo(msg.senderId, {
              type: 'seat_notice',
              senderId: session.senderId,
              to: msg.senderId,
              code: 'action_refused',
              message: refusedMsg,
            });
          }
          return;
        }
        const { trigger, description } = actor.readiedAction;
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) =>
            c.id === actor.id
              ? { ...c, readiedAction: undefined, turnEconomyUsed: { ...c.turnEconomyUsed, reaction: true } }
              : c
          ),
        }));
        appendLog(`${actor.name} triggers their Readied action (Reaction): "${description}" (Trigger: ${trigger}).`, 'info');
      } else if (msg.action === 'hide') {
        const stealthBonus = actor.dexModifier;
        const roll = Math.floor(Math.random() * 20) + 1;
        const total = roll + stealthBonus;
        const hostiles = encounterRef.current.combatants.filter(
          (c) =>
            c.id !== actor.id &&
            !c.hidden &&
            c.hp.current > 0 &&
            (actor.kind === 'monster' ? c.kind === 'pc' : c.kind === 'monster')
        );
        const maxPassive = hostiles.reduce((max, h) => {
          if ((h.characterId ?? h.id) === rawChar.id) {
            return Math.max(max, 10 + resolvedSheet.skills.perception.final);
          }
          const wisScore = h.monsterMeta?.abilities?.wis;
          const wisMod = wisScore !== undefined ? Math.floor((wisScore - 10) / 2) : 0;
          return Math.max(max, 10 + wisMod);
        }, 10);
        const succeeded = total >= maxPassive;
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) =>
            c.id === actor.id
              ? { ...c, ...(succeeded ? { hidden: true } : {}), turnEconomyUsed: { ...c.turnEconomyUsed, action: true } }
              : c
          ),
        }));
        appendLog(
          `${actor.name} attempts to Hide (Stealth ${total} [${roll}${stealthBonus >= 0 ? `+${stealthBonus}` : stealthBonus}] vs Passive Perception ${maxPassive}) — ${succeeded ? 'HIDDEN' : 'SPOTTED'}.`,
          succeeded ? 'roll' : 'info'
        );
      } else if (msg.action === 'escape_grapple') {
        const curEnc = encounterRef.current;
        const grappler =
          (actor.grappledById ? curEnc.combatants.find((c) => c.id === actor.grappledById) : undefined) ??
          (msg.targetId ? curEnc.combatants.find((c) => c.id === msg.targetId) : undefined);
        if (!grappler || grappler.hp.current <= 0) {
          persistEncounter((prev) => ({
            ...prev,
            combatants: prev.combatants.map((c) =>
              c.id === actor.id
                ? {
                    ...c,
                    grappledById: undefined,
                    conditions: c.conditions.filter((cond) => cond.trim().toLowerCase() !== 'grappled'),
                  }
                : c
            ),
          }));
          appendLog(`${actor.name} is released from the grapple.`, 'info');
        } else {
          const res = resolveGrappleEscape(
            rawChar.ruleset,
            buildManeuverActor(actor),
            buildManeuverActor(grappler),
            () => Math.floor(Math.random() * 20) + 1
          );
          persistEncounter((prev) => ({
            ...prev,
            combatants: prev.combatants.map((c) =>
              c.id === actor.id
                ? {
                    ...c,
                    ...(res.escaped
                      ? {
                          grappledById: undefined,
                          conditions: c.conditions.filter((cond) => cond.trim().toLowerCase() !== 'grappled'),
                        }
                      : {}),
                    turnEconomyUsed: { ...c.turnEconomyUsed, action: true },
                  }
                : c
            ),
          }));
          appendLog(res.summary, res.escaped ? 'roll' : 'info');
        }
      } else if (msg.action === 'utilize') {
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) =>
            c.id === actor.id ? { ...c, turnEconomyUsed: { ...c.turnEconomyUsed, action: true } } : c
          ),
        }));
        appendLog(`${actor.name} takes the Utilize / Use an Object action.`, 'info');
      } else if (msg.action === 'stand_up') {
        const proneConds = [...new Set(actor.conditions.filter((cond) => cond.trim().toLowerCase() === 'prone'))];
        if (proneConds.length > 0) {
          const baseSpeed =
            actor.speedFeet ??
            ((actor.characterId ?? actor.id) === rawChar.id ? resolvedSheet.speed.final : 30);
          const speed = effectiveSpeedFeet(actor, baseSpeed, encounterRef.current.activeEffects);
          const turnBudget = speed * (actor.dashed ? 2 : 1);
          const remaining = Math.max(0, turnBudget - (actor.movementUsedFeet ?? 0));
          const blocked = standUpBlockedReason(actor, speed, remaining);
          if (blocked) {
            appendLog(blocked, 'warn');
            const session = liveSessionRef.current;
            if (session && msg.senderId) {
              session.sendTo(msg.senderId, {
                type: 'seat_notice',
                senderId: session.senderId,
                to: msg.senderId,
                code: 'action_refused',
                message: blocked,
              });
            }
          } else {
            persistEncounter((prev) => ({
              ...prev,
              combatants: prev.combatants.map((c) =>
                c.id === actor.id
                  ? {
                      ...c,
                      conditions: c.conditions.filter((cond) => cond.trim().toLowerCase() !== 'prone'),
                      movementUsedFeet: (c.movementUsedFeet ?? 0) + Math.floor(speed / 2),
                    }
                  : c
              ),
            }));
            appendLog(`${actor.name} stands up from Prone (uses ${Math.floor(speed / 2)} ft of movement).`, 'info');
          }
        }
      } else if (msg.action === 'resolve_oa') {
        if (actor.turnEconomyUsed?.reaction) return;
        const curEnc = encounterRef.current;
        const target = msg.targetId ? curEnc.combatants.find((c) => c.id === msg.targetId) : undefined;
        const didHit = msg.didHit ?? true;
        const sentinelHit = Boolean(didHit && target && hasSentinelTrait(actor));
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) => {
            if (c.id === actor.id) {
              return { ...c, turnEconomyUsed: { ...c.turnEconomyUsed, reaction: true } };
            }
            if (sentinelHit && target && c.id === target.id) {
              const baseSpeed =
                (c.characterId ?? c.id) === rawChar.id ? resolvedSheet.speed.final : 30;
              return applySentinelStop(actor, c, baseSpeed);
            }
            return c;
          }),
        }));
        const line = sentinelHit && target
          ? `${actor.name} hits ${target.name} with an Opportunity Attack (Sentinel: speed reduced to 0 until next turn).`
          : !didHit && target
            ? `${actor.name} misses ${target.name} with an Opportunity Attack (Reaction spent).`
            : target
              ? `${actor.name} uses their Reaction for an Opportunity Attack against ${target.name}.`
              : `${actor.name} uses their Reaction for an Opportunity Attack.`;
        appendLog(line, sentinelHit ? 'warn' : 'info');
      }
      return;
    }

    if (msg.type === 'token_light' && (role === 'host' || role === 'player')) {
      if (
        typeof msg.combatantId !== 'string' ||
        typeof msg.brightFeet !== 'number' ||
        typeof msg.dimFeet !== 'number'
      ) {
        return;
      }
      persistEncounter((prev) => {
        const nextCombatants = prev.combatants.map((c) => {
          if (c.id !== msg.combatantId) return c;
          if (role === 'host' && c.kind !== 'pc') return c;
          return {
            ...c,
            lightBrightFeet: msg.brightFeet > 0 ? msg.brightFeet : undefined,
            lightDimFeet: msg.dimFeet > 0 ? msg.dimFeet : undefined,
          };
        });
        if (prev.map?.dynamicVision && prev.map?.autoRevealFog && prev.map.fogCells?.length) {
          const visible = computeVisibleCells(
            nextCombatants,
            prev.map.cols,
            prev.map.rows,
            prev.map.gridFeet,
            prev.map.terrainCells ?? [],
            visionOptionsOf(prev.map)
          );
          return {
            ...prev,
            combatants: nextCombatants,
            map: { ...prev.map, fogCells: prev.map.fogCells.filter((cell) => !visible.has(cell)) },
          };
        }
        return { ...prev, combatants: nextCombatants };
      });
      return;
    }

    if (msg.type === 'target_attack' && role === 'host') {
      core.targetAttackRef.current({ attackerName: msg.attackerName, targetIds: msg.targetIds, activityName: msg.activity.name });
      targetAttackCombatants(
        msg.attackerName,
        msg.targetIds,
        msg.activity,
        msg.customBonus,
        msg.weaponMastery,
        msg.attackerAbilityMod,
        // A player's attack is rolled as the player sent it: with no mode in the message it is a normal roll, never the DM's own switch.
        {
          rollModeOverride: msg.rollModeOverride ?? 'normal',
          extraAttackBonusExpr: msg.extraAttackBonusExpr,
          critThreshold: msg.critThreshold,
          modeCauses: msg.modeCauses,
        }
      );
      return;
    }

    if (msg.type === 'target_save' && role === 'host') {
      targetSaveCombatants(msg.attackerName, msg.targetIds, msg.activity, msg.explicitDc);
      return;
    }

    if (msg.type === 'target_auto' && role === 'host') {
      targetAutoCombatants(msg.attackerName, msg.targetIds, msg.activity);
      return;
    }

    if (msg.type === 'content_fix_proposed' && role === 'host') {
      if (contentFixes.some((f) => f.id === msg.fix?.id)) return;
      const { fixes } = parseFixesFile([msg.fix], new Set(contentFixes.map((f) => f.id)));
      const fix = fixes[0];
      const entry = fix ? compendium.find((e) => e.id === fix.entityId) : undefined;
      if (!fix || !entry) {
        appendLog(`[LIVE] Ignored a fix from ${msg.senderName} (unknown entry or malformed).`, 'warn');
        return;
      }
      void saveContentFix(fix).then(() => setContentFixes((prev) => [...prev.filter((f) => f.id !== fix.id), fix]));
      appendLog(`[LIVE] ${msg.senderName} proposed a fix for "${entry.name}": ${fix.note}`, 'info');
      pushToast(`${msg.senderName} proposed a fix for ${entry.name}`, 'info');
      return;
    }

    if (msg.type === 'ai_proposal' && role === 'host') {
      // msg.senderId is the seat id (the session stamps it); the decision goes back there
      const enc = encounterRef.current;
      setAiProposals((prev) =>
        prev.some((p) => p.seatId === msg.senderId && p.proposalId === msg.proposalId)
          ? prev
          : [
              ...prev.filter((p) => p.seatId !== msg.senderId).slice(-9),
              { proposalId: msg.proposalId, seatId: msg.senderId, name: msg.senderName, summary: msg.summary, action: msg.action, round: enc.round, turnIndex: enc.activeTurnIndex },
            ]
      );
      return;
    }

    if (msg.type === 'claim_token' && role === 'host') {
      appendLog(`[LIVE] ${msg.senderName} claimed token "${msg.combatantId}".`, 'info');
      return;
    }

    if (msg.type === 'party_stash_sync') {
      persistCampaign((prev) => ({
        ...prev,
        partyLootGp: msg.partyLootGp,
        partyStash: msg.partyStash,
      }));
      appendLog(`[LIVE] ${msg.senderName} updated Party Shared Inventory.`, 'info');
      return;
    }

    if (msg.type === 'target_heal' && role === 'host') {
      const healedNames = encounterRef.current.combatants
        .filter((c) => msg.targetIds.includes(c.id))
        .map((c) => c.name);
      healCombatants(msg.targetIds, msg.amount);
      if (healedNames.length > 0) {
        appendLog(`[LIVE] ${msg.senderName} healed ${healedNames.join(', ')} (+${msg.amount} HP via ${msg.sourceName}).`, 'info');
      }
      return;
    }

    if (msg.type === 'target_buff' && role === 'host') {
      persistEncounter((prev) => {
        const base = msg.isConcentration
          ? replaceConcentration(prev, msg.sourceCombatantId, 'Cast new concentration spell')
          : prev;
        const newEffects = msg.targetIds.map((tid, idx) => ({
          id: `eff-live-${Date.now()}-${idx}`,
          name: msg.effectName,
          sourceCombatantId: msg.sourceCombatantId,
          targetCombatantId: tid,
          isConcentration: msg.isConcentration,
          expiration: (msg.isConcentration ? 'concentration' : msg.durationRounds ? 'rounds_remaining' : 'indefinite') as ActiveEffect['expiration'],
          roundsRemaining: msg.durationRounds,
        }));
        return {
          ...base,
          activeEffects: [...base.activeEffects, ...newEffects],
        };
      });
      appendLog(`[LIVE] ${msg.senderName} applied ${msg.effectName} to ${msg.targetIds.length} target(s).`, 'info');
    }
  };

  const ensureLiveSession = useCallback((): LiveTableSession => {
    if (!liveSessionRef.current) {
      liveSessionRef.current = new LiveTableSession(
        (msg) => onRemoteMessageRef.current(msg),
        (peers) => {
          const st = liveSessionRef.current?.getState();
          setLiveStatus({
            role: st?.role ?? 'idle',
            roomCode: st?.roomCode ?? '',
            peers,
            invites: st?.invites ?? [],
            failed: st?.failed ?? false,
          });
        },
        {
          playerId: getOrCreateLivePlayerId(),
          onEvent: (event) => onLiveEventRef.current(event),
          activeCombatantId: () => encounterRef.current.combatants[encounterRef.current.activeTurnIndex]?.id ?? null,
          // read at link-creation time, so a TURN server saved in the dialog applies to the next invite
          transport: createWebRtcTransport(() => buildIceServers(getStoredTurn())),
        }
      );
    }
    return liveSessionRef.current;
  }, []);

  const refreshLiveStatus = useCallback(() => {
    const st = liveSessionRef.current?.getState();
    setLiveStatus({
      role: st?.role ?? 'idle',
      roomCode: st?.roomCode ?? '',
      peers: st?.peers ?? [],
      invites: st?.invites ?? [],
      failed: st?.failed ?? false,
    });
  }, []);

  const hostLocalTable = useCallback(
    (roomCode?: string) => {
      const session = ensureLiveSession();
      const code = session.startLocalRoom('host', roomCode ?? '', rawCharRef.current.name);
      refreshLiveStatus();
      appendLog(`Hosting Live Table room "${code}" (BroadcastChannel).`, 'info');
      pushToast(`Hosting room ${code}`, 'info');
      return code;
    },
    [ensureLiveSession, refreshLiveStatus, appendLog, pushToast]
  );

  const joinLocalTable = useCallback(
    (roomCode: string) => {
      const session = ensureLiveSession();
      const code = session.startLocalRoom('player', roomCode, rawCharRef.current.name);
      refreshLiveStatus();
      appendLog(`Joined Live Table room "${code}".`, 'info');
      pushToast(`Joined room ${code}`, 'info');
      return code;
    },
    [ensureLiveSession, refreshLiveStatus, appendLog, pushToast]
  );

  const createWebRtcInvite = useCallback(async () => {
    const session = ensureLiveSession();
    const res = await session.createWebRtcInvite(rawCharRef.current.name);
    refreshLiveStatus();
    appendLog(`Generated invite "${res.label}" for a remote player.`, 'info');
    return res;
  }, [ensureLiveSession, refreshLiveStatus, appendLog]);

  /** Host: a fresh invite for a player whose connection was lost; their seat and token are restored when they join. */
  const createRejoinInvite = useCallback(
    async (seatId: string) => {
      const session = ensureLiveSession();
      const res = await session.createWebRtcInvite(rawCharRef.current.name, { forSeatId: seatId });
      refreshLiveStatus();
      appendLog(`Generated rejoin invite "${res.label}".`, 'info');
      return res;
    },
    [ensureLiveSession, refreshLiveStatus, appendLog]
  );

  /** Host: links the player whose invite this reply answers. */
  const completeWebRtcReply = useCallback(
    async (replyCode: string) => {
      const session = ensureLiveSession();
      const res = await session.completeWebRtcReply(replyCode);
      refreshLiveStatus();
      appendLog(`Linked ${res.name}.`, 'info');
      return res;
    },
    [ensureLiveSession, refreshLiveStatus, appendLog]
  );

  const dismissInvite = useCallback(
    (peerId: string) => {
      liveSessionRef.current?.dismissInvite(peerId);
      refreshLiveStatus();
    },
    [refreshLiveStatus]
  );

  const clearIncomingLiveCode = useCallback(() => setIncomingLiveCode(null), []);

  /** Saves the optional TURN relay in this browser only. Returns an error text, or null when saved. */
  const saveLiveTurn = useCallback(
    (url: string, username: string, credential: string): string | null => {
      // keep the saved password when the box was left empty
      const previous = getStoredTurn();
      const secret = credential !== '' ? credential : previous?.url === url.trim() ? previous.credential : '';
      if (!saveTurn({ url, username, credential: secret })) return 'The TURN address must start with turn: or turns:, for example turn:relay.example.com:3478.';
      setLiveTurn({ url: url.trim(), username, hasCredential: secret !== '' });
      appendLog('Saved a TURN server for Live Table links (kept in this browser only).', 'info');
      return null;
    },
    [appendLog]
  );

  const clearLiveTurn = useCallback(() => {
    clearTurn();
    setLiveTurn(null);
    appendLog('Removed the TURN server.', 'info');
  }, [appendLog]);

  const acceptWebRtcInvite = useCallback(
    async (inviteCode: string) => {
      const session = ensureLiveSession();
      const res = await session.acceptWebRtcInvite(inviteCode, rawCharRef.current.name);
      refreshLiveStatus();
      appendLog('Accepted WebRTC Invite; share Reply Code with DM Host.', 'info');
      return res;
    },
    [ensureLiveSession, refreshLiveStatus, appendLog]
  );

  const completeWebRtcLink = useCallback(
    async (peerId: string, replyCode: string) => {
      const session = ensureLiveSession();
      await session.completeWebRtcLink(peerId, replyCode);
      refreshLiveStatus();
      appendLog('Completed WebRTC peer link!', 'info');
      pushToast('WebRTC peer connected!', 'info');
    },
    [ensureLiveSession, refreshLiveStatus, appendLog, pushToast]
  );

  const disconnectLiveTable = useCallback(() => {
    liveSessionRef.current?.disconnect();
    lastBroadcastDigestRef.current = '';
    refreshLiveStatus();
    appendLog('Disconnected from Live Table session.', 'info');
  }, [refreshLiveStatus, appendLog]);

  const pushEncounterToPeers = useCallback(() => {
    const session = liveSessionRef.current;
    if (!session || liveStatus.role === 'idle') return;
    session.broadcast({
      type: 'encounter_state',
      senderId: session.senderId,
      senderName: rawCharRef.current.name,
      encounter: redactEncounterForPlayers(encounterRef.current),
    });
    appendLog('Broadcasted current encounter to connected players.', 'info');
  }, [liveStatus.role, appendLog]);

  /** Player: asks the DM for the table's full state again. */
  const requestResync = useCallback(() => {
    const session = liveSessionRef.current;
    if (!session || session.getState().role !== 'player') return;
    session.broadcast({ type: 'resync_request', senderId: session.senderId, senderName: rawCharRef.current.name });
    appendLog('Asked the DM for a fresh table snapshot.', 'info');
  }, [appendLog]);

  /** Host: sends every connected player a fresh snapshot. */
  const resyncEveryone = () => {
    const session = liveSessionRef.current;
    if (!session || session.getState().role !== 'host') return;
    let sent = 0;
    for (const peer of session.getState().peers) {
      if (peer.status === 'lost') continue;
      sendSnapshotTo(peer.id);
      sent += 1;
    }
    appendLog(`[LIVE] Resynced ${sent} player${sent === 1 ? '' : 's'}.`, 'info');
    pushToast(`Resynced ${sent} player${sent === 1 ? '' : 's'}`, 'info');
  };

  /** Host: removes a player from the table. */
  const kickPlayer = useCallback(
    (seatId: string) => {
      const session = liveSessionRef.current;
      if (!session) return;
      const name = session.getState().peers.find((p) => p.seatId === seatId)?.name ?? 'A player';
      if (session.kickSeat(seatId)) {
        refreshLiveStatus();
        appendLog(`[LIVE] Removed ${name} from the table.`, 'info');
        pushToast(`Removed ${name} from the table`, 'info');
      }
    },
    [refreshLiveStatus, appendLog, pushToast]
  );

  const shareActiveCharacterToPeers = useCallback(() => {
    const session = liveSessionRef.current;
    if (!session || liveStatus.role === 'idle') return;
    session.broadcast({
      type: 'character_share',
      senderId: session.senderId,
      senderName: rawCharRef.current.name,
      character: rawCharRef.current,
    });
    appendLog(`Shared character "${rawCharRef.current.name}" with connected peers.`, 'info');
  }, [liveStatus.role, appendLog]);

  useEffect(() => {
    // a same-computer room has no heartbeat, so a closed or reloaded tab says goodbye or it would stay "Connected" for the others
    const onPageHide = () => liveSessionRef.current?.announceLeave();
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      liveSessionRef.current?.disconnect();
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const hash = window.location.hash;
    if (!hash.startsWith('#char=DFC1:')) return;
    try {
      const decoded = decodeCharacterShareCode(hash);
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      void importSingleCharacter(decoded);
    } catch {
      appendLog('Could not decode shared character URL hash.', 'warn');
    }
    // run once after mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Test-only: `#autodm=<scenario>` starts the Auto-DM (see store/auto-dm.ts). Never runs without the fragment; the fragment is removed at once.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const scenarioId = readAutoDmFragment(window.location.hash);
    if (!scenarioId) return;
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    core.autoDmStartRef.current(scenarioId);
    // run once after mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A join/reply link (#join= / #reply=): read the fragment once, then remove it from the address bar. The code never leaves the page.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const found = readLiveFragment(window.location.hash);
    if (!found) return;
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    if (found.kind === 'invite') {
      setIncomingLiveCode(found);
      return;
    }
    // A reply link opened in a new tab: hand it to the DM's open tab if there is one (same browser), otherwise open the dialog with it.
    let delivered = false;
    let channel: BroadcastChannel | null = null;
    const nonce = Math.random().toString(36).slice(2);
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(LIVE_SIGNAL_CHANNEL);
        channel.onmessage = (ev: MessageEvent) => {
          const d: unknown = ev.data;
          if (typeof d === 'object' && d !== null && (d as { type?: unknown }).type === 'reply_ack' && (d as { nonce?: unknown }).nonce === nonce) {
            delivered = true;
          }
        };
        channel.postMessage({ type: 'reply', nonce, code: found.code });
      }
    } catch {
      channel = null;
    }
    setTimeout(() => {
      channel?.close();
      if (delivered) pushToast('Reply delivered to your open table tab. You can close this tab.', 'info');
      else setIncomingLiveCode(found);
    }, channel ? 1200 : 0);
    // run once after mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Host: listens for a reply link opened in another tab of this browser and links the player.
  useEffect(() => {
    if (liveStatus.role !== 'host' || typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(LIVE_SIGNAL_CHANNEL);
    channel.onmessage = (ev: MessageEvent) => {
      const d: unknown = ev.data;
      if (typeof d !== 'object' || d === null) return;
      const { type, nonce, code } = d as { type?: unknown; nonce?: unknown; code?: unknown };
      if (type !== 'reply' || typeof nonce !== 'string' || typeof code !== 'string' || code.length > 200_000) return;
      const session = liveSessionRef.current;
      if (!session) return;
      session
        .completeWebRtcReply(code)
        .then((res) => {
          channel.postMessage({ type: 'reply_ack', nonce });
          refreshLiveStatus();
          appendLog(`Linked ${res.name} from a reply link.`, 'info');
        })
        .catch(() => {
          // not for this table: another tab may answer
        });
    };
    return () => channel.close();
  }, [liveStatus.role]);

  // the sheet's AC changed (armor, Shield of Faith, Mage Armor...): the character's own combat row follows.
  // a player's encounter is the DM's copy, so only the DM or a solo table does this.
  const sheetAc = resolvedSheet.ac.final;
  useEffect(() => {
    if (liveStatus.role === 'player') return;
    const row = encounterRef.current.combatants.find((c) => c.id === rawChar.id && c.kind === 'pc');
    if (!row || row.ac === sheetAc) return;
    const next = {
      ...encounterRef.current,
      combatants: encounterRef.current.combatants.map((c) => (c.id === rawChar.id && c.kind === 'pc' ? { ...c, ac: sheetAc } : c)),
    };
    encounterRef.current = next;
    setEncounter(next);
    void saveEncounter(next);
  }, [sheetAc, rawChar.id, encounter, liveStatus.role]);

  useEffect(() => {
    const session = liveSessionRef.current;
    if (!session || liveStatus.role === 'idle' || isApplyingRemoteRef.current) return;
    if (liveStatus.role === 'host') {
      // what players may see (no hidden tokens, no monster numbers): only a change in that is worth sending
      const forPlayers = redactEncounterForPlayers(encounter);
      const digest = JSON.stringify({
        id: forPlayers.id,
        round: forPlayers.round,
        turn: forPlayers.activeTurnIndex,
        combatants: forPlayers.combatants,
        effects: forPlayers.activeEffects,
        map: forPlayers.map,
      });
      if (digest !== lastBroadcastDigestRef.current) {
        lastBroadcastDigestRef.current = digest;
        session.broadcast({
          type: 'encounter_state',
          senderId: session.senderId,
          senderName: rawChar.name,
          encounter: forPlayers,
        });
      }
    } else if (liveStatus.role === 'player') {
      const digest = JSON.stringify({ id: rawChar.id, hp: rawChar.hp, ac: resolvedSheet.ac.final, cond: rawChar.conditions, shielded: shieldIsUp(rawChar.items) });
      if (digest !== lastBroadcastDigestRef.current) {
        lastBroadcastDigestRef.current = digest;
        session.broadcast({
          type: 'player_sync',
          senderId: session.senderId,
          senderName: rawChar.name,
          characterId: rawChar.id,
          hp: rawChar.hp,
          ac: resolvedSheet.ac.final,
          conditions: rawChar.conditions,
          ...(knownConditionsRef.current ? { knownConditions: knownConditionsRef.current } : {}),
          ...(shieldIsUp(rawChar.items) ? { shielded: true } : {}),
        });
        knownConditionsRef.current = [...rawChar.conditions];
      }
    }
  }, [liveStatus.role, encounter, rawChar, resolvedSheet.ac.final]);

  // host: the DM changed the campaign's pack list (link, update, enable, remove) -> tell the table
  const tablePacksDigest = JSON.stringify(toTablePacks(campaign.packs));
  useEffect(() => {
    if (liveStatus.role !== 'host') return;
    sendCampaignPacks(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveStatus.role, tablePacksDigest]);

  const claimCombatantToken = useCallback(
    (combatantId: string) => {
      setClaimedTokenId(combatantId);
      const session = liveSessionRef.current;
      if (session && liveStatus.role !== 'idle') {
        announcedClaimRef.current = { session: session.senderId, tokenId: combatantId };
        session.broadcast({
          type: 'claim_token',
          senderId: session.senderId,
          senderName: rawChar.name,
          combatantId,
        });
      }
      appendLog(`Claimed map token "${combatantId}".`, 'info');
    },
    [liveStatus.role, rawChar.name, appendLog]
  );

  /** Player: tells the DM this turn is over (the host only accepts it from the seat whose token is the active one). */
  const endMyTurn = useCallback(() => {
    const session = liveSessionRef.current;
    const enc = encounterRef.current;
    const active = enc.combatants[enc.activeTurnIndex];
    if (!session || session.getState().role !== 'player' || !active || active.id !== core.claimedTokenId) return;
    session.broadcast({ type: 'turn_done', senderId: session.senderId, senderName: rawChar.name, combatantId: active.id });
    appendLog(`You ended ${active.name}'s turn.`, 'info');
    // claimedTokenId is a dependency: without it the callback kept the value from before the claim and never sent
  }, [rawChar.name, appendLog, core.claimedTokenId]);

  const sendRollRequestToPeers = useCallback(
    (label: string, kind: 'check' | 'save', abilityOrSkill: string, dc?: number) => {
      const session = liveSessionRef.current;
      if (!session || session.getState().role !== 'host') {
        appendLog('Host a Live Table session first to send roll prompts.', 'warn');
        return;
      }
      session.broadcast({
        type: 'roll_request',
        senderId: session.senderId,
        senderName: rawChar.name,
        id: `req-${Date.now().toString(36)}`,
        label,
        kind,
        abilityOrSkill,
        dc,
      });
      appendLog(`Sent roll prompt to players: ${label}${dc ? ` (DC ${dc})` : ''}.`, 'info');
    },
    [rawChar.name, appendLog]
  );

  /** Host: Approve or Reject one AI proposal; the answer goes to that seat only. */
  const decideAiProposal = useCallback(
    (proposalId: string, approved: boolean, note?: string) => {
      const session = liveSessionRef.current;
      const entry = aiProposals.find((p) => p.proposalId === proposalId);
      if (!session || session.getState().role !== 'host' || !entry) return;
      session.sendTo(entry.seatId, {
        type: 'ai_decision',
        senderId: session.senderId,
        to: entry.seatId,
        proposalId,
        approved,
        ...(note ? { note } : {}),
      });
      setAiProposals((prev) => prev.filter((p) => p.proposalId !== proposalId));
      appendLog(`[LIVE] ${approved ? 'Approved' : 'Rejected'} ${entry.name}: ${entry.summary}`, 'info');
    },
    [appendLog, aiProposals]
  );

  /** Host: how an AI seat may act (Auto, Approve or Paused). */
  const setAiSeatMode = useCallback(
    (seatId: string, mode: AiMode) => {
      const session = liveSessionRef.current;
      if (!session || session.getState().role !== 'host') return;
      if (session.setAiMode(seatId, mode)) {
        refreshLiveStatus();
        // a paused or switched seat has nothing waiting any more
        if (mode !== 'approve') setAiProposals((prev) => prev.filter((p) => p.seatId !== seatId));
      }
    },
    [refreshLiveStatus]
  );

  // a proposal belongs to the turn it was made in; and nothing waits once the session is over
  useEffect(() => {
    setAiProposals((prev) => {
      if (prev.length === 0) return prev;
      const next =
        liveStatus.role === 'host'
          ? prev.filter((p) => p.round === encounter.round && p.turnIndex === encounter.activeTurnIndex)
          : [];
      return next.length === prev.length ? prev : next;
    });
  }, [liveStatus.role, encounter.round, encounter.activeTurnIndex]);

  const dismissRollRequest = useCallback(() => {
    setPendingRollRequest(null);
  }, []);

  return {
    ensureLiveSession,
    refreshLiveStatus,
    hostLocalTable,
    joinLocalTable,
    createWebRtcInvite,
    createRejoinInvite,
    completeWebRtcReply,
    dismissInvite,
    clearIncomingLiveCode,
    saveLiveTurn,
    clearLiveTurn,
    acceptWebRtcInvite,
    completeWebRtcLink,
    disconnectLiveTable,
    pushEncounterToPeers,
    requestResync,
    resyncEveryone,
    kickPlayer,
    shareActiveCharacterToPeers,
    claimCombatantToken,
    endMyTurn,
    sendRollRequestToPeers,
    decideAiProposal,
    setAiSeatMode,
    dismissRollRequest,
  };
}
