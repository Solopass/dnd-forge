import { useCallback, useRef } from 'react';
import { BastionState, CampaignEntry, CampaignShop, DowntimeProject, SharedHandoutPayload, SharedShopItem, SharedShopPayload, WorldMapPin } from '../../types/campaign';
import { RawCharacterState } from '../../types/character';
import { CompendiumEntity } from '../../types/compendium';
import { diffPartyStash } from '../../engine/party-stash';
import { syncSpellSlotPools } from '../../engine/rules-math';
import { BUILTIN_CONTENT_PACKS } from '../../engine/srd-packs';
import { computeFixedMaxHp, syncClassResourcePools } from '../../engine/classes';
import { advanceWorldClock, createDefaultCampaign, getXpForNextLevel, ShopItem } from '../../engine/dm-tools';
import { advanceDowntimeProjects, rollBastionEvent, shouldTriggerBastionTurn } from '../../engine/downtime-rules';
import { saveCampaign, saveCharacter } from '../../storage/db';
import { noteDataChanged } from '../../storage/change-tracker';
import type { StoreCore } from './core';

export function useCampaignActions(core: StoreCore) {
  const {
    campaignList,
    setCampaign,
    appendLog,
    setCampaignList,
    campaign,
    persistCampaign,
    pushToast,
    characterList,
    setCharacterList,
    rawChar,
    setRawChar,
    persistCharacter,
    setActiveSharedHandout,
    activeSharedShop,
    setActiveSharedShop,
    pendingShopRequests,
    setPendingShopRequests,
    liveSessionRef,
    db,
  } = core;

  const campaignRef = useRef(campaign);
  campaignRef.current = campaign;

  const consumedShopReqIdsRef = useRef<Set<string>>(new Set());

  const rawCharItemsRef = useRef(rawChar.items);
  rawCharItemsRef.current = rawChar.items;

  const switchCampaign = useCallback(
    async (campaignId: string) => {
      const found = campaignList.find((c) => c.id === campaignId) ?? (await db.campaigns.get(campaignId));
      if (found) {
        if (found.id !== campaign.id) {
          if (activeSharedShop) {
            setActiveSharedShop(null);
            const session = liveSessionRef.current;
            if (session && session.getState().role !== 'idle') {
              session.broadcast({ type: 'shop_hide', senderId: session.senderId });
            }
          }
          setPendingShopRequests([]);
          consumedShopReqIdsRef.current.clear();
        }
        campaignRef.current = found;
        setCampaign(found);
        appendLog(`Switched campaign binder to "${found.name}".`, 'info');
      }
    },
    [campaignList, campaign.id, activeSharedShop, setActiveSharedShop, setPendingShopRequests, liveSessionRef, appendLog]
  );

  const createCampaign = useCallback(
    async (name: string, setting: string) => {
      const id = `camp-${Date.now().toString(36)}`;
      const fresh = createDefaultCampaign(id, name.trim() || 'New Campaign');
      fresh.setting = setting.trim() || 'Forgotten Realms';
      fresh.entries = [];
      await saveCampaign(fresh, db);
      setCampaignList((prev) => [...prev, fresh]);
      setCampaign(fresh);
      appendLog(`Created campaign "${fresh.name}".`, 'info');
    },
    [appendLog]
  );

  const deleteCampaign = useCallback(
    async (campaignId: string) => {
      if (campaignList.length <= 1) {
        appendLog('Cannot delete the only remaining campaign.', 'warn');
        return;
      }
      await db.campaigns.delete(campaignId);
      noteDataChanged();
      const remaining = campaignList.filter((c) => c.id !== campaignId);
      setCampaignList(remaining);
      if (campaign.id === campaignId && remaining[0]) {
        if (activeSharedShop) {
          setActiveSharedShop(null);
          const session = liveSessionRef.current;
          if (session && session.getState().role !== 'idle') {
            session.broadcast({ type: 'shop_hide', senderId: session.senderId });
          }
        }
        setPendingShopRequests([]);
        consumedShopReqIdsRef.current.clear();
        campaignRef.current = remaining[0];
        setCampaign(remaining[0]);
      }
      appendLog('Deleted campaign from local storage.', 'warn');
    },
    [campaignList, campaign.id, activeSharedShop, setActiveSharedShop, setPendingShopRequests, liveSessionRef, appendLog]
  );

  const upsertCampaignEntry = useCallback(
    (entry: Omit<CampaignEntry, 'updatedAt'>) => {
      const stamped: CampaignEntry = { ...entry, updatedAt: new Date().toISOString() };
      persistCampaign((prev) => {
        const exists = prev.entries.some((e) => e.id === stamped.id);
        return {
          ...prev,
          entries: exists
            ? prev.entries.map((e) => (e.id === stamped.id ? stamped : e))
            : [stamped, ...prev.entries],
        };
      });
      appendLog(`Saved campaign ${entry.category}: "${entry.title}".`, 'info');
    },
    [persistCampaign, appendLog]
  );

  const deleteCampaignEntry = useCallback(
    (entryId: string) => {
      persistCampaign((prev) => ({
        ...prev,
        entries: prev.entries.filter((e) => e.id !== entryId),
      }));
      appendLog('Removed campaign entry.', 'info');
    },
    [persistCampaign, appendLog]
  );

  const advanceCampaignClock = useCallback(
    (deltaMinutes: number) => {
      if (!Number.isFinite(deltaMinutes)) return;
      const snapshot = campaignRef.current ?? campaign;
      const prevDay = snapshot.clock.day;
      const hasBastion = Boolean(snapshot.bastion) || (snapshot.downtimeProjects ?? []).some((p) => p.kind === 'bastion');
      const { clock: nextClock, expiredTimers } = advanceWorldClock(snapshot.clock, deltaMinutes);
      const daysElapsed = Math.max(0, nextClock.day - prevDay);
      const { projects: previewProjects, completed: completedProjects } = advanceDowntimeProjects(
        snapshot.downtimeProjects ?? [],
        daysElapsed
      );
      campaignRef.current = { ...snapshot, clock: nextClock, downtimeProjects: previewProjects };
      persistCampaign((prev) => {
        const res = advanceWorldClock(prev.clock, deltaMinutes);
        const elapsed = Math.max(0, res.clock.day - prev.clock.day);
        return {
          ...prev,
          clock: res.clock,
          downtimeProjects:
            elapsed > 0
              ? advanceDowntimeProjects(prev.downtimeProjects ?? [], elapsed).projects
              : prev.downtimeProjects,
        };
      });
      appendLog(
        `World Clock: Day ${nextClock.day} • ${String(nextClock.hour).padStart(2, '0')}:${String(nextClock.minute).padStart(2, '0')}.`,
        'info'
      );
      if (expiredTimers.length > 0) {
        const msg = `Timer expired: ${expiredTimers.join(', ')}`;
        appendLog(msg, 'warn');
        pushToast(msg, 'warn');
      }
      if (completedProjects.length > 0) {
        const titles = completedProjects.map((p) => p.title).join(', ');
        const msg = `Downtime complete: ${titles}`;
        appendLog(msg, 'info');
        pushToast(msg, 'info');
      }
      if (hasBastion && shouldTriggerBastionTurn(prevDay, nextClock.day)) {
        const msg = `2024 Bastion Turn reached (Day ${nextClock.day}) — roll a d100 Bastion Event in World Clock.`;
        appendLog(msg, 'warn');
        pushToast(msg, 'warn', undefined, {
          label: 'Roll Event',
          onClick: () => {
            const ev = rollBastionEvent();
            const result = `Bastion Event (d100: ${ev.roll}) — ${ev.name}: ${ev.summary}`;
            appendLog(result, 'info');
            pushToast(result, 'info');
          },
        });
      }
    },
    [campaign.clock, campaign.bastion, campaign.downtimeProjects, persistCampaign, appendLog, pushToast]
  );

  const addClockTimer = useCallback(
    (label: string, minutes: number) => {
      const clean = label.trim();
      if (!clean || minutes <= 0) return;
      persistCampaign((prev) => ({
        ...prev,
        clock: {
          ...prev.clock,
          activeTimers: [
            ...prev.clock.activeTimers,
            { id: `clk-${Date.now().toString(36)}`, label: clean, remainingMinutes: Math.round(minutes) },
          ],
        },
      }));
      appendLog(`Started clock timer "${clean}" (${minutes} min).`, 'info');
    },
    [persistCampaign, appendLog]
  );

  const setCampaignWeather = useCallback(
    (weather: string) => {
      persistCampaign((prev) => ({
        ...prev,
        clock: { ...prev.clock, weather },
      }));
    },
    [persistCampaign]
  );

  const addPartyLoot = useCallback(
    (gp: number, items: string[]) => {
      const latest = campaignRef.current;
      campaignRef.current = { ...latest, partyLootGp: Number(((latest.partyLootGp ?? 0) + gp).toFixed(2)) };
      persistCampaign((prev) => ({
        ...prev,
        partyLootGp: Number((prev.partyLootGp + gp).toFixed(2)),
        partyLootItems: [...prev.partyLootItems, ...items],
      }));
      if (gp !== 0 && Number.isFinite(gp) && liveSessionRef.current && liveSessionRef.current.getState().role !== 'idle') {
        // sent as a change so a player's stash edit made at the same moment does not wipe it
        liveSessionRef.current.broadcast({
          type: 'party_stash_sync',
          senderId: liveSessionRef.current.senderId,
          senderName: rawChar.name,
          partyLootGp: campaignRef.current.partyLootGp,
          partyStash: latest.partyStash ?? [],
          ops: [],
          goldDelta: gp,
        });
      }
      appendLog(`Added ${gp} GP and ${items.length} item(s) to Party Stash.`, 'info');
    },
    [persistCampaign, appendLog, liveSessionRef, rawChar.name]
  );

  const distributeGoldToParty = useCallback(
    async (totalGp: number) => {
      const safeTotal = Math.max(0, Math.floor(totalGp));
      const share = Math.floor(safeTotal / Math.max(1, characterList.length));
      if (share <= 0) {
        appendLog('Not enough GP to split evenly across the party.', 'warn');
        return;
      }
      const nextList = characterList.map((c) => {
        const cur = c.currency ?? { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
        return { ...c, currency: { ...cur, gp: cur.gp + share } };
      });
      for (const ch of nextList) {
        await saveCharacter(ch, db);
      }
      setCharacterList(nextList);
      const activeUpdated = nextList.find((c) => c.id === rawChar.id);
      if (activeUpdated) setRawChar(activeUpdated);
      appendLog(`Distributed +${share} GP each across ${nextList.length} party member(s).`, 'info');
      pushToast(`Party split: +${share} GP each!`, 'info');
    },
    [characterList, rawChar.id, appendLog, pushToast]
  );

  const buyShopItemForActiveCharacter = useCallback(
    (item: ShopItem, chargeGold: boolean): boolean => {
      if (!Number.isFinite(item.priceGp) || item.priceGp < 0) {
        appendLog(`Invalid price for ${item.name}.`, 'warn');
        return false;
      }
      const currentGp = rawChar.currency?.gp ?? 0;
      if (chargeGold && currentGp < item.priceGp) {
        appendLog(
          `Insufficient GP for ${item.name}: ${rawChar.name}'s purse has ${currentGp} GP, it costs ${item.priceGp} GP (the party stash is separate).`,
          'warn'
        );
        return false;
      }

      const packEntity = item.entityId
        ? BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).find((e) => e.id === item.entityId)
        : undefined;

      const addedEntity: CompendiumEntity = packEntity
        ? {
            ...structuredClone(packEntity),
            id: `${packEntity.id}-${Date.now().toString(36)}`,
            equipped: false,
            prepared: true,
          }
        : {
            id: `shop-item-${Date.now().toString(36)}`,
            name: item.name,
            source: 'Campaign Shop',
            ruleset: rawChar.ruleset,
            category: 'gear',
            equipped: false,
            activities: [],
            entries: [item.notes],
          };

      let purchased = false;
      persistCharacter((prev) => {
        const cur = prev.currency ?? { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
        if (chargeGold && cur.gp < item.priceGp) {
          return prev;
        }
        purchased = true;
        return {
          ...prev,
          currency: chargeGold ? { ...cur, gp: cur.gp - item.priceGp } : cur,
          items: [addedEntity, ...prev.items],
        };
      });
      if (!purchased) {
        appendLog(
          `Insufficient GP for ${item.name}: ${rawChar.name} does not have ${item.priceGp} GP.`,
          'warn'
        );
        return false;
      }
      appendLog(
        chargeGold
          ? `${rawChar.name} purchased ${item.name} for ${item.priceGp} GP.`
          : `Granted ${item.name} to ${rawChar.name}.`,
        'info'
      );
      return true;
    },
    [rawChar.currency, rawChar.name, rawChar.ruleset, persistCharacter, appendLog]
  );

  const sellInventoryItemForActiveCharacter = useCallback(
    (itemId: string, sellGp: number): boolean => {
      if (!Number.isFinite(sellGp) || sellGp < 0) return false;
      const latest = core.rawCharRef.current;
      const target = latest.items.find((i) => i.id === itemId);
      if (!target) return false;
      const credit = Math.max(0, Math.round(sellGp));
      let sold = false;
      persistCharacter((prev) => {
        if (!prev.items.some((i) => i.id === itemId)) return prev;
        sold = true;
        const cur = prev.currency ?? { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
        const nextItems = prev.items.flatMap((i) => {
          if (i.id !== itemId) return [i];
          const qty = i.quantity ?? 1;
          return qty > 1 ? [{ ...i, quantity: qty - 1 }] : [];
        });
        return {
          ...prev,
          currency: { ...cur, gp: cur.gp + credit },
          items: nextItems,
        };
      });
      if (!sold) return false;
      appendLog(`${latest.name} sold ${target.name} for +${credit} GP.`, 'info');
      pushToast(`Sold ${target.name} (+${credit} GP)`, 'info');
      return true;
    },
    [core.rawCharRef, persistCharacter, appendLog, pushToast]
  );

  const awardPartyXp = useCallback(
    async (totalXp: number) => {
      const safeTotal = Math.max(0, Math.round(totalXp));
      if (safeTotal <= 0) return;
      const perPc = Math.floor(safeTotal / Math.max(1, characterList.length));
      const readyNames: string[] = [];

      const nextList = characterList.map((c) => {
        const nextXp = (c.xp ?? 0) + perPc;
        const lvl = c.classes.reduce((s, cl) => s + cl.level, 0);
        const nextThreshold = getXpForNextLevel(lvl);
        if (nextThreshold !== null && nextXp >= nextThreshold) {
          readyNames.push(c.name);
        }
        return { ...c, xp: nextXp };
      });
      for (const ch of nextList) {
        await saveCharacter(ch, db);
      }
      setCharacterList(nextList);
      const activeUpdated = nextList.find((c) => c.id === rawChar.id);
      if (activeUpdated) setRawChar(activeUpdated);
      persistCampaign((prev) => ({ ...prev, partyXpTotal: prev.partyXpTotal + safeTotal }));
      appendLog(
        `Awarded ${safeTotal} XP total (+${perPc} XP each).${
          readyNames.length > 0 ? ` Ready to level up: ${readyNames.join(', ')}!` : ''
        }`,
        readyNames.length > 0 ? 'crit' : 'info'
      );
    },
    [characterList, rawChar.id, persistCampaign, appendLog]
  );

  const triggerPartyMilestoneLevelUp = useCallback(async () => {
    const nextList = characterList.map((c) => {
      if (c.classes.length === 0) return c;
      const totalLevel = c.classes.reduce((sum, cl) => sum + cl.level, 0);
      if (totalLevel >= 20) return c;
      const updatedClasses = c.classes.map((cl, idx) =>
        idx === 0 ? { ...cl, level: cl.level + 1 } : cl
      );
      const conScore = c.baseAbilities.con + c.bonusAbilities.con;
      const oldFixedMaxHp = computeFixedMaxHp(c.classes, conScore, c.items);
      const newFixedMaxHp = computeFixedMaxHp(updatedClasses, conScore, c.items);
      const hpDiff = Math.max(1, newFixedMaxHp - oldFixedMaxHp);
      const newMaxHp = c.hp.max + hpDiff;
      const totalAbilities = {
        str: c.baseAbilities.str + c.bonusAbilities.str,
        dex: c.baseAbilities.dex + c.bonusAbilities.dex,
        con: c.baseAbilities.con + c.bonusAbilities.con,
        int: c.baseAbilities.int + c.bonusAbilities.int,
        wis: c.baseAbilities.wis + c.bonusAbilities.wis,
        cha: c.baseAbilities.cha + c.bonusAbilities.cha,
      };
      const withClassPools = syncClassResourcePools(updatedClasses, c.resources, totalAbilities, core.packs, c.ruleset);
      const syncedResources = syncSpellSlotPools(updatedClasses, withClassPools, c.ruleset);
      return {
        ...c,
        classes: updatedClasses,
        hp: {
          ...c.hp,
          max: newMaxHp,
          current: Math.min(newMaxHp, c.hp.current + hpDiff),
        },
        resources: syncedResources,
      };
    });

    for (const ch of nextList) {
      await saveCharacter(ch, db);
    }
    setCharacterList(nextList);
    const activeUpdated = nextList.find((c) => c.id === rawChar.id);
    if (activeUpdated) setRawChar(activeUpdated);
    appendLog(`Milestone Level-Up granted across ${nextList.length} party character(s)!`, 'crit');
    pushToast('Party Milestone Level-Up applied!', 'crit');
  }, [characterList, rawChar.id, appendLog, pushToast, core.packs]);

  const setWorldMapImage = useCallback(
    (worldMapImageDataUrl: string | undefined) => {
      persistCampaign((prev) => ({ ...prev, worldMapImageDataUrl }));
      appendLog(worldMapImageDataUrl ? 'Updated campaign world map.' : 'Cleared campaign world map.', 'info');
    },
    [persistCampaign, appendLog]
  );

  const upsertWorldMapPin = useCallback(
    (pin: WorldMapPin) => {
      persistCampaign((prev) => {
        const existing = prev.worldMapPins ?? [];
        const hasPin = existing.some((p) => p.id === pin.id);
        return {
          ...prev,
          worldMapPins: hasPin
            ? existing.map((p) => (p.id === pin.id ? pin : p))
            : [...existing, pin],
        };
      });
    },
    [persistCampaign]
  );

  const deleteWorldMapPin = useCallback(
    (pinId: string) => {
      persistCampaign((prev) => ({
        ...prev,
        worldMapPins: (prev.worldMapPins ?? []).filter((p) => p.id !== pinId),
      }));
    },
    [persistCampaign]
  );

  const shareHandoutToPlayers = useCallback(
    (entry: CampaignEntry) => {
      const payload: SharedHandoutPayload = {
        id: entry.id,
        title: entry.title,
        summary: entry.summary,
        body: entry.body,
        imageDataUrl: entry.imageDataUrl,
        senderName: rawChar.name,
      };
      setActiveSharedHandout(payload);
      const session = liveSessionRef.current;
      if (session && session.getState().role !== 'idle') {
        session.broadcast({
          type: 'handout_show',
          senderId: session.senderId,
          senderName: payload.senderName,
          id: payload.id,
          title: payload.title,
          summary: payload.summary,
          body: payload.body,
          imageDataUrl: payload.imageDataUrl,
        });
      }
      appendLog(`Shared handout "${entry.title}" with Player Display / Live Table.`, 'info');
    },
    [rawChar.name, appendLog]
  );

  const hideSharedHandout = useCallback(() => {
    setActiveSharedHandout(null);
    const session = liveSessionRef.current;
    if (session && session.getState().role !== 'idle') {
      session.broadcast({
        type: 'handout_hide',
        senderId: session.senderId,
      });
    }
  }, []);

  const shareShopToPlayers = useCallback(
    (shop: CampaignShop) => {
      const items: SharedShopItem[] = shop.items.map((it) => ({
        id: it.id,
        name: it.name,
        category: it.category,
        rarity: it.rarity,
        notes: it.notes,
        priceGp: Math.max(1, Math.round(it.priceGp * (1 + shop.priceModPct / 100))),
        stock: it.stock,
      }));
      const payload: SharedShopPayload = {
        shopId: shop.id,
        name: shop.name,
        priceModPct: shop.priceModPct,
        items,
        senderName: rawChar.name,
      };
      setActiveSharedShop(payload);
      const session = liveSessionRef.current;
      if (session && session.getState().role !== 'idle') {
        session.broadcast({
          type: 'shop_show',
          senderId: session.senderId,
          senderName: payload.senderName,
          shopId: payload.shopId,
          name: payload.name,
          priceModPct: payload.priceModPct,
          items: payload.items,
        });
      }
      appendLog(`Shared shop "${shop.name}" with Live Table.`, 'info');
    },
    [rawChar.name, appendLog, setActiveSharedShop, liveSessionRef]
  );

  const hideSharedShop = useCallback(() => {
    setActiveSharedShop(null);
    const session = liveSessionRef.current;
    if (session && session.getState().role !== 'idle') {
      session.broadcast({
        type: 'shop_hide',
        senderId: session.senderId,
      });
    }
  }, [setActiveSharedShop, liveSessionRef]);

  const requestBuyFromSharedShop = useCallback(
    (item: SharedShopItem) => {
      if (!activeSharedShop) return;
      const session = liveSessionRef.current;
      if (session && session.getState().role !== 'idle') {
        session.broadcast({
          type: 'shop_buy_request',
          senderId: session.senderId,
          senderName: rawChar.name,
          shopId: activeSharedShop.shopId,
          itemId: item.id,
          itemName: item.name,
          priceGp: item.priceGp,
        });
      }
      pushToast(`Requested "${item.name}" (${item.priceGp} GP) from ${activeSharedShop.name}.`, 'info');
      appendLog(`Requested to buy "${item.name}" (${item.priceGp} GP) from ${activeSharedShop.name}.`, 'info');
    },
    [activeSharedShop, rawChar.name, pushToast, appendLog, liveSessionRef]
  );

  const approveShopBuyRequest = useCallback(
    (requestId: string) => {
      if (consumedShopReqIdsRef.current.has(requestId)) return;
      const req = pendingShopRequests.find((r) => r.id === requestId);
      if (!req) return;
      consumedShopReqIdsRef.current.add(requestId);
      setPendingShopRequests((prev) => prev.filter((r) => r.id !== requestId));

      let updatedShop: CampaignShop | null = null;
      let failureMsg: string | null = null;
      persistCampaign((prev) => {
        const shop = (prev.shops ?? []).find((s) => s.id === req.shopId);
        if (!shop) {
          failureMsg = `Cannot approve ${req.senderName}'s request for "${req.itemName}": shop not found.`;
          return prev;
        }
        const targetItem = shop.items.find((it) => it.id === req.itemId);
        if (!targetItem) {
          failureMsg = `Cannot approve ${req.senderName}'s request for "${req.itemName}": item no longer in shop.`;
          return prev;
        }
        if (targetItem.stock <= 0) {
          failureMsg = `Cannot approve ${req.senderName}'s request for "${req.itemName}": out of stock.`;
          return prev;
        }
        updatedShop = {
          ...shop,
          items: shop.items.map((it) =>
            it.id === req.itemId ? { ...it, stock: Math.max(0, it.stock - 1) } : it
          ),
        };
        const next: typeof prev = {
          ...prev,
          shops: (prev.shops ?? []).map((s) => (s.id === updatedShop!.id ? updatedShop! : s)),
        };
        campaignRef.current = next;
        return next;
      });

      if (failureMsg) {
        appendLog(failureMsg, 'warn');
        pushToast(failureMsg, 'warn');
        return;
      }
      if (!updatedShop) return;
      const shopResult: CampaignShop = updatedShop;
      if (activeSharedShop?.shopId === shopResult.id) {
        shareShopToPlayers(shopResult);
      }
      appendLog(
        `Approved ${req.senderName}'s purchase of "${req.itemName}" (${req.priceGp} GP) from "${shopResult.name}".`,
        'info'
      );
    },
    [pendingShopRequests, setPendingShopRequests, persistCampaign, activeSharedShop, shareShopToPlayers, appendLog, pushToast]
  );

  const dismissShopBuyRequest = useCallback(
    (requestId: string) => {
      setPendingShopRequests((prev) => prev.filter((r) => r.id !== requestId));
    },
    [setPendingShopRequests]
  );

  const assignLootItemToCharacter = useCallback(
    async (itemName: string, characterId: string) => {
      const targetPc = characterList.find((c) => c.id === characterId);
      if (!targetPc) return;
      const newItem: CompendiumEntity = {
        id: `loot-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        name: itemName,
        source: 'Party Loot',
        ruleset: targetPc.ruleset,
        category: 'gear',
        quantity: 1,
        activities: [],
        entries: ['Assigned from Party Stash.'],
      };
      const updatedPc: RawCharacterState = {
        ...targetPc,
        items: [newItem, ...targetPc.items],
      };
      await saveCharacter(updatedPc, db);
      setCharacterList((list) => list.map((c) => (c.id === updatedPc.id ? updatedPc : c)));
      if (updatedPc.id === rawChar.id) {
        setRawChar(updatedPc);
      }
      persistCampaign((prev) => {
        const idx = prev.partyLootItems.indexOf(itemName);
        if (idx < 0) return prev;
        const nextItems = [...prev.partyLootItems];
        nextItems.splice(idx, 1);
        return { ...prev, partyLootItems: nextItems };
      });
      appendLog(`Assigned "${itemName}" from Party Stash to ${updatedPc.name}.`, 'info');
    },
    [characterList, rawChar.id, persistCampaign, appendLog]
  );

  const setHostAuthoritativeStash = useCallback(
    (enabled: boolean) => {
      const latest = campaignRef.current;
      const next = { ...latest, hostAuthoritativeStash: enabled };
      campaignRef.current = next;
      persistCampaign((prev) => ({ ...prev, hostAuthoritativeStash: enabled }));
      const session = liveSessionRef.current;
      if (session && session.getState().role === 'host') {
        session.broadcast({
          type: 'party_stash_sync',
          senderId: session.senderId,
          senderName: rawChar.name,
          partyLootGp: next.partyLootGp ?? 0,
          partyStash: next.partyStash ?? [],
          ops: [],
          goldDelta: 0,
          hostAuthoritativeStash: enabled,
        });
      }
      appendLog(
        enabled
          ? 'Host-authoritative party stash enabled: players send stash requests for you to apply.'
          : 'Host-authoritative party stash disabled: players can edit the shared stash directly.',
        'info'
      );
    },
    [liveSessionRef, persistCampaign, rawChar.name, appendLog]
  );

  const applyPartyStashMutation = useCallback(
    (buildNextStash: (prevStash: CompendiumEntity[]) => CompendiumEntity[]) => {
      const latest = campaignRef.current;
      const prevStash = latest.partyStash ?? [];
      const nextStash = buildNextStash(prevStash);
      const ops = diffPartyStash(prevStash, nextStash);
      const session = liveSessionRef.current;
      const role = session?.getState().role ?? 'idle';
      if (session && role === 'player' && latest.hostAuthoritativeStash) {
        session.broadcast({
          type: 'party_stash_request',
          senderId: session.senderId,
          senderName: rawChar.name,
          partyLootGp: latest.partyLootGp ?? 0,
          ops,
          goldDelta: 0,
        });
        return;
      }
      campaignRef.current = { ...latest, partyStash: nextStash };
      persistCampaign((prev) => ({
        ...prev,
        partyStash: buildNextStash(prev.partyStash ?? []),
      }));
      if (session && role !== 'idle') {
        session.broadcast({
          type: 'party_stash_sync',
          senderId: session.senderId,
          senderName: rawChar.name,
          partyLootGp: latest.partyLootGp ?? 0,
          partyStash: nextStash,
          ops,
          goldDelta: 0,
          ...(latest.hostAuthoritativeStash !== undefined ? { hostAuthoritativeStash: latest.hostAuthoritativeStash } : {}),
        });
      }
    },
    [liveSessionRef, persistCampaign, rawChar.name]
  );

  const depositItemToPartyStash = useCallback(
    (itemId: string, amount = 1) => {
      const item = rawCharItemsRef.current.find((it) => it.id === itemId);
      if (!item) return;
      const requested = Number.isFinite(amount) ? Math.floor(amount) : 1;
      const curItemQty = item.quantity ?? 1;
      const moveQty = Math.min(Math.max(1, requested), Math.max(1, curItemQty));
      const newStashId = `stash-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      rawCharItemsRef.current =
        curItemQty > moveQty
          ? rawCharItemsRef.current.map((it) =>
              it.id === itemId ? { ...it, quantity: curItemQty - moveQty } : it
            )
          : rawCharItemsRef.current.filter((it) => it.id !== itemId);
      persistCharacter((prev) => {
        const curItem = prev.items.find((it) => it.id === itemId);
        if (!curItem) return prev;
        const curQty = curItem.quantity ?? 1;
        const dec = Math.min(moveQty, curQty);
        if (curQty > dec) {
          return {
            ...prev,
            items: prev.items.map((it) =>
              it.id === itemId ? { ...it, quantity: curQty - dec } : it
            ),
          };
        }
        return {
          ...prev,
          items: prev.items.filter((it) => it.id !== itemId),
        };
      });
      applyPartyStashMutation((stash) => {
        const existingIdx = stash.findIndex((s) => s.name === item.name && s.category === item.category);
        return existingIdx >= 0
          ? stash.map((s, idx) =>
              idx === existingIdx ? { ...s, quantity: (s.quantity ?? 1) + moveQty } : s
            )
          : [
              {
                ...item,
                id: newStashId,
                equipped: false,
                attuned: false,
                quantity: moveQty,
              },
              ...stash,
            ];
      });
      appendLog(
        `${rawChar.name} deposited ${moveQty > 1 ? `${moveQty}× ` : ''}"${item.name}" into Party Shared Inventory.`,
        'info'
      );
    },
    [rawChar.name, persistCharacter, applyPartyStashMutation, appendLog]
  );

  const claimPartyStashItem = useCallback(
    (stashItemId: string, amount = 1) => {
      const stash = campaignRef.current.partyStash ?? [];
      const item = stash.find((s) => s.id === stashItemId);
      if (!item) return;
      const requested = Number.isFinite(amount) ? Math.floor(amount) : 1;
      const curItemQty = item.quantity ?? 1;
      const moveQty = Math.min(Math.max(1, requested), Math.max(1, curItemQty));
      applyPartyStashMutation((prevStash) => {
        const curItem = prevStash.find((s) => s.id === stashItemId);
        if (!curItem) return prevStash;
        const curQty = curItem.quantity ?? 1;
        const dec = Math.min(moveQty, curQty);
        return curQty > dec
          ? prevStash.map((s) =>
              s.id === stashItemId ? { ...s, quantity: curQty - dec } : s
            )
          : prevStash.filter((s) => s.id !== stashItemId);
      });
      const claimedItemId = `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const applyClaimToItems = (prevItems: CompendiumEntity[]): CompendiumEntity[] => {
        const existingIdx = prevItems.findIndex(
          (it) => it.name === item.name && it.category === item.category
        );
        if (existingIdx >= 0) {
          return prevItems.map((it, idx) =>
            idx === existingIdx ? { ...it, quantity: (it.quantity ?? 1) + moveQty } : it
          );
        }
        return [
          {
            ...item,
            id: claimedItemId,
            equipped: false,
            attuned: false,
            quantity: moveQty,
          },
          ...prevItems,
        ];
      };
      rawCharItemsRef.current = applyClaimToItems(rawCharItemsRef.current);
      persistCharacter((prev) => ({
        ...prev,
        items: applyClaimToItems(prev.items),
      }));
      appendLog(
        `${rawChar.name} claimed ${moveQty > 1 ? `${moveQty}× ` : ''}"${item.name}" from Party Shared Inventory.`,
        'info'
      );
    },
    [rawChar.name, applyPartyStashMutation, persistCharacter, appendLog]
  );

  const addPartyStashItem = useCallback(
    (name: string, category: CompendiumEntity['category'] = 'gear', quantity = 1, notes?: string) => {
      const clean = name.trim();
      if (!clean) return;
      const safeQty = Math.max(1, Number.isFinite(quantity) ? Math.floor(quantity) : 1);
      const newItem: CompendiumEntity = {
        id: `stash-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: clean,
        source: 'Party Stash',
        ruleset: rawChar.ruleset,
        category,
        quantity: safeQty,
        activities: [],
        entries: notes?.trim() ? [notes.trim()] : [],
      };
      applyPartyStashMutation((stash) => [newItem, ...stash]);
      appendLog(`Added "${clean}" (×${safeQty}) to Party Shared Inventory.`, 'info');
    },
    [rawChar.ruleset, applyPartyStashMutation, appendLog]
  );

  const updatePartyStashQuantity = useCallback(
    (stashItemId: string, delta: number) => {
      if (!Number.isFinite(delta) || delta === 0) return;
      const step = Math.trunc(delta);
      if (step === 0) return;
      applyPartyStashMutation((prevStash) => {
        const curItem = prevStash.find((s) => s.id === stashItemId);
        if (!curItem) return prevStash;
        const nextQty = (curItem.quantity ?? 1) + step;
        return nextQty > 0
          ? prevStash.map((s) => (s.id === stashItemId ? { ...s, quantity: nextQty } : s))
          : prevStash.filter((s) => s.id !== stashItemId);
      });
    },
    [applyPartyStashMutation]
  );

  const upsertDowntimeProject = useCallback(
    (project: DowntimeProject) => {
      persistCampaign((prev) => {
        const existing = prev.downtimeProjects ?? [];
        const has = existing.some((p) => p.id === project.id);
        return {
          ...prev,
          downtimeProjects: has
            ? existing.map((p) => (p.id === project.id ? project : p))
            : [project, ...existing],
        };
      });
    },
    [persistCampaign]
  );

  const advanceDowntimeDays = useCallback(
    (deltaDays: number) => {
      const safeDays = Math.max(1, Math.round(deltaDays));
      const { completed } = advanceDowntimeProjects(campaignRef.current.downtimeProjects ?? [], safeDays);
      persistCampaign((prev) => ({
        ...prev,
        downtimeProjects: advanceDowntimeProjects(prev.downtimeProjects ?? [], safeDays).projects,
      }));
      appendLog(`Advanced downtime projects by ${safeDays} day(s).`, 'info');
      if (completed.length > 0) {
        const msg = `Downtime complete: ${completed.map((p) => p.title).join(', ')}`;
        appendLog(msg, 'info');
        pushToast(msg, 'info');
      }
    },
    [persistCampaign, appendLog, pushToast]
  );

  const deleteDowntimeProject = useCallback(
    (projectId: string) => {
      persistCampaign((prev) => ({
        ...prev,
        downtimeProjects: (prev.downtimeProjects ?? []).filter((p) => p.id !== projectId),
      }));
    },
    [persistCampaign]
  );

  const updateCampaignBastion = useCallback(
    (updater: (prev: BastionState) => BastionState) => {
      persistCampaign((prev) => {
        const base: BastionState = prev.bastion ?? {
          name: `${rawChar.name}'s Bastion`,
          ownerName: rawChar.name,
          level: Math.max(5, rawChar.classes.reduce((sum, c) => sum + c.level, 0)),
          defenders: 0,
          bastionPoints: 0,
          facilities: [],
        };
        return { ...prev, bastion: updater(base) };
      });
    },
    [persistCampaign, rawChar.name, rawChar.classes]
  );

  const upsertCampaignShop = useCallback(
    (shop: import('../../types/campaign').CampaignShop) => {
      persistCampaign((prev) => {
        const list = prev.shops ?? [];
        const exists = list.some((s) => s.id === shop.id);
        const next: typeof prev = {
          ...prev,
          shops: exists ? list.map((s) => (s.id === shop.id ? shop : s)) : [shop, ...list],
        };
        campaignRef.current = next;
        return next;
      });
    },
    [persistCampaign]
  );

  const deleteCampaignShop = useCallback(
    (shopId: string) => {
      persistCampaign((prev) => {
        const next: typeof prev = {
          ...prev,
          shops: (prev.shops ?? []).filter((s) => s.id !== shopId),
        };
        campaignRef.current = next;
        return next;
      });
      if (activeSharedShop?.shopId === shopId) {
        hideSharedShop();
      }
      setPendingShopRequests((prev) => prev.filter((r) => r.shopId !== shopId));
    },
    [persistCampaign, activeSharedShop, hideSharedShop, setPendingShopRequests]
  );

  return {
    switchCampaign,
    createCampaign,
    deleteCampaign,
    upsertCampaignEntry,
    deleteCampaignEntry,
    advanceCampaignClock,
    addClockTimer,
    setCampaignWeather,
    addPartyLoot,
    distributeGoldToParty,
    buyShopItemForActiveCharacter,
    sellInventoryItemForActiveCharacter,
    awardPartyXp,
    triggerPartyMilestoneLevelUp,
    setWorldMapImage,
    upsertWorldMapPin,
    deleteWorldMapPin,
    shareHandoutToPlayers,
    hideSharedHandout,
    shareShopToPlayers,
    hideSharedShop,
    requestBuyFromSharedShop,
    approveShopBuyRequest,
    dismissShopBuyRequest,
    assignLootItemToCharacter,
    depositItemToPartyStash,
    claimPartyStashItem,
    addPartyStashItem,
    updatePartyStashQuantity,
    setHostAuthoritativeStash,
    upsertDowntimeProject,
    advanceDowntimeDays,
    deleteDowntimeProject,
    updateCampaignBastion,
    upsertCampaignShop,
    deleteCampaignShop,
  };
}
