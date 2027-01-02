import { useCallback, useEffect, type MutableRefObject } from 'react';
import { redactEncounterForPlayers } from '../../engine/live-redact';
import { shieldIsUp } from '../../engine/spell-effects';
import { readLiveFragment } from '../../engine/live-signal';
import { readAutoDmFragment } from '../../engine/auto-dm';
import { buildIceServers, createWebRtcTransport } from '../../engine/live-transport';
import { clearTurn, getStoredTurn, saveTurn } from '../../storage/live-turn';
import { decodeCharacterShareCode, type AiMode, LiveTableSession } from '../../engine/live-sync';
import { saveEncounter } from '../../storage/db';
import { toTablePacks } from '../../engine/campaign-packs';
import type { StoreCore } from './core';
import type { useContentImportActions } from './content-import';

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

interface SessionControlDeps {
  importSingleCharacter: ReturnType<typeof useContentImportActions>['importSingleCharacter'];
  sendSnapshotTo: (peerId: string) => void;
  sendCampaignPacks: (onlyIfAny: boolean) => void;
  announcedClaimRef: MutableRefObject<{ session: string; tokenId: string } | null>;
  knownConditionsRef: MutableRefObject<string[] | undefined>;
}

/**
 * Live Table session lifecycle controls (host/join, WebRTC invites/replies, TURN settings,
 * resync/kick, roll requests, AI proposals) plus mount/sync effects.
 */
export function useLiveSessionControls(core: StoreCore, deps: SessionControlDeps) {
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
    setClaimedTokenId,
    aiProposals,
    setAiProposals,
    rawChar,
    setPendingRollRequest,
    liveSessionRef,
    setLiveStatus,
    rawCharRef,
    encounterRef,
    encounter,
    lastBroadcastDigestRef,
    resolvedSheet,
    campaign,
    db,
  } = core;
  const { importSingleCharacter, sendSnapshotTo, sendCampaignPacks, announcedClaimRef, knownConditionsRef } = deps;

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
    let cancelled = false;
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
    const timer = setTimeout(() => {
      channel?.close();
      if (cancelled) return;
      if (delivered) pushToast('Reply delivered to your open table tab. You can close this tab.', 'info');
      else setIncomingLiveCode(found);
    }, channel ? 1200 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      channel?.close();
    };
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
    void saveEncounter(next, db).catch((err) => {
      const reason = err instanceof Error ? err.message : 'Storage write failed';
      appendLog(`Could not save encounter AC sync: ${reason}`, 'warn');
    });
  }, [sheetAc, rawChar.id, encounter, liveStatus.role, appendLog]);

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
