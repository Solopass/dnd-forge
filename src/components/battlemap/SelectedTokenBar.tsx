import type { ReactNode } from 'react';
import { pickImage } from '../../lib/image-upload';
import { formatTokenTacticalBadges, type ManeuverKind } from '../../engine/combat-maneuvers';
import { isHealingBlocked } from '../../engine/curses-and-diseases';
import type { CombatantNode } from '../../types/combat';

interface SelectedTokenBarProps {
  selectedToken: CombatantNode | null;
  combatants?: readonly CombatantNode[];
  tokenLightSelect: ReactNode;
  tokenDarkvisionField: ReactNode;
  onAdjustTokenHp?: (combatantId: string, delta: number) => void;
  onToggleTokenCondition?: (combatantId: string, condition: string) => void;
  onResolveManeuver?: (kind: ManeuverKind, targetId: string) => void;
  canManeuver?: boolean;
  onInspectToken?: (combatantId: string) => void;
  onSetTokenPortrait?: (combatantId: string, dataUrl: string | undefined) => void;
  onSetTokenVision?: (combatantId: string, feet: number) => void;
  onSetTokenElevation?: (combatantId: string, feet: number) => void;
  onFallToken?: (combatantId: string) => void;
  onResetTokenMovement?: (combatantId: string) => void;
  onClearTokenCurse?: (combatantId: string) => void;
  onTriggerReadyAction?: (combatantId: string) => void;
}

