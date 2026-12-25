import { FormEvent, useEffect, useRef, useState } from 'react';
import { CombatEncounterState } from '../types/combat';
import { formatMultiattackSteps, multiattackOf } from '../engine/multiattack';
import { Activity, CompendiumEntity, CreatureSize, MonsterStatMeta, MultiattackStep } from '../types/compendium';
import { ActionEconomy, STANDARD_CONDITIONS } from '../types/core';
import { BUILTIN_CONTENT_PACKS } from '../engine/srd-packs';
import { extractSrdSpellcasterClasses, spellOnClassList } from '../engine/classes';
import { DuplicatesReview } from './DuplicatesReview';
import { ContentFixEditor } from './ContentFixEditor';
import { ContentFixesReview, type ContentFixApi } from './ContentFixesReview';
import { PacksPanel, type PackApi } from './PacksPanel';
import { SpellListEditor, type SpellListApi } from './SpellListEditor';
import { PackGapsPanel } from './PackGapsPanel';
import {
  dedupeCompendium,
  DEFAULT_SOURCE_PRIORITY,
  type DuplicateAction,
  type DuplicateDecision,
  type NearDuplicateGroup,
  type SourceTier,
} from '../engine/compendium-dedupe';
import { readStoredSourcePriority } from '../storage/source-priority';
import { CONDITION_RULES } from '../engine/conditions';
import { getQualitativeHealthLabel } from '../engine/dm-tools';
import { evaluateEncounterDifficulty } from '../engine/encounter-math';
import { ConsoleLine } from '../state/useSheetStore';
import { GameLogCard } from './GameLogCard';
import { lastRollLine, matchesLogFilter, type GameLogFilter } from '../engine/game-log';
import { DiceIcon } from './Icons';
import { EntityDetail } from './EntityDetail';
import { ModalDialog } from './ModalDialog';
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
                      placeholder="Amt (Enter=Dmg)"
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

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  /** 'compendium' (default): look things up. 'content': packs, imports, duplicates, gaps, fixes, class spell lists. */
  section?: 'compendium' | 'content';
  /** Content & packs: the tab to open on ('packs', 'import', 'pdf', 'markdown', 'json', 'dupes', 'gaps', 'lists', 'fixes'). */
  initialContentTab?: string | null;
  isPlayerRole?: boolean;
  initialCategory?: 'all' | CompendiumEntity['category'];
  initialRuleset?: 'all' | '2014' | '2024';
  ownedItemNames?: string[];
  characterClasses?: string[];
  maxCastableSpellLevel?: number;
  searchCompendium: (query: string) => CompendiumEntity[];
  onAddCompendiumItem: (item: CompendiumEntity) => void;
  onInstallContentPack: (packId: string) => Promise<void>;
  onSyncFree5ePack?: () => Promise<void>;
  free5eSyncing?: boolean;
  free5eCount?: number;
  onImportDdbPdf: (file: File) => Promise<void>;
  /** Raw compendium + the duplicate-review state for the Duplicates tab. */
  allEntities?: readonly CompendiumEntity[];
  sourcePriority?: readonly SourceTier[];
  dupDecisions?: readonly DuplicateDecision[];
  onResolveDuplicate?: (group: NearDuplicateGroup, action: DuplicateAction, keepId?: string) => void | Promise<void>;
  onUndoDuplicate?: (groupId: string) => void | Promise<void>;
  /** Flag it, fix it, review it: the Fixes tab and the Report / fix button on entries. */
  fixApi?: ContentFixApi;
  /** Installed packs: list, add from GitHub, update, uninstall. */
  packApi?: PackApi;
  /** Class spell lists: the "Class spell lists" tab. */
  spellListApi?: SpellListApi;
  /** Opens the dialog straight on the fix editor for this entry (from the item inspector). */
  initialFixEntityId?: string | null;
  onImportHomebrew: (rawMarkdown: string) => Promise<void>;
  /** Opens the Homebrew Builder on a blank form ("New..."). */
  onNewHomebrew?: (kind: 'monster' | 'spell' | 'item' | 'feature') => void;
  /** Opens the Homebrew Builder on a copy of this entry ("Copy as homebrew"). */
  onCopyAsHomebrew?: (entityId: string) => void;
  onImportJsonText: (rawJson: string, fileName?: string) => Promise<void>;
}

