import { hitSaveText } from '../engine/hit-save';
import { getQualitativeHealthLabel } from '../engine/dm-tools';
import { CombatantNode } from '../types/combat';
import { Activity } from '../types/compendium';
import { EntityImage } from './EntityImage';
import { abilityRows } from '../engine/monster-abilities';

export interface MonsterStatblockProps {
  combatant: CombatantNode;
  playerView: boolean;
  selectedTargetIds?: string[];
  /** Preview mode (the homebrew builder): no roll / hit buttons, action text is shown. */
  readOnly?: boolean;
  onTriggerActivity?: (combatantName: string, act: Activity, targetIds?: string[]) => void;
  onTargetAttack?: (attackerName: string, targetIds: string[], act: Activity) => void;
  onTargetSave?: (attackerName: string, targetIds: string[], act: Activity) => void;
  onAdjustLegendary?: (combatantId: string, delta: number) => void;
  onToggleOrRollRecharge?: (combatantId: string, abilityName: string, forceSpend?: boolean) => void;
}

/** The body of a monster statblock: header, defenses, traits, legendary / recharge tracking and actions. */
export function MonsterStatblock({
  combatant,
  playerView,
  selectedTargetIds = [],
  readOnly = false,
  onTriggerActivity,
  onTargetAttack,
  onTargetSave,
  onAdjustLegendary,
  onToggleOrRollRecharge,
}: MonsterStatblockProps) {
  const meta = combatant.monsterMeta;
  const hideStats = playerView && combatant.kind !== 'pc';
  const abilities = hideStats ? [] : abilityRows(meta);
  return (
    <div className="forge-stack">
      <div className="card forge-row-between wrap gap-4">
        <div className="forge-row gap-4">
          {combatant.portraitUrl && (
            <EntityImage src={combatant.portraitUrl} name={combatant.name} category={combatant.kind === 'pc' ? undefined : 'monster'} size="portrait" />
          )}
          <div>
            <strong>{combatant.name}</strong>
            <div className="forge-muted text-md">
              {(combatant.size ?? meta?.size ?? 'medium').toUpperCase()}{meta?.creatureType ? ` ${meta.creatureType.toUpperCase()}` : ''} • CR {combatant.cr ?? meta?.cr ?? '—'}
              {meta?.speeds ? ` • Speed ${meta.speeds}` : ''}
            </div>
          </div>
        </div>
        <div className="pill-row tabular">
          <span className="pill active">AC {hideStats ? '?' : combatant.ac}</span>
          <span className="pill active">
            {hideStats
              ? `Status: ${getQualitativeHealthLabel(combatant.hp.current, combatant.hp.max)}`
              : `HP ${combatant.hp.current} / ${combatant.hp.max}`}
          </span>
          {abilities.length === 0 && (
            <span className="pill">
              DEX {combatant.dexModifier >= 0 ? `+${combatant.dexModifier}` : combatant.dexModifier}
            </span>
          )}
        </div>
      </div>

      {abilities.length > 0 && (
        <div className="card">
          <table className="monster-abilities tabular">
            <thead>
              <tr>
                <td />
                {abilities.map((r) => <th key={r.key} scope="col">{r.key.toUpperCase()}</th>)}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Score</th>
                {abilities.map((r) => <td key={r.key}>{r.score} ({r.mod})</td>)}
              </tr>
              <tr>
                <th scope="row">Save</th>
                {abilities.map((r) => <td key={r.key}>{r.save}</td>)}
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {!hideStats && meta && ((meta.saves && abilities.length === 0) || meta.skills || meta.senses || meta.resistances?.length || meta.immunities?.length || meta.conditionImmunities?.length) && (
        <div className="card forge-stack text-md">
          {meta.saves && abilities.length === 0 && <div><strong>Saving Throws:</strong> {meta.saves}</div>}
          {meta.skills && <div><strong>Skills:</strong> {meta.skills}</div>}
          {meta.senses && <div><strong>Senses:</strong> {meta.senses}</div>}
          {meta.resistances && meta.resistances.length > 0 && (
            <div><strong>Damage Resistances:</strong> {meta.resistances.join(', ')}</div>
          )}
          {meta.immunities && meta.immunities.length > 0 && (
            <div><strong>Damage Immunities:</strong> {meta.immunities.join(', ')}</div>
          )}
          {meta.conditionImmunities && meta.conditionImmunities.length > 0 && (
            <div><strong>Condition Immunities:</strong> {meta.conditionImmunities.join(', ')}</div>
          )}
          {meta.vulnerabilities && meta.vulnerabilities.length > 0 && (
            <div><strong>Damage Vulnerabilities:</strong> {meta.vulnerabilities.join(', ')}</div>
          )}
        </div>
      )}

      {combatant.notes && (
        <div className="card text-md">
          <div className="forge-section-label">TRAITS &amp; NOTES</div>
          <div>{combatant.notes}</div>
        </div>
      )}

      {!hideStats && combatant.legendaryActions && (
        <div className="card forge-row-between">
          <div>
            <strong>Legendary Actions</strong>
            <div className="forge-muted tabular text-sm">
              Remaining: {combatant.legendaryActions.current} / {combatant.legendaryActions.max} (Resets at start of turn)
            </div>
          </div>
          <div className="forge-row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={readOnly || combatant.legendaryActions.current <= 0}
              onClick={() => onAdjustLegendary?.(combatant.id, -1)}
            >
              Use 1
            </button>
            <button
              type="button"
              className="btn"
              disabled={readOnly}
              onClick={() => onAdjustLegendary?.(combatant.id, combatant.legendaryActions!.max)}
            >
              Restore
            </button>
          </div>
        </div>
      )}

      {!hideStats && combatant.rechargeStates && combatant.rechargeStates.length > 0 && (
        <div className="card forge-stack">
          <div className="forge-section-label">RECHARGE ABILITIES</div>
          {combatant.rechargeStates.map((rec) => (
            <div key={rec.name} className="forge-row-between">
              <span>
                {rec.name}{' '}
                <span className="forge-muted text-sm">
                  ({rec.available ? 'Ready' : `Needs ${rec.minRoll}+ on 1d6`})
                </span>
              </span>
              <button
                type="button"
                className={`btn ${rec.available ? '' : 'btn-primary'}`}
                disabled={readOnly}
                onClick={() => onToggleOrRollRecharge?.(combatant.id, rec.name)}
              >
                {rec.available ? 'Mark Spent' : 'Roll 1d6 Recharge'}
              </button>
            </div>
          ))}
        </div>
      )}

      {!hideStats && combatant.actions && combatant.actions.length > 0 && (
        <div className="card forge-stack">
          <div className="forge-section-label">ACTIONS &amp; ABILITIES</div>
          {combatant.actions.map((act) => (
            <div key={act.id} className="forge-list-row">
              <div>
                <strong>{act.name}</strong>{' '}
                <span className="forge-muted text-sm">
                  {act.attackBonusFormula ? `${act.attackBonusFormula} to hit` : ''}
                  {act.saveDcFormula ? `DC ${act.saveDcFormula} ${act.saveAbility?.toUpperCase()}` : ''}
                  {act.damageFormula ? ` • ${act.damageFormula} ${act.damageType ?? ''}` : ''}
                  {act.hitSave ? ` • ${hitSaveText(act.hitSave)}` : ''}
                </span>
                {readOnly && act.description && <div className="forge-muted text-sm">{act.description}</div>}
              </div>
              {!readOnly && (
              <div className="forge-row gap-1">
                <button
                  type="button"
                  className="btn btn-primary tabular"
                  onClick={() => onTriggerActivity?.(combatant.name, act, selectedTargetIds)}
                >
                  Roll
                </button>
                {selectedTargetIds.length > 0 && (act.type === 'attack' || act.type === 'save') && (
                  <button
                    type="button"
                    className="btn btn-danger tabular"
                    onClick={() =>
                      act.type === 'attack'
                        ? onTargetAttack?.(combatant.name, selectedTargetIds, act)
                        : onTargetSave?.(combatant.name, selectedTargetIds, act)
                    }
                  >
                    {act.type === 'attack' ? 'Hit' : 'Save'} ({selectedTargetIds.length})
                  </button>
                )}
              </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
