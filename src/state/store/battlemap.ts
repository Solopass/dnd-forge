import { useCallback, useEffect, useRef } from 'react';
import { BattlemapScene, CombatEncounterState, MapLight, MapPingEvent, MapSketchStroke } from '../../types/combat';
import { computeVisibleCells, visionOptionsOf } from '../../engine/vtt-vision';
import { collectTriggeredHazards, computeMoveCostFeet, resolveMovePath } from '../../engine/vtt-aoe';
import { computeGrappleDragAlong, effectiveSpeedFeet, releaseGrapplesHeldBy, releaseOutOfReachGrapples } from '../../engine/combat-maneuvers';
import {
  computeBreathLimits,
  computeHoldBreathRounds,
  computeMoveWithRiders,
  evaluateSqueezing,
  hasCombatantSwimSpeed,
  isTokenInWater,
  canBreatheUnderwater,
} from '../../engine/environment-rules';
import { collectPathOaTriggers, hasSentinelTrait } from '../../engine/opportunity-attack';
import { tabletopSoundboard } from '../../engine/soundboard';
import { deleteSceneRecord, saveScene } from '../../storage/db';
import type { StoreCore } from './core';

export function useBattlemapActions(core: StoreCore) {
  const {
    liveStatus,
    liveSessionRef,
    claimedTokenId,
    rawChar,
    persistEncounter,
    appendLog,
    playerDisplayChannelRef,
    encounterRef,
    sharedHandoutRef,
    activePingsRef,
    encounter,
    activeSharedHandout,
    activePings,
    setScenes,
    scenes,
    setActivePings,
    pushToast,
    campaign,
    db,
  } = core;
  const campaignWeather = campaign.clock?.weather ?? '';
  const weatherRef = useRef(campaignWeather);
  weatherRef.current = campaignWeather;
  const pingTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  useEffect(
    () => () => {
      for (const timer of pingTimersRef.current) clearTimeout(timer);
      pingTimersRef.current.clear();
    },
    []
  );

  const moveCombatantToken = useCallback(
    (
      combatantId: string,
      x: number,
      y: number,
      opts?: { releaseGrapples?: boolean; path?: ReadonlyArray<{ x: number; y: number }> }
    ) => {
      const session = liveSessionRef.current;
      const role = session?.getState().role ?? liveStatus.role;
      if (role === 'player') {
        const target = encounter.combatants.find((c) => c.id === combatantId);
        const isOwned =
          combatantId === claimedTokenId ||
          combatantId === rawChar.id ||
          (target?.kind === 'pc' && target.name.trim().toLowerCase() === rawChar.name.trim().toLowerCase());
        if (!isOwned) {
          // a refused drag used to do nothing at all
          pushToast('You can only move your own token.', 'warn');
          return;
        }
        if (session) {
          session.broadcast({
            type: 'token_move',
            senderId: session.senderId,
            senderName: rawChar.name,
            combatantId,
            x,
            y,
            ...(opts?.releaseGrapples ? { releaseGrapples: true } : {}),
            ...(opts?.path && opts.path.length >= 2 ? { path: opts.path.slice(0, 20) } : {}),
          });
        }
      }
      const currentEnc = encounterRef.current ?? encounter;
      const mover = currentEnc.combatants.find((c) => c.id === combatantId);
      const gridFeet = currentEnc.map?.gridFeet ?? 5;
      const pathPoints =
        mover && mover.x !== undefined && mover.y !== undefined
          ? resolveMovePath({ x: mover.x, y: mover.y }, { x, y }, opts?.path)
          : [];
      const moveCost =
        mover && pathPoints.length >= 2
          ? (() => {
              const hasSwimSpeed = hasCombatantSwimSpeed(mover, currentEnc.activeEffects);
              const squeezing = evaluateSqueezing(mover).active;
              return pathPoints.slice(0, -1).reduce(
                (acc, from, idx) => {
                  const leg = computeMoveCostFeet(
                    from,
                    pathPoints[idx + 1]!,
                    currentEnc.map?.terrainCells ?? [],
                    gridFeet,
                    mover.elevationFeet ?? 0,
                    hasSwimSpeed,
                    squeezing
                  );
                  return {
                    costFeet: acc.costFeet + leg.costFeet,
                    difficultSquares: acc.difficultSquares + leg.difficultSquares,
                  };
                },
                { costFeet: 0, difficultSquares: 0 }
              );
            })()
          : { costFeet: 0, difficultSquares: 0 };
      const oaTriggers = mover
        ? collectPathOaTriggers(mover, pathPoints, currentEnc.combatants, gridFeet)
        : [];
      const dx = mover && mover.x !== undefined ? x - mover.x : 0;
      const dy = mover && mover.y !== undefined ? y - mover.y : 0;
      const shouldReleaseFirst = Boolean(opts?.releaseGrapples);
      const movedPreview = computeMoveWithRiders(currentEnc.combatants, combatantId, x, y);
      const releasedFirstPreview = shouldReleaseFirst
        ? releaseGrapplesHeldBy(movedPreview, combatantId)
        : null;
      const draggedPreview = shouldReleaseFirst
        ? { movedIds: [] as string[], draggedNames: [] as string[], combatants: releasedFirstPreview!.combatants }
        : computeGrappleDragAlong(movedPreview, combatantId, dx, dy, currentEnc.map);
      const autoReleasedGrapples = shouldReleaseFirst
        ? []
        : releaseOutOfReachGrapples(draggedPreview.combatants, gridFeet).releasedNames;
      const moverMount = mover?.mountedOnId
        ? currentEnc.combatants.find((c) => c.id === mover.mountedOnId)
        : undefined;
      const autoDismounted = Boolean(
        mover?.mountedOnId && (!moverMount || moverMount.x !== x || moverMount.y !== y)
      );
      const moverIdsMoving = new Set<string>([combatantId]);
      const moveQueue = [combatantId];
      while (moveQueue.length > 0) {
        const cur = moveQueue.shift()!;
        for (const c of currentEnc.combatants) {
          if (c.mountedOnId === cur && !moverIdsMoving.has(c.id)) {
            moverIdsMoving.add(c.id);
            moveQueue.push(c.id);
          }
        }
      }
      const breathInitById = new Map<string, number>();
      const terrain = currentEnc.map?.terrainCells;
      for (const c of currentEnc.combatants) {
        if (!moverIdsMoving.has(c.id)) continue;
        if (
          c.chokeRoundsRemaining !== undefined ||
          c.breathRoundsRemaining !== undefined ||
          canBreatheUnderwater(c) ||
          isTokenInWater(c, terrain) ||
          !isTokenInWater({ ...c, x, y }, terrain)
        ) {
          continue;
        }
        const sheet =
          c.kind !== 'pc'
            ? undefined
            : (c.characterId ?? c.id) === rawChar.id
              ? rawChar
              : core.characterList.find((ch) => ch.id === (c.characterId ?? c.id));
        const conScore =
          sheet?.baseAbilities?.con !== undefined
            ? sheet.baseAbilities.con + (sheet.bonusAbilities?.con ?? 0)
            : c.monsterMeta?.abilities?.con;
        const conMod = conScore !== undefined ? Math.floor((conScore - 10) / 2) : 0;
        breathInitById.set(c.id, computeHoldBreathRounds(conMod));
      }
      const enteringWater = Boolean(mover && breathInitById.has(mover.id));
      const enteringSheet =
        !enteringWater || !mover || mover.kind !== 'pc'
          ? undefined
          : (mover.characterId ?? mover.id) === rawChar.id
            ? rawChar
            : core.characterList.find((ch) => ch.id === (mover.characterId ?? mover.id));
      const enteringConScore = enteringSheet?.baseAbilities?.con !== undefined
        ? enteringSheet.baseAbilities.con + (enteringSheet.bonusAbilities?.con ?? 0)
        : mover?.monsterMeta?.abilities?.con;
      const enteringConMod = enteringConScore !== undefined ? Math.floor((enteringConScore - 10) / 2) : 0;
      persistEncounter((prev) => {
        const movedBase = computeMoveWithRiders(prev.combatants, combatantId, x, y);
        const moved = movedBase.map((c) => {
          const initRounds = breathInitById.get(c.id);
          const breathInit =
            initRounds !== undefined && c.breathRoundsRemaining === undefined && c.chokeRoundsRemaining === undefined
              ? { breathRoundsRemaining: initRounds }
              : {};
          if (c.id !== combatantId) {
            return Object.keys(breathInit).length > 0 ? { ...c, ...breathInit } : c;
          }
          const nextCost = moveCost.costFeet > 0 ? { movementUsedFeet: (c.movementUsedFeet ?? 0) + moveCost.costFeet } : {};
          if (autoDismounted && c.mountedOnId) {
            const { mountedOnId: _old, mountControl: _oldCtrl, ...rest } = c;
            void _old;
            void _oldCtrl;
            return { ...rest, ...nextCost, ...breathInit };
          }
          return moveCost.costFeet > 0 || Object.keys(breathInit).length > 0 ? { ...c, ...nextCost, ...breathInit } : c;
        });
        const nextCombatants = shouldReleaseFirst
          ? releaseGrapplesHeldBy(moved, combatantId).combatants
          : releaseOutOfReachGrapples(
              computeGrappleDragAlong(moved, combatantId, dx, dy, prev.map).combatants,
              prev.map?.gridFeet ?? 5
            ).combatants;
        if (prev.map?.dynamicVision && prev.map?.autoRevealFog && prev.map.fogCells?.length) {
          const visible = computeVisibleCells(
            nextCombatants,
            prev.map.cols,
            prev.map.rows,
            prev.map.gridFeet,
            prev.map.terrainCells ?? [],
            visionOptionsOf(prev.map)
          );
          const nextFog = prev.map.fogCells.filter((cell) => !visible.has(cell));
          return {
            ...prev,
            combatants: nextCombatants,
            map: { ...prev.map, fogCells: nextFog },
          };
        }
        return {
          ...prev,
          combatants: nextCombatants,
        };
      });
      if (autoDismounted && mover) {
        appendLog(`${mover.name} dismounted${moverMount ? ` from ${moverMount.name}` : ''}.`, 'info');
        const session = liveSessionRef.current;
        const secret = session?.getState().role === 'host' && mover.hidden;
        if (session && session.getState().role !== 'idle' && !secret) {
          session.broadcast({
            type: 'token_mount',
            senderId: session.senderId,
            senderName: rawChar.name,
            combatantId,
          });
        }
      }
      if (enteringWater && mover) {
        const limits = computeBreathLimits(enteringConMod);
        appendLog(
          `${mover.name} entered water (breath limit: ${limits.holdMinutes} min hold / ${limits.chokeRounds} choking round${limits.chokeRounds === 1 ? '' : 's'}).`,
          'info'
        );
      }
      if (releasedFirstPreview && releasedFirstPreview.releasedNames.length > 0 && mover) {
        appendLog(`${mover.name} released ${releasedFirstPreview.releasedNames.join(', ')} before moving (full speed).`, 'info');
      }
      const isDragging = draggedPreview.draggedNames.length > 0;
      const rawSpeed = mover
        ? effectiveSpeedFeet(mover, mover.speedFeet, currentEnc.activeEffects)
        : 30;
      const baseMoveSpeed = rawSpeed * (mover?.dashed ? 2 : 1);
      const effectiveSpeed = isDragging ? Math.floor(baseMoveSpeed / 2) : baseMoveSpeed;
      const hitDifficultTerrain = Boolean(mover && (mover.elevationFeet ?? 0) === 0 && moveCost.difficultSquares > 0);
      const totalMovedFeet = (mover?.movementUsedFeet ?? 0) + moveCost.costFeet;
      const overSpeed = totalMovedFeet > effectiveSpeed;
      if (isDragging && mover) {
        const dtSuffix = hitDifficultTerrain
          ? ` across ${moveCost.difficultSquares} difficult terrain square${moveCost.difficultSquares === 1 ? '' : 's'}`
          : '';
        const costLabel = totalMovedFeet > moveCost.costFeet
          ? `${totalMovedFeet} ft total (${moveCost.costFeet}+${mover.movementUsedFeet ?? 0})`
          : `${moveCost.costFeet} ft cost`;
        const dragMsg = overSpeed
          ? `${mover.name} drags ${draggedPreview.draggedNames.join(', ')}${dtSuffix} (${costLabel}, exceeds ${effectiveSpeed} ft drag speed).`
          : `${mover.name} drags ${draggedPreview.draggedNames.join(', ')}${dtSuffix} (grapple: half speed, ${effectiveSpeed} ft budget).`;
        appendLog(dragMsg, overSpeed ? 'warn' : 'info');
        if (overSpeed) pushToast(dragMsg, 'warn');
      }
      if (autoReleasedGrapples.length > 0) {
        appendLog(`Grapple broken (out of reach): ${autoReleasedGrapples.join(', ')}.`, 'info');
      }
      if (!isDragging && hitDifficultTerrain && mover) {
        const msg = `${mover.name} moved across ${moveCost.difficultSquares} difficult terrain square${moveCost.difficultSquares === 1 ? '' : 's'} (${moveCost.costFeet} ft cost${overSpeed ? `, exceeds ${effectiveSpeed} ft speed` : ''}).`;
        appendLog(msg, overSpeed ? 'warn' : 'info');
        if (overSpeed) pushToast(msg, 'warn');
      }
      if (mover && (currentEnc.map?.templates?.length ?? 0) > 0) {
        const prevPos = mover.x !== undefined && mover.y !== undefined ? { x: mover.x, y: mover.y } : undefined;
        const movedNode = { ...mover, x, y };
        for (const tpl of collectTriggeredHazards(movedNode, prevPos, currentEnc.map?.templates ?? [], gridFeet, 'move')) {
          const h = tpl.hazard!;
          const hMsg = `Hazard (${h.label}): ${mover.name} entered zone — DC ${h.saveDc} ${h.saveAbility.toUpperCase()} save (${h.damageFormula}${h.damageType ? ` ${h.damageType}` : ''}${h.halfOnSave ? ', half on save' : ''}).`;
          appendLog(hMsg, 'warn');
          pushToast(hMsg, 'warn');
        }
      }
      if (mover && (currentEnc.map?.terrainCells?.length ?? 0) > 0) {
        const cellHazard = (currentEnc.map?.terrainCells ?? []).find(
          (t) => t.kind === 'hazard' && t.x === x && t.y === y
        );
        if (cellHazard) {
          const label = cellHazard.hazardLabel || 'Hazard';
          const detail = [
            cellHazard.hazardSaveDc ? `DC ${cellHazard.hazardSaveDc}` : '',
            cellHazard.hazardDamage ? cellHazard.hazardDamage : '',
          ].filter(Boolean).join(' · ');
          const cMsg = `Hazard (${label}): ${mover.name} stepped onto a hazard cell${detail ? ` — ${detail}` : ''}.`;
          appendLog(cMsg, 'warn');
          pushToast(cMsg, 'warn');
        }
      }
      if (!isDragging && overSpeed && mover && !hitDifficultTerrain) {
        const costLabel = totalMovedFeet > moveCost.costFeet
          ? `${totalMovedFeet} ft total (${moveCost.costFeet}+${mover.movementUsedFeet ?? 0})`
          : `${moveCost.costFeet} ft`;
        const msg = `${mover.name} moved ${costLabel} (exceeds ${effectiveSpeed} ft speed).`;
        appendLog(msg, 'warn');
        pushToast(msg, 'warn');
      }
      if (oaTriggers.length > 0 && mover) {
        const names = oaTriggers
          .map((t) => {
            const attacker = currentEnc.combatants.find((c) => c.id === t.attackerId);
            return attacker && hasSentinelTrait(attacker)
              ? `${t.attackerName} [Sentinel: hit stops speed]`
              : t.attackerName;
          })
          .join(', ');
        const msg = `Opportunity Attack! ${mover.name} left the reach of ${names}.`;
        appendLog(msg, 'warn');
        pushToast(msg, 'warn');
      }
    },
    [persistEncounter, liveStatus.role, liveSessionRef, claimedTokenId, rawChar.id, rawChar.name, encounterRef, encounter, appendLog, pushToast]
  );

  /** DM only: moves several tokens in one persist, so it is one undo step. A player session ignores it. */
  const moveCombatants = useCallback(
    (moves: Array<{ id: string; x: number; y: number }>) => {
      if (moves.length === 0) return;
      const session = liveSessionRef.current;
      const role = session?.getState().role ?? liveStatus.role;
      if (role === 'player') {
        // players never move groups; the battlemap only offers multi-select to the DM
        return;
      }
      const currentEnc = encounterRef.current ?? encounter;
      const byId = new Map(moves.map((m) => [m.id, m]));
      const gridFeet = currentEnc.map?.gridFeet ?? 5;
      const applyGroupMove = (combatants: typeof currentEnc.combatants) =>
        combatants.map((c) => {
          const m = byId.get(c.id);
          if (m) return { ...c, x: m.x, y: m.y };
          const mountMove = c.mountedOnId ? byId.get(c.mountedOnId) : undefined;
          return mountMove ? { ...c, x: mountMove.x, y: mountMove.y } : c;
        });
      const autoReleasedGrapples = releaseOutOfReachGrapples(
        applyGroupMove(currentEnc.combatants),
        gridFeet
      ).releasedNames;
      persistEncounter((prev) => {
        const moved = applyGroupMove(prev.combatants);
        const nextCombatants = releaseOutOfReachGrapples(moved, prev.map?.gridFeet ?? 5).combatants;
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
      if (autoReleasedGrapples.length > 0) {
        appendLog(`Grapple broken (out of reach): ${autoReleasedGrapples.join(', ')}.`, 'info');
      }
    },
    [persistEncounter, liveStatus.role, liveSessionRef, encounterRef, encounter, appendLog]
  );

  /** Light brush: clicking a cell that has a map light removes it, otherwise it places one there. */
  const toggleMapLightAt = useCallback(
    (x: number, y: number, brightFeet: number, dimFeet: number) => {
      persistEncounter((prev) => {
        const existing = prev.map?.lights ?? [];
        const here = existing.find((l) => l.x === x && l.y === y);
        const lights: MapLight[] = here
          ? existing.filter((l) => l.id !== here.id)
          : [
              ...existing,
              {
                id: `light-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
                x,
                y,
                brightFeet: Math.max(0, Math.min(300, Math.round(brightFeet))),
                dimFeet: Math.max(0, Math.min(300, Math.round(dimFeet))),
              },
            ];
        return {
          ...prev,
          map: { cols: 20, rows: 12, gridFeet: 5, templates: [], ...(prev.map ?? {}), lights },
        };
      });
    },
    [persistEncounter]
  );

  const clearMapLights = useCallback(() => {
    persistEncounter((prev) => ({
      ...prev,
      map: { cols: 20, rows: 12, gridFeet: 5, templates: [], ...(prev.map ?? {}), lights: [] },
    }));
  }, [persistEncounter]);

  const setEncounterMapImage = useCallback(
    (imageDataUrl: string | undefined) => {
      persistEncounter((prev) => ({
        ...prev,
        map: {
          cols: 20,
          rows: 12,
          gridFeet: 5,
          templates: [],
          ...(prev.map ?? {}),
          imageDataUrl,
        },
      }));
      appendLog(imageDataUrl ? 'Loaded custom battlemap image.' : 'Cleared custom battlemap image.', 'info');
    },
    [persistEncounter, appendLog]
  );

  const addMapTemplate = useCallback(
    (kind: 'sphere' | 'cone' | 'line' | 'cube', x: number, y: number, radiusFeet: number, angleDeg?: number) => {
      const colorMap = {
        sphere: 'rgba(248, 81, 73, 0.28)',
        cone: 'rgba(210, 153, 34, 0.28)',
        line: 'rgba(88, 166, 255, 0.30)',
        cube: 'rgba(188, 140, 255, 0.28)',
      } as const;
      persistEncounter((prev) => ({
        ...prev,
        map: {
          cols: 20,
          rows: 12,
          gridFeet: 5,
          ...(prev.map ?? {}),
          templates: [
            ...(prev.map?.templates ?? []),
            {
              id: `tpl-${Date.now().toString(36)}`,
              kind,
              x,
              y,
              radiusFeet,
              angleDeg,
              color: colorMap[kind],
            },
          ],
        },
      }));
    },
    [persistEncounter]
  );

  const clearMapTemplates = useCallback(() => {
    persistEncounter((prev) => ({
      ...prev,
      map: {
        cols: 20,
        rows: 12,
        gridFeet: 5,
        ...(prev.map ?? {}),
        templates: [],
      },
    }));
  }, [persistEncounter]);

  const updateEncounterMapSettings = useCallback(
    (patch: Partial<NonNullable<CombatEncounterState['map']>>) => {
      persistEncounter((prev) => {
        const nextMap = {
          cols: 20,
          rows: 12,
          gridFeet: 5,
          templates: [],
          ...(prev.map ?? {}),
          ...patch,
        };
        if (nextMap.dynamicVision && nextMap.autoRevealFog && nextMap.fogCells?.length) {
          const visible = computeVisibleCells(
            prev.combatants,
            nextMap.cols,
            nextMap.rows,
            nextMap.gridFeet,
            nextMap.terrainCells ?? [],
            visionOptionsOf(nextMap)
          );
          nextMap.fogCells = nextMap.fogCells.filter((cell) => !visible.has(cell));
        }
        return {
          ...prev,
          map: nextMap,
        };
      });
    },
    [persistEncounter]
  );

  const toggleFogCells = useCallback(
    (cellKeys: string[], mode: 'paint' | 'reveal') => {
      if (cellKeys.length === 0) return;
      persistEncounter((prev) => {
        const currentFog = new Set(prev.map?.fogCells ?? []);
        for (const key of cellKeys) {
          if (mode === 'paint') currentFog.add(key);
          else currentFog.delete(key);
        }
        return {
          ...prev,
          map: {
            cols: 20,
            rows: 12,
            gridFeet: 5,
            templates: [],
            ...(prev.map ?? {}),
            fogCells: Array.from(currentFog),
          },
        };
      });
    },
    [persistEncounter]
  );

  const fillAllFog = useCallback(() => {
    persistEncounter((prev) => {
      const cols = prev.map?.cols ?? 20;
      const rows = prev.map?.rows ?? 12;
      const allKeys: string[] = [];
      for (let x = 0; x < cols; x++) {
        for (let y = 0; y < rows; y++) {
          allKeys.push(`${x},${y}`);
        }
      }
      return {
        ...prev,
        map: {
          cols,
          rows,
          gridFeet: 5,
          templates: [],
          ...(prev.map ?? {}),
          fogCells: allKeys,
        },
      };
    });
  }, [persistEncounter]);

  const clearAllFog = useCallback(() => {
    persistEncounter((prev) => ({
      ...prev,
      map: {
        cols: 20,
        rows: 12,
        gridFeet: 5,
        templates: [],
        ...(prev.map ?? {}),
        fogCells: [],
      },
    }));
  }, [persistEncounter]);

  const setTerrainCell = useCallback(
    (
      x: number,
      y: number,
      kind: 'wall' | 'difficult' | 'water' | 'door' | 'window' | 'secret' | 'hazard' | null,
      hazardMeta?: { label?: string; saveDc?: number; damage?: string }
    ) => {
      persistEncounter((prev) => {
        const filtered = (prev.map?.terrainCells ?? []).filter((t) => !(t.x === x && t.y === y));
        const nextTerrain = kind
          ? [
              ...filtered,
              kind === 'door'
                ? { x, y, kind, doorOpen: false }
                : kind === 'secret'
                  ? { x, y, kind, doorOpen: false, revealed: false }
                  : kind === 'hazard'
                    ? {
                        x,
                        y,
                        kind,
                        hazardLabel: hazardMeta?.label?.trim() || 'Trap / Hazard',
                        ...(hazardMeta?.saveDc ? { hazardSaveDc: hazardMeta.saveDc } : {}),
                        ...(hazardMeta?.damage?.trim() ? { hazardDamage: hazardMeta.damage.trim() } : {}),
                      }
                    : { x, y, kind },
            ]
          : filtered;
        return {
          ...prev,
          map: {
            cols: 20,
            rows: 12,
            gridFeet: 5,
            templates: [],
            ...(prev.map ?? {}),
            terrainCells: nextTerrain,
          },
        };
      });
    },
    [persistEncounter]
  );

  const toggleMapDoor = useCallback(
    (x: number, y: number) => {
      let toggledTo: boolean | null = null;
      persistEncounter((prev) => {
        const currentCells = prev.map?.terrainCells ?? [];
        const target = currentCells.find(
          (t) => t.x === x && t.y === y && (t.kind === 'door' || t.kind === 'secret')
        );
        if (!target) return prev;
        const nextOpen = !target.doorOpen;
        toggledTo = nextOpen;
        const nextTerrain = currentCells.map((t) =>
          t.x === x && t.y === y && (t.kind === 'door' || t.kind === 'secret')
            ? {
                ...t,
                doorOpen: nextOpen,
                ...(t.kind === 'secret' && nextOpen ? { revealed: true } : {}),
              }
            : t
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
      const session = liveSessionRef.current;
      if (toggledTo !== null && session && session.getState().role === 'host') {
        session.broadcast({
          type: 'door_toggle',
          senderId: session.senderId,
          senderName: rawChar.name,
          x,
          y,
          doorOpen: toggledTo,
        });
      }
    },
    [persistEncounter, liveSessionRef, rawChar.name]
  );

  const setCombatantLight = useCallback(
    (combatantId: string, brightFeet: number, dimFeet: number) => {
      persistEncounter((prev) => {
        const nextCombatants = prev.combatants.map((c) =>
          c.id === combatantId
            ? {
                ...c,
                lightBrightFeet: brightFeet > 0 ? brightFeet : undefined,
                lightDimFeet: dimFeet > 0 ? dimFeet : undefined,
              }
            : c
        );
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
      const session = liveSessionRef.current;
      // the DM changing the light of a hidden token must not tell the table that token exists
      const secret = session?.getState().role === 'host' && encounterRef.current.combatants.some((c) => c.id === combatantId && c.hidden);
      if (session && session.getState().role !== 'idle' && !secret) {
        session.broadcast({
          type: 'token_light',
          senderId: session.senderId,
          senderName: rawChar.name,
          combatantId,
          brightFeet,
          dimFeet,
        });
      }
    },
    [persistEncounter, liveSessionRef, rawChar.name]
  );

  /** Darkvision of one token (hand-placed NPCs have no sheet): 0..300 ft in steps of 5; 0 removes the field. One persist, one undo step. */
  const setCombatantDarkvision = useCallback(
    (combatantId: string, feet: number) => {
      const clean = Number.isFinite(feet) ? Math.min(300, Math.max(0, Math.round(feet / 5) * 5)) : 0;
      persistEncounter((prev) => {
        const nextCombatants = prev.combatants.map((c) => {
          if (c.id !== combatantId) return c;
          const { darkvisionFeet: _old, ...rest } = c;
          void _old;
          return clean > 0 ? { ...rest, darkvisionFeet: clean } : rest;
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
    },
    [persistEncounter]
  );

  const clearTerrain = useCallback(() => {
    persistEncounter((prev) => ({
      ...prev,
      map: {
        cols: 20,
        rows: 12,
        gridFeet: 5,
        templates: [],
        ...(prev.map ?? {}),
        terrainCells: [],
      },
    }));
  }, [persistEncounter]);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel('dnd-forge-player-display');
    playerDisplayChannelRef.current = ch;
    ch.onmessage = (evt: MessageEvent) => {
      if (evt.data?.type === 'request_sync') {
        ch.postMessage({
          type: 'sync_state',
          encounter: encounterRef.current,
          sharedHandout: sharedHandoutRef.current,
          pings: activePingsRef.current.filter((p) => Date.now() - p.timestamp < 3200),
          weather: weatherRef.current,
        });
      }
    };
    return () => {
      ch.close();
      playerDisplayChannelRef.current = null;
    };
  }, []);

  useEffect(() => {
    playerDisplayChannelRef.current?.postMessage({
      type: 'sync_state',
      encounter,
      sharedHandout: activeSharedHandout,
      pings: activePings.filter((p) => Date.now() - p.timestamp < 3200),
      weather: campaignWeather,
    });
  }, [encounter, activeSharedHandout, activePings, campaignWeather]);

  const saveCurrentMapAsScene = useCallback(
    async (name: string) => {
      const clean = name.trim() || encounter.name || 'Untitled Scene';
      const m = encounter.map;
      const scene: BattlemapScene = {
        id: `scene-${Date.now().toString(36)}`,
        name: clean,
        imageDataUrl: m?.imageDataUrl,
        cols: m?.cols ?? 20,
        rows: m?.rows ?? 12,
        gridFeet: m?.gridFeet ?? 5,
        gridType: m?.gridType ?? 'square',
        fogCells: m?.fogCells ? [...m.fogCells] : [],
        terrainCells: m?.terrainCells ? [...m.terrainCells] : [],
        sketches: m?.sketches ? [...m.sketches] : [],
        gridOpacity: m?.gridOpacity,
        imageScale: m?.imageScale,
        imageOffsetX: m?.imageOffsetX,
        imageOffsetY: m?.imageOffsetY,
        dynamicVision: m?.dynamicVision,
        autoRevealFog: m?.autoRevealFog,
        ambientLight: m?.ambientLight,
        ambientPresetId: m?.ambientPresetId,
        lights: m?.lights ? m.lights.map((l) => ({ ...l })) : [],
        updatedAt: new Date().toISOString(),
      };
      await saveScene(scene, db);
      setScenes((prev) => [scene, ...prev.filter((s) => s.id !== scene.id)]);
      appendLog(`Saved battlemap scene "${clean}".`, 'info');
    },
    [encounter.name, encounter.map, appendLog]
  );

  const loadSceneToEncounter = useCallback(
    (sceneId: string, options?: { carryParty?: boolean }) => {
      const scene = scenes.find((s) => s.id === sceneId);
      if (!scene) return;
      const carryParty = options?.carryParty === true;
      persistEncounter((prev) => {
        let nextCombatants = prev.combatants;
        if (carryParty) {
          const party = prev.combatants.filter(
            (c) =>
              c.kind === 'pc' ||
              c.kind === 'npc' ||
              (c.kind === 'summon' && !prev.combatants.some((o) => o.id === c.ownerId && o.kind === 'monster'))
          );
          const keptIds = new Set(party.map((c) => c.id));
          nextCombatants = party.map((c, idx) => ({
            ...c,
            ...(c.grappledById && !keptIds.has(c.grappledById) ? { grappledById: undefined } : {}),
            ...(c.mountedOnId && !keptIds.has(c.mountedOnId) ? { mountedOnId: undefined } : {}),
            x: Math.min(Math.max(1, c.x ?? (1 + (idx % 4))), Math.max(0, scene.cols - 1)),
            y: Math.min(Math.max(1, c.y ?? (1 + Math.floor(idx / 4))), Math.max(0, scene.rows - 1)),
          }));
        }
        return {
          ...prev,
          name: carryParty ? scene.name : prev.name,
          combatants: nextCombatants,
          activeTurnIndex: carryParty ? 0 : prev.activeTurnIndex,
          map: {
            cols: scene.cols,
            rows: scene.rows,
            gridFeet: scene.gridFeet,
            gridType: scene.gridType ?? 'square',
            templates: [],
            imageDataUrl: scene.imageDataUrl,
            fogCells: scene.fogCells ? [...scene.fogCells] : [],
            terrainCells: scene.terrainCells ? [...scene.terrainCells] : [],
            sketches: scene.sketches ? [...scene.sketches] : [],
            gridOpacity: scene.gridOpacity,
            imageScale: scene.imageScale,
            imageOffsetX: scene.imageOffsetX,
            imageOffsetY: scene.imageOffsetY,
            dynamicVision: scene.dynamicVision,
            autoRevealFog: scene.autoRevealFog,
            ambientLight: scene.ambientLight,
            ambientPresetId: scene.ambientPresetId,
            lights: scene.lights ? scene.lights.map((l) => ({ ...l })) : [],
          },
        };
      });
      if (scene.ambientPresetId && tabletopSoundboard.getActiveLoop() !== scene.ambientPresetId) {
        tabletopSoundboard.toggleAmbient(scene.ambientPresetId);
      }
      appendLog(
        carryParty
          ? `Transitioned party to scene "${scene.name}" (HP, conditions & light preserved).`
          : `Loaded battlemap scene "${scene.name}".`,
        'info'
      );
    },
    [scenes, persistEncounter, appendLog]
  );

  const deleteScene = useCallback(
    async (sceneId: string) => {
      await deleteSceneRecord(sceneId, db);
      setScenes((prev) => prev.filter((s) => s.id !== sceneId));
      core.persistCampaign((prev) =>
        prev.entries.some((e) => e.sceneId === sceneId)
          ? {
              ...prev,
              entries: prev.entries.map((e) => (e.sceneId === sceneId ? { ...e, sceneId: undefined } : e)),
            }
          : prev
      );
      appendLog('Deleted battlemap scene.', 'info');
    },
    [core.persistCampaign, appendLog]
  );

  const setCombatantPortrait = useCallback(
    (combatantId: string, portraitUrl: string | undefined) => {
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === combatantId ? { ...c, portraitUrl } : c
        ),
      }));
    },
    [persistEncounter]
  );

  const setCombatantVision = useCallback(
    (combatantId: string, visionFeet: number) => {
      const safeFeet = Math.max(5, Math.min(300, Math.round(visionFeet)));
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === combatantId ? { ...c, visionFeet: safeFeet } : c
        ),
      }));
    },
    [persistEncounter]
  );

  const addMapSketchStroke = useCallback(
    (stroke: MapSketchStroke) => {
      if (stroke.points.length < 2) return;
      persistEncounter((prev) => ({
        ...prev,
        map: {
          cols: 20,
          rows: 12,
          gridFeet: 5,
          templates: [],
          ...(prev.map ?? {}),
          sketches: [...(prev.map?.sketches ?? []), stroke],
        },
      }));
    },
    [persistEncounter]
  );

  const clearMapSketches = useCallback(() => {
    persistEncounter((prev) => ({
      ...prev,
      map: {
        cols: 20,
        rows: 12,
        gridFeet: 5,
        templates: [],
        ...(prev.map ?? {}),
        sketches: [],
      },
    }));
  }, [persistEncounter]);

  const broadcastMapPing = useCallback(
    (x: number, y: number) => {
      const ping: MapPingEvent = {
        id: `ping-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        x,
        y,
        color: '#f59e0b',
        senderName: rawChar.name,
        timestamp: Date.now(),
      };
      setActivePings((prev) => [...prev.filter((p) => Date.now() - p.timestamp < 3200), ping]);
      const timer = setTimeout(() => {
        pingTimersRef.current.delete(timer);
        setActivePings((prev) => prev.filter((p) => p.id !== ping.id));
      }, 3300);
      pingTimersRef.current.add(timer);
      const session = liveSessionRef.current;
      if (session && session.getState().role !== 'idle') {
        session.broadcast({
          type: 'ping',
          senderId: session.senderId,
          senderName: rawChar.name,
          x,
          y,
          color: ping.color,
          timestamp: ping.timestamp,
        });
      }
    },
    [rawChar.name]
  );

  return {
    moveCombatantToken,
    moveCombatants,
    toggleMapLightAt,
    clearMapLights,
    setEncounterMapImage,
    addMapTemplate,
    clearMapTemplates,
    updateEncounterMapSettings,
    toggleFogCells,
    fillAllFog,
    clearAllFog,
    setTerrainCell,
    toggleMapDoor,
    setCombatantLight,
    setCombatantDarkvision,
    clearTerrain,
    saveCurrentMapAsScene,
    loadSceneToEncounter,
    deleteScene,
    setCombatantPortrait,
    setCombatantVision,
    addMapSketchStroke,
    clearMapSketches,
    broadcastMapPing,
  };
}
