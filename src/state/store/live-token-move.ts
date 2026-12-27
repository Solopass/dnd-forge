import { computeVisibleCells, visionOptionsOf } from '../../engine/vtt-vision';
import { computeMoveCostFeet, resolveMovePath } from '../../engine/vtt-aoe';
import {
  computeGrappleDragAlong,
  effectiveSpeedFeet,
  releaseGrapplesHeldBy,
  releaseOutOfReachGrapples,
} from '../../engine/combat-maneuvers';
import { collectPathOaTriggers, hasSentinelTrait } from '../../engine/opportunity-attack';
import { computeMoveWithRiders, evaluateSqueezing, hasCombatantSwimSpeed } from '../../engine/environment-rules';
import type { LiveTableMessage } from '../../engine/live-sync';
import type { CombatantNode } from '../../types/combat';
import type { StoreCore } from './core';

type TokenMoveMessage = Extract<LiveTableMessage, { type: 'token_move' }>;

/** Host-side handler for a player's `token_move` message: moves the token, drags/releases grapples, tracks movement used, reveals fog, and logs speed/terrain warnings. */
export function handleRemoteTokenMove(core: StoreCore, msg: TokenMoveMessage): void {
  const { encounterRef, persistEncounter, appendLog, pushToast } = core;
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

  const resolveMoverPath = (mover: { x?: number; y?: number }) =>
    mover.x === undefined || mover.y === undefined
      ? []
      : resolveMovePath({ x: mover.x, y: mover.y }, { x: msg.x, y: msg.y }, msg.path);

  const computeTotalMoveCost = (
    mover: Pick<CombatantNode, 'id' | 'x' | 'y' | 'elevationFeet' | 'conditions' | 'monsterMeta'>,
    terrainCells: NonNullable<typeof currentEnc.map>['terrainCells'],
    gridFeet: number
  ) => {
    const pathPoints = resolveMoverPath(mover);
    if (pathPoints.length < 2) return { costFeet: 0, difficultSquares: 0 };
    const hasSwimSpeed = hasCombatantSwimSpeed(mover, currentEnc.activeEffects);
    const squeezing = evaluateSqueezing(mover).active;
    return pathPoints.slice(0, -1).reduce(
      (acc, from, idx) => {
        const leg = computeMoveCostFeet(
          from,
          pathPoints[idx + 1]!,
          terrainCells ?? [],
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
  };

  const previewMoveCost = previewMover
    ? computeTotalMoveCost(previewMover, currentEnc.map?.terrainCells ?? [], currentEnc.map?.gridFeet ?? 5)
    : { costFeet: 0, difficultSquares: 0 };

  persistEncounter((prev) => {
    const mover = prev.combatants.find((c) => c.id === msg.combatantId && c.kind === 'pc');
    const dx = mover && mover.x !== undefined ? msg.x - mover.x : 0;
    const dy = mover && mover.y !== undefined ? msg.y - mover.y : 0;
    const moveCost =
      mover &&
      previewMover &&
      mover.x === previewMover.x &&
      mover.y === previewMover.y &&
      (mover.elevationFeet ?? 0) === (previewMover.elevationFeet ?? 0)
        ? previewMoveCost
        : mover
          ? computeTotalMoveCost(mover, prev.map?.terrainCells ?? [], prev.map?.gridFeet ?? 5)
          : { costFeet: 0, difficultSquares: 0 };
    const mount = mover?.mountedOnId
      ? prev.combatants.find((c) => c.id === mover.mountedOnId)
      : undefined;
    const shouldDismount = Boolean(
      mover &&
      mover.mountedOnId &&
      (!mount || mount.x !== msg.x || mount.y !== msg.y)
    );
    const movedRaw = prev.combatants.map((c) => {
      if (c.id !== msg.combatantId || c.kind !== 'pc') return c;
      const next = {
        ...c,
        x: msg.x,
        y: msg.y,
        ...(moveCost.costFeet > 0
          ? { movementUsedFeet: (c.movementUsedFeet ?? 0) + moveCost.costFeet }
          : {}),
      };
      if (shouldDismount) {
        const { mountedOnId: _old, mountControl: _oldCtrl, ...rest } = next;
        void _old;
        void _oldCtrl;
        return rest;
      }
      return next;
    });
    const moved = mover ? computeMoveWithRiders(movedRaw, msg.combatantId, msg.x, msg.y) : movedRaw;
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

  if (previewMover?.mountedOnId) {
    const previewMount = currentEnc.combatants.find((c) => c.id === previewMover.mountedOnId);
    if (!previewMount || previewMount.x !== msg.x || previewMount.y !== msg.y) {
      appendLog(`${previewMover.name} dismounted${previewMount ? ` from ${previewMount.name}` : ''}.`, 'info');
      const session = core.liveSessionRef?.current;
      if (!previewMover.hidden && session && session.getState().role === 'host') {
        session.broadcast({
          type: 'token_mount',
          senderId: msg.senderId,
          senderName: msg.senderName,
          combatantId: msg.combatantId,
        });
      }
    }
  }
  if (previewMover && releasedNames.length > 0) {
    appendLog(`${previewMover.name} released ${releasedNames.join(', ')} before moving (full speed).`, 'info');
  }
  if (previewMover) {
    const moveCost = previewMoveCost;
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
  if (previewMover && previewMover.x !== undefined && previewMover.y !== undefined) {
    const gridFeet = currentEnc.map?.gridFeet ?? 5;
    const pathPoints = resolveMoverPath(previewMover);
    if (pathPoints.length >= 2) {
      const oaTriggers = collectPathOaTriggers(
        previewMover,
        pathPoints,
        currentEnc.combatants,
        gridFeet
      );
      if (oaTriggers.length > 0) {
        core.setPendingOaPrompt({
          moverId: previewMover.id,
          moverName: previewMover.name,
          triggers: oaTriggers,
        });
        const names = oaTriggers
          .map((t) => {
            const attacker = currentEnc.combatants.find((c) => c.id === t.attackerId);
            return attacker && hasSentinelTrait(attacker)
              ? `${t.attackerName} [Sentinel: hit stops speed]`
              : t.attackerName;
          })
          .join(', ');
        const oaMsg = `Opportunity Attack! ${previewMover.name} left the reach of ${names}.`;
        appendLog(oaMsg, 'warn');
        pushToast(oaMsg, 'warn');
      }
    }
  }
}
