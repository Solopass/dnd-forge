import { useEffect, useRef } from 'react';
import { redactEncounterForPlayers } from '../../engine/live-redact';
import { applyPartyStashOps } from '../../engine/party-stash';
import { ActiveEffect, CombatEncounterState, MapPingEvent } from '../../types/combat';
import { computeVisibleCells, visionOptionsOf } from '../../engine/vtt-vision';
import { dropConcentrationForCombatant, sortInitiativeOrder } from '../../engine/combat-machine';
import { preserveActiveTurnIndex } from './combat-helpers';
import { isIncapacitating, mergePlayerConditions, replaceConcentration } from '../../engine/effect-conditions';
import { addDeathFailures, deathFailureLine, needsDeathSave } from '../../engine/hp-change';
import { endSpellEffects } from '../../engine/spell-effects';
import { canBreatheUnderwater } from '../../engine/environment-rules';
import { LiveSessionEvent, LiveTableMessage, LiveTableSession } from '../../engine/live-sync';
import { playTableSound } from '../../engine/sound';
import { tabletopSoundboard } from '../../engine/soundboard';
import { saveContentFix, saveEncounter } from '../../storage/db';
import { parseFixesFile } from '../../engine/content-fixes';
import { packsToRemove, parseTablePacks, toTablePacks } from '../../engine/campaign-packs';
import type { StoreCore } from './core';
import type { useContentImportActions } from './content-import';
import type { useCombatActions } from './combat';
import { handleRemoteTokenMove } from './live-token-move';
import { handleRemoteCombatAction } from './live-combat-action';
import { useLiveSessionControls } from './live-session';

export { LIVE_PLAYER_ID_KEY, getOrCreateLivePlayerId } from './live-session';

export function applyRemoteTokenMount(
  prev: CombatEncounterState,
  msg: Extract<LiveTableMessage, { type: 'token_mount' }>,
  role: 'host' | 'player'
): CombatEncounterState {
  if (msg.mountId === msg.combatantId) return prev;
  const rider = prev.combatants.find((c) => c.id === msg.combatantId);
  if (!rider) return prev;
  if (role === 'host' && rider.kind !== 'pc') return prev;
  if (!msg.mountId) {
    if (!rider.mountedOnId) return prev;
    return {
      ...prev,
      combatants: prev.combatants.map((c) => {
        if (c.id !== msg.combatantId) return c;
        const { mountedOnId: _old, mountControl: _oldCtrl, ...rest } = c;
        void _old;
        void _oldCtrl;
        return rest;
      }),
    };
  }
  const mount = prev.combatants.find((c) => c.id === msg.mountId);
  if (!mount || (role === 'host' && mount.hidden)) return prev;
  const visited = new Set<string>([msg.combatantId]);
  let curId: string | undefined = mount.id;
  while (curId) {
    if (visited.has(curId)) return prev;
    visited.add(curId);
    curId = prev.combatants.find((c) => c.id === curId)?.mountedOnId;
  }
  const updated = prev.combatants.map((c) => {
    if (c.id === msg.combatantId) {
      return {
        ...c,
        mountedOnId: mount.id,
        x: mount.x,
        y: mount.y,
        ...(msg.mountControl !== undefined ? { mountControl: msg.mountControl } : {}),
      };
    }
    if (msg.mountControl === 'controlled' && c.id === mount.id) {
      return { ...c, initiative: rider.initiative };
    }
    return c;
  });
  if (msg.mountControl !== 'controlled') {
    return { ...prev, combatants: updated };
  }
  const nextCombatants = sortInitiativeOrder(updated);
  return {
    ...prev,
    activeTurnIndex: preserveActiveTurnIndex(prev.combatants, prev.activeTurnIndex, nextCombatants),
    combatants: nextCombatants,
  };
}

export type LiveTableDeps = Pick<ReturnType<typeof useContentImportActions>, 'importSingleCharacter' | 'syncTablePacks' | 'uninstallPack'> & Pick<ReturnType<typeof useCombatActions>, 'targetAttackCombatants' | 'targetSaveCombatants' | 'targetAutoCombatants' | 'healCombatants'>;

