import { effectiveSpeedFeet } from '../../engine/combat-maneuvers';
import {
  canBreatheUnderwater,
  computeMountFallSaveDc,
  evaluateSqueezing,
  hasCombatantSwimSpeed,
  isMountAtFallRisk,
  isTokenAtFallRisk,
  isTokenInWater,
} from '../../engine/environment-rules';
import { collectPathOaTriggers, hasSentinelTrait, type OpportunityAttackTrigger } from '../../engine/opportunity-attack';
import type { CombatReactionEvent, ReactionPrompt } from '../../engine/reactions';
import { computeMoveCostFeet } from '../../engine/vtt-aoe';
import type { CombatEncounterState } from '../../types/combat';

export interface OaPromptState {
  moverId: string;
  moverName: string;
  triggers: OpportunityAttackTrigger[];
}

export interface SentinelPromptState {
  attackerId: string;
  attackerName: string;
  targetName: string;
  triggers: OpportunityAttackTrigger[];
}

export interface RepeatSavePromptState {
  id: string;
  combatantId: string;
  combatantName: string;
  effectId: string;
  effectName: string;
  conditions: string[];
  ability: string;
  dc: number;
  when: 'start' | 'end';
  spell?: boolean;
}

export interface ReactionPromptState {
  combatantId: string;
  combatantName: string;
  event: CombatReactionEvent;
  prompts: ReactionPrompt[];
}

interface BattlemapPromptsProps {
  encounter: CombatEncounterState;
  playerView: boolean;
  selectedTokenId: string | null;
  releaseBeforeMoveId: string | null;
  setReleaseBeforeMoveId: (next: string | null | ((prev: string | null) => string | null)) => void;
  oaPrompt: OaPromptState | null;
  setOaPrompt: (next: OaPromptState | null | ((prev: OaPromptState | null) => OaPromptState | null)) => void;
  pendingSentinelPrompt?: SentinelPromptState | null;
  onClearSentinelPrompt?: (attackerId?: string) => void;
  pendingReactionPrompt?: ReactionPromptState | null;
  onClearReactionPrompt?: () => void;
  pendingRepeatSavePrompts?: RepeatSavePromptState[];
  onResolveRepeatSavePrompt?: (promptId: string, outcome?: 'roll' | 'pass' | 'fail') => void;
  onClearRepeatSavePrompt?: (promptId?: string) => void;
  onResolveOpportunityAttack?: (attackerId: string, targetId?: string, didHit?: boolean) => void;
  onToggleCombatantEconomy?: (combatantId: string, slot: 'action' | 'bonus_action' | 'reaction' | 'free' | 'special') => void;
  onReleaseGrapple?: (grapplerId: string, captiveId?: string) => void;
  onFallToken?: (combatantId: string) => void;
  onLandToken?: (combatantId: string) => void;
  onDismountToken?: (combatantId: string) => void;
  onResolveForcedDismountSave?: (combatantId: string) => void;
  onAdjustTokenHp?: (combatantId: string, delta: number) => void;
}