export function SelectedTokenBar({
  selectedToken,
  combatants = [],
  tokenLightSelect,
  tokenDarkvisionField,
  onAdjustTokenHp,
  onToggleTokenCondition,
  onResolveManeuver,
  canManeuver = false,
  onInspectToken,
  onSetTokenPortrait,
  onSetTokenVision,
  onSetTokenElevation,
  onFallToken,
  onResetTokenMovement,
  onClearTokenCurse,
  onTriggerReadyAction,
}: SelectedTokenBarProps) {
  if (!selectedToken) {
    return (
      <div className="subpanel forge-row battlemap__token-strip muted-label">
        Click a token for its HP, conditions and portrait.
      </div>
    );
  }
  const tacticalBadges = formatTokenTacticalBadges(selectedToken, combatants);

  return (
    <div className="subpanel forge-row-between battlemap__token-strip">
      <div className="forge-row gap-2">
        <span className="badge tabular">
          Token: <strong>{selectedToken.name}</strong> • HP {selectedToken.hp.current}/{selectedToken.hp.max} • AC {selectedToken.ac}
        </span>
        {tacticalBadges.map((label) => (
          <span key={label} className="badge">
            {label}
          </span>
        ))}
        {onAdjustTokenHp && (
          <div className="forge-row battlemap__row">
            {[-5, -1, 1, 5].map((delta) => (
              <button
                key={delta}
                type="button"
                className="btn btn-sm battlemap__btn-2"
                onClick={() => onAdjustTokenHp(selectedToken.id, delta)}
              >
                {delta > 0 ? `+${delta}` : delta}
              </button>
            ))}
          </div>
        )}
        {onToggleTokenCondition && (
          <div className="forge-row battlemap__row">
            {['Prone', 'Poisoned', 'Stunned'].map((cond) => {
              const active = selectedToken.conditions.includes(cond);
              return (
                <button
                  key={cond}
                  type="button"
                  className={`pill ${active ? 'active' : ''}`}
                  onClick={() => onToggleTokenCondition(selectedToken.id, cond)}
                >
                  {cond}
                </button>
              );
            })}
            <select
              aria-label="Toggle additional condition on selected token"
              className="forge-input battlemap__input"
              value=""
              onChange={(e) => {
                const cond = e.target.value;
                if (cond) onToggleTokenCondition(selectedToken.id, cond);
              }}
            >
              <option value="">+ Condition…</option>
              {[
                'Blinded',
                'Charmed',
                'Deafened',
                'Frightened',
                'Grappled',
                'Incapacitated',
                'Invisible',
                'Paralyzed',
                'Petrified',
                'Restrained',
                'Unconscious',
              ].map((cond) => (
                <option key={cond} value={cond}>
                  {selectedToken.conditions.includes(cond) ? `✓ ${cond}` : cond}
                </option>
              ))}
            </select>
          </div>
        )}
        {onResolveManeuver && canManeuver && (
          <div className="forge-row battlemap__row" role="group" aria-label="Combat maneuvers">
            <button
              type="button"
              className="pill"
              onClick={() => onResolveManeuver('grapple', selectedToken.id)}
              title="Attempt to Grapple this token with the active combatant"
            >
              Grapple
            </button>
            <button
              type="button"
              className="pill"
              onClick={() => onResolveManeuver('shove_prone', selectedToken.id)}
              title="Attempt to Shove this token Prone with the active combatant"
            >
              Shove (Prone)
            </button>
            <button
              type="button"
              className="pill"
              onClick={() => onResolveManeuver('shove_push', selectedToken.id)}
              title="Attempt to Shove this token 5 ft away with the active combatant"
            >
              Shove (Push)
            </button>
          </div>
        )}
        {onInspectToken && (
          <button
            type="button"
            className="btn text-sm"
            onClick={() => onInspectToken(selectedToken.id)}
          >
            Inspect
          </button>
        )}
      </div>
      <div className="forge-row">
        <label className="btn clickable">
          Upload Portrait
          <input
            type="file"
            accept="image/*"
            className="is-hidden"
            onChange={(e) => {
              pickImage(e.target.files?.[0], 'avatar', (url) =>
                onSetTokenPortrait?.(selectedToken.id, url)
              );
              e.target.value = '';
            }}
          />
        </label>
        {selectedToken.portraitUrl && (
          <button
            type="button"
            className="btn"
            onClick={() => onSetTokenPortrait?.(selectedToken.id, undefined)}
          >
            Clear Portrait
          </button>
        )}
        {onTriggerReadyAction && selectedToken.readiedAction && (
          <button
            type="button"
            className="pill active"
            onClick={() => onTriggerReadyAction(selectedToken.id)}
            title={`Trigger Readied Action (Reaction): ${selectedToken.readiedAction.description} — Trigger: ${selectedToken.readiedAction.trigger}`}
          >
            Trigger Ready
          </button>
        )}
        {onResetTokenMovement && (selectedToken.movementUsedFeet ?? 0) > 0 && (
          <button
            type="button"
            className="btn text-sm"
            onClick={() => onResetTokenMovement(selectedToken.id)}
            title="Reset movement spent this turn back to 0 ft (useful after undoing a misdrag)"
          >
            Reset Move ({selectedToken.movementUsedFeet} ft)
          </button>
        )}
        {onClearTokenCurse && isHealingBlocked(selectedToken.conditions) && (
          <button
            type="button"
            className="pill active"
            onClick={() => onClearTokenCurse(selectedToken.id)}
            title="Clear active curse or healing block (e.g. Remove Curse / Lesser Restoration)"
          >
            Clear Curse
          </button>
        )}
        <div className="forge-row battlemap__vision-group" role="group" aria-label="Vision">
          <span className="muted-label">Vision</span>
          {tokenLightSelect}
          {tokenDarkvisionField}
          {onSetTokenElevation && (
            <label className="forge-row">
              <span className="muted-label">Elev (ft)</span>
              <input
                type="number"
                className="input input-compact battlemap__input-3"
                min={0}
                max={1000}
                step={5}
                value={selectedToken.elevationFeet ?? 0}
                onChange={(e) =>
                  onSetTokenElevation(selectedToken.id, Number.parseInt(e.target.value, 10) || 0)
                }
              />
            </label>
          )}
          {onFallToken && (selectedToken.elevationFeet ?? 0) > 0 && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onFallToken(selectedToken.id)}
              title={`Drop ${selectedToken.name} from ${selectedToken.elevationFeet} ft (roll 1d6/10 ft bludgeoning, max 20d6, land Prone)`}
            >
              Fall
            </button>
          )}
          <label className="forge-row">
            <span className="muted-label">Vision (ft)</span>
            <input
              type="number"
              className="input input-compact battlemap__input-3"
              min={5}
              max={300}
              step={5}
              value={selectedToken.visionFeet ?? 60}
              onChange={(e) =>
                onSetTokenVision?.(selectedToken.id, Number.parseInt(e.target.value, 10) || 60)
              }
            />
          </label>
        </div>
      </div>
    </div>
  );
}
