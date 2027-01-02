import { useEffect, useState, type ReactNode } from 'react';
import { fileToTokenPortraitDataUrl } from '../../lib/image-upload';
import { TokenCropperModal } from '../TokenCropperModal';
import { formatTokenTacticalBadges, type ManeuverKind } from '../../engine/combat-maneuvers';
import {
  canBreatheUnderwater,
  computeBreathLimits,
  computeDismountCostFeet,
  computeJumpDistances,
  evaluateSqueezing,
  isTokenInWater,
} from '../../engine/environment-rules';
import { isHealingBlocked } from '../../engine/curses-and-diseases';
import { distance3dFt, resolveMountRules } from '../../engine/tactics';
import type { CombatantNode, TerrainCell } from '../../types/combat';

interface SelectedTokenBarProps {
  selectedToken: CombatantNode | null;
  combatants?: readonly CombatantNode[];
  terrainCells?: readonly TerrainCell[];
  pcConMods?: Readonly<Record<string, number>>;
  pcStrScores?: Readonly<Record<string, number>>;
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
  onSetTokenMount?: (combatantId: string, mountId: string | undefined) => void;
  onSetTokenMountControl?: (combatantId: string, control: 'controlled' | 'independent') => void;
  onDashCombatant?: (combatantId?: string) => void;
  onDisengageCombatant?: (combatantId?: string) => void;
  onDodgeCombatant?: (combatantId?: string) => void;
  onFallToken?: (combatantId: string) => void;
  onResetTokenMovement?: (combatantId: string) => void;
  onClearTokenCurse?: (combatantId: string) => void;
  onHoldTokenBreath?: (combatantId: string) => void;
  onClearTokenBreath?: (combatantId: string) => void;
  onTriggerReadyAction?: (combatantId: string) => void;
}

