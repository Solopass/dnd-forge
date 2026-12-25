import type { Dispatch, ReactNode, SetStateAction } from 'react';
import type { ResolvedActivity } from '../../types/character';
import type { CombatantNode } from '../../types/combat';
import type { ManeuverKind } from '../../engine/combat-maneuvers';
import { parseAoeFromActivity, type AoeShape } from '../../engine/vtt-aoe';
import type { DraftAoE } from './battlemapUtils';

interface BattlemapActionBarProps {
  showActionPicker: boolean;
  playerView: boolean;
  resolvedActions: ResolvedActivity[];
  selectedAction: ResolvedActivity | null;
  selectedTargetIds: string[];
  selectedToken: CombatantNode | null;
  ownedCharacterId?: string;
  draftAoE: DraftAoE | null;
  aoeHitCombatants: CombatantNode[];
  tokenLightSelect: ReactNode;
  aoeStart: (kind: AoeShape) => { x: number; y: number; angleDeg: number };
  setSelectedActionId: (id: string) => void;
  setDraftAoE: Dispatch<SetStateAction<DraftAoE | null>>;
  onTriggerActivity?: (activity: ResolvedActivity, slotLevel?: number, useSpellSlot?: boolean, overrideTargetIds?: string[]) => void;
  onDashCombatant?: (combatantId?: string) => void;
  onResolveManeuver?: (kind: ManeuverKind, targetId: string) => void;
  onAddTemplate: (kind: AoeShape, x: number, y: number, radiusFeet: number, angleDeg?: number) => void;
  onSetTargets?: (ids: string[]) => void;
}

export function BattlemapActionBar({
  showActionPicker,
  playerView,
  resolvedActions,
  selectedAction,
  selectedTargetIds,
  selectedToken,
  ownedCharacterId,
  draftAoE,
  aoeHitCombatants,
  tokenLightSelect,
  aoeStart,
  setSelectedActionId,
  setDraftAoE,
  onTriggerActivity,
  onDashCombatant,
  onResolveManeuver,
  onAddTemplate,
  onSetTargets,
}: BattlemapActionBarProps) {
  return (
    <div className="subpanel battlemap__action-row forge-row-between wrap gap-2">
      {showActionPicker && (
        <div className="forge-row wrap gap-2">
          <select
            aria-label="Choose attack or spell on battlemap"
            className="forge-input battlemap__input"
            value={selectedAction?.id ?? ''}
            onChange={(e) => {
              const nextId = e.target.value;
              setSelectedActionId(nextId);
              const act = resolvedActions.find((a) => a.id === nextId);
              const aoe = act ? parseAoeFromActivity(act) : null;
              if (act && aoe) {
                setDraftAoE({
                  kind: aoe.kind,
                  radiusFeet: aoe.radiusFeet,
                  ...aoeStart(aoe.kind),
                  activity: act,
                });
              } else {
                setDraftAoE(null);
              }
            }}
          >
            {resolvedActions.map((act) => (
              <option key={act.id} value={act.id}>
                {act.name}
                {act.computedAttackBonus !== null
                  ? ` (+${act.computedAttackBonus})`
                  : act.computedSaveDc !== null
                    ? ` (DC ${act.computedSaveDc})`
                    : ''}
              </option>
            ))}
          </select>
          {selectedAction && !draftAoE && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                const aoe = parseAoeFromActivity(selectedAction);
                if (aoe) {
                  setDraftAoE({
                    kind: aoe.kind,
                    radiusFeet: aoe.radiusFeet,
                    ...aoeStart(aoe.kind),
                    activity: selectedAction,
                  });
                  return;
                }
                onTriggerActivity?.(selectedAction);
              }}
            >
              {parseAoeFromActivity(selectedAction)
                ? 'Place AoE'
                : selectedTargetIds.length > 0
                  ? `Attack / Cast (${selectedTargetIds.length})`
                  : 'Use / Cast'}
            </button>
          )}
          {onDashCombatant && (
            <button
              type="button"
              className="pill"
              onClick={() =>
                onDashCombatant(
                  selectedToken && !playerView ? selectedToken.id : ownedCharacterId
                )
              }
              title="Take the Dash action (doubles movement speed this turn)"
            >
              Dash (2× Move)
            </button>
          )}
          {onResolveManeuver && selectedTargetIds.length === 1 && (
            <div className="forge-row battlemap__row" role="group" aria-label="Combat maneuvers">
              <button
                type="button"
                className="pill"
                onClick={() => onResolveManeuver('grapple', selectedTargetIds[0]!)}
                title="Attempt to Grapple the selected target"
              >
                Grapple
              </button>
              <button
                type="button"
                className="pill"
                onClick={() => onResolveManeuver('shove_prone', selectedTargetIds[0]!)}
                title="Attempt to Shove the selected target Prone"
              >
                Shove (Prone)
              </button>
              <button
                type="button"
                className="pill"
                onClick={() => onResolveManeuver('shove_push', selectedTargetIds[0]!)}
                title="Attempt to Shove the selected target 5 ft away"
              >
                Shove (Push)
              </button>
            </div>
          )}
          {playerView && tokenLightSelect}
        </div>
      )}
      {draftAoE && (
        <div className="forge-row wrap gap-2">
          <span className="badge tabular">
            {draftAoE.kind.toUpperCase()} {draftAoE.radiusFeet}ft • Hits {aoeHitCombatants.length}
            {aoeHitCombatants.length > 0
              ? `: ${aoeHitCombatants.map((c) => c.name).join(', ')}`
              : ''}
          </span>
          {(draftAoE.kind === 'cone' || draftAoE.kind === 'line') && (
            <button
              type="button"
              className="btn"
              onClick={() =>
                setDraftAoE((prev) =>
                  prev ? { ...prev, angleDeg: (prev.angleDeg + 45) % 360 } : null
                )
              }
            >
              ↻ 45°
            </button>
          )}
          {draftAoE.activity && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                const hitIds = aoeHitCombatants.map((c) => c.id);
                onAddTemplate(draftAoE.kind, draftAoE.x, draftAoE.y, draftAoE.radiusFeet, draftAoE.angleDeg);
                if (hitIds.length > 0) {
                  onSetTargets?.(hitIds);
                }
                onTriggerActivity?.(draftAoE.activity!, undefined, false, hitIds);
                setDraftAoE(null);
              }}
            >
              Apply AoE ({aoeHitCombatants.length})
            </button>
          )}
          {!draftAoE.activity && aoeHitCombatants.length > 0 && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                onSetTargets?.(aoeHitCombatants.map((c) => c.id));
                onAddTemplate(draftAoE.kind, draftAoE.x, draftAoE.y, draftAoE.radiusFeet, draftAoE.angleDeg);
                setDraftAoE(null);
              }}
            >
              Target Inside ({aoeHitCombatants.length})
            </button>
          )}
          <button type="button" className="btn" onClick={() => setDraftAoE(null)}>
            Cancel AoE
          </button>
        </div>
      )}
    </div>
  );
}