/** Opportunity Attack, Sentinel Reaction, Repeat Save, and Grapple Release banners shown above the battlemap grid. */
export function BattlemapPrompts({
  encounter,
  playerView,
  selectedTokenId,
  releaseBeforeMoveId,
  setReleaseBeforeMoveId,
  oaPrompt,
  setOaPrompt,
  pendingSentinelPrompt,
  onClearSentinelPrompt,
  pendingReactionPrompt,
  onClearReactionPrompt,
  pendingRepeatSavePrompts = [],
  onResolveRepeatSavePrompt,
  onClearRepeatSavePrompt,
  onResolveOpportunityAttack,
  onToggleCombatantEconomy,
  onReleaseGrapple,
  onFallToken,
  onLandToken,
  onDismountToken,
  onResolveForcedDismountSave,
  onAdjustTokenHp,
}: BattlemapPromptsProps) {
  return (
    <>
      {pendingReactionPrompt && pendingReactionPrompt.prompts.length > 0 && (() => {
        const actor = encounter.combatants.find((c) => c.id === pendingReactionPrompt.combatantId);
        const reactionSpent = Boolean(actor?.turnEconomyUsed?.reaction);
        const eventLabel = pendingReactionPrompt.event.replace(/_/g, ' ');
        return (
          <div className="subpanel forge-row-between wrap gap-2" role="alert">
            <span className="text-sm">
              Reaction Trigger ({eventLabel}): <strong>{pendingReactionPrompt.combatantName}</strong>{' '}
              {pendingReactionPrompt.prompts.map((p) => p.activity.name).join(', ')}
            </span>
            <div className="forge-row gap-2 wrap">
              {onToggleCombatantEconomy && pendingReactionPrompt.prompts.map((p) => (
                <button
                  key={p.activity.id}
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={reactionSpent}
                  title={reactionSpent ? `${pendingReactionPrompt.combatantName}'s reaction is already spent` : p.hint}
                  onClick={() => {
                    if (!reactionSpent) {
                      onToggleCombatantEconomy(pendingReactionPrompt.combatantId, 'reaction');
                      onClearReactionPrompt?.();
                    }
                  }}
                >
                  Use {p.activity.name}
                </button>
              ))}
              {onClearReactionPrompt && (
                <button type="button" className="btn btn-sm" onClick={onClearReactionPrompt}>
                  Dismiss
                </button>
              )}
            </div>
          </div>
        );
      })()}
      {oaPrompt && oaPrompt.triggers.length > 0 && (
        <div className="subpanel forge-row-between wrap gap-2" role="alert">
          <span className="badge">
            Opportunity Attack: <strong>{oaPrompt.moverName}</strong> left reach of{' '}
            {oaPrompt.triggers.map((t) => t.attackerName).join(', ')}
          </span>
          <div className="forge-row wrap gap-2">
            {(onResolveOpportunityAttack || onToggleCombatantEconomy) &&
              oaPrompt.triggers.map((t) => {
                const attackerNode = encounter.combatants.find((c) => c.id === t.attackerId);
                const isSentinel = Boolean(attackerNode && hasSentinelTrait(attackerNode));
                const clearTrigger = () =>
                  setOaPrompt((prev) => {
                    if (!prev) return null;
                    const remaining = prev.triggers.filter((x) => x.attackerId !== t.attackerId);
                    return remaining.length > 0 ? { ...prev, triggers: remaining } : null;
                  });
                if (onResolveOpportunityAttack && isSentinel) {
                  return (
                    <div key={t.attackerId} className="forge-row gap-1">
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          onResolveOpportunityAttack(t.attackerId, oaPrompt.moverId, true);
                          clearTrigger();
                        }}
                      >
                        {t.attackerName} OA Hit (Stop)
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          onResolveOpportunityAttack(t.attackerId, oaPrompt.moverId, false);
                          clearTrigger();
                        }}
                      >
                        {t.attackerName} OA Miss
                      </button>
                    </div>
                  );
                }
                return (
                  <button
                    key={t.attackerId}
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      if (onResolveOpportunityAttack) {
                        onResolveOpportunityAttack(t.attackerId, oaPrompt.moverId, true);
                      } else {
                        onToggleCombatantEconomy?.(t.attackerId, 'reaction');
                      }
                      clearTrigger();
                    }}
                  >
                    Use {t.attackerName} OA
                  </button>
                );
              })}
            <button type="button" className="btn btn-sm" onClick={() => setOaPrompt(null)}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {pendingSentinelPrompt && pendingSentinelPrompt.triggers.length > 0 && (
        <div className="subpanel forge-row-between wrap gap-2">
          <span className="badge" role="alert">
            Sentinel Reaction: <strong>{pendingSentinelPrompt.attackerName}</strong> attacked{' '}
            <strong>{pendingSentinelPrompt.targetName}</strong> within 5 ft of{' '}
            {pendingSentinelPrompt.triggers.map((t) => t.attackerName).join(', ')}
          </span>
          <div className="forge-row wrap gap-2">
            {onToggleCombatantEconomy &&
              pendingSentinelPrompt.triggers.map((t) => {
                const ally = encounter.combatants.find((c) => c.id === t.attackerId);
                const reactionSpent = Boolean(ally?.turnEconomyUsed?.reaction);
                return (
                  <button
                    key={t.attackerId}
                    type="button"
                    className="btn btn-sm"
                    disabled={reactionSpent}
                    title={reactionSpent ? `${t.attackerName}'s reaction is already spent` : undefined}
                    onClick={() => {
                      if (!reactionSpent) {
                        onToggleCombatantEconomy(t.attackerId, 'reaction');
                      }
                      onClearSentinelPrompt?.(t.attackerId);
                    }}
                  >
                    Use {t.attackerName} Reaction
                  </button>
                );
              })}
            <button type="button" className="btn btn-sm" onClick={() => onClearSentinelPrompt?.()}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {selectedTokenId && (() => {
        const captives = encounter.combatants.filter(
          (c) => c.grappledById === selectedTokenId && c.hp.current > 0
        );
        if (captives.length === 0) return null;
        return (
          <div className="subpanel forge-row-between wrap gap-2">
            <span className="badge">
              {releaseBeforeMoveId === selectedTokenId
                ? 'Next move releases grapple (full speed)'
                : 'Next move drags grappled target (half speed — or Alt-drag to release)'}
            </span>
            <div className="forge-row wrap gap-2">
              {onReleaseGrapple &&
                !playerView &&
                captives.map((captive) => (
                  <button
                    key={captive.id}
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onReleaseGrapple(selectedTokenId, captive.id)}
                    title={`Release grapple on ${captive.name} without moving`}
                  >
                    Release {captive.name}
                  </button>
                ))}
              <button
                type="button"
                className={`btn btn-sm ${releaseBeforeMoveId === selectedTokenId ? 'btn-primary' : ''}`}
                aria-pressed={releaseBeforeMoveId === selectedTokenId}
                onClick={() =>
                  setReleaseBeforeMoveId((prev) => (prev === selectedTokenId ? null : selectedTokenId))
                }
              >
                {releaseBeforeMoveId === selectedTokenId ? 'Cancel Release' : 'Release Before Move'}
              </button>
            </div>
          </div>
        );
      })()}

      {onFallToken && !playerView && (() => {
        const atRisk = encounter.combatants.filter((c) => isTokenAtFallRisk(c, encounter.activeEffects));
        if (atRisk.length === 0) return null;
        return (
          <div className="subpanel forge-row-between wrap gap-2">
            <span className="badge" role="alert">
              Flying token may fall:{' '}
              {atRisk.map((c) => `${c.name} (${c.elevationFeet} ft)`).join(', ')}
            </span>
            <div className="forge-row wrap gap-2">
              {atRisk.map((c) => (
                <div key={c.id} className="forge-row gap-1">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onFallToken(c.id)}
                  >
                    Fall {c.name} ({c.elevationFeet} ft)
                  </button>
                  {onLandToken && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-label={`Land ${c.name} safely at 0 ft (0 damage)`}
                      onClick={() => onLandToken(c.id)}
                      title={`Safely land ${c.name} at 0 ft (0 damage)`}
                    >
                      Land (0 dmg)
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {!playerView && (() => {
        const ridersAtRisk = encounter.combatants.flatMap((rider) => {
          if (!rider.mountedOnId) return [];
          const mount = encounter.combatants.find((c) => c.id === rider.mountedOnId);
          return mount && isMountAtFallRisk(mount) ? [{ rider, mount }] : [];
        });
        if (ridersAtRisk.length === 0) return null;
        const dc = computeMountFallSaveDc();
        return (
          <div className="subpanel forge-row-between wrap gap-2">
            <span className="badge" role="alert">
              Forced dismount (DC {dc} DEX save or fall prone):{' '}
              {ridersAtRisk.map(({ rider, mount }) => `${rider.name} (on ${mount.name})`).join(', ')}
            </span>
            {(onResolveForcedDismountSave || onDismountToken) && (
              <div className="forge-row wrap gap-2">
                {ridersAtRisk.map(({ rider }) => (
                  <div key={rider.id} className="forge-row gap-1">
                    {onResolveForcedDismountSave && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onResolveForcedDismountSave(rider.id)}
                        title={`Roll DC ${dc} DEX save for ${rider.name}: dismount safely on success or fall Prone on failure`}
                      >
                        Save {rider.name} (DC {dc})
                      </button>
                    )}
                    {onDismountToken && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onDismountToken(rider.id)}
                      >
                        Dismount {rider.name}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {onAdjustTokenHp && !playerView && (() => {
        const suffocating = encounter.combatants.filter(
          (c) =>
            !c.hidden &&
            c.hp.current > 0 &&
            c.chokeRoundsRemaining === 0 &&
            isTokenInWater(c, encounter.map?.terrainCells) &&
            !canBreatheUnderwater(c)
        );
        if (suffocating.length === 0) return null;
        return (
          <div className="subpanel forge-row-between wrap gap-2">
            <span className="badge" role="alert">
              Suffocating (0 choking rounds left — drops to 0 HP):{' '}
              {suffocating.map((c) => c.name).join(', ')}
            </span>
            <div className="forge-row wrap gap-2">
              {suffocating.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onAdjustTokenHp(c.id, -(c.hp.current + (c.hp.temp ?? 0)))}
                  title={`Set ${c.name} to 0 HP due to suffocation`}
                >
                  Drop {c.name} to 0 HP
                </button>
              ))}
            </div>
          </div>
        );
      })()}
      {!playerView && (() => {
        const visibleRepeatSavePrompts = pendingRepeatSavePrompts.filter(
          (p) =>
            encounter.combatants.some((c) => c.id === p.combatantId) &&
            encounter.activeEffects.some(
              (e) => e.id === p.effectId && e.targetCombatantId === p.combatantId && e.repeatSave
            )
        );
        if (visibleRepeatSavePrompts.length === 0) return null;
        return (
        <div className="subpanel forge-row-between wrap gap-2" role="alert">
          <span className="badge">
            Condition save{visibleRepeatSavePrompts.length > 1 ? 's' : ''}:{' '}
            {visibleRepeatSavePrompts
              .map((p) => `${p.combatantName} — ${p.effectName} (DC ${p.dc} ${p.ability.toUpperCase()}, ${p.when} of turn)`)
              .join(' · ')}
          </span>
          <div className="forge-row wrap gap-2">
            {visibleRepeatSavePrompts.map((p) => (
              <div key={p.id} className="forge-row gap-1">
                {onResolveRepeatSavePrompt && (
                  <>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onResolveRepeatSavePrompt(p.id, 'roll')}
                      title={`Roll ${p.ability.toUpperCase()} save (DC ${p.dc}) for ${p.combatantName} against ${p.effectName}`}
                    >
                      Roll {p.combatantName}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onResolveRepeatSavePrompt(p.id, 'pass')}
                      title={`Mark ${p.combatantName}'s save against ${p.effectName} as passed`}
                    >
                      Pass
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onResolveRepeatSavePrompt(p.id, 'fail')}
                      title={`Mark ${p.combatantName}'s save against ${p.effectName} as failed`}
                    >
                      Fail
                    </button>
                  </>
                )}
                {onClearRepeatSavePrompt && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onClearRepeatSavePrompt(p.id)}
                  >
                    Dismiss
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
        );
      })()}
    </>
  );
}

interface BattlemapDragReadoutProps {
  encounter: CombatEncounterState;
  dragPreview: { id: string; x: number; y: number; origX: number; origY: number };
  waypoints?: ReadonlyArray<{ x: number; y: number }>;
  isGroupDrag?: boolean;
  gridFeet: number;
  ownedCharacterId?: string;
  activeCharSpeedFeet: number;
  releaseBeforeMoveId: string | null;
}

/** Status bar below the map showing projected movement cost and OA threats while dragging a token. */
export function BattlemapDragReadout({
  encounter,
  dragPreview,
  waypoints = [],
  isGroupDrag = false,
  gridFeet,
  ownedCharacterId,
  activeCharSpeedFeet,
  releaseBeforeMoveId,
}: BattlemapDragReadoutProps) {
  const mover = encounter.combatants.find((c) => c.id === dragPreview.id);
  if (!mover) return null;
  const pathPoints = [
    { x: dragPreview.origX, y: dragPreview.origY },
    ...waypoints,
    { x: dragPreview.x, y: dragPreview.y },
  ];
  let totalCostFeet = 0;
  let totalDifficultSquares = 0;
  const hasSwimSpeed = hasCombatantSwimSpeed(mover, encounter.activeEffects);
  const squeezing = evaluateSqueezing(mover).active;
  for (let i = 0; i + 1 < pathPoints.length; i++) {
    const leg = computeMoveCostFeet(
      pathPoints[i]!,
      pathPoints[i + 1]!,
      encounter.map?.terrainCells ?? [],
      gridFeet,
      mover.elevationFeet ?? 0,
      hasSwimSpeed,
      squeezing
    );
    totalCostFeet += leg.costFeet;
    totalDifficultSquares += leg.difficultSquares;
  }
  const oaTriggers = isGroupDrag
    ? []
    : collectPathOaTriggers(mover, pathPoints, encounter.combatants, gridFeet);
  const oaNames = oaTriggers.map((t) => {
    const attacker = encounter.combatants.find((c) => c.id === t.attackerId);
    return attacker && hasSentinelTrait(attacker) ? `${t.attackerName} [Sentinel]` : t.attackerName;
  });
  const rawSpeed =
    mover.speedFeet ??
    (mover.id === ownedCharacterId || mover.characterId === ownedCharacterId
      ? activeCharSpeedFeet
      : 30);
  const baseSpeed =
    effectiveSpeedFeet(mover, rawSpeed, encounter.activeEffects) * (mover.dashed ? 2 : 1);
  const isDragging =
    releaseBeforeMoveId !== dragPreview.id &&
    encounter.combatants.some((c) => c.grappledById === dragPreview.id && c.hp.current > 0);
  const usedSoFar = mover.movementUsedFeet ?? 0;
  const projectedTotal = usedSoFar + totalCostFeet;
  const budget = isDragging ? Math.floor(baseSpeed / 2) : baseSpeed;
  const overBudget = projectedTotal > budget;
  const carriedRiders = encounter.combatants.filter((c) => c.mountedOnId === mover.id);
  const soloMount = mover.mountedOnId
    ? encounter.combatants.find((c) => c.id === mover.mountedOnId)
    : undefined;
  const willAutoDismount = Boolean(
    mover.mountedOnId &&
      (!soloMount || soloMount.x !== dragPreview.x || soloMount.y !== dragPreview.y)
  );
  const hasWarning = overBudget || oaNames.length > 0 || willAutoDismount;
  return (
    <div className="subpanel forge-row-between wrap gap-2" role="status">
      <span className={`badge${hasWarning ? ' badge-warn' : ''}`}>
        <strong>{mover.name}</strong>: {usedSoFar > 0 ? `${projectedTotal} (${totalCostFeet}+${usedSoFar})` : totalCostFeet} / {budget} ft
        {waypoints.length > 0
          ? waypoints.length >= 18
            ? ' [18/18 max]'
            : ` [${waypoints.length} waypoint${waypoints.length === 1 ? '' : 's'}]`
          : ''}
        {isDragging ? ' [dragging]' : ''}
        {totalDifficultSquares > 0 ? ` [${totalDifficultSquares} difficult]` : ''}
        {overBudget ? ' — exceeds speed' : ''}
        {carriedRiders.length > 0 ? ` • Carrying ${carriedRiders.map((r) => r.name).join(', ')}` : ''}
        {willAutoDismount ? ' • Solo drag will dismount' : ''}
        {oaNames.length > 0 ? ` • OA: ${oaNames.join(', ')}` : ''}
      </span>
      <span className="muted-label text-xs">
        {isGroupDrag
          ? 'Group drag (waypoints off) · Esc: cancel'
          : 'Space: drop waypoint · Backspace: undo · Esc: cancel'}
      </span>
    </div>
  );
}