export function SelectedTokenBar({
  selectedToken,
  combatants = [],
  terrainCells = [],
  pcConMods,
  pcStrScores,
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
  onSetTokenMount,
  onSetTokenMountControl,
  onDashCombatant,
  onDisengageCombatant,
  onDodgeCombatant,
  onFallToken,
  onResetTokenMovement,
  onClearTokenCurse,
  onHoldTokenBreath,
  onClearTokenBreath,
  onTriggerReadyAction,
}: SelectedTokenBarProps) {
  const [cropperOpen, setCropperOpen] = useState(false);
  useEffect(() => {
    setCropperOpen(false);
  }, [selectedToken?.id]);
  if (!selectedToken) {
    return (
      <div className="subpanel forge-row battlemap__token-strip muted-label">
        Click a token for its HP, conditions and portrait.
      </div>
    );
  }
  const tacticalBadges = formatTokenTacticalBadges(selectedToken, combatants);
  const inWater = isTokenInWater(selectedToken, terrainCells);
  const squeezing = evaluateSqueezing(selectedToken).active;
  const mountedOn = selectedToken.mountedOnId
    ? combatants.find((c) => c.id === selectedToken.mountedOnId) ?? null
    : null;
  const pcConMod =
    selectedToken.kind === 'pc'
      ? pcConMods?.[selectedToken.characterId ?? selectedToken.id]
      : undefined;
  const monsterConScore = selectedToken.monsterMeta?.abilities?.con;
  const breathConMod = pcConMod ?? (monsterConScore !== undefined ? Math.floor((monsterConScore - 10) / 2) : 0);
  const breathLimits = computeBreathLimits(breathConMod);
  const conModLabel = breathConMod >= 0 ? `+${breathConMod}` : String(breathConMod);
  const strScore =
    selectedToken.kind === 'pc'
      ? pcStrScores?.[selectedToken.characterId ?? selectedToken.id]
      : selectedToken.monsterMeta?.abilities?.str;
  const jumpDist = strScore !== undefined ? computeJumpDistances(strScore, true) : null;
  const dismountFeet = computeDismountCostFeet(selectedToken.speedFeet ?? 30);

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
        {mountedOn && (() => {
          const mountRules = resolveMountRules(
            mountedOn.speedFeet ?? 30,
            selectedToken.mountControl === 'controlled' ? 'controlled' : 'independent'
          );
          return (
            <span
              className="badge"
              title={`Mounted on ${mountedOn.name} (${mountRules.control}, speed ${mountRules.effectiveSpeedFt} ft; ${mountRules.actions.join(', ')}; ${mountRules.sharesTurn ? 'shares turn' : 'independent turn'}). Mounting or dismounting costs ${dismountFeet} ft (half speed).`}
            >
              Mounted: {mountedOn.name}
            </span>
          );
        })()}
        {(selectedToken.elevationFeet ?? 0) > 0 && Number.isFinite(selectedToken.x) && Number.isFinite(selectedToken.y) && (() => {
          let nearest: { name: string; ft: number; eucFt: number } | null = null;
          for (const other of combatants) {
            if (other.id === selectedToken.id || other.hidden || !Number.isFinite(other.x) || !Number.isFinite(other.y)) continue;
            const posA = { x: selectedToken.x as number, y: selectedToken.y as number, elevationFt: selectedToken.elevationFeet ?? 0 };
            const posB = { x: other.x as number, y: other.y as number, elevationFt: other.elevationFeet ?? 0 };
            const ft = distance3dFt(posA, posB, 5, 'grid');
            if (!nearest || ft < nearest.ft) {
              nearest = { name: other.name, ft, eucFt: distance3dFt(posA, posB, 5, 'euclidean') };
            }
          }
          if (!nearest) return null;
          return (
            <span
              className="badge tabular"
              title={`3D distance to nearest token (${nearest.name}): ${nearest.ft} ft (5e grid) / ${nearest.eucFt} ft (true diagonal)`}
            >
              3D: {nearest.ft} ft → {nearest.name}
            </span>
          );
        })()}
        {onSetTokenMountControl && mountedOn && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() =>
              onSetTokenMountControl(
                selectedToken.id,
                selectedToken.mountControl === 'controlled' ? 'independent' : 'controlled'
              )
            }
            title={
              selectedToken.mountControl === 'controlled'
                ? `Controlled mount (shares ${selectedToken.name}'s initiative; Dash/Disengage/Dodge only). Click to switch to Independent.`
                : `Independent mount (keeps its own turn). Click to switch to Controlled and sync initiative.`
            }
          >
            {selectedToken.mountControl === 'controlled' ? 'Controlled' : 'Independent'}
          </button>
        )}
        {mountedOn && selectedToken.mountControl === 'controlled' && (onDashCombatant || onDisengageCombatant || onDodgeCombatant) && (
          <div className="forge-row battlemap__row" role="group" aria-label={`Controlled mount actions for ${mountedOn.name}`}>
            {onDashCombatant && (
              <button
                type="button"
                className="pill"
                title={`${mountedOn.name} takes the Dash action`}
                onClick={() => onDashCombatant(mountedOn.id)}
              >
                Mount Dash
              </button>
            )}
            {onDisengageCombatant && (
              <button
                type="button"
                className="pill"
                title={`${mountedOn.name} takes the Disengage action`}
                onClick={() => onDisengageCombatant(mountedOn.id)}
              >
                Mount Disengage
              </button>
            )}
            {onDodgeCombatant && (
              <button
                type="button"
                className="pill"
                title={`${mountedOn.name} takes the Dodge action`}
                onClick={() => onDodgeCombatant(mountedOn.id)}
              >
                Mount Dodge
              </button>
            )}
          </div>
        )}
        {jumpDist && (
          <span
            className="badge"
            title={`Running jump (STR ${strScore}): Long ${jumpDist.longJumpFeet} ft, High ${jumpDist.highJumpFeet} ft. Standing jump (no 10 ft run-up): Long ${Math.floor(jumpDist.longJumpFeet / 2)} ft, High ${Math.floor(jumpDist.highJumpFeet / 2)} ft.`}
          >
            Jump {jumpDist.longJumpFeet}/{jumpDist.highJumpFeet} ft (st. {Math.floor(jumpDist.longJumpFeet / 2)}/{Math.floor(jumpDist.highJumpFeet / 2)})
          </span>
        )}
        {(() => {
          const riders = combatants.filter((c) => c.mountedOnId === selectedToken.id);
          if (riders.length === 0) return null;
          const speedZero = selectedToken.conditions.filter((cond) =>
            /^(grappled|restrained|paralyzed|petrified|stunned|unconscious)$/i.test(cond.trim())
          );
          return (
            <>
              <span
                className="badge"
                title={`Carrying ${riders.map((r) => r.name).join(', ')}. Moving this token moves its riders.`}
              >
                Mount for: {riders.map((r) => r.name).join(', ')}
              </span>
              {speedZero.length > 0 && (
                <span
                  className="badge"
                  title={`Speed is 0 (${speedZero.join(', ')}): cannot carry riders until freed.`}
                >
                  Mount immobilized ({speedZero.join(', ')})
                </span>
              )}
            </>
          );
        })()}
        {onSetTokenMount && mountedOn && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onSetTokenMount(selectedToken.id, undefined)}
            title={`Dismount ${selectedToken.name} from ${mountedOn.name} (costs ${dismountFeet} ft)`}
          >
            Dismount
          </button>
        )}
        {onSetTokenMount && !mountedOn && combatants.length > 1 && (
          <select
            aria-label={`Mount ${selectedToken.name} on another token`}
            className="forge-input battlemap__input"
            value=""
            onChange={(e) => {
              const mountId = e.target.value;
              if (mountId) onSetTokenMount(selectedToken.id, mountId);
            }}
          >
            <option value="">Mount…</option>
            {combatants
              .filter((c) => {
                if (c.id === selectedToken.id) return false;
                const visited = new Set<string>([selectedToken.id]);
                let curId: string | undefined = c.id;
                while (curId) {
                  if (visited.has(curId)) return false;
                  visited.add(curId);
                  curId = combatants.find((other) => other.id === curId)?.mountedOnId;
                }
                return true;
              })
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        )}
        {inWater && (
          <span
            className="badge"
            title={
              selectedToken.chokeRoundsRemaining !== undefined
                ? `Underwater: ${selectedToken.chokeRoundsRemaining} choking round(s) left. Fire resistance when submerged.`
                : selectedToken.breathRoundsRemaining !== undefined
                  ? `Holding breath underwater: ${selectedToken.breathRoundsRemaining} round(s) left before choking (${breathLimits.chokeRounds} choking round(s) at CON ${conModLabel}). Fire resistance when submerged.`
                  : `Underwater: fire resistance when submerged; non-piercing melee without swim speed and non-exempt ranged weapon attacks have disadvantage. Base breath: ${breathLimits.holdMinutes} min / ${breathLimits.chokeRounds} choking round(s) at CON ${conModLabel}.`
            }
          >
            {selectedToken.chokeRoundsRemaining !== undefined
              ? `In Water (Choke: ${selectedToken.chokeRoundsRemaining}r)`
              : selectedToken.breathRoundsRemaining !== undefined
                ? `In Water (Breath: ${selectedToken.breathRoundsRemaining}r)`
                : 'In Water'}
          </span>
        )}
        {!inWater && (selectedToken.holdingBreath || selectedToken.breathRoundsRemaining !== undefined || selectedToken.chokeRoundsRemaining !== undefined) && (
          <span
            className="badge"
            title={
              selectedToken.chokeRoundsRemaining !== undefined
                ? `Choking: ${selectedToken.chokeRoundsRemaining} round(s) left before dropping to 0 HP.`
                : `Holding breath: ${selectedToken.breathRoundsRemaining ?? 0} round(s) left before choking (${breathLimits.chokeRounds} choking round(s) at CON ${conModLabel}).`
            }
          >
            {selectedToken.chokeRoundsRemaining !== undefined
              ? `Choking: ${selectedToken.chokeRoundsRemaining}r`
              : `Holding Breath: ${selectedToken.breathRoundsRemaining ?? 0}r`}
          </span>
        )}
        {onHoldTokenBreath && !inWater && !canBreatheUnderwater(selectedToken) && selectedToken.breathRoundsRemaining === undefined && selectedToken.chokeRoundsRemaining === undefined && (
          <button
            type="button"
            className="btn btn-sm"
            title={`Manually hold breath off water (${breathLimits.holdMinutes} min / ${breathLimits.chokeRounds} choking round(s) at CON ${conModLabel})`}
            onClick={() => onHoldTokenBreath(selectedToken.id)}
          >
            Hold Breath
          </button>
        )}
        {onClearTokenBreath && (selectedToken.holdingBreath || selectedToken.breathRoundsRemaining !== undefined || selectedToken.chokeRoundsRemaining !== undefined) && (
          <button
            type="button"
            className="btn btn-sm"
            title="Clear breath-holding and choking counters when this token surfaces or gets air"
            onClick={() => onClearTokenBreath(selectedToken.id)}
          >
            Surface / Gasp
          </button>
        )}
        {squeezing && (
          <span
            className="badge"
            title="Squeezing: double movement cost, disadvantage on attacks and DEX saves, attackers have advantage"
          >
            Squeezing
          </span>
        )}
        {onAdjustTokenHp && (
          <div className="forge-row battlemap__row">
            {[-5, -1, 1, 5].map((delta) => (
              <button
                key={delta}
                type="button"
                className="btn btn-sm battlemap__btn-2"
                aria-label={`${delta > 0 ? 'Add' : 'Subtract'} ${Math.abs(delta)} HP ${delta > 0 ? 'to' : 'from'} ${selectedToken.name}`}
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
                  aria-pressed={active}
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
                'Squeezing',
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
              const file = e.target.files?.[0];
              if (file) {
                void fileToTokenPortraitDataUrl(file).then(
                  (url) => onSetTokenPortrait?.(selectedToken.id, url),
                  () => undefined
                );
              }
              e.target.value = '';
            }}
          />
        </label>
        {selectedToken.portraitUrl && (
          <>
            <button
              type="button"
              className="btn"
              onClick={() => setCropperOpen(true)}
              title="Crop circular token and add an ally/foe border ring"
            >
              Crop Ring
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => onSetTokenPortrait?.(selectedToken.id, undefined)}
            >
              Clear Portrait
            </button>
            <TokenCropperModal
              isOpen={cropperOpen}
              imageSrc={selectedToken.portraitUrl}
              tokenName={selectedToken.name}
              initialRing={selectedToken.kind === 'pc' || selectedToken.kind === 'summon' ? 'ally' : selectedToken.kind === 'monster' ? 'foe' : 'neutral'}
              onClose={() => setCropperOpen(false)}
              onApply={(url) => onSetTokenPortrait?.(selectedToken.id, url)}
            />
          </>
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
                onChange={(e) => {
                  const parsed = Number.parseInt(e.target.value, 10);
                  const clamped = Number.isFinite(parsed) ? Math.max(0, Math.min(1000, parsed)) : 0;
                  onSetTokenElevation(selectedToken.id, clamped);
                }}
              />
            </label>
          )}
          {onSetTokenElevation && (selectedToken.elevationFeet ?? 0) > 0 && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onSetTokenElevation(selectedToken.id, 0)}
              title={`Safely land ${selectedToken.name} at 0 ft (0 damage, e.g. Feather Fall or controlled descent)`}
            >
              Land
            </button>
          )}
          {onFallToken && (selectedToken.elevationFeet ?? 0) > 0 && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onFallToken(selectedToken.id)}
              title={`Drop ${selectedToken.name} from ${selectedToken.elevationFeet} ft (F — roll 1d6/10 ft bludgeoning, max 20d6, land Prone)`}
            >
              Fall
            </button>
          )}
          <label className="forge-row">
            <span className="muted-label">Vision (ft)</span>
            <VisionInput
              tokenId={selectedToken.id}
              visionFeet={selectedToken.visionFeet ?? 60}
              onCommit={(feet) => onSetTokenVision?.(selectedToken.id, feet)}
            />
          </label>
        </div>
      </div>
    </div>
  );
}

function VisionInput({
  tokenId,
  visionFeet,
  onCommit,
}: {
  tokenId: string;
  visionFeet: number;
  onCommit: (feet: number) => void;
}) {
  const [draft, setDraft] = useState(String(visionFeet));
  useEffect(() => {
    setDraft(String(visionFeet));
  }, [tokenId, visionFeet]);
  return (
    <input
      type="number"
      className="input input-compact battlemap__input-3"
      min={5}
      max={300}
      step={5}
      value={draft}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const parsed = Number.parseInt(raw, 10);
        if (Number.isFinite(parsed) && parsed >= 5 && parsed <= 300) {
          onCommit(parsed);
        }
      }}
      onBlur={() => {
        const parsed = Number.parseInt(draft, 10);
        if (!Number.isFinite(parsed) || parsed < 5) {
          setDraft(String(visionFeet));
        } else if (parsed > 300) {
          setDraft('300');
          onCommit(300);
        }
      }}
    />
  );
}
