import { useState } from 'react';
import { formatMultiattackSteps, multiattackOf } from '../../engine/multiattack';
import { CONDITION_RULES } from '../../engine/conditions';
import { getQualitativeHealthLabel } from '../../engine/dm-tools';
import type { CombatantNode } from '../../types/combat';
import type { Activity, CreatureSize, MultiattackStep } from '../../types/compendium';
import { ActionEconomy, STANDARD_CONDITIONS } from '../../types/core';
import { handleContextMenuKey, useContextMenu } from '../ContextMenuProvider';
import { buildCombatantMenuItems } from '../context-menus/combatantMenu';

function getCombatHpClass(current: number, max: number): string {
  if (max <= 0) return 'hp-low';
  const ratio = current / max;
  if (ratio > 0.5) return 'hp-high';
  if (ratio > 0.25) return 'hp-mid';
  return 'hp-low';
}

interface CombatantRowCardProps {
  node: CombatantNode;
  isActive: boolean;
  isExpanded: boolean;
  playerView: boolean;
  isPlayerRole: boolean;
  editableCombatantId?: string | null;
  selectedTargetIds: string[];
  hpDeltaValue: string;
  onHpDeltaChange: (value: string) => void;
  onApplyDelta: (sign: 1 | -1) => void;
  onToggleExpanded: () => void;
  onToggleTarget: (id: string) => void;
  onInspectCombatant: (id: string) => void;
  onToggleCombatantHidden: (id: string) => void;
  onSetCombatantSize: (id: string, size: CreatureSize) => void;
  onAdjustLegendary: (id: string, delta: number) => void;
  onAdjustLegendaryResistances?: (id: string, delta: number) => void;
  onUseLegendaryResistance?: (id: string) => boolean;
  onToggleOrRollRecharge: (id: string, abilityName: string) => void;
  onAdjustCombatantHp: (id: string, delta: number) => void;
  onSetCombatantInitiative: (id: string, initiative: number) => void;
  onMoveCombatantOrder?: (id: string, delta: -1 | 1) => void;
  onToggleCombatantCondition: (id: string, condition: string) => void;
  onToggleCombatantEconomy: (id: string, economy: ActionEconomy) => void;
  onRemoveCombatant: (id: string) => void;
  onTriggerCombatantActivity: (combatantName: string, act: Activity, targetIds?: string[]) => void;
  onTargetAttack: (attackerName: string, targetIds: string[], act: Activity) => void;
  onTriggerMultiattack?: (attackerName: string, targetIds: string[], steps: readonly MultiattackStep[], actions: readonly Activity[]) => void;
  onTargetSave: (attackerName: string, targetIds: string[], act: Activity) => void;
  mobCond: string;
  onMobCondChange: (value: string) => void;
}

