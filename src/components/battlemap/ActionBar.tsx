import { useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import type { ResolvedActivity } from '../../types/character';
import type { AbilityKey } from '../../types/core';
import type { CombatantNode } from '../../types/combat';
import { standUpBlockedReason, type ManeuverKind } from '../../engine/combat-maneuvers';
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
  onDisengageCombatant?: (combatantId?: string) => void;
  onDodgeCombatant?: (combatantId?: string) => void;
  onHelpCombatant?: (helperId?: string, targetId?: string) => void;
  onReadyCombatantAction?: (combatantId?: string, trigger?: string, description?: string) => void;
  onHideCombatant?: (combatantId?: string) => void;
  onUtilizeCombatant?: (combatantId?: string) => void;
  onEscapeGrapple?: (escapeeId: string, grapplerId?: string) => void;
  onStandUpCombatant?: (combatantId?: string) => void;
  onResolveManeuver?: (kind: ManeuverKind, targetId: string) => void;
  onAddTemplate: (kind: AoeShape, x: number, y: number, radiusFeet: number, angleDeg?: number) => void;
  onSetTargets?: (ids: string[]) => void;
  effectiveSpeedFeet?: number;
  baseSpeedFeet?: number;
  targetCoverHint?: string;
  isControlledMount?: boolean;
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
  onDisengageCombatant,
  onDodgeCombatant,
  onHelpCombatant,
  onReadyCombatantAction,
  onHideCombatant,
  onUtilizeCombatant,
  onEscapeGrapple,
  onStandUpCombatant,
  onResolveManeuver,
  onAddTemplate,
  onSetTargets,
  effectiveSpeedFeet,
  baseSpeedFeet,
  targetCoverHint,
  isControlledMount,
}: BattlemapActionBarProps) {
  const [readyOpen, setReadyOpen] = useState(false);
  const [readyTrigger, setReadyTrigger] = useState('When an enemy moves or acts');
  const [readyDescription, setReadyDescription] = useState('Readied attack or spell');
  const [groupSaveOpen, setGroupSaveOpen] = useState(false);
  const [groupSaveAbility, setGroupSaveAbility] = useState<AbilityKey>('dex');
  const [groupSaveDc, setGroupSaveDc] = useState('13');
  const [groupSaveDamage, setGroupSaveDamage] = useState('3d6');
  const [groupSaveType, setGroupSaveType] = useState('fire');

  useEffect(() => {
    if (!draftAoE || draftAoE.activity) {
      setGroupSaveOpen(false);
    }
  }, [draftAoE]);
  const [strictMountRules, setStrictMountRules] = useState(() => {
    try {
      return localStorage.getItem('dnd-forge-strict-mount-rules') === 'true';
    } catch {
      return false;
    }
  });
  const isOwnedSelectedToken = Boolean(
    selectedToken &&
      (!playerView ||
        selectedToken.id === ownedCharacterId ||
        selectedToken.characterId === ownedCharacterId)
  );
  const actionSpent = Boolean(isOwnedSelectedToken && selectedToken?.turnEconomyUsed?.action);
  const actionHint = actionSpent ? ' (Action already used this turn)' : '';
  const blockMountAction = Boolean(isControlledMount && strictMountRules);
  const mountBlockHint = blockMountAction
    ? ' (Disabled: controlled mounts can only take Dash, Disengage, or Dodge.)'
    : '';

  return (
    <div className="subpanel battlemap__action-row forge-row-between wrap gap-2">
      {showActionPicker && (
        <div className="forge-row wrap gap-2">
          {isControlledMount && (
            <>
              <span
                className="badge"
                title="Under 5e rules, a controlled mount can only take the Dash, Disengage, or Dodge action on its turn."
              >
                Controlled mount: Dash / Disengage / Dodge only
              </span>
              <button
                type="button"
                className={`pill ${strictMountRules ? 'active' : ''}`}
                aria-pressed={strictMountRules}
                title="Toggle strict enforcement to disable actions other than Dash, Disengage, and Dodge for a controlled mount"
                onClick={() =>
                  setStrictMountRules((prev) => {
                    const next = !prev;
                    try {
                      localStorage.setItem('dnd-forge-strict-mount-rules', String(next));
                    } catch {
                      // best effort
                    }
                    return next;
                  })
                }
              >
                {strictMountRules ? 'Strict ON' : 'Enforce'}
              </button>
            </>
          )}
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
                  ? ` (${act.computedAttackBonus >= 0 ? '+' : ''}${act.computedAttackBonus})`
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
              disabled={blockMountAction}
              title={blockMountAction ? `Controlled mounts can only take Dash, Disengage, or Dodge.` : undefined}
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
              className={`pill ${isOwnedSelectedToken && selectedToken?.dashed ? 'active' : ''}`}
              onClick={() =>
                onDashCombatant(
                  selectedToken && !playerView ? selectedToken.id : ownedCharacterId
                )
              }
              title={`Take the Dash action (doubles movement speed this turn)${actionHint}`}
            >
              Dash (2× Move)
            </button>
          )}
          {onDisengageCombatant && (
            <button
              type="button"
              className={`pill ${isOwnedSelectedToken && selectedToken?.disengaged ? 'active' : ''}`}
              onClick={() =>
                onDisengageCombatant(
                  selectedToken && !playerView ? selectedToken.id : ownedCharacterId
                )
              }
              title={`Take the Disengage action (no opportunity attacks until next turn, except Sentinel)${actionHint}`}
            >
              Disengage
            </button>
          )}
          {onDodgeCombatant && (
            <button
              type="button"
              className={`pill ${isOwnedSelectedToken && selectedToken?.dodging ? 'active' : ''}`}
              onClick={() =>
                onDodgeCombatant(
                  selectedToken && !playerView ? selectedToken.id : ownedCharacterId
                )
              }
              title={`Take the Dodge action (attackers have disadvantage until next turn)${actionHint}`}
            >
              Dodge
            </button>
          )}
          {onHelpCombatant && (
            <button
              type="button"
              className="pill"
              disabled={blockMountAction}
              onClick={() => {
                const actorId = selectedToken && !playerView ? selectedToken.id : ownedCharacterId;
                const targetId = selectedTargetIds.length === 1 && selectedTargetIds[0] !== actorId ? selectedTargetIds[0] : undefined;
                onHelpCombatant(actorId, targetId);
              }}
              title={`Take the Help action (grant advantage on next attack vs selected target or ally check)${actionHint}${mountBlockHint}`}
            >
              Help
            </button>
          )}
          {onReadyCombatantAction && (
            <button
              type="button"
              className={`pill ${isOwnedSelectedToken && selectedToken?.readiedAction ? 'active' : ''}`}
              disabled={blockMountAction}
              aria-expanded={readyOpen}
              onClick={() => setReadyOpen((prev) => !prev)}
              title={`Take the Ready action (prepares a Reaction until start of next turn)${actionHint}${mountBlockHint}`}
            >
              Ready
            </button>
          )}
          {onHideCombatant && (
            <button
              type="button"
              className={`pill ${isOwnedSelectedToken && selectedToken?.hidden ? 'active' : ''}`}
              disabled={blockMountAction}
              onClick={() =>
                onHideCombatant(
                  selectedToken && !playerView ? selectedToken.id : ownedCharacterId
                )
              }
              title={`Take the Hide action (Stealth vs hostile Passive Perception)${actionHint}${mountBlockHint}`}
            >
              Hide
            </button>
          )}
          {onUtilizeCombatant && (
            <button
              type="button"
              className="pill"
              disabled={blockMountAction}
              onClick={() =>
                onUtilizeCombatant(
                  selectedToken && !playerView ? selectedToken.id : ownedCharacterId
                )
              }
              title={`Take the Utilize / Use an Object action${actionHint}${mountBlockHint}`}
            >
              Utilize
            </button>
          )}
          {onEscapeGrapple &&
            selectedToken &&
            isOwnedSelectedToken &&
            selectedToken.conditions.some((c) => c.trim().toLowerCase() === 'grappled') && (
              <button
                type="button"
                className="pill"
                disabled={blockMountAction}
                onClick={() => {
                  const grapplerId =
                    selectedTargetIds.length === 1 && selectedTargetIds[0] !== selectedToken.id
                      ? selectedTargetIds[0]
                      : undefined;
                  onEscapeGrapple(selectedToken.id, grapplerId);
                }}
                title={`Spend your Action to attempt to escape the Grapple${mountBlockHint}`}
              >
                Escape Grapple
              </button>
            )}
          {selectedToken && isOwnedSelectedToken && effectiveSpeedFeet !== undefined && (() => {
            const used = selectedToken.movementUsedFeet ?? 0;
            const remaining = Math.max(0, effectiveSpeedFeet - used);
            const overBudget = used > effectiveSpeedFeet;
            return (
              <span
                className={`badge${overBudget ? ' badge-warn' : ''}`}
                title="Effective movement speed after Dash, conditions, active spell effects, and movement spent this turn"
              >
                Speed: {used > 0 ? `${remaining}/${effectiveSpeedFeet}` : effectiveSpeedFeet} ft
                {overBudget ? ' (over)' : ''}
                {baseSpeedFeet !== undefined && effectiveSpeedFeet < baseSpeedFeet
                  ? ` (base ${baseSpeedFeet})`
                  : ''}
              </span>
            );
          })()}
          {onStandUpCombatant &&
            selectedToken &&
            isOwnedSelectedToken &&
            selectedToken.conditions.some((c) => c.trim().toLowerCase() === 'prone') && (() => {
              const turnSpeed = effectiveSpeedFeet ?? 30;
              const standSpeed = selectedToken.dashed ? Math.floor(turnSpeed / 2) : turnSpeed;
              const remaining = Math.max(0, turnSpeed - (selectedToken.movementUsedFeet ?? 0));
              const blocked = standUpBlockedReason(selectedToken, standSpeed, remaining);
              return (
                <button
                  type="button"
                  className="pill"
                  disabled={Boolean(blocked)}
                  onClick={() => onStandUpCombatant(selectedToken.id)}
                  title={blocked ?? 'Stand up from Prone (costs half your movement speed)'}
                >
                  Stand Up
                </button>
              );
            })()}
          {targetCoverHint && (
            <span className="badge" title="Distance, range, and cover from the active attacker to the selected target">
              {targetCoverHint}
            </span>
          )}
          {onResolveManeuver && selectedTargetIds.length === 1 && (
            <div className="forge-row battlemap__row" role="group" aria-label="Combat maneuvers">
              <button
                type="button"
                className="pill"
                disabled={blockMountAction}
                onClick={() => onResolveManeuver('grapple', selectedTargetIds[0]!)}
                title={`Attempt to Grapple the selected target${mountBlockHint}`}
              >
                Grapple
              </button>
              <button
                type="button"
                className="pill"
                disabled={blockMountAction}
                onClick={() => onResolveManeuver('shove_prone', selectedTargetIds[0]!)}
                title={`Attempt to Shove the selected target Prone${mountBlockHint}`}
              >
                Shove (Prone)
              </button>
              <button
                type="button"
                className="pill"
                disabled={blockMountAction}
                onClick={() => onResolveManeuver('shove_push', selectedTargetIds[0]!)}
                title={`Attempt to Shove the selected target 5 ft away${mountBlockHint}`}
              >
                Shove (Push)
              </button>
            </div>
          )}
          {playerView && tokenLightSelect}
        </div>
      )}
      {readyOpen && !blockMountAction && onReadyCombatantAction && (
        <form
          className="forge-row wrap gap-2"
          aria-label="Ready action details"
          onSubmit={(e) => {
            e.preventDefault();
            const actorId = selectedToken && !playerView ? selectedToken.id : ownedCharacterId;
            onReadyCombatantAction(
              actorId,
              readyTrigger.trim() || undefined,
              readyDescription.trim() || undefined
            );
            setReadyOpen(false);
          }}
        >
          <input
            type="text"
            className="input input-compact"
            aria-label="Ready trigger"
            placeholder='Trigger (e.g. "When an enemy moves within reach")'
            value={readyTrigger}
            onChange={(e) => setReadyTrigger(e.target.value)}
          />
          <input
            type="text"
            className="input input-compact"
            aria-label="Readied action"
            placeholder='Action (e.g. "Longsword attack" or "Cast Fire Bolt")'
            value={readyDescription}
            onChange={(e) => setReadyDescription(e.target.value)}
          />
          <button type="submit" className="btn btn-primary">
            Confirm Ready
          </button>
          <button type="button" className="btn" onClick={() => setReadyOpen(false)}>
            Cancel
          </button>
        </form>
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
            <>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  onSetTargets?.(aoeHitCombatants.map((c) => c.id));
                  onAddTemplate(draftAoE.kind, draftAoE.x, draftAoE.y, draftAoE.radiusFeet, draftAoE.angleDeg);
                  setGroupSaveOpen(false);
                  setDraftAoE(null);
                }}
              >
                Target Inside ({aoeHitCombatants.length})
              </button>
              {onTriggerActivity && (
                <button
                  type="button"
                  className={`btn${groupSaveOpen ? ' btn-primary' : ''}`}
                  aria-expanded={groupSaveOpen}
                  onClick={() => setGroupSaveOpen((prev) => !prev)}
                >
                  Group Save
                </button>
              )}
            </>
          )}
          <button
            type="button"
            className="btn"
            onClick={() => {
              setGroupSaveOpen(false);
              setDraftAoE(null);
            }}
          >
            Cancel AoE
          </button>
          {groupSaveOpen && !draftAoE.activity && aoeHitCombatants.length > 0 && onTriggerActivity && (
            <form
              className="forge-row wrap gap-2"
              aria-label="Freeform AoE Group Save"
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                const hitIds = aoeHitCombatants.map((c) => c.id);
                const parsedDc = Number.parseInt(groupSaveDc, 10);
                const dc = Number.isFinite(parsedDc) ? Math.max(1, Math.min(30, parsedDc)) : 13;
                const formula = groupSaveDamage.trim();
                const dmgType = groupSaveType.trim() || 'force';
                const synthetic: ResolvedActivity = {
                  id: `aoe-save-${Date.now().toString(36)}`,
                  name: `${draftAoE.kind.toUpperCase()} AoE Save`,
                  type: 'save',
                  actionEconomy: 'free',
                  saveAbility: groupSaveAbility,
                  ...(formula ? { damageFormula: formula, damageType: dmgType } : {}),
                  parentItemId: 'battlemap-aoe',
                  parentItemName: 'Battlemap AoE',
                  concentration: false,
                  computedAttackBonus: null,
                  computedSaveDc: dc,
                  computedDamage: formula || null,
                };
                onAddTemplate(draftAoE.kind, draftAoE.x, draftAoE.y, draftAoE.radiusFeet, draftAoE.angleDeg);
                onSetTargets?.(hitIds);
                onTriggerActivity(synthetic, undefined, false, hitIds);
                setGroupSaveOpen(false);
                setDraftAoE(null);
              }}
            >
              <select
                aria-label="Save ability"
                className="input input-compact"
                value={groupSaveAbility}
                onChange={(e) => setGroupSaveAbility(e.target.value as AbilityKey)}
              >
                <option value="str">STR</option>
                <option value="dex">DEX</option>
                <option value="con">CON</option>
                <option value="int">INT</option>
                <option value="wis">WIS</option>
                <option value="cha">CHA</option>
              </select>
              <input
                type="number"
                min={1}
                max={30}
                className="input input-compact"
                aria-label="Save DC"
                value={groupSaveDc}
                onChange={(e) => setGroupSaveDc(e.target.value)}
              />
              <input
                type="text"
                className="input input-compact"
                aria-label="Damage formula"
                placeholder="e.g. 3d6 (optional)"
                value={groupSaveDamage}
                onChange={(e) => setGroupSaveDamage(e.target.value)}
              />
              <input
                type="text"
                className="input input-compact"
                aria-label="Damage type"
                placeholder="fire"
                value={groupSaveType}
                onChange={(e) => setGroupSaveType(e.target.value)}
              />
              <button type="submit" className="btn btn-primary">
                Roll Save ({aoeHitCombatants.length})
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