export function useLiveTableActions(core: StoreCore, deps: LiveTableDeps) {
  /** Player: the claim this browser last told the host about (session sender id + token), so it is sent once. */
  const announcedClaimRef = useRef<{ session: string; tokenId: string } | null>(null);
  /** Player: the conditions of the own token as the DM last sent them (or as last told to the DM). */
  const knownConditionsRef = useRef<string[] | undefined>(undefined);
  const remoteApplyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pingTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const sharedCharOwnerRef = useRef<Map<string, string>>(new Map());
  useEffect(
    () => () => {
      if (remoteApplyTimerRef.current !== null) {
        clearTimeout(remoteApplyTimerRef.current);
        remoteApplyTimerRef.current = null;
      }
      for (const timer of pingTimersRef.current) clearTimeout(timer);
      pingTimersRef.current.clear();
    },
    []
  );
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
    setAiProposals,
    rawChar,
    persistEncounter,
    setActivePings,
    setActiveSharedHandout,
    setActiveSharedShop,
    setPendingShopRequests,
    setPendingRollRequest,
    setInitiativeAlert,
    persistCampaign,
    liveSessionRef,
    rawCharRef,
    encounterRef,
    compendium,
    contentFixes,
    setContentFixes,
    campaign,
    sharedHandoutRef,
    db,
  } = core;
  const campaignRef = useRef(campaign);
  campaignRef.current = campaign;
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

  /** Player: takes the DM's encounter as the table's state (and finds or restores this player's token). */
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
      void saveEncounter(remote, db).catch((err) => {
        const reason = err instanceof Error ? err.message : 'Storage write failed';
        appendLog(`Could not save synced encounter: ${reason}`, 'warn');
      });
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
      if (remoteApplyTimerRef.current !== null) clearTimeout(remoteApplyTimerRef.current);
      remoteApplyTimerRef.current = setTimeout(() => {
        remoteApplyTimerRef.current = null;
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
      shop: core.activeSharedShop
        ? { shopId: core.activeSharedShop.shopId, name: core.activeSharedShop.name, priceModPct: core.activeSharedShop.priceModPct, items: core.activeSharedShop.items }
        : null,
      yourClaim,
      ...(campaign.hostAuthoritativeStash !== undefined ? { hostAuthoritativeStash: campaign.hostAuthoritativeStash } : {}),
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
    if (msg.type === 'hello') return;

    if (msg.type === 'snapshot') {
      if (role !== 'player') return;
      applyRemoteEncounter(msg.encounter, msg.senderName, msg.yourClaim);
      applyCampaignPacks(msg.packs, msg.campaignId, msg.senderName);
      persistCampaign((prev) => ({
        ...prev,
        partyLootGp: msg.partyLootGp,
        partyStash: msg.partyStash,
        ...(msg.hostAuthoritativeStash !== undefined ? { hostAuthoritativeStash: msg.hostAuthoritativeStash } : {}),
      }));
      setActiveSharedHandout(msg.handout ? { ...msg.handout, senderName: msg.senderName } : null);
      if (msg.shop !== undefined) setActiveSharedShop(msg.shop ? { ...msg.shop, senderName: msg.senderName } : null);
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
        const target = prev.combatants.find((c) => c.id === msg.characterId && c.kind === 'pc');
        if (!target) return prev;
        return {
          ...prev,
          combatants: prev.combatants.map((c) =>
            c.id === msg.characterId && c.kind === 'pc'
              ? { ...c, hp: msg.hp, ac: msg.ac, conditions: mergePlayerConditions(c.conditions, msg.conditions, msg.knownConditions), shielded: msg.shielded }
              : c
          ),
        };
      });
      return;
    }

    if (msg.type === 'character_share') {
      const owner = sharedCharOwnerRef.current.get(msg.character.id);
      if (owner && owner !== msg.senderId) {
        appendLog(`[LIVE] Ignored character share "${msg.character.name}" from ${msg.senderName}: owned by another seat.`, 'warn');
        return;
      }
      sharedCharOwnerRef.current.set(msg.character.id, msg.senderId);
      core.sharedCharIdsRef.current.add(msg.character.id);
      void importSingleCharacter(msg.character, { replaceSameId: true });
      return;
    }

    if (msg.type === 'ping') {
      const ping: MapPingEvent = {
        id: `ping-${msg.timestamp}-${msg.senderId}-${Math.random().toString(36).slice(2, 5)}`,
        x: msg.x,
        y: msg.y,
        color: msg.color,
        senderName: msg.senderName,
        timestamp: msg.timestamp,
      };
      setActivePings((prev) => [...prev.filter((p) => Date.now() - p.timestamp < 3200), ping]);
      const timer = setTimeout(() => {
        pingTimersRef.current.delete(timer);
        setActivePings((prev) => prev.filter((p) => p.id !== ping.id));
      }, 3300);
      pingTimersRef.current.add(timer);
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

    if (msg.type === 'shop_show' && role === 'player') {
      setActiveSharedShop({
        shopId: msg.shopId,
        name: msg.name,
        priceModPct: msg.priceModPct,
        items: msg.items,
        senderName: msg.senderName,
      });
      return;
    }

    if (msg.type === 'shop_hide' && role === 'player') {
      setActiveSharedShop(null);
      return;
    }

    if (msg.type === 'shop_buy_request' && role === 'host') {
      if (!msg.senderId?.trim()) return;
      const openShop = core.activeSharedShop;
      if (openShop && openShop.shopId !== msg.shopId) {
        appendLog(`[LIVE] Ignored buy request from ${msg.senderName}: shop is not currently shared.`, 'warn');
        return;
      }
      const shop = (campaign.shops ?? []).find((s) => s.id === msg.shopId);
      const item = shop?.items.find((it) => it.id === msg.itemId);
      if (!shop || !item || item.stock <= 0) {
        appendLog(`[LIVE] Ignored invalid or out-of-stock buy request for "${msg.itemName}" from ${msg.senderName}.`, 'warn');
        return;
      }
      const hostPriceGp = Math.max(1, Math.round(item.priceGp * (1 + shop.priceModPct / 100)));
      const id = `shop-req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      setPendingShopRequests((prev) => [
        ...prev,
        {
          id,
          senderId: msg.senderId,
          senderName: msg.senderName,
          shopId: shop.id,
          itemId: item.id,
          itemName: item.name,
          priceGp: hostPriceGp,
        },
      ]);
      pushToast(`${msg.senderName} requested to buy ${item.name} (${hostPriceGp} GP).`, 'info');
      appendLog(`${msg.senderName} requested to buy ${item.name} (${hostPriceGp} GP) from the live shop.`, 'info');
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
      handleRemoteTokenMove(core, msg);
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

    if (msg.type === 'token_breath' && role === 'host') {
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) => {
          if (c.id !== msg.combatantId || c.kind !== 'pc') return c;
          if (!msg.holding) {
            if (!c.holdingBreath && c.breathRoundsRemaining === undefined && c.chokeRoundsRemaining === undefined) return c;
            const { holdingBreath: _oldHold, breathRoundsRemaining: _oldBreath, chokeRoundsRemaining: _oldChoke, ...rest } = c;
            void _oldHold;
            void _oldBreath;
            void _oldChoke;
            return rest;
          }
          if (canBreatheUnderwater(c)) return c;
          if (c.breathRoundsRemaining !== undefined || c.chokeRoundsRemaining !== undefined) return c;
          const rounds = msg.rounds !== undefined ? Math.max(1, Math.min(600, Math.round(msg.rounds))) : 10;
          return { ...c, holdingBreath: true, breathRoundsRemaining: rounds };
        }),
      }));
      return;
    }

    if (msg.type === 'combat_action' && role === 'host') {
      handleRemoteCombatAction(core, msg);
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

    if (msg.type === 'token_mount' && (role === 'host' || role === 'player')) {
      if (typeof msg.combatantId !== 'string') return;
      if (msg.mountId !== undefined && typeof msg.mountId !== 'string') return;
      const prevEnc = core.encounterRef.current;
      const nextEnc = applyRemoteTokenMount(prevEnc, msg, role);
      if (nextEnc !== prevEnc) {
        persistEncounter((prev) => applyRemoteTokenMount(prev, msg, role));
        if (role === 'host') {
          const rider = nextEnc.combatants.find((c) => c.id === msg.combatantId);
          const session = liveSessionRef.current;
          if (rider && !rider.hidden && session && session.getState().role === 'host') {
            session.broadcast({
              type: 'token_mount',
              senderId: msg.senderId,
              senderName: msg.senderName,
              combatantId: msg.combatantId,
              ...(msg.mountId !== undefined ? { mountId: msg.mountId } : {}),
              ...(msg.mountControl !== undefined ? { mountControl: msg.mountControl } : {}),
            });
          }
        }
      }
      return;
    }

    if (msg.type === 'target_attack' && role === 'host') {
      const claimedId = liveSessionRef.current?.getSeat(msg.senderId)?.claimedTokenId;
      const attackerName = (claimedId ? encounterRef.current.combatants.find((c) => c.id === claimedId)?.name : undefined) ?? msg.attackerName;
      core.targetAttackRef.current({ attackerName, targetIds: msg.targetIds, activityName: msg.activity.name });
      targetAttackCombatants(
        attackerName,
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
      const claimedId = liveSessionRef.current?.getSeat(msg.senderId)?.claimedTokenId;
      const attackerName = (claimedId ? encounterRef.current.combatants.find((c) => c.id === claimedId)?.name : undefined) ?? msg.attackerName;
      targetSaveCombatants(attackerName, msg.targetIds, msg.activity, msg.explicitDc);
      return;
    }

    if (msg.type === 'target_auto' && role === 'host') {
      const claimedId = liveSessionRef.current?.getSeat(msg.senderId)?.claimedTokenId;
      const attackerName = (claimedId ? encounterRef.current.combatants.find((c) => c.id === claimedId)?.name : undefined) ?? msg.attackerName;
      targetAutoCombatants(attackerName, msg.targetIds, msg.activity);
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
      void saveContentFix(fix, db)
        .then(() => {
          setContentFixes((prev) => [...prev.filter((f) => f.id !== fix.id), fix]);
          appendLog(`[LIVE] ${msg.senderName} proposed a fix for "${entry.name}": ${fix.note}`, 'info');
          pushToast(`${msg.senderName} proposed a fix for ${entry.name}`, 'info');
        })
        .catch((err) => {
          const reason = err instanceof Error ? err.message : 'Storage write failed';
          appendLog(`[LIVE] Could not save proposed fix for "${entry.name}": ${reason}`, 'warn');
        });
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
      if (role === 'host' && campaignRef.current.hostAuthoritativeStash) {
        // In host-authoritative mode players must send party_stash_request; ignore direct sync writes.
        return;
      }
      const ops = msg.ops;
      persistCampaign((prev) => ({
        ...prev,
        partyLootGp: msg.goldDelta !== undefined ? Math.max(0, Number(((prev.partyLootGp ?? 0) + msg.goldDelta).toFixed(2))) : msg.partyLootGp,
        // apply the change to our own stash so an edit made at the same moment is kept; older senders send no ops
        partyStash: ops ? applyPartyStashOps(prev.partyStash ?? [], ops) : msg.partyStash,
        ...(msg.hostAuthoritativeStash !== undefined ? { hostAuthoritativeStash: msg.hostAuthoritativeStash } : {}),
      }));
      appendLog(`[LIVE] ${msg.senderName} updated Party Shared Inventory.`, 'info');
      return;
    }

    if (msg.type === 'party_stash_request' && role === 'host') {
      if (!campaignRef.current.hostAuthoritativeStash) return;
      const latest = campaignRef.current;
      const nextStash = applyPartyStashOps(latest.partyStash ?? [], msg.ops);
      const nextGold =
        msg.goldDelta !== undefined
          ? Math.max(0, Number(((latest.partyLootGp ?? 0) + msg.goldDelta).toFixed(2)))
          : (latest.partyLootGp ?? 0);
      campaignRef.current = { ...latest, partyLootGp: nextGold, partyStash: nextStash };
      persistCampaign((prev) => ({
        ...prev,
        partyLootGp:
          msg.goldDelta !== undefined
            ? Math.max(0, Number(((prev.partyLootGp ?? 0) + msg.goldDelta).toFixed(2)))
            : (prev.partyLootGp ?? 0),
        partyStash: applyPartyStashOps(prev.partyStash ?? [], msg.ops),
      }));
      liveSessionRef.current?.broadcast({
        type: 'party_stash_sync',
        senderId: liveSessionRef.current.senderId,
        senderName: msg.senderName,
        partyLootGp: nextGold,
        partyStash: nextStash,
        ops: msg.ops,
        ...(msg.goldDelta !== undefined ? { goldDelta: msg.goldDelta } : {}),
        hostAuthoritativeStash: true,
      });
      appendLog(`[LIVE] Approved ${msg.senderName}'s Party Shared Inventory request.`, 'info');
      return;
    }

    if (msg.type === 'target_heal' && role === 'host') {
      const claimedId = liveSessionRef.current?.getSeat(msg.senderId)?.claimedTokenId;
      const healerName = (claimedId ? encounterRef.current.combatants.find((c) => c.id === claimedId)?.name : undefined) ?? msg.senderName;
      const healedNames = encounterRef.current.combatants
        .filter((c) => msg.targetIds.includes(c.id))
        .map((c) => c.name);
      healCombatants(msg.targetIds, msg.amount);
      if (healedNames.length > 0) {
        appendLog(`[LIVE] ${healerName} healed ${healedNames.join(', ')} (+${msg.amount} HP via ${msg.sourceName}).`, 'info');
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

  return useLiveSessionControls(core, {
    importSingleCharacter,
    sendSnapshotTo,
    sendCampaignPacks,
    announcedClaimRef,
    knownConditionsRef,
  });
}