/** One combatant in the encounter drawer: compact row when collapsed, full controls when expanded. */
export function CombatantRowCard({
  node,
  isActive,
  isExpanded,
  playerView,
  isPlayerRole,
  editableCombatantId,
  selectedTargetIds,
  hpDeltaValue,
  onHpDeltaChange,
  onApplyDelta,
  onToggleExpanded,
  onToggleTarget,
  onInspectCombatant,
  onToggleCombatantHidden,
  onSetCombatantSize,
  onAdjustLegendary,
  onAdjustLegendaryResistances,
  onUseLegendaryResistance,
  onToggleOrRollRecharge,
  onAdjustCombatantHp,
  onSetCombatantInitiative,
  onMoveCombatantOrder,
  onToggleCombatantCondition,
  onToggleCombatantEconomy,
  onRemoveCombatant,
  onTriggerCombatantActivity,
  onTargetAttack,
  onTriggerMultiattack,
  onTargetSave,
  mobCond,
  onMobCondChange,
}: CombatantRowCardProps) {
  const contextMenu = useContextMenu();
  const [maPickerId, setMaPickerId] = useState<string | null>(null);
  const isDown = node.hp.current <= 0;
  const hpPct = node.hp.max > 0 ? Math.max(0, Math.min(100, (node.hp.current / node.hp.max) * 100)) : 0;
  const hideHp = playerView && node.kind !== 'pc';
  const readOnly = hideHp || (editableCombatantId !== undefined && node.id !== editableCombatantId && node.characterId !== editableCombatantId);
  const targeted = selectedTargetIds.includes(node.id);
  const rowMenuItems = () =>
    buildCombatantMenuItems({
      node,
      targeted,
      hideHp,
      readOnly,
      isDm: !isPlayerRole && !playerView,
      onToggleTarget,
      onInspect: onInspectCombatant,
      onAdjustHp: onAdjustCombatantHp,
      onToggleCondition: onToggleCombatantCondition,
      onSetSize: onSetCombatantSize,
      onToggleHidden: onToggleCombatantHidden,
      onRemove: onRemoveCombatant,
      isExpanded,
      onToggleExpanded,
      onMoveOrder: onMoveCombatantOrder,
    });

  if (!isExpanded) {
    // one compact row: the active combatant and the one you click show the full card below
    return (
      <div
        className={`card combatant-row ${isActive ? 'combatant-active' : ''} ${isDown ? 'combatant-row--down' : ''} ${node.hidden ? 'combatant-row--hidden' : ''} ${node.ownerId ? 'combatant-row--owned' : ''}`}
        data-combatant-row={node.id}
        onClick={onToggleExpanded}
        onContextMenu={(e) => contextMenu.openFromEvent(e, `${node.name} actions`, rowMenuItems())}
        onKeyDown={(e) => handleContextMenuKey(e, contextMenu, `${node.name} actions`, rowMenuItems)}
      >
        <input
          aria-label={`${node.name} initiative`}
          type="number"
          value={node.initiative}
          disabled={readOnly}
          title="Initiative"
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            const val = Number.parseInt(e.target.value, 10);
            if (!Number.isNaN(val)) onSetCombatantInitiative(node.id, val);
          }}
          className="forge-input tabular combatant-row__init"
        />
        <span className="combatant-row__name" title={node.name}>
          {node.ownerId ? '↳ ' : ''}
          <strong>{node.name}</strong>
          {node.hidden && <span className="conc-badge">HIDDEN</span>}
        </span>
        {hideHp ? (
          <span className="combatant-row__hp text-sm">{getQualitativeHealthLabel(node.hp.current, node.hp.max)}</span>
        ) : (
          <span className="combatant-row__hp tabular text-sm">
            <span className="hp-bar-track combatant-row__bar" aria-hidden="true">
              <span className={`hp-bar-fill ${getCombatHpClass(node.hp.current, node.hp.max)}`} style={{ width: `${hpPct}%` }} />
            </span>
            <span>
              {node.hp.current}/{node.hp.max}
              {node.hp.temp > 0 ? `+${node.hp.temp}` : ''}
            </span>
          </span>
        )}
        <span className="tabular forge-muted combatant-row__ac" title="Armor class">AC {hideHp ? '?' : node.ac}</span>
        {node.conditions.length > 0 && (
          <span className="combatant-row__dots" role="img" aria-label={`Conditions: ${node.conditions.join(', ')}`} title={node.conditions.join(', ')}>
            {node.conditions.slice(0, 5).map((c) => (
              <span key={c} className="combatant-row__dot" />
            ))}
          </span>
        )}
        <button
          type="button"
          className={`pill ${targeted ? 'active' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            onToggleTarget(node.id);
          }}
          title="Select as attack/spell target"
        >
          {targeted ? 'Targeted' : 'Target'}
        </button>
        <button
          type="button"
          className="btn combatant-row__more"
          aria-expanded={false}
          aria-label={`Expand ${node.name}`}
          title="Show every control for this combatant"
          onClick={(e) => {
            e.stopPropagation();
            onToggleExpanded();
          }}
        >
          ▾
        </button>
      </div>
    );
  }

  return (
    <div
      className={`card ${isActive ? 'combatant-active' : ''}`}
      onClick={onToggleExpanded}
      onContextMenu={(e) => contextMenu.openFromEvent(e, `${node.name} actions`, rowMenuItems())}
      onKeyDown={(e) => handleContextMenuKey(e, contextMenu, `${node.name} actions`, rowMenuItems)}
      style={{
        marginLeft: node.ownerId ? 14 : 0,
        opacity: isDown ? 0.56 : node.hidden ? 0.72 : 1,
        cursor: 'pointer',
      }}
    >
      <div className="forge-row-between wrap gap-1">
        <span className="combat-drawer__span">
          <input
            aria-label={`${node.name} initiative`}
            type="number"
            value={node.initiative}
            disabled={readOnly}
            title="Initiative"
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => {
              const val = Number.parseInt(e.target.value, 10);
              if (!Number.isNaN(val)) onSetCombatantInitiative(node.id, val);
            }}
            className="forge-input tabular combat-drawer__input-8"
          />
          {node.ownerId ? '↳ ' : ''}
          <strong>{node.name}</strong>
          {isActive && <span className="turn-badge">TURN</span>}
          {isDown && <span className="conc-badge combat-drawer__conc-badge">0 HP</span>}
          {node.hidden && <span className="conc-badge">HIDDEN</span>}
          <span className="tabular forge-muted text-sm">
            AC {hideHp ? '?' : node.ac}
          </span>
        </span>
        <div className="forge-row wrap gap-1" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="btn combatant-row__more"
            aria-expanded
            aria-label={`Collapse ${node.name}`}
            title="Show this combatant as one row"
            onClick={onToggleExpanded}
          >
            ▴
          </button>
          <button
            type="button"
            className={`pill ${selectedTargetIds.includes(node.id) ? 'active' : ''}`}
            onClick={() => onToggleTarget(node.id)}
            title="Select as attack/spell target"
          >
            {selectedTargetIds.includes(node.id) ? 'Targeted' : 'Target'}
          </button>
          {node.kind !== 'pc' && !isPlayerRole && (
            <button
              type="button"
              className="btn"
              onClick={() => onInspectCombatant(node.id)}
              title="Inspect full statblock & traits"
            >
              Stats
            </button>
          )}
          {!playerView && (
            <button
              type="button"
              className="btn"
              onClick={() => onRemoveCombatant(node.id)}
              title={`Remove ${node.name} from combat`}
              aria-label={`Remove ${node.name}`}
            >
              ×
            </button>
          )}
        </div>
      </div>

      <div className="forge-row-between mt-2 gap-2 wrap">
        {hideHp ? (
          <span className="text-md">
            Status: <strong>{getQualitativeHealthLabel(node.hp.current, node.hp.max)}</strong>
          </span>
        ) : (
          <>
            <span className="tabular text-md">
              HP <strong>{node.hp.current}</strong> / {node.hp.max}
              {node.hp.temp > 0 ? ` (+${node.hp.temp})` : ''}
            </span>
            {!readOnly && (
              <div className="forge-row gap-1" onClick={(e) => e.stopPropagation()}>
                <div className="econ-pill-row" role="group" aria-label={`${node.name} turn economy`}>
                  {([
                    { key: 'action', label: 'A', title: 'Action' },
                    { key: 'bonus_action', label: 'BA', title: 'Bonus Action' },
                    { key: 'reaction', label: 'R', title: 'Reaction' },
                  ] as const).map((item) => {
                    const used = node.turnEconomyUsed[item.key];
                    return (
                      <button
                        key={item.key}
                        type="button"
                        className={`econ-pill ${used ? 'used' : ''}`}
                        aria-pressed={used}
                        title={`${item.title}: ${used ? 'Used' : 'Available'} (click to toggle)`}
                        onClick={() => onToggleCombatantEconomy(node.id, item.key)}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
                <button type="button" className="btn" onClick={() => onAdjustCombatantHp(node.id, -5)}>-5</button>
                <button type="button" className="btn" onClick={() => onAdjustCombatantHp(node.id, -1)}>-1</button>
                <button type="button" className="btn" onClick={() => onAdjustCombatantHp(node.id, 5)}>+5</button>
              </div>
            )}
          </>
        )}
      </div>

      {!hideHp && (
        <div className="hp-bar-track" aria-hidden="true">
          <div
            className={`hp-bar-fill ${getCombatHpClass(node.hp.current, node.hp.max)}`}
            style={{ width: `${hpPct}%` }}
          />
        </div>
      )}

      {node.conditions.length > 0 && (
        <div className="pill-row combat-drawer__pill-row" onClick={(e) => e.stopPropagation()}>
          {node.conditions.map((c) => (
            <button
              key={c}
              type="button"
              className="pill active"
              title={CONDITION_RULES[c] ?? 'Click to toggle condition'}
              onClick={() => !readOnly && onToggleCombatantCondition(node.id, c)}
            >
              {c} {!readOnly ? '×' : ''}
            </button>
          ))}
        </div>
      )}

      <div className="forge-stack combat-drawer__stack" onClick={(e) => e.stopPropagation()}>
        {!playerView && (
          <div className="forge-row wrap gap-1">
            {!isPlayerRole && onMoveCombatantOrder && (
              <>
                <button
                  type="button"
                  className="btn"
                  aria-label={`Move ${node.name} up in initiative`}
                  title="Move up in turn order"
                  onClick={() => onMoveCombatantOrder(node.id, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="btn"
                  aria-label={`Move ${node.name} down in initiative`}
                  title="Move down in turn order"
                  onClick={() => onMoveCombatantOrder(node.id, 1)}
                >
                  ↓
                </button>
              </>
            )}
            {node.kind !== 'pc' && (
              <>
                <button
                  type="button"
                  className={`pill ${node.hidden ? 'active' : ''}`}
                  onClick={() => onToggleCombatantHidden(node.id)}
                  title="Hide or reveal in Player View & Battlemap"
                >
                  {node.hidden ? 'Reveal' : 'Hide'}
                </button>
                <select
                  aria-label={`${node.name} creature size`}
                  className="forge-input combat-drawer__input-9"
                  value={node.size ?? 'medium'}
                  onChange={(e) => onSetCombatantSize(node.id, e.target.value as CreatureSize)}
                >
                  <option value="tiny">T (1x1)</option>
                  <option value="small">S (1x1)</option>
                  <option value="medium">M (1x1)</option>
                  <option value="large">L (2x2)</option>
                  <option value="huge">H (3x3)</option>
                  <option value="gargantuan">G (4x4)</option>
                </select>
              </>
            )}
            <button
              type="button"
              className="btn btn-danger combat-drawer__btn"
              title="Remove from encounter"
              aria-label={`Remove ${node.name}`}
              onClick={() => onRemoveCombatant(node.id)}
            >
              Remove
            </button>
          </div>
        )}

        {!playerView && (node.legendaryActions || node.legendaryResistances || (node.rechargeStates && node.rechargeStates.length > 0)) && (
          <div className="forge-row wrap gap-2">
            {node.legendaryActions && (
              <div className="forge-row text-sm">
                <span className="forge-muted tabular">
                  LA: {node.legendaryActions.current}/{node.legendaryActions.max}
                </span>
                <button
                  type="button"
                  className="btn"
                  disabled={node.legendaryActions.current <= 0}
                  onClick={() => onAdjustLegendary(node.id, -1)}
                >
                  -1 LA
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={node.legendaryActions.current >= node.legendaryActions.max}
                  onClick={() => onAdjustLegendary(node.id, 1)}
                >
                  +1
                </button>
              </div>
            )}
            {node.legendaryResistances && (onUseLegendaryResistance || onAdjustLegendaryResistances) && (
              <div className="forge-row text-sm">
                <span className="forge-muted tabular">
                  LR: {node.legendaryResistances.current}/{node.legendaryResistances.max}
                </span>
                {onUseLegendaryResistance && (
                  <button
                    type="button"
                    className="btn"
                    disabled={node.legendaryResistances.current <= 0}
                    onClick={() => onUseLegendaryResistance(node.id)}
                    title="Spend 1 Legendary Resistance to auto-succeed on a failed save"
                  >
                    Use LR
                  </button>
                )}
                {onAdjustLegendaryResistances && (
                  <button
                    type="button"
                    className="btn"
                    disabled={node.legendaryResistances.current >= node.legendaryResistances.max}
                    onClick={() => onAdjustLegendaryResistances(node.id, 1)}
                  >
                    +1
                  </button>
                )}
              </div>
            )}
            {node.rechargeStates?.map((rec) => (
              <button
                key={rec.name}
                type="button"
                className={`pill ${rec.available ? 'active' : ''}`}
                onClick={() => onToggleOrRollRecharge(node.id, rec.name)}
                title={rec.available ? 'Click to mark spent' : `Click to roll 1d6 Recharge (${rec.minRoll}+)`}
              >
                {rec.name.replace(/\s*\(Recharge[^)]*\)/i, '')}: {rec.available ? 'Ready' : `Roll ${rec.minRoll}+`}
              </button>
            ))}
          </div>
        )}

        {!readOnly && (
          <div className="forge-row gap-1 combat-drawer__hp-row" onClick={(e) => e.stopPropagation()}>
            <input
              aria-label={`${node.name} HP delta`}
              type="number"
              min={1}
              placeholder="Amt"
              title="HP amount (press Enter to apply damage)"
              value={hpDeltaValue}
              onChange={(e) => onHpDeltaChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onApplyDelta(-1);
                }
              }}
              className="forge-input tabular combat-drawer__input-10"
            />
            <button type="button" className="btn btn-danger" onClick={() => onApplyDelta(-1)}>
              Dmg
            </button>
            <button type="button" className="btn btn-primary" onClick={() => onApplyDelta(1)}>
              Heal
            </button>
            <select
              aria-label={`${node.name} condition`}
              className="forge-input combat-drawer__input-11"
              value={mobCond}
              onChange={(e) => onMobCondChange(e.target.value)}
            >
              <option value="">Add condition…</option>
              {STANDARD_CONDITIONS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <button
              type="button"
              className="btn"
              disabled={mobCond === ''}
              onClick={() => onToggleCombatantCondition(node.id, mobCond)}
            >
              +Cond
            </button>
          </div>
        )}

        {!hideHp && node.actions && node.actions.length > 0 && (
          <div className="pill-row">
            {node.actions.map((act) => {
              const ma = onTriggerMultiattack && selectedTargetIds.length > 0 ? multiattackOf(act, node.actions ?? []) : null;
              const pickerKey = `${node.id}:${act.id}`;
              return (
                <span key={act.id} className="forge-row gap-1">
                  <button
                    type="button"
                    className="btn btn-primary tabular"
                    onClick={() => onTriggerCombatantActivity(node.name, act, selectedTargetIds)}
                  >
                    {act.name} {act.attackBonusFormula ? `(${/^\d+$/.test(act.attackBonusFormula.trim()) ? '+' : ''}${act.attackBonusFormula})` : ''}
                  </button>
                  {selectedTargetIds.length > 0 && (act.type === 'attack' || act.type === 'save') && (
                    <button
                      type="button"
                      className="btn btn-danger tabular"
                      title="Roll against selected target(s) & apply damage"
                      onClick={() =>
                        act.type === 'attack'
                          ? onTargetAttack(node.name, selectedTargetIds, act)
                          : onTargetSave(node.name, selectedTargetIds, act)
                      }
                    >
                      {act.type === 'attack' ? 'Hit' : 'Save'} ({selectedTargetIds.length})
                    </button>
                  )}
                  {ma?.steps && onTriggerMultiattack && (
                    <button
                      type="button"
                      className="btn btn-danger tabular"
                      title={`Run ${formatMultiattackSteps(ma.steps)}`}
                      onClick={() => onTriggerMultiattack(node.name, selectedTargetIds, ma.steps!, node.actions ?? [])}
                    >
                      Run ({selectedTargetIds.length})
                    </button>
                  )}
                  {ma?.options && onTriggerMultiattack && (
                    <button
                      type="button"
                      className="btn btn-danger tabular"
                      title="Choose which Multiattack combination to roll"
                      aria-expanded={maPickerId === pickerKey}
                      onClick={() => setMaPickerId(maPickerId === pickerKey ? null : pickerKey)}
                    >
                      Choose ({selectedTargetIds.length})
                    </button>
                  )}
                  {ma?.options && maPickerId === pickerKey && onTriggerMultiattack && (
                    <span className="pill-row">
                      {ma.options.map((opt, idx) => (
                        <button
                          key={idx}
                          type="button"
                          className="btn btn-secondary tabular"
                          onClick={() => {
                            setMaPickerId(null);
                            onTriggerMultiattack(node.name, selectedTargetIds, opt, node.actions ?? []);
                          }}
                        >
                          {formatMultiattackSteps(opt)}
                        </button>
                      ))}
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        )}

        {!hideHp && node.kind !== 'pc' && (node.notes || node.monsterMeta?.senses || node.monsterMeta?.resistances?.length || node.monsterMeta?.immunities?.length) && (
          <div className="subpanel forge-muted combat-drawer__subpanel-3">
            {node.monsterMeta?.senses && <div><strong>Senses:</strong> {node.monsterMeta.senses}</div>}
            {node.monsterMeta?.resistances && node.monsterMeta.resistances.length > 0 && (
              <div><strong>Resistances:</strong> {node.monsterMeta.resistances.join(', ')}</div>
            )}
            {node.monsterMeta?.immunities && node.monsterMeta.immunities.length > 0 && (
              <div><strong>Immunities:</strong> {node.monsterMeta.immunities.join(', ')}</div>
            )}
            {node.notes && <div>{node.notes.slice(0, 220)}{node.notes.length > 220 ? '…' : ''}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
