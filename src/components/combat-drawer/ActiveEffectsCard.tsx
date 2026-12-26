import { useState } from 'react';
import type { CombatEncounterState } from '../../types/combat';

interface ActiveEffectsCardProps {
  encounter: CombatEncounterState;
  playerView: boolean;
  pendingConcDc: number | null;
  onAddTimedEffect: (name: string, rounds: number) => void;
  onDropConcentration: (sourceId: string) => void;
  onRollConcentrationSave: (dc?: number) => void;
}

/** Active effects, repeating saves, concentration controls, and timed effect creator card. */
export function ActiveEffectsCard({
  encounter,
  playerView,
  pendingConcDc,
  onAddTimedEffect,
  onDropConcentration,
  onRollConcentrationSave,
}: ActiveEffectsCardProps) {
  const [showEffectForm, setShowEffectForm] = useState(false);
  const [effectNameInput, setEffectNameInput] = useState('');
  const [effectRoundsInput, setEffectRoundsInput] = useState('10');

  return (
    <div className="card forge-stack">
      <div className="forge-row-between">
        <div className="forge-section-label combat-drawer__section-label">
          ACTIVE EFFECTS &amp; TIMERS ({encounter.activeEffects.length})
        </div>
        {!playerView && (
          <button
            type="button"
            className={`pill ${showEffectForm ? 'active' : ''}`}
            onClick={() => setShowEffectForm((v) => !v)}
          >
            {showEffectForm ? 'Hide' : '+ Timer'}
          </button>
        )}
      </div>
      {encounter.activeEffects.map((eff) => (
        <div
          key={eff.id}
          className="forge-row-between text-md wrap"
        >
          <span>
            • {eff.name}
            {(() => {
              // who holds it, and who it is on when that is someone else
              const nameOf = (id: string) => encounter.combatants.find((c) => c.id === id)?.name;
              const owner = nameOf(eff.sourceCombatantId);
              const target = eff.targetCombatantId !== eff.sourceCombatantId ? nameOf(eff.targetCombatantId) : undefined;
              if (!owner && !target) return null;
              return (
                <span className="forge-muted text-sm" data-effect-owner={eff.id}>
                  {' '}
                  ({owner ? `${eff.isConcentration ? 'concentration: ' : 'by '}${owner}` : ''}
                  {owner && target ? ', ' : ''}
                  {target ? `on ${target}` : ''})
                </span>
              );
            })()}
            {eff.roundsRemaining !== undefined && (
              <span className="cost-badge tabular">{eff.roundsRemaining} rnd</span>
            )}
            {eff.conditions && eff.conditions.length > 0 && (
              <span className="forge-muted text-sm">
                {' '}
                {eff.conditions.join(', ')}
                {eff.repeatSave ? `: ${eff.repeatSave.ability.toUpperCase()} save DC ${eff.repeatSave.dc} at the ${eff.repeatSave.when} of each turn${eff.repeatSave.tally ? ` (${eff.repeatSave.tally.passed} passed, ${eff.repeatSave.tally.failed} failed of ${eff.repeatSave.tally.of})` : ''}${eff.then ? `, then ${eff.then.conditions.join(', ')}` : ''}` : ''}
              </span>
            )}
          </span>
          {eff.isConcentration && (
            <div className="forge-row">
              <button
                type="button"
                className={`btn tabular ${pendingConcDc !== null ? 'btn-primary' : ''}`}
                onClick={() => onRollConcentrationSave(pendingConcDc ?? 10)}
              >
                CON Save (DC {pendingConcDc ?? 10})
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => onDropConcentration(eff.sourceCombatantId)}
              >
                Drop Conc
              </button>
            </div>
          )}
        </div>
      ))}
      {!playerView && showEffectForm && (
        <div className="forge-row">
          <input
            aria-label="Timed effect name"
            type="text"
            className="forge-input combat-drawer__input-6"
            placeholder="Effect timer (e.g. Bless)"
            value={effectNameInput}
            onChange={(e) => setEffectNameInput(e.target.value)}
          />
          <input
            aria-label="Effect duration rounds"
            type="number"
            min={1}
            className="forge-input tabular combat-drawer__input-7"
            value={effectRoundsInput}
            onChange={(e) => setEffectRoundsInput(e.target.value)}
            title="Duration in rounds"
          />
          <button
            type="button"
            className="btn"
            onClick={() => {
              if (!effectNameInput.trim()) return;
              onAddTimedEffect(effectNameInput, Number.parseInt(effectRoundsInput, 10) || 10);
              setEffectNameInput('');
            }}
          >
            +Timer
          </button>
        </div>
      )}
    </div>
  );
}
