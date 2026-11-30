import { useCallback, useEffect } from 'react';
import { CombatEncounterState, MapPingEvent } from '../../types/combat';
import { computeVisibleCells } from '../../engine/vtt-vision';
import { applyEffectWithConcentrationCheck } from '../../engine/combat-machine';
import { decodeCharacterShareCode, LiveSessionEvent, LiveTableMessage, LiveTableSession } from '../../engine/live-sync';
import { playTableSound } from '../../engine/sound';
import { tabletopSoundboard } from '../../engine/soundboard';
import { saveContentFix, saveEncounter } from '../../storage/db';
import { parseFixesFile } from '../../engine/content-fixes';
import { parseTablePacks, toTablePacks } from '../../engine/campaign-packs';
import type { StoreCore } from './core';
import type { useContentImportActions } from './content-import';
import type { useCombatActions } from './combat';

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

export type LiveTableDeps = Pick<ReturnType<typeof useContentImportActions>, 'importSingleCharacter' | 'syncTablePacks'> & Pick<ReturnType<typeof useCombatActions>, 'targetAttackCombatants' | 'targetSaveCombatants'>;

export function useLiveTableActions(core: StoreCore, deps: LiveTableDeps) {
  const {
    onRemoteMessageRef,
    onLiveEventRef,
    appendLog,
    pushToast,
    liveStatus,
    isApplyingRemoteRef,
    setEncounter,
    setEncounterList,
    setClaimedTokenId,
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
  const { importSingleCharacter, syncTablePacks, targetAttackCombatants, targetSaveCombatants } = deps;

  /** Host: tells the table which packs (enabled and pinned only) this campaign uses. Players' own packs are never sent. */
  const sendCampaignPacks = (onlyIfAny: boolean) => {
    const session = liveSessionRef.current;
    if (!session || liveStatus.role !== 'host') return;
    const packs = toTablePacks(campaign.packs);
    if (onlyIfAny && packs.length === 0) return;
    session.broadcast({ type: 'campaign_packs', senderId: session.senderId, senderName: rawChar.name, campaignId: campaign.id, packs });
  };

  /** Player: installs the host's pinned packs (see syncTablePacks). */
  const applyCampaignPacks = (rawPacks: Array<{ owner: string; repo: string; sha: string }>, campaignId: string, fromName: string) => {
    const wanted = parseTablePacks(rawPacks);
    if (wanted.length === 0) return;
    appendLog(`[LIVE] ${fromName} sent ${wanted.length} campaign pack${wanted.length === 1 ? '' : 's'}.`, 'info');
    void syncTablePacks(wanted, campaignId);
  };

  /** Player: takes the DM's encounter as the table's state (and finds or restores this player's token). */
  const applyRemoteEncounter = (remote: CombatEncounterState, fromName: string, restoredClaim: string | null) => {
    isApplyingRemoteRef.current = true;
    try {
      setEncounter(remote);
      void saveEncounter(remote);
      setEncounterList((list) =>
        list.some((e) => e.id === remote.id) ? list.map((e) => (e.id === remote.id ? remote : e)) : [...list, remote]
      );
      setClaimedTokenId((prevClaim) => {
        if (prevClaim && remote.combatants.some((c) => c.id === prevClaim)) {
          return prevClaim;
        }
        if (restoredClaim && remote.combatants.some((c) => c.id === restoredClaim)) {
          return restoredClaim;
        }
        const matched = remote.combatants.find(
          (c) =>
            c.kind === 'pc' &&
            (c.id === rawChar.id ||
              c.characterId === rawChar.id ||
              c.name.toLowerCase() === rawChar.name.toLowerCase())
        );
        if (matched) {
          core.persistCharacter((prevChar) => {
            const hpChanged =
              prevChar.hp.current !== matched.hp.current ||
              prevChar.hp.temp !== matched.hp.temp;
            const condChanged =
              prevChar.conditions.length !== matched.conditions.length ||
              prevChar.conditions.some((cond, idx) => matched.conditions[idx] !== cond);
            if (!hpChanged && !condChanged) return prevChar;
            return {
              ...prevChar,
              hp: { ...prevChar.hp, current: matched.hp.current, temp: matched.hp.temp },
              conditions: [...matched.conditions],
            };
          });
        }
        return matched ? matched.id : prevClaim;
      });
      appendLog(`[LIVE] Encounter synced from DM (${fromName}).`, 'info');
    } finally {
      setTimeout(() => {
        isApplyingRemoteRef.current = false;
      }, 40);
    }
  };

  /** Host: everything a player needs to be level with the table (the claim is that player's own seat). */
  const buildSnapshot = (session: LiveTableSession, yourClaim: string | null): LiveTableMessage => {
    const handout = sharedHandoutRef.current;
    return {
      type: 'snapshot',
      senderId: session.senderId,
      senderName: rawCharRef.current.name,
      encounter: encounterRef.current,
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

  onLiveEventRef.current = (event: LiveSessionEvent) => {
    if (event.type === 'peer_joined') {
      sendSnapshotTo(event.peerId);
      appendLog(`[LIVE] ${event.name} ${event.rejoined ? 'rejoined' : 'joined'} the table.`, 'info');
    } else if (event.type === 'resync_requested') {
      sendSnapshotTo(event.peerId);
      appendLog(`[LIVE] ${event.name} asked for a resync.`, 'info');
    }
  };

  onRemoteMessageRef.current = (msg: LiveTableMessage) => {
    if (msg.type === 'hello') {
      // joining is handled by the session (seat) and onLiveEventRef (snapshot)
      return;
    }

    if (msg.type === 'snapshot') {
      if (liveStatus.role !== 'player') return;
      applyRemoteEncounter(msg.encounter, msg.senderName, msg.yourClaim);
      applyCampaignPacks(msg.packs, msg.campaignId, msg.senderName);
      persistCampaign((prev) => ({ ...prev, partyLootGp: msg.partyLootGp, partyStash: msg.partyStash }));
      setActiveSharedHandout(msg.handout ? { ...msg.handout, senderName: msg.senderName } : null);
      appendLog(`[LIVE] Table state synced from ${msg.senderName}.`, 'info');
      return;
    }

    if (msg.type === 'campaign_packs') {
      if (liveStatus.role !== 'player') return;
      applyCampaignPacks(msg.packs, String(msg.campaignId ?? ''), msg.senderName);
      return;
    }

    if (msg.type === 'roll') {
      appendLog(`[LIVE • ${msg.senderName}] ${msg.text}`, msg.tone);
      if (msg.tone === 'roll' || msg.tone === 'crit') {
        playTableSound(msg.text.includes('[FUMBLE]') ? 'fumble' : msg.tone === 'crit' ? 'crit' : 'roll');
        pushToast(`[${msg.senderName}] ${msg.text}`, msg.tone);
      }
      return;
    }

    if (msg.type === 'encounter_state' && liveStatus.role === 'player') {
      applyRemoteEncounter(msg.encounter, msg.senderName, null);
      return;
    }

    if (msg.type === 'player_sync' && liveStatus.role === 'host') {
      persistEncounter((prev) => {
        const exists = prev.combatants.some((c) => c.id === msg.characterId);
        if (!exists) return prev;
        return {
          ...prev,
          combatants: prev.combatants.map((c) =>
            c.id === msg.characterId
              ? { ...c, hp: msg.hp, ac: msg.ac, conditions: msg.conditions }
              : c
          ),
        };
      });
      return;
    }

    if (msg.type === 'character_share') {
      void importSingleCharacter(msg.character);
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

    if (msg.type === 'handout_show' && liveStatus.role === 'player') {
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

    if (msg.type === 'handout_hide' && liveStatus.role === 'player') {
      setActiveSharedHandout(null);
      return;
    }

    if (msg.type === 'roll_request' && liveStatus.role === 'player') {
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

    if (msg.type === 'token_move' && liveStatus.role === 'host') {
      persistEncounter((prev) => {
        const nextCombatants = prev.combatants.map((c) =>
          c.id === msg.combatantId && c.kind === 'pc' ? { ...c, x: msg.x, y: msg.y } : c
        );
        if (prev.map?.dynamicVision && prev.map?.autoRevealFog && prev.map.fogCells?.length) {
          const visible = computeVisibleCells(
            nextCombatants,
            prev.map.cols,
            prev.map.rows,
            prev.map.gridFeet,
            prev.map.terrainCells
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
      return;
    }

    if (msg.type === 'door_toggle' && liveStatus.role === 'player') {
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
            nextTerrain
          );
          nextMap.fogCells = nextMap.fogCells.filter((cell) => !visible.has(cell));
        }
        return { ...prev, map: nextMap };
      });
      return;
    }

    if (msg.type === 'token_light' && (liveStatus.role === 'host' || liveStatus.role === 'player')) {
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
          if (liveStatus.role === 'host' && c.kind !== 'pc') return c;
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
            prev.map.terrainCells ?? []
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

    if (msg.type === 'target_attack' && liveStatus.role === 'host') {
      targetAttackCombatants(
        msg.attackerName,
        msg.targetIds,
        msg.activity,
        msg.customBonus,
        msg.weaponMastery,
        msg.attackerAbilityMod
      );
      return;
    }

    if (msg.type === 'target_save' && liveStatus.role === 'host') {
      targetSaveCombatants(msg.attackerName, msg.targetIds, msg.activity, msg.explicitDc);
      return;
    }

    if (msg.type === 'content_fix_proposed' && liveStatus.role === 'host') {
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

    if (msg.type === 'claim_token' && liveStatus.role === 'host') {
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

    if (msg.type === 'target_heal' && liveStatus.role === 'host') {
      const healedNames: string[] = [];
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) => {
          if (!msg.targetIds.includes(c.id)) return c;
          healedNames.push(c.name);
          return { ...c, hp: { ...c.hp, current: Math.min(c.hp.max, c.hp.current + msg.amount) } };
        }),
      }));
      if (healedNames.length > 0) {
        appendLog(`[LIVE] ${msg.senderName} healed ${healedNames.join(', ')} (+${msg.amount} HP via ${msg.sourceName}).`, 'info');
      }
      return;
    }

    if (msg.type === 'target_buff' && liveStatus.role === 'host') {
      persistEncounter((prev) => {
        let updated = prev;
        msg.targetIds.forEach((tid, idx) => {
          updated = applyEffectWithConcentrationCheck(updated, {
            id: `eff-live-${Date.now()}-${idx}`,
            name: msg.effectName,
            sourceCombatantId: msg.sourceCombatantId,
            targetCombatantId: tid,
            isConcentration: msg.isConcentration && idx === 0,
            expiration: msg.isConcentration ? 'concentration' : msg.durationRounds ? 'rounds_remaining' : 'indefinite',
            roundsRemaining: msg.durationRounds,
          });
        });
        return updated;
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
          });
        },
        { playerId: getOrCreateLivePlayerId(), onEvent: (event) => onLiveEventRef.current(event) }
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
    appendLog('Generated WebRTC Invite Code for remote player.', 'info');
    return res;
  }, [ensureLiveSession, refreshLiveStatus, appendLog]);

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
      encounter: encounterRef.current,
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
    return () => {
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

  useEffect(() => {
    const session = liveSessionRef.current;
    if (!session || liveStatus.role === 'idle' || isApplyingRemoteRef.current) return;
    if (liveStatus.role === 'host') {
      const digest = JSON.stringify({
        id: encounter.id,
        round: encounter.round,
        turn: encounter.activeTurnIndex,
        combatants: encounter.combatants,
        effects: encounter.activeEffects,
        map: encounter.map,
      });
      if (digest !== lastBroadcastDigestRef.current) {
        lastBroadcastDigestRef.current = digest;
        session.broadcast({
          type: 'encounter_state',
          senderId: session.senderId,
          senderName: rawChar.name,
          encounter,
        });
      }
    } else if (liveStatus.role === 'player') {
      const digest = JSON.stringify({ id: rawChar.id, hp: rawChar.hp, ac: resolvedSheet.ac.final, cond: rawChar.conditions });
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
        });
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

  const dismissRollRequest = useCallback(() => {
    setPendingRollRequest(null);
  }, []);

  return {
    ensureLiveSession,
    refreshLiveStatus,
    hostLocalTable,
    joinLocalTable,
    createWebRtcInvite,
    acceptWebRtcInvite,
    completeWebRtcLink,
    disconnectLiveTable,
    pushEncounterToPeers,
    requestResync,
    resyncEveryone,
    shareActiveCharacterToPeers,
    claimCombatantToken,
    sendRollRequestToPeers,
    dismissRollRequest,
  };
}
