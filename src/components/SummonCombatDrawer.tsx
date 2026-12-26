import { useState } from 'react';
import { CombatEncounterState } from '../types/combat';
import { formatMultiattackSteps, multiattackOf } from '../engine/multiattack';
import { Activity, CompendiumEntity, CreatureSize, MonsterStatMeta, MultiattackStep } from '../types/compendium';
import { ActionEconomy, STANDARD_CONDITIONS } from '../types/core';
import { BUILTIN_CONTENT_PACKS } from '../engine/srd-packs';
import { dedupeCompendium } from '../engine/compendium-dedupe';
import { readStoredSourcePriority } from '../storage/source-priority';
import { CONDITION_RULES } from '../engine/conditions';
import { getQualitativeHealthLabel } from '../engine/dm-tools';
import { evaluateEncounterDifficulty } from '../engine/encounter-math';
import { AiProposalsStrip } from './AiProposalsStrip';
import type { AiProposalEntry } from '../engine/live-sync';

interface SummonDrawerProps {
  encounter: CombatEncounterState;
  encounterList: CombatEncounterState[];
  partyLevels: number[];
  pendingConcDc: number | null;
  playerView: boolean;
  onSwitchEncounter: (id: string) => void;
  onCreateEncounter: (name: string) => Promise<void>;
  onDuplicateEncounter: () => Promise<void>;
  onDeleteEncounter: (id: string) => Promise<void>;
  onAddPartyToEncounter: () => void;
  onRollAllInitiative: () => void;
  onOpenBattlemap: () => void;
  onNextTurn: () => void;
  onResetEncounter: () => void;
  onInspectCombatant: (id: string) => void;
  onToggleCombatantHidden: (id: string) => void;
  onSetCombatantSize: (id: string, size: CreatureSize) => void;
  onAdjustLegendary: (id: string, delta: number) => void;
  onToggleOrRollRecharge: (id: string, abilityName: string) => void;
  onAddTimedEffect: (name: string, rounds: number) => void;
  onAdjustCombatantHp: (id: string, delta: number) => void;
  onSetCombatantInitiative: (id: string, initiative: number) => void;
  onMoveCombatantOrder?: (id: string, delta: -1 | 1) => void;
  onToggleCombatantCondition: (id: string, condition: string) => void;
  onToggleCombatantEconomy: (id: string, economy: ActionEconomy) => void;
  onRemoveCombatant: (id: string) => void;
  onTriggerCombatantActivity: (combatantName: string, act: Activity, targetIds?: string[]) => void;
  onDropConcentration: (sourceId: string) => void;
  onRollConcentrationSave: (dc?: number) => void;
  selectedTargetIds: string[];
  onToggleTarget: (id: string) => void;
  onClearTargets: () => void;
  onTargetAttack: (attackerName: string, targetIds: string[], act: Activity) => void;
  onTriggerMultiattack?: (attackerName: string, targetIds: string[], steps: readonly MultiattackStep[], actions: readonly Activity[]) => void;
  onTargetSave: (attackerName: string, targetIds: string[], act: Activity) => void;
  onOpenEncounterBuilder: () => void;
  onStartCombat?: () => void;
  /** Host: proposals from AI seats on Approve, waiting for the DM. */
  aiProposals?: AiProposalEntry[];
  onDecideAiProposal?: (proposalId: string, approved: boolean) => void;
  compendiumMonsters?: CompendiumEntity[];
  hideBattlemapButton?: boolean;
  isPlayerRole?: boolean;
  /** Player: set only while it is this player's own turn; shows the End turn button. */
  onEndMyTurn?: () => void;
  /**
   * Live Table player: the one combatant (their own token) whose HP, conditions, initiative and turn economy can be
   * changed here. Other rows are read-only, because a player's edits to them never reach the DM. Undefined = no limit.
   */
  editableCombatantId?: string | null;
  onAddMonster: (
    name: string,
    ac: number,
    hp: number,
    dexMod: number,
    actions?: Activity[],
    cr?: string,
    extraMeta?: MonsterStatMeta,
    notes?: string
  ) => void;
  onSpawnMonster: (name: string, count: number) => void;
}