type PaletteTab = 'search' | 'packs' | 'pdf' | 'markdown' | 'json' | 'dupes' | 'fixes' | 'lists' | 'gaps';
const IMPORT_TABS: readonly PaletteTab[] = ['pdf', 'markdown', 'json'];

function contentTabFrom(name: string | null | undefined): PaletteTab {
  switch (name) {
    case 'import':
    case 'pdf':
      return 'pdf';
    case 'markdown':
    case 'json':
    case 'dupes':
    case 'fixes':
    case 'lists':
    case 'gaps':
      return name;
    default:
      return 'packs';
  }
}

export function CommandPalette({
  isOpen,
  onClose,
  section: sectionProp = 'compendium',
  initialContentTab = null,
  isPlayerRole = false,
  initialCategory = 'all',
  initialRuleset = 'all',
  ownedItemNames = [],
  characterClasses = [],
  maxCastableSpellLevel = 9,
  searchCompendium,
  onAddCompendiumItem,
  onInstallContentPack,
  onSyncFree5ePack,
  free5eSyncing = false,
  free5eCount = 0,
  onImportDdbPdf,
  allEntities,
  sourcePriority,
  dupDecisions,
  onResolveDuplicate,
  onUndoDuplicate,
  fixApi,
  packApi,
  spellListApi,
  initialFixEntityId = null,
  onImportHomebrew,
  onNewHomebrew,
  onCopyAsHomebrew,
  onImportJsonText,
}: CommandPaletteProps) {
  const [section, setSection] = useState<'compendium' | 'content'>(sectionProp);
  const [tab, setTab] = useState<PaletteTab>('search');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [fixTargetId, setFixTargetId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<'all' | CompendiumEntity['category']>(initialCategory);
  const [rulesetFilter, setRulesetFilter] = useState<'all' | '2014' | '2024'>(initialRuleset);
  const [customOnly, setCustomOnly] = useState(false);
  const [spellLevelFilter, setSpellLevelFilter] = useState<'all' | number>('all');
  const [spellTagFilter, setSpellTagFilter] = useState<'all' | 'conc' | 'ritual'>('all');
  const [classCastableOnly, setClassCastableOnly] = useState(false);
  const [showAllMatches, setShowAllMatches] = useState(false);
  const [query, setQuery] = useState('');
  const [pasteText, setPasteText] = useState('');

  useEffect(() => {
    if (isOpen) {
      const sec = initialFixEntityId ? 'content' : sectionProp;
      setSection(sec);
      setTab(sec === 'content' ? (initialFixEntityId ? 'fixes' : contentTabFrom(initialContentTab)) : 'search');
      setSelectedId(null);
      setCategoryFilter(initialCategory);
      setRulesetFilter(initialRuleset);
      setSpellLevelFilter('all');
      setSpellTagFilter('all');
      setShowAllMatches(false);
      setQuery('');
      setClassCastableOnly(initialCategory === 'spell' && maxCastableSpellLevel > 0);
      setFixTargetId(initialFixEntityId);
    }
  }, [isOpen, sectionProp, initialContentTab, initialCategory, initialRuleset, maxCastableSpellLevel, initialFixEntityId]);

  // showModal() puts focus on the first control (Close); a player who pressed Ctrl+K wants to type at once
  useEffect(() => {
    if (isOpen && section === 'compendium' && tab === 'search' && !fixTargetId) searchRef.current?.focus();
  }, [isOpen, section, tab, fixTargetId]);

  const charClassSet = extractSrdSpellcasterClasses(characterClasses);
  const allMatches = searchCompendium(query)
    .filter(
      (item) =>
        (categoryFilter === 'all' || item.category === categoryFilter || (categoryFilter === 'armor' && item.category === 'shield')) &&
        (rulesetFilter === 'all' || item.ruleset === rulesetFilter) &&
        (!customOnly ||
          item.ruleset === 'homebrew' ||
          (!item.source.startsWith('SRD') && !item.source.startsWith('5e'))) &&
        (categoryFilter !== 'spell' || spellLevelFilter === 'all' || (item.spellLevel ?? 0) === spellLevelFilter) &&
        (categoryFilter !== 'spell' ||
          !classCastableOnly ||
          ((item.spellLevel ?? 0) <= maxCastableSpellLevel && spellOnClassList(item, charClassSet))) &&
        (categoryFilter !== 'spell' ||
          spellTagFilter === 'all' ||
          (spellTagFilter === 'conc' && Boolean(item.concentration)) ||
          (spellTagFilter === 'ritual' && Boolean(item.ritual)))
    )
    .sort((a, b) => {
      if (categoryFilter === 'spell') {
        const lvlDiff = (a.spellLevel ?? 0) - (b.spellLevel ?? 0);
        if (lvlDiff !== 0) return lvlDiff;
      }
      return a.name.localeCompare(b.name);
    });
  const matches =
    categoryFilter === 'spell' || showAllMatches ? allMatches : allMatches.slice(0, 120);
  const ownedSet = new Set(ownedItemNames.map((n) => n.toLowerCase()));
  const selected = matches.find((m) => m.id === selectedId) ?? matches[0];
  const moveSelection = (delta: number) => {
    if (matches.length === 0) return;
    const at = selected ? matches.findIndex((m) => m.id === selected.id) : -1;
    const next = matches[Math.min(matches.length - 1, Math.max(0, at + delta))];
    if (!next) return;
    setSelectedId(next.id);
    document.getElementById(`cmp-row-${next.id}`)?.scrollIntoView?.({ block: 'nearest' });
  };
  const fixTarget = fixApi && fixTargetId ? fixApi.getEffective(fixTargetId) : undefined;
  const pendingFixCount = fixApi ? fixApi.fixes.filter((f) => f.status === 'proposed').length : 0;

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      className="forge-dialog-palette"
      title={section === 'compendium' ? 'Compendium' : 'Content & packs'}
    >
      {section === 'content' && (
        <>
          <div className="pill-row combat-drawer__pill-row-2">
            <button type="button" className={`pill ${tab === 'packs' ? 'active' : ''}`} onClick={() => setTab('packs')}>
              SRD &amp; DLC Packs
            </button>
            <button
              type="button"
              className={`pill ${IMPORT_TABS.includes(tab) ? 'active' : ''}`}
              onClick={() => {
                if (!IMPORT_TABS.includes(tab)) setTab('pdf');
              }}
            >
              Import
            </button>
            {onNewHomebrew && (
              <button
                type="button"
                className="pill"
                title="Build a monster, spell, item or feature with forms"
                onClick={() =>
                  onNewHomebrew(
                    categoryFilter === 'spell'
                      ? 'spell'
                      : categoryFilter === 'weapon' || categoryFilter === 'armor' || categoryFilter === 'shield' || categoryFilter === 'gear'
                        ? 'item'
                        : categoryFilter === 'feat' || categoryFilter === 'feature'
                          ? 'feature'
                          : 'monster'
                  )
                }
              >
                New…
              </button>
            )}
            {allEntities && onResolveDuplicate && onUndoDuplicate && (
              <button type="button" className={`pill ${tab === 'dupes' ? 'active' : ''}`} onClick={() => setTab('dupes')}>
                Duplicates
              </button>
            )}
            {fixApi && packApi && (
              <button type="button" className={`pill ${tab === 'gaps' ? 'active' : ''}`} onClick={() => setTab('gaps')}>
                Gaps
              </button>
            )}
            {spellListApi && (
              <button type="button" className={`pill ${tab === 'lists' ? 'active' : ''}`} onClick={() => setTab('lists')}>
                Class spell lists
              </button>
            )}
            {fixApi && (
              <button
                type="button"
                className={`pill ${tab === 'fixes' ? 'active' : ''}`}
                onClick={() => {
                  setTab('fixes');
                  setFixTargetId(null);
                }}
              >
                Fixes
                {pendingFixCount > 0 ? ` (${pendingFixCount})` : ''}
              </button>
            )}
          </div>
          {IMPORT_TABS.includes(tab) && (
            <div className="pill-row combat-drawer__pill-row-2" role="group" aria-label="Import format">
              <button type="button" className={`pill ${tab === 'pdf' ? 'active' : ''}`} onClick={() => setTab('pdf')}>
                D&amp;D Beyond PDF
              </button>
              <button type="button" className={`pill ${tab === 'markdown' ? 'active' : ''}`} onClick={() => setTab('markdown')}>
                Paste Markdown
              </button>
              <button type="button" className={`pill ${tab === 'json' ? 'active' : ''}`} onClick={() => setTab('json')}>
                5e.tools / Backup JSON
              </button>
            </div>
          )}
        </>
      )}

        {fixApi && fixTarget && (
          <ContentFixEditor
            entity={fixTarget}
            onSubmit={async (edited, note) => {
              const r = await fixApi.propose(fixTarget.id, edited, note);
              if (!r.ok) return r.error;
              setFixTargetId(null);
              setSection('content');
              setTab('fixes');
              return null;
            }}
            onCancel={() => setFixTargetId(null)}
          />
        )}

        {section === 'compendium' && tab === 'search' && !fixTarget && (
          <div
            className="compendium"
            onKeyDown={(e) => {
              const t = e.target as HTMLElement;
              const inList = t instanceof HTMLInputElement || t.classList.contains('compendium__row');
              if (!inList) return;
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                moveSelection(e.key === 'ArrowDown' ? 1 : -1);
              }
            }}
          >
            <input
              ref={searchRef}
              aria-label="Search compendium"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search local spells, weapons, armor, feats, monsters..."
              className="combat-drawer__input-12"
            />
            <div className="pill-row combat-drawer__pill-row-3">
              {(['all', 'spell', 'monster', 'weapon', 'armor', 'gear', 'feat', 'feature', 'background', 'species'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`pill ${categoryFilter === cat ? 'active' : ''}`}
                  onClick={() => setCategoryFilter(cat)}
                >
                  {cat.toUpperCase()}
                </button>
              ))}
              <span className="combat-drawer__span-2">|</span>
              {(['all', '2014', '2024'] as const).map((rs) => (
                <button
                  key={rs}
                  type="button"
                  className={`pill ${rulesetFilter === rs ? 'active' : ''}`}
                  onClick={() => setRulesetFilter(rs)}
                >
                  {rs === 'all' ? 'ALL RULES' : rs === '2024' ? '2024 (Modern)' : '2014'}
                </button>
              ))}
              <button
                type="button"
                className={`pill ${customOnly ? 'active' : ''}`}
                onClick={() => setCustomOnly((v) => !v)}
                title="Show only Homebrew, DLC, and Repo-synced content"
              >
                DLC / REPO
              </button>
              <span className="badge tabular combat-drawer__btn">
                {matches.length}/{allMatches.length}
              </span>
              <button
                type="button"
                className="pill"
                title="Packs, imports, duplicates, gaps, fixes and class spell lists"
                onClick={() => {
                  setSection('content');
                  setTab('packs');
                }}
              >
                Content &amp; packs…
              </button>
              {allMatches.length > matches.length && (
                <button
                  type="button"
                  className="pill"
                  onClick={() => setShowAllMatches(true)}
                >
                  Show all {allMatches.length}
                </button>
              )}
            </div>
            {categoryFilter === 'spell' && (
              <div className="pill-row combat-drawer__pill-row-3">
                <button
                  type="button"
                  className={`pill ${spellLevelFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setSpellLevelFilter('all')}
                >
                  All Lvls
                </button>
                {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    className={`pill tabular ${spellLevelFilter === lvl ? 'active' : ''}`}
                    onClick={() => setSpellLevelFilter(lvl)}
                  >
                    {lvl === 0 ? 'Cantrip' : `L${lvl}`}
                  </button>
                ))}
                <span className="combat-drawer__span-2">|</span>
                <button
                  type="button"
                  className={`pill ${spellTagFilter === 'conc' ? 'active' : ''}`}
                  onClick={() => setSpellTagFilter((t) => (t === 'conc' ? 'all' : 'conc'))}
                >
                  CONC
                </button>
                <button
                  type="button"
                  className={`pill ${spellTagFilter === 'ritual' ? 'active' : ''}`}
                  onClick={() => setSpellTagFilter((t) => (t === 'ritual' ? 'all' : 'ritual'))}
                >
                  RITUAL
                </button>
                {characterClasses.length > 0 && (
                  <button
                    type="button"
                    className={`pill ${classCastableOnly ? 'active' : ''}`}
                    title={`Filter to spells usable by ${characterClasses.join('/')} up to Spell Level ${maxCastableSpellLevel}`}
                    onClick={() => setClassCastableOnly((v) => !v)}
                  >
                    {characterClasses.join('/')} (≤ L{maxCastableSpellLevel})
                  </button>
                )}
              </div>
            )}
            <div className="compendium__panes">
              <div className="compendium__list" aria-label="Results">
                {matches.map((item) => (
                  <button
                    key={item.id}
                    id={`cmp-row-${item.id}`}
                    type="button"
                    tabIndex={selected?.id === item.id ? 0 : -1}
                    aria-pressed={selected?.id === item.id}
                    className={`compendium__row ${selected?.id === item.id ? 'is-selected' : ''}`}
                    onClick={() => setSelectedId(item.id)}
                  >
                    <strong>{item.name}</strong>
                    {item.fixedBy && item.fixedBy.length > 0 && (
                      <span className="badge badge-fixed" title="An approved fix is applied to this entry">fixed</span>
                    )}
                    <span className="combat-drawer__span-3">
                      {item.category === 'spell'
                        ? `${(item.spellLevel ?? 0) === 0 ? 'Cantrip' : `Lvl ${item.spellLevel}`}`
                        : item.category.toUpperCase()}
                      {' • '}
                      {item.source} • {item.ruleset}
                    </span>
                    {item.alsoIn && item.alsoIn.length > 0 && (
                      <span className="forge-muted text-sm">also in: {item.alsoIn.join(', ')}</span>
                    )}
                    {item.category === 'spell' && (
                      <span className="combat-drawer__div-5">
                        {[item.castingTime, item.range, item.concentration ? 'CONC' : '', item.ritual ? 'RITUAL' : '']
                          .filter(Boolean)
                          .join(' • ')}
                      </span>
                    )}
                  </button>
                ))}
                {matches.length === 0 && <div className="forge-muted text-md">Nothing matches.</div>}
              </div>
              <div className="compendium__detail" aria-label="Details" data-compendium-detail>
                {selected ? (
                  <>
                    <div className="forge-row wrap gap-2 compendium__actions">
                      {selected.category === 'monster' && isPlayerRole ? (
                        <span className="badge" title="Switch to DM role to spawn monsters">DM Only</span>
                      ) : (
                        <button
                          type="button"
                          className={`btn ${ownedSet.has(selected.name.toLowerCase()) ? '' : 'btn-primary'}`}
                          onClick={() => {
                            onAddCompendiumItem(selected);
                            if (categoryFilter !== 'spell') {
                              onClose();
                            }
                          }}
                        >
                          {selected.category === 'monster'
                            ? '+ Encounter'
                            : ownedSet.has(selected.name.toLowerCase())
                              ? 'On Sheet ✓ (+1)'
                              : '+ Sheet'}
                        </button>
                      )}
                      {onCopyAsHomebrew && ['monster', 'spell', 'weapon', 'armor', 'shield', 'gear', 'feat', 'feature'].includes(selected.category) && (
                        <button type="button" className="btn text-sm" title="Open a copy in the Homebrew Builder" onClick={() => onCopyAsHomebrew(selected.id)}>
                          Copy as homebrew
                        </button>
                      )}
                      {fixApi && (
                        <button type="button" className="btn text-sm fix-report-btn" title="Report a mistake or propose a fix" onClick={() => setFixTargetId(selected.id)}>
                          Report / fix
                        </button>
                      )}
                    </div>
                    <EntityDetail entity={selected} />
                  </>
                ) : (
                  <div className="forge-muted text-md">Pick an entry to read it here.</div>
                )}
              </div>
            </div>
          </div>
        )}

        {section === 'content' && tab === 'packs' && (
          <div className="combat-drawer__div-6">
            {packApi && <PacksPanel api={packApi} />}
            <div className="forge-row-between combat-drawer__row-between">
              <span>All built-in SRD 5.1 / 2024 SRD 5.2 &amp; Repo content packs are automatically pre-installed.</span>
              <div className="forge-row gap-2 wrap">
                {free5eCount > 0 && (
                  <span className="badge tabular">Free5e: {free5eCount} items ✓</span>
                )}
                {onSyncFree5ePack && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={free5eSyncing}
                    onClick={async () => {
                      await onSyncFree5ePack();
                      setSection('compendium');
                      setTab('search');
                    }}
                    title="Pull native Markdown spells, feats, and gear directly from github.com/Solopass/free5e (CC-BY-4.0)"
                  >
                    {free5eSyncing
                      ? 'Syncing Solopass/free5e...'
                      : free5eCount > 0
                        ? 'Re-sync Free5e'
                        : 'Sync Free5e (Solopass/free5e)'}
                  </button>
                )}
                <button
                  type="button"
                  className="btn"
                  onClick={async () => {
                    for (const p of BUILTIN_CONTENT_PACKS) {
                      await onInstallContentPack(p.id);
                    }
                    setSection('compendium');
                    setTab('search');
                  }}
                >
                  Re-sync All
                </button>
              </div>
            </div>
            {BUILTIN_CONTENT_PACKS.map((pack) => (
              <div
                key={pack.id}
                className="card combat-drawer__card"
              >
                <div>
                  <strong>{pack.name}</strong>{' '}
                  <span className="combat-drawer__span-4">
                    [{pack.ruleset.toUpperCase()} • {pack.entities.length} items]
                  </span>
                  <div className="combat-drawer__div-7">{pack.description}</div>
                </div>
                <span className="badge combat-drawer__badge">
                  Installed ✓
                </span>
              </div>
            ))}
          </div>
        )}

        {tab === 'dupes' && allEntities && onResolveDuplicate && onUndoDuplicate && (
          <DuplicatesReview
            entities={allEntities}
            priority={sourcePriority ?? DEFAULT_SOURCE_PRIORITY}
            decisions={dupDecisions ?? []}
            onResolve={onResolveDuplicate}
            onUndo={onUndoDuplicate}
          />
        )}

        {tab === 'fixes' && fixApi && !fixTarget && <ContentFixesReview api={fixApi} />}
        {tab === 'lists' && spellListApi && <SpellListEditor api={spellListApi} />}
        {tab === 'gaps' && fixApi && packApi && !fixTarget && (
          <PackGapsPanel fixApi={fixApi} packs={packApi.packs} onReportFix={(id) => setFixTargetId(id)} />
        )}

        {tab === 'pdf' && (
          <div className="combat-drawer__div-6">
            <div className="combat-drawer__div-7">
              Upload a character sheet PDF exported from <strong>D&amp;D Beyond</strong> (<em>Export to PDF</em>). Extracts character name, species, classes/levels, ability scores, HP, AC, saves, skills, weapons, and spells locally in your browser:
            </div>
            <input
              type="file"
              accept=".pdf,application/pdf"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                await onImportDdbPdf(file);
                e.target.value = '';
                onClose();
              }}
              className="combat-drawer__input-13"
            />
          </div>
        )}

        {tab === 'markdown' && (
          <div>
            <textarea
              autoFocus
              rows={7}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={`### Owlbear
Armor Class: 13
Hit Points: 59
16 (+3) 12 (+1) 17 (+3) 3 (-4) 12 (+1) 7 (-2)
Claws. +7 to hit, 2d8 + 5 slashing damage`}
              className="combat-drawer__textarea"
            />
            <div className="combat-drawer__div-8">
              <button
                type="button"
                className="btn btn-primary"
                onClick={async () => {
                  if (!pasteText.trim()) return;
                  await onImportHomebrew(pasteText);
                  setPasteText('');
                  onClose();
                }}
              >
                Parse &amp; Add
              </button>
            </div>
          </div>
        )}

        {tab === 'json' && (
          <div>
            <input
              type="file"
              accept=".json,.csv,.tsv,.md,.markdown,.txt"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const text = await file.text();
                await onImportJsonText(text, file.name);
                e.target.value = '';
                onClose();
              }}
              className="combat-drawer__input-13"
            />
            <div className="combat-drawer__div-9">
              Supports Sidereroll backup bundles, batch JSON, 5e.tools JSON datasets (<code>spell</code>, <code>item</code>, <code>feat</code>, <code>monster</code>), Markdown pages and simple CSV tables (gear, weapons, armor, spells). Anything auto-fixed or rejected is listed before you confirm.
            </div>
          </div>
        )}
    </ModalDialog>
  );
}

interface StatusConsoleProps {
  lines: ConsoleLine[];
  consoleSize: 'normal' | 'expanded' | 'collapsed';
  onCycleConsoleSize: () => void;
  onClearLog: () => void;
  onRollExpression: (label: string, expr: string) => void;
  /** Who is looking: the DM (or a table-less player) sees DM-only lines and the monster-roll switch; players can whisper. */
  role: 'idle' | 'host' | 'player';
  filter: GameLogFilter;
  onFilterChange: (f: GameLogFilter) => void;
  onSendChat: (text: string) => boolean;
  onSendWhisper: (text: string) => boolean;
  /** Host only: connected players the DM can whisper to. */
  players?: Array<{ seatId: string; name: string }>;
  onSendWhisperToPlayer?: (seatId: string, text: string) => boolean;
  dmRollsHidden: boolean;
  onToggleDmRolls: () => void;
  canLoadOlder: boolean;
  onLoadOlder: () => Promise<void>;
}

const QUICK_DICE = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'] as const;

export function StatusConsole({
  lines,
  consoleSize,
  onCycleConsoleSize,
  onClearLog,
  onRollExpression,
  role,
  filter,
  onFilterChange,
  onSendChat,
  onSendWhisper,
  players = [],
  onSendWhisperToPlayer,
  dmRollsHidden,
  onToggleDmRolls,
  canLoadOlder,
  onLoadOlder,
}: StatusConsoleProps) {
  const [diceInput, setDiceInput] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [toDm, setToDm] = useState(false);
  const [toSeat, setToSeat] = useState('');
  const [loadingOlder, setLoadingOlder] = useState(false);
  // the pinned last roll the user closed; the next roll has a new id and shows again
  const [hiddenPinId, setHiddenPinId] = useState<string | null>(null);
  const pinned = lastRollLine(lines);

  const loadOlder = async () => {
    if (loadingOlder) return;
    setLoadingOlder(true);
    try {
      await onLoadOlder();
    } finally {
      setLoadingOlder(false);
    }
  };

  // a seat that left the table falls back to Everyone
  const whisperTarget = role === 'host' ? players.find((p) => p.seatId === toSeat) : undefined;

  const handleChatSubmit = (e: FormEvent) => {
    e.preventDefault();
    const sent =
      whisperTarget && onSendWhisperToPlayer
        ? onSendWhisperToPlayer(whisperTarget.seatId, chatInput)
        : toDm && role === 'player'
          ? onSendWhisper(chatInput)
          : onSendChat(chatInput);
    if (sent) setChatInput('');
  };

  const handleRollSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!diceInput.trim()) return;
    onRollExpression('Custom Roll', diceInput.trim());
    setDiceInput('');
  };

  return (
    <footer className="status-console-shell">
      <div className="status-console-bar">
        <form className="forge-row" onSubmit={handleRollSubmit}>
          <label htmlFor="dice-console-input" className="forge-label combat-drawer__label">
            <DiceIcon size={14} /> DICE TRAY
          </label>
          <input
            id="dice-console-input"
            type="text"
            value={diceInput}
            onChange={(e) => setDiceInput(e.target.value)}
            placeholder="2d6+4, 4d6kh3, 1d20+9..."
            className="forge-input tabular combat-drawer__input-14"
          />
          <button type="submit" className="btn btn-brand">
            Roll
          </button>
        </form>

        <div className="dice-tray" aria-label="Quick dice tray">
          {QUICK_DICE.map((die) => (
            <button
              key={die}
              type="button"
              className="btn tabular"
              onClick={() => onRollExpression(`Quick ${die}`, `1${die}`)}
            >
              {die}
            </button>
          ))}
          <button
            type="button"
            className="btn tabular"
            title="Roll d20 with Advantage"
            onClick={() => onRollExpression('Quick d20 (Adv)', '2d20kh1')}
          >
            d20 Adv
          </button>
          <button
            type="button"
            className="btn tabular"
            title="Roll d20 with Disadvantage"
            onClick={() => onRollExpression('Quick d20 (Dis)', '2d20kl1')}
          >
            d20 Dis
          </button>
        </div>

        {pinned?.card && pinned.id !== hiddenPinId && (
          <div className="status-console-pin" data-last-roll={pinned.id} role="group" aria-label="Last roll">
            <span className="forge-label combat-drawer__label">LAST ROLL</span>
            <GameLogCard card={pinned.card} time={pinned.timestamp} dmOnly={pinned.visibility === 'dm_hidden'} compact />
            <button type="button" className="btn status-console-pin__close" aria-label="Hide last roll" onClick={() => setHiddenPinId(pinned.id)}>
              ×
            </button>
          </div>
        )}

        <div className="forge-row">
          <button type="button" className="btn" onClick={onClearLog}>
            Clear
          </button>
          <button
            type="button"
            className="btn"
            onClick={onCycleConsoleSize}
            title="Cycle the dice tray and log height (one line / normal / expanded)"
          >
            {consoleSize === 'expanded' ? 'Collapse' : 'Expand'}
          </button>
        </div>
      </div>
      <div className="status-console-chat">
        <span className="status-console-filter">
          <label htmlFor="game-log-filter" className="forge-label combat-drawer__label">
            Log
          </label>
          <select id="game-log-filter" className="forge-input" value={filter} onChange={(e) => onFilterChange(e.target.value as GameLogFilter)}>
            <option value="all">All</option>
            <option value="chat">Rolls &amp; chat</option>
            <option value="system">System</option>
          </select>
        </span>
        {role !== 'player' && (
          <button
            type="button"
            className="btn"
            aria-pressed={dmRollsHidden}
            title="Monster and NPC rolls you make: hidden from players, or shown to everyone. Rolls from a player character sheet are always shown."
            onClick={onToggleDmRolls}
          >
            Monster rolls: {dmRollsHidden ? 'hidden' : 'public'}
          </button>
        )}
        <form className="forge-row status-console-chat__form" onSubmit={handleChatSubmit}>
          <input
            type="text"
            aria-label={whisperTarget ? `Whisper to ${whisperTarget.name}` : toDm && role === 'player' ? 'Whisper to the DM' : 'Chat message'}
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            maxLength={500}
            placeholder={
              whisperTarget ? `Whisper to ${whisperTarget.name}...` : toDm && role === 'player' ? 'Whisper to the DM...' : 'Say something to the table...'
            }
            className="forge-input"
          />
          {role === 'host' && (
            <select
              aria-label="Send to"
              className="forge-input"
              value={whisperTarget ? whisperTarget.seatId : ''}
              onChange={(e) => setToSeat(e.target.value)}
            >
              <option value="">Everyone</option>
              {players.map((p) => (
                <option key={p.seatId} value={p.seatId}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          {role === 'player' && (
            <label className="forge-label">
              <input type="checkbox" checked={toDm} onChange={(e) => setToDm(e.target.checked)} /> to DM
            </label>
          )}
          <button type="submit" className="btn">
            Send
          </button>
        </form>
      </div>
      <div
        className="status-console-log"
        aria-live="polite"
        onScroll={(e) => {
          const el = e.currentTarget;
          if (canLoadOlder && el.scrollTop + el.clientHeight >= el.scrollHeight - 24) void loadOlder();
        }}
      >
        {lines
          .filter((line) => matchesLogFilter(line.kind, filter))
          .map((line) => {
            const dmOnly = line.visibility === 'dm_hidden';
            const whisper = line.kind === 'whisper';
            if (line.card) {
              return (
                <GameLogCard
                  key={line.id}
                  card={line.card}
                  who={line.remote || whisper ? line.senderName : undefined}
                  time={line.timestamp}
                  dmOnly={dmOnly}
                  whisper={whisper}
                />
              );
            }
            const toneCls = line.tone === 'crit' ? 'log-line--crit' : line.tone === 'warn' ? 'log-line--warn' : line.tone === 'roll' ? 'log-line--roll' : '';
            const cls = ['log-line', toneCls, line.kind === 'chat' ? 'log-line--chat' : '', whisper ? 'log-line--whisper' : '', dmOnly ? 'log-line--dm-only' : '']
              .filter(Boolean)
              .join(' ');
            const showWho = line.kind === 'chat' || whisper || line.remote;
            return (
              <div key={line.id} className={cls}>
                [{line.timestamp}]{' '}
                {showWho && line.senderName ? <span className="log-line__who">{whisper ? `${line.senderName} (whisper): ` : `${line.senderName}: `}</span> : null}
                {line.text}
              </div>
            );
          })}
        {canLoadOlder && (
          <button type="button" className="btn" disabled={loadingOlder} onClick={() => void loadOlder()}>
            {loadingOlder ? 'Loading...' : 'Load older'}
          </button>
        )}
      </div>
    </footer>
  );
}
