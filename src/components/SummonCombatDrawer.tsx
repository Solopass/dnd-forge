import { useEffect, useState } from 'react';
import { CombatEncounterState } from '../types/combat';
import { Activity, CompendiumEntity, CreatureSize, MonsterStatMeta, MultiattackStep } from '../types/compendium';
import { ActionEconomy } from '../types/core';
import { BUILTIN_CONTENT_PACKS } from '../engine/srd-packs';
import { dedupeCompendium } from '../engine/compendium-dedupe';
import { readStoredSourcePriority } from '../storage/source-priority';
import { ENCOUNTER_WAVES_KEY, WAVES_CHANGED_EVENT, popNextWave, readWaveQueue } from '../storage/encounter-waves';
import { evaluateEncounterDifficulty } from '../engine/encounter-math';
import { AiProposalsStrip } from './AiProposalsStrip';
import type { AiProposalEntry } from '../engine/live-sync';
import { ActiveEffectsCard } from './combat-drawer/ActiveEffectsCard';
import { CombatantRowCard } from './combat-drawer/CombatantRowCard';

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
  onAdjustLegendaryResistances?: (id: string, delta: number) => void;
  onUseLegendaryResistance?: (id: string) => boolean;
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
  onAdjustLegendaryResistances,
  onUseLegendaryResistance,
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
  const [mobName, setMobName] = useState('');
  const [mobAc, setMobAc] = useState('14');
  const [mobHp, setMobHp] = useState('32');
  const [mobCr, setMobCr] = useState('1');
  const [mobSearch, setMobSearch] = useState('');
  const [srdMobId, setSrdMobId] = useState('');
  const [mobCond, setMobCond] = useState<string>('');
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

  const [waveQueueCount, setWaveQueueCount] = useState(() => readWaveQueue().length);
  const [waveNotice, setWaveNotice] = useState<string | null>(null);

  useEffect(() => {
    const syncWaves = () => setWaveQueueCount(readWaveQueue().length);
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === ENCOUNTER_WAVES_KEY) syncWaves();
    };
    window.addEventListener(WAVES_CHANGED_EVENT, syncWaves);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(WAVES_CHANGED_EVENT, syncWaves);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const handleSpawnNextWave = () => {
    const popped = popNextWave(srdMonsters);
    if (!popped.ok) {
      setWaveQueueCount(readWaveQueue().length);
      if (popped.waveName) {
        setWaveNotice(`No matching monsters found for wave "${popped.waveName}".`);
      }
      return;
    }
    setWaveNotice(null);
    setWaveQueueCount(popped.result.remaining.length);
    for (const m of popped.result.monsters) {
      const meta = m.monsterMeta;
      const dexMod = meta?.dexModifier ?? (meta?.abilities?.dex !== undefined ? Math.floor((meta.abilities.dex - 10) / 2) : 0);
      onAddMonster(
        m.name,
        meta?.ac ?? 12,
        meta?.hp ?? 10,
        dexMod,
        m.activities,
        meta?.cr,
        meta
      );
    }
  };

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
              className="btn btn-sm btn-success"
              onClick={() => void onCreateEncounter(`Encounter ${encounterList.length + 1}`)}
              title="Create new encounter"
            >
              + New
            </button>
            <button
              type="button"
              className="btn btn-sm btn-info"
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
                <button type="button" className="btn btn-sm btn-success" onClick={onAddPartyToEncounter} title="Drop all saved PCs into encounter">
                  + Party
                </button>
                <button type="button" className="btn btn-sm btn-dice" onClick={onRollAllInitiative} title="Roll 1d20 + DEX again for every combatant (players included)">
                  Reroll all
                </button>
              </>
            )}
            {!hideBattlemapButton && (
              <button type="button" className="btn btn-sm btn-teal" onClick={onOpenBattlemap}>
                Battlemap
              </button>
            )}
            {!isPlayerRole && (
              <>
                {waveQueueCount > 0 && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={handleSpawnNextWave}
                    title={`Spawn the next queued encounter wave (${waveQueueCount} remaining)`}
                  >
                    Spawn Next Wave ({waveQueueCount})
                  </button>
                )}
                <button type="button" className="btn btn-sm btn-warning" onClick={onResetEncounter} title="Clear monsters/summons and reset to Round 1">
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
        {waveNotice && (
          <div className="badge badge--danger" role="status">
            {waveNotice}
          </div>
        )}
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

      <ActiveEffectsCard
        encounter={encounter}
        playerView={playerView}
        pendingConcDc={pendingConcDc}
        onAddTimedEffect={onAddTimedEffect}
        onDropConcentration={onDropConcentration}
        onRollConcentrationSave={onRollConcentrationSave}
      />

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
        const isExpanded = expandedIds[node.id] ?? isActive;
        return (
          <CombatantRowCard
            key={node.id}
            node={node}
            isActive={isActive}
            isExpanded={isExpanded}
            playerView={playerView}
            isPlayerRole={isPlayerRole}
            editableCombatantId={editableCombatantId}
            selectedTargetIds={selectedTargetIds}
            hpDeltaValue={hpDeltas[node.id] ?? ''}
            onHpDeltaChange={(value) => setHpDeltas((prev) => ({ ...prev, [node.id]: value }))}
            onApplyDelta={(sign) => applyCombatantDelta(node.id, sign)}
            onToggleExpanded={() => toggleExpanded(node.id, isExpanded)}
            onToggleTarget={onToggleTarget}
            onInspectCombatant={onInspectCombatant}
            onToggleCombatantHidden={onToggleCombatantHidden}
            onSetCombatantSize={onSetCombatantSize}
            onAdjustLegendary={onAdjustLegendary}
            onAdjustLegendaryResistances={onAdjustLegendaryResistances}
            onUseLegendaryResistance={onUseLegendaryResistance}
            onToggleOrRollRecharge={onToggleOrRollRecharge}
            onAdjustCombatantHp={onAdjustCombatantHp}
            onSetCombatantInitiative={onSetCombatantInitiative}
            onMoveCombatantOrder={onMoveCombatantOrder}
            onToggleCombatantCondition={onToggleCombatantCondition}
            onToggleCombatantEconomy={onToggleCombatantEconomy}
            onRemoveCombatant={onRemoveCombatant}
            onTriggerCombatantActivity={onTriggerCombatantActivity}
            onTargetAttack={onTargetAttack}
            onTriggerMultiattack={onTriggerMultiattack}
            onTargetSave={onTargetSave}
            mobCond={mobCond}
            onMobCondChange={setMobCond}
          />
        );
      })}
    </aside>
  );
}

export { CommandPalette } from './CommandPalette';
export { StatusConsole } from './StatusConsole';