function getCombatHpClass(current: number, max: number): string {
  if (max <= 0) return 'hp-low';
  const ratio = current / max;
  if (ratio > 0.5) return 'hp-high';
  if (ratio > 0.25) return 'hp-mid';
  return 'hp-low';
}

export function SummonCombatDrawer({
  encounter,
  encounterList,
  partyLevels,
  pendingConcDc,
  playerView,
  onSwitchEncounter,
  onCreateEncounter,
  onDuplicateEncounter,
  onDeleteEncounter,
  onAddPartyToEncounter,
  onRollAllInitiative,
  onOpenBattlemap,
  onNextTurn,
  onResetEncounter,
  onInspectCombatant,
  onToggleCombatantHidden,
  onSetCombatantSize,
  onAdjustLegendary,
  onToggleOrRollRecharge,
  onAddTimedEffect,
  onAdjustCombatantHp,
  onSetCombatantInitiative,
  onMoveCombatantOrder,
  onToggleCombatantCondition,
  onToggleCombatantEconomy,
  onRemoveCombatant,
  onTriggerCombatantActivity,
  onDropConcentration,
  onRollConcentrationSave,
  selectedTargetIds,
  onToggleTarget,
  onClearTargets,
  onTargetAttack,
  onTriggerMultiattack,
  onTargetSave,
  onOpenEncounterBuilder,
  onStartCombat,
  aiProposals = [],
  onDecideAiProposal,
  editableCombatantId,
  compendiumMonsters,
  hideBattlemapButton = false,
  isPlayerRole = false,
  onEndMyTurn,
  onAddMonster,
  onSpawnMonster,
}: SummonDrawerProps) {
  const [showAddCreature, setShowAddCreature] = useState(false);
  const [showEffectForm, setShowEffectForm] = useState(false);
  const [mobName, setMobName] = useState('');
  const [mobAc, setMobAc] = useState('14');
  const [mobHp, setMobHp] = useState('32');
  const [mobCr, setMobCr] = useState('1');
  const [mobSearch, setMobSearch] = useState('');
  const [srdMobId, setSrdMobId] = useState('');
  const [effectNameInput, setEffectNameInput] = useState('');
  const [effectRoundsInput, setEffectRoundsInput] = useState('10');
  const [mobCond, setMobCond] = useState<string>('');
  const [maPickerId, setMaPickerId] = useState<string | null>(null);
  const [hpDeltas, setHpDeltas] = useState<Record<string, string>>({});
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  /** `expanded` is what the row shows now (the active combatant starts expanded): the click flips it. */
  const toggleExpanded = (id: string, expanded: boolean) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !expanded }));
  };

  const srdMonsters = dedupeCompendium(
    compendiumMonsters && compendiumMonsters.length > 0
      ? compendiumMonsters
      : BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).filter(
          (e) => e.category === 'monster' && e.monsterMeta
        ),
    readStoredSourcePriority()
  );
  const filteredSrdMonsters = srdMonsters
    .filter((m) => {
      const q = mobSearch.trim().toLowerCase();
      if (!q) return true;
      return `${m.name} ${m.monsterMeta?.cr ?? ''} ${m.ruleset}`.toLowerCase().includes(q);
    })
    .sort((a, b) => {
      const q = mobSearch.trim().toLowerCase();
      if (q) {
        const rank = (name: string) => {
          const lower = name.toLowerCase();
          if (lower === q) return 0;
          if (lower.startsWith(q)) return 1;
          if (lower.split(/\W+/).some((w) => w.startsWith(q))) return 2;
          return 3;
        };
        const diff = rank(a.name) - rank(b.name);
        if (diff !== 0) return diff;
      }
      return a.name.localeCompare(b.name);
    })
    .slice(0, 80);
  const visibleCombatants = playerView
    ? encounter.combatants.filter((c) => !c.hidden || c.kind === 'pc')
    : encounter.combatants;

  const monsterCrs = encounter.combatants
    .filter((c) => c.kind === 'monster')
    .map((c) => c.cr ?? '1');
  const difficulty =
    monsterCrs.length > 0 ? evaluateEncounterDifficulty(partyLevels, monsterCrs) : null;

  const applyCombatantDelta = (id: string, sign: 1 | -1) => {
    const raw = hpDeltas[id] ?? '';
    const amount = Math.abs(Number.parseInt(raw, 10));
    if (!Number.isNaN(amount) && amount > 0) {
      onAdjustCombatantHp(id, sign * amount);
      setHpDeltas((prev) => ({ ...prev, [id]: '' }));
    }
  };

  return (
    <aside className="pane combat-drawer" aria-label="Encounter and Linked Summons">
      {!isPlayerRole && onDecideAiProposal && (
        <AiProposalsStrip proposals={aiProposals} combatants={encounter.combatants} onDecide={onDecideAiProposal} />
      )}
      <div className="card forge-stack">
        {/* encounter management is hidden for the player role; a DM previewing Player View keeps it */}
        {isPlayerRole ? (
          <div className="forge-section-label">{encounter.name}</div>
        ) : (
        <div className="forge-row-between">
          <select
            aria-label="Active encounter"
            className="forge-input combat-drawer__input"
            value={encounter.id}
            onChange={(e) => onSwitchEncounter(e.target.value)}
          >
            {encounterList.map((enc) => (
              <option key={enc.id} value={enc.id}>
                {enc.name}
              </option>
            ))}
          </select>
          <div className="forge-row">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void onCreateEncounter(`Encounter ${encounterList.length + 1}`)}
              title="Create new encounter"
            >
              + New
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void onDuplicateEncounter()}
              title="Duplicate current encounter"
            >
              Dup
            </button>
            {encounterList.length > 1 && (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => void onDeleteEncounter(encounter.id)}
                title="Delete current encounter"
              >
                Del
              </button>
            )}
          </div>
        </div>
        )}

        <div className="forge-row-between wrap">
          <div className="tabular forge-muted text-sm">
            Round {encounter.round} • {encounter.combatants.length} Combatants
            {difficulty && (
              <span
                className="cost-badge combat-drawer__cost-badge"
                style={{ color:
                    difficulty.rating === 'Deadly'
                      ? 'var(--accent-red)'
                      : difficulty.rating === 'Hard'
                      ? 'var(--accent-amber)'
                      : 'var(--accent-green)' }}
              >
                {difficulty.rating.toUpperCase()} • {difficulty.adjustedXp.toLocaleString()} adj XP
              </span>
            )}
          </div>
          <div className="forge-row wrap">
            {!isPlayerRole && (
              <>
                {onStartCombat && (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={onStartCombat}
                    title="Roll initiative for monsters and PCs without a connected player, and flash the Roll Initiative alert on connected players' browsers"
                  >
                    Start combat
                  </button>
                )}
                <button type="button" className="btn btn-sm" onClick={onAddPartyToEncounter} title="Drop all saved PCs into encounter">
                  + Party
                </button>
                <button type="button" className="btn btn-sm" onClick={onRollAllInitiative} title="Roll 1d20 + DEX again for every combatant (players included)">
                  Reroll all
                </button>
              </>
            )}
            {!hideBattlemapButton && (
              <button type="button" className="btn btn-sm" onClick={onOpenBattlemap}>
                Battlemap
              </button>
            )}
            {!isPlayerRole && (
              <>
                <button type="button" className="btn btn-sm" onClick={onResetEncounter} title="Clear monsters/summons and reset to Round 1">
                  Reset
                </button>
                {!encounter.initiativeRolled && (
                  <button type="button" className="btn btn-sm btn-primary" onClick={onNextTurn}>
                    Next Turn
                  </button>
                )}
              </>
            )}
            {isPlayerRole && onEndMyTurn && (
              <button type="button" className="btn btn-primary" onClick={onEndMyTurn} title="Tell the DM your turn is over">
                End turn
              </button>
            )}
          </div>
        </div>
      </div>

      {!playerView && (
        <div className="card forge-stack">
          <div className="card-header">
            <div className="forge-section-label">ENCOUNTER</div>
            <div className="forge-row">
              <button
                type="button"
                className={`pill ${showAddCreature ? 'active' : ''}`}
                onClick={() => setShowAddCreature((v) => !v)}
              >
                {showAddCreature ? 'Hide Add' : '+ Add Creature'}
              </button>
              <button type="button" className="btn btn-primary" onClick={onOpenEncounterBuilder}>
                Builder / Forge
              </button>
            </div>
          </div>
          {selectedTargetIds.length > 0 && (
            <div className="subpanel forge-row-between combat-drawer__subpanel">
              <div className="pill-row">
                <span className="muted-label">Targets ({selectedTargetIds.length}):</span>
                {encounter.combatants
                  .filter((c) => selectedTargetIds.includes(c.id))
                  .map((c) => (
                    <span key={c.id} className="badge tabular">
                      {c.kind === 'pc' || !playerView
                        ? `${c.name} (AC ${c.ac} • ${c.hp.current}/${c.hp.max})`
                        : c.name}
                    </span>
                  ))}
              </div>
              <button type="button" className="btn" onClick={onClearTargets}>
                Clear Targets
              </button>
            </div>
          )}
          {showAddCreature && (
            <>
              <input
                aria-label="Search compendium monsters"
                type="text"
                className="forge-input combat-drawer__input-2"
                placeholder={`Search ${srdMonsters.length} monsters (name, CR, 2024)...`}
                value={mobSearch}
                onChange={(e) => setMobSearch(e.target.value)}
              />
              <div className="forge-row">
            <select
              aria-label="Quick add SRD monster"
              className="forge-input combat-drawer__input-3"
              value={srdMobId}
              onChange={(e) => setSrdMobId(e.target.value)}
            >
              <option value="">
                Pick Monster ({filteredSrdMonsters.length} shown of {srdMonsters.length})...
              </option>
              {filteredSrdMonsters.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} [{m.ruleset}] (CR {m.monsterMeta?.cr ?? '?'} • HP {m.monsterMeta?.hp})
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!srdMobId}
              onClick={() => {
                const chosen = srdMonsters.find((m) => m.id === srdMobId);
                if (!chosen?.monsterMeta) return;
                onAddMonster(
                  chosen.name,
                  chosen.monsterMeta.ac,
                  chosen.monsterMeta.hp,
                  chosen.monsterMeta.dexModifier,
                  chosen.activities,
                  chosen.monsterMeta.cr,
                  chosen.monsterMeta,
                  chosen.entries.join(' ')
                );
                setSrdMobId('');
              }}
            >
              +Spawn
            </button>
          </div>
          <div className="forge-stack gap-2">
            <input
              aria-label="Enemy or NPC name"
              type="text"
              placeholder="Custom NPC/Monster name..."
              value={mobName}
              onChange={(e) => setMobName(e.target.value)}
              className="forge-input combat-drawer__input-4"
            />
            <div className="combat-drawer__div">
              <input
                aria-label="Enemy AC"
                type="number"
                title="AC"
                placeholder="AC"
                value={mobAc}
                onChange={(e) => setMobAc(e.target.value)}
                className="forge-input tabular combat-drawer__input-5"
              />
              <input
                aria-label="Enemy HP"
                type="number"
                title="HP"
                placeholder="HP"
                value={mobHp}
                onChange={(e) => setMobHp(e.target.value)}
                className="forge-input tabular combat-drawer__input-5"
              />
              <input
                aria-label="Enemy CR"
                type="text"
                title="CR (e.g. 1/4, 3)"
                placeholder="CR"
                value={mobCr}
                onChange={(e) => setMobCr(e.target.value)}
                className="forge-input tabular combat-drawer__input-5"
              />
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  if (!mobName.trim()) return;
                  const cleanName = mobName.trim();
                  onAddMonster(
                    cleanName,
                    Number.parseInt(mobAc, 10) || 12,
                    Number.parseInt(mobHp, 10) || 20,
                    1,
                    [
                      {
                        id: `act-custom-${Date.now().toString(36)}`,
                        name: 'Strike',
                        type: 'attack',
                        actionEconomy: 'action',
                        attackBonusFormula: '+4',
                        damageFormula: '1d8+2',
                        damageType: 'slashing',
                        description: `${cleanName} melee/ranged strike (+4 to hit, 1d8+2 slashing damage).`,
                      },
                    ],
                    mobCr.trim() || '1'
                  );
                  setMobName('');
                }}
              >
                +Add
              </button>
            </div>
          </div>
            </>
          )}
          {encounter.combatants.length <= 1 && (
            <button
              type="button"
              className="btn"
              onClick={() => onSpawnMonster('Goblin', 2)}
            >
              Quick Demo: Spawn 2× Goblin
            </button>
          )}
        </div>
      )}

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

      {playerView && selectedTargetIds.length > 0 && (
        <div
          className="subpanel forge-row-between combat-drawer__subpanel-2"
        >
          <span className="text-sm">
            <strong>Targets ({selectedTargetIds.length}):</strong>{' '}
            {encounter.combatants
              .filter((c) => selectedTargetIds.includes(c.id))
              .map((c) => c.name)
              .join(', ')}
          </span>
          <button type="button" className="pill" onClick={onClearTargets}>
            Clear
          </button>
        </div>
      )}

      {visibleCombatants.map((node) => {
        const isActive = encounter.combatants[encounter.activeTurnIndex]?.id === node.id;
        const isDown = node.hp.current <= 0;
        const isExpanded = expandedIds[node.id] ?? isActive;
        const hpPct = node.hp.max > 0 ? Math.max(0, Math.min(100, (node.hp.current / node.hp.max) * 100)) : 0;
        const hideHp = playerView && node.kind !== 'pc';
        const readOnly = hideHp || (editableCombatantId !== undefined && node.id !== editableCombatantId && node.characterId !== editableCombatantId);
        if (!isExpanded) {
          // one compact row: the active combatant and the one you click show the full card below
          const targeted = selectedTargetIds.includes(node.id);
          return (
            <div
              key={node.id}
              className={`card combatant-row ${isDown ? 'combatant-row--down' : ''} ${node.hidden ? 'combatant-row--hidden' : ''} ${node.ownerId ? 'combatant-row--owned' : ''}`}
              data-combatant-row={node.id}
              onClick={() => toggleExpanded(node.id, isExpanded)}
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
                  toggleExpanded(node.id, isExpanded);
                }}
              >
                ▾
              </button>
            </div>
          );
        }
        return (
          <div
            key={node.id}
            className={`card ${isActive ? 'combatant-active' : ''}`}
            onClick={() => toggleExpanded(node.id, isExpanded)}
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
                  onClick={() => toggleExpanded(node.id, isExpanded)}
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

            {isExpanded && (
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

                {!playerView && (node.legendaryActions || (node.rechargeStates && node.rechargeStates.length > 0)) && (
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
                      value={hpDeltas[node.id] ?? ''}
                      onChange={(e) => setHpDeltas((prev) => ({ ...prev, [node.id]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          applyCombatantDelta(node.id, -1);
                        }
                      }}
                      className="forge-input tabular combat-drawer__input-10"
                    />
                    <button type="button" className="btn btn-danger" onClick={() => applyCombatantDelta(node.id, -1)}>
                      Dmg
                    </button>
                    <button type="button" className="btn btn-primary" onClick={() => applyCombatantDelta(node.id, 1)}>
                      Heal
                    </button>
                    <select
                      aria-label={`${node.name} condition`}
                      className="forge-input combat-drawer__input-11"
                      value={mobCond}
                      onChange={(e) => setMobCond(e.target.value)}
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
            )}
          </div>
        );
      })}
    </aside>
  );
}

export { CommandPalette } from './CommandPalette';
export { StatusConsole } from './StatusConsole';
