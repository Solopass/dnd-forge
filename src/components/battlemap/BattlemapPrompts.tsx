import { effectiveSpeedFeet } from '../../engine/combat-maneuvers';
import { hasSentinelTrait, type OpportunityAttackTrigger } from '../../engine/opportunity-attack';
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
  onResolveOpportunityAttack?: (attackerId: string, targetId?: string, didHit?: boolean) => void;
  onToggleCombatantEconomy?: (combatantId: string, slot: 'action' | 'bonus_action' | 'reaction' | 'free' | 'special') => void;
  onReleaseGrapple?: (grapplerId: string, captiveId?: string) => void;
}

/** Opportunity Attack, Sentinel Reaction, and Grapple Release banners shown above the battlemap grid. */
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
  onResolveOpportunityAttack,
  onToggleCombatantEconomy,
  onReleaseGrapple,
}: BattlemapPromptsProps) {
  return (
    <>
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
        <div className="subpanel forge-row-between wrap gap-2" role="alert">
          <span className="badge">
            Sentinel Reaction: <strong>{pendingSentinelPrompt.attackerName}</strong> attacked{' '}
            <strong>{pendingSentinelPrompt.targetName}</strong> within 5 ft of{' '}
            {pendingSentinelPrompt.triggers.map((t) => t.attackerName).join(', ')}
          </span>
          <div className="forge-row wrap gap-2">
            {onToggleCombatantEconomy &&
              pendingSentinelPrompt.triggers.map((t) => (
                <button
                  key={t.attackerId}
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    const ally = encounter.combatants.find((c) => c.id === t.attackerId);
                    if (!ally?.turnEconomyUsed?.reaction) {
                      onToggleCombatantEconomy(t.attackerId, 'reaction');
                    }
                    onClearSentinelPrompt?.(t.attackerId);
                  }}
                >
                  Use {t.attackerName} Reaction
                </button>
              ))}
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
    </>
  );
}

interface BattlemapDragReadoutProps {
  encounter: CombatEncounterState;
  dragPreview: { id: string; x: number; y: number; origX: number; origY: number };
  gridFeet: number;
  ownedCharacterId?: string;
  activeCharSpeedFeet: number;
  releaseBeforeMoveId: string | null;
}

/** Status bar below the map showing projected movement cost while dragging a token. */
export function BattlemapDragReadout({
  encounter,
  dragPreview,
  gridFeet,
  ownedCharacterId,
  activeCharSpeedFeet,
  releaseBeforeMoveId,
}: BattlemapDragReadoutProps) {
  const mover = encounter.combatants.find((c) => c.id === dragPreview.id);
  if (!mover) return null;
  const moveCost = computeMoveCostFeet(
    { x: dragPreview.origX, y: dragPreview.origY },
    { x: dragPreview.x, y: dragPreview.y },
    encounter.map?.terrainCells ?? [],
    gridFeet,
    mover.elevationFeet ?? 0
  );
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
  const projectedTotal = usedSoFar + moveCost.costFeet;
  const budget = isDragging ? Math.floor(baseSpeed / 2) : baseSpeed;
  const overBudget = projectedTotal > budget;
  return (
    <div className="subpanel forge-row-between wrap gap-2" role="status">
      <span className={`badge${overBudget ? ' badge-warn' : ''}`}>
        <strong>{mover.name}</strong>: {usedSoFar > 0 ? `${projectedTotal} (${moveCost.costFeet}+${usedSoFar})` : moveCost.costFeet} / {budget} ft
        {isDragging ? ' [dragging]' : ''}
        {moveCost.difficultSquares > 0 ? ` [${moveCost.difficultSquares} difficult]` : ''}
        {overBudget ? ' — exceeds speed' : ''}
      </span>
    </div>
  );
}
