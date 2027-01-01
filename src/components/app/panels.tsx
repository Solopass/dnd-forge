import { Suspense } from 'react';
import { previewBothRests } from '../../engine/change-summary';
import { classButtonsFor } from '../../engine/class-buttons';
import { activeSpellEffectNotes } from '../../engine/spell-effects';
import { makePrintRequest } from '../../engine/print-model';
import { isHiddenPseudoPack } from '../../engine/table-tools';
import { defaultColumnLayout, visibleBlocks, visibleCenter } from '../../engine/column-layout';
import { VitalsColumn, type VitalsColumnProps } from '../VitalsColumn';
import { ActionEconomyBoard } from '../ActionEconomyBoard';
import { HpBlock } from '../sheet/HpBlock';
import { RestBlock } from '../sheet/RestBlock';
import { ConditionsBlock } from '../sheet/ConditionsBlock';
import { AbilitiesBlock } from '../sheet/AbilitiesBlock';
import { ResourcesBlock } from '../sheet/ResourcesBlock';
import { SkillsBlock } from '../sheet/SkillsBlock';
import { FeaturesBlock } from '../sheet/FeaturesBlock';
import { ActionsPanel, SpellsPanel, type SheetBoardProps } from '../sheet/SheetPanels';
import { CharacterDescriptionPanel } from '../CharacterDescriptionPanel';
import { CompanionsPanel } from '../CompanionsPanel';
import { MacroBar } from '../MacroBar';
import { TableToolsPanel } from '../TableToolsPanel';
import { SummonCombatDrawer } from '../SummonCombatDrawer';
import { TurnStrip } from '../TurnStrip';
import { turnStripModel } from '../../engine/turn-strip';
import { summarizeEncounter } from '../../engine/encounter-summary';
import { ConcentrationChip } from '../ConcentrationChip';
import { concentrationOf } from '../../engine/combat-machine';
import { BUILTIN_CONTENT_PACKS } from '../../engine/srd-packs';
import { entityIdForSheetItem } from '../../engine/content-fixes';
import { lightFromEquipment } from '../../engine/light-sources';
import { ItemInspectorPanel } from './lazy';
import type { AppUi } from './useAppUiState';
import type { SheetStore } from './types';

/**
 * The pieces every layout shares (vitals, action board, combat drawer, right slot, battlemap and
 * DM hub props). Plain function, no hooks: fix a shared panel here once for all three layouts.
 */
export function buildAppPanels(store: SheetStore, ui: AppUi) {
  const {
    setPaletteOpen,
    setBuilderOpen,
    setGearOpen,
    setBattlemapOpen,
    setShortRestOpen,
    setPaletteInitialCat,
    setPaletteFixEntityId,
    setPaletteInitialRuleset,
    setEncounterBuilderOpen,
    selectedTargetIds,
    setSelectedTargetIds,
    setPlayerView,
    dmSection,
    setDmSection,
    setInspectedCombatantId,
    rightTab,
    setRightTab,
    setInspectedItemId,
    uiMode,
    unifiedView,
    setUnifiedView,
    setShowClassicCombat,
    isPlayerRole,
    modularMode,
    effectivePlayerView,
    inspectedItem,
    isInDmStudio,
  } = ui;

  type TriggerArgs = Parameters<SheetStore['triggerActivity']>;
  const triggerActivity = (act: TriggerArgs[0], slot: TriggerArgs[1], ritual: TriggerArgs[2]) =>
    store.triggerActivity(act, slot, ritual, selectedTargetIds);

  // One prop set for the Classic / Unified column and for the Modular widgets below.
  const vitalsProps: Omit<VitalsColumnProps, 'layoutVariant'> = {
    sheet: store.resolvedSheet,
    canWildShape: classButtonsFor(store.rawChar).wildShape,
    onAdjustHp: store.adjustHp,
    onSetTempHp: store.setTempHp,
    onSetExhaustion: store.setExhaustion,
    onUpdateDeathSaves: store.updateDeathSaves,
    onRollDeathSave: store.rollDeathSave,
    onToggleInspiration: store.toggleInspiration,
    onToggleDefense: store.toggleDefense,
    onEnterWildShape: store.enterWildShape,
    onRevertWildShape: store.revertWildShape,
    onAdjustResource: store.adjustResourcePool,
    onAddResource: store.addCustomResourcePool,
    onSetAcOverride: (val) => store.setStatOverride('ac', val),
    onRollInitiative: store.rollCharacterInitiative,
    onToggleCondition: store.toggleCondition,
    onTakeRest: store.takeRest,
    onOpenShortRest: () => setShortRestOpen(true),
    restPreview: previewBothRests(store.rawChar),
    onSpendHitDie: store.spendHitDie,
    onUpdateSenses: store.updateSenses,
    onUpdateSpeeds: store.updateSpeeds,
    onRollCheck: store.rollCheck,
  };
  const colKind = uiMode === 'unified' ? 'unified' : 'classic';
  const colConfig = isPlayerRole && !modularMode ? ui.columns.config : defaultColumnLayout(colKind);
  const colFlat = ui.columns.narrow;
  const stripHidden = colKind === 'classic' && colConfig.strip === 'hidden';
  const blockEntries = (side: 'left' | 'right') => visibleBlocks(colKind, colConfig, side, colFlat).map((b) => ({ id: b.id, size: b.size }));
  const leftBlocks = blockEntries('left');
  const rightBlocks = blockEntries('right');
  const vitalsNode =
    leftBlocks.length > 0 ? (
      <VitalsColumn
        {...vitalsProps}
        layoutVariant={uiMode}
        blocks={leftBlocks}
        identityInStrip={isPlayerRole && !modularMode && uiMode === 'classic' && !stripHidden}
      />
    ) : null;
  /** Sheet blocks the player moved to the right-hand column (drawn above the combat panel). */
  const vitalsRightNode =
    rightBlocks.length > 0 ? (
      <VitalsColumn
        {...vitalsProps}
        layoutVariant={uiMode}
        blocks={rightBlocks}
        ariaLabel="Sheet blocks, right column"
        identityInStrip={isPlayerRole && !modularMode && uiMode === 'classic' && !stripHidden}
      />
    ) : null;

  const descriptionNode = (
    <CharacterDescriptionPanel
      characterId={store.rawChar.id}
      details={store.rawChar.details}
      onUpdate={store.updateDetails}
    />
  );

  const companionsNode = (
    <CompanionsPanel
      companions={store.rawChar.companions ?? []}
      monsters={store.effectiveCompendium.filter((e) => e.category === 'monster' && Boolean(e.monsterMeta))}
      inEncounterIds={
        new Set(
          (store.rawChar.companions ?? [])
            .filter((c) => store.encounter.combatants.some((x) => x.id.startsWith(`${c.id}-enc-`)))
            .map((c) => c.id)
        )
      }
      onAdd={store.addCompanion}
      onRemove={store.removeCompanion}
      onAdjustHp={store.adjustCompanionHp}
      onAddToEncounter={store.addCompanionToEncounter}
      onTriggerActivity={(name, act, targetIds) => store.triggerCombatantActivity(name, act, targetIds)}
    />
  );

  const macroNode = (
    <MacroBar
      macros={store.rawChar.macros ?? []}
      onRoll={store.rollInlineExpression}
      onAdd={store.addMacro}
      onRemove={store.removeMacro}
      onRunScript={store.runCommandScript}
      onCancelScript={store.cancelCommandRun}
      runningScript={store.runningCommandScript}
      onAddScript={store.addScriptMacro}
    />
  );

  const liveRole = store.liveStatus.role;
  const tableToolsNode = (
    <TableToolsPanel
      rollTables={store.rollTables}
      decks={store.decks}
      deckStates={store.deckStates}
      isHost={liveRole === 'host'}
      canChooseVisibility={liveRole !== 'player'}
      dmRollsHidden={store.dmRollsHidden}
      players={liveRole === 'host' ? store.liveStatus.peers.map((p) => ({ id: p.seatId ?? p.id, name: p.name })) : []}
      onRollTable={store.rollTable}
      onSaveTable={store.saveRollTable}
      onDeleteTable={store.deleteRollTable}
      onDraw={store.drawFromDeck}
      onShuffle={store.shuffleDeck}
      onReshuffleDiscards={store.reshuffleDiscards}
      onDeal={store.dealCard}
      onSaveDeck={store.saveDeck}
      onDeleteDeck={store.deleteDeck}
    />
  );

  // "Concentrating: Bless" next to the class buttons; the same board is used by all three layouts.
  const concentrationChipNode = (
    <ConcentrationChip
      concentration={concentrationOf(store.encounter, store.rawChar.id, store.rawChar.conditions)}
      onDrop={() => store.dropConcentration(store.rawChar.id)}
    />
  );

  const boardProps: SheetBoardProps = {
    centerSections: visibleCenter(colConfig),
    macroNode,
    concentrationNode: concentrationChipNode,
    descriptionNode,
    companionsNode,
    sheet: store.resolvedSheet,
    rawChar: store.rawChar,
    rollMode: store.rollMode,
    onChangeRollMode: store.setRollMode,
    onTriggerActivity: triggerActivity,
    onRollInlineExpression: store.rollInlineExpression,
    onToggleEquipped: store.toggleItemEquipped,
    onTogglePrepared: store.toggleItemPrepared,
    onToggleAttuned: store.toggleItemAttuned,
    onAdjustResource: store.adjustResourcePool,
    onOpenGearDrawer: () => setGearOpen(true),
    onOpenBuilderDrawer: () => setBuilderOpen(true),
    activeBuffs: store.activeBuffs,
    activeEffects: store.encounter.activeEffects,
    flankingRule: store.houseRules.flankingRule,
    onLog: store.appendLog,
    onToggleBuff: store.toggleBuff,
    onDash: () => store.dashCombatant(),
    activeRiders: store.activeRiders,
    onToggleRider: store.toggleRider,
    onToggleSpellEffect: store.toggleSpellEffect,
    onSpendRider: store.spendRider,
    onRollCheck: store.rollCheck,
    campaign: store.campaign,
    onUpdateQuantity: store.updateItemQuantity,
    onUpdateContainer: store.updateItemContainer,
    onUpdateCurrency: store.updateCurrency,
    onSimplifyCurrency: store.simplifyCurrency,
    onDepositToPartyStash: store.depositItemToPartyStash,
    onClaimPartyStashItem: store.claimPartyStashItem,
    onUpdatePartyStashQuantity: store.updatePartyStashQuantity,
    onAddPartyStashItem: store.addPartyStashItem,
    onInspectItem: (itemId) => {
      setInspectedItemId(itemId);
      setRightTab('inspector');
      if (uiMode === 'classic') setShowClassicCombat(true);
    },
    inspectedItemId: inspectedItem?.id ?? null,
    onOpenCompendium: (cat) => {
      setPaletteInitialCat(cat);
      setPaletteInitialRuleset('all');
      setPaletteOpen(true);
    },
  };
  const actionBoardNode = <ActionEconomyBoard {...boardProps} layoutVariant={uiMode} />;

  // The same blocks, one node each, for the Modular Grid widgets (and the Unified battlemap view).
  // They draw the "modular" flavour: compact where Classic is roomy. Modular has no inspector pane, so no onInspectItem.
  const modularBoardProps: SheetBoardProps = { ...boardProps, onInspectItem: undefined, inspectedItemId: null };
  const sheetBlocks = {
    hpNode: <HpBlock {...vitalsProps} layoutVariant="modular" acEffectNotes={activeSpellEffectNotes(store.rawChar.items)} />,
    restNode: (
      <RestBlock onTakeRest={vitalsProps.onTakeRest} onOpenShortRest={vitalsProps.onOpenShortRest} onSpendHitDie={vitalsProps.onSpendHitDie} restPreview={vitalsProps.restPreview} />
    ),
    conditionsNode: <ConditionsBlock {...vitalsProps} />,
    abilitiesNode: <AbilitiesBlock sheet={vitalsProps.sheet} onRollCheck={vitalsProps.onRollCheck} />,
    skillsNode: <SkillsBlock sheet={vitalsProps.sheet} layoutVariant="modular" onRollCheck={vitalsProps.onRollCheck} />,
    resourcesNode: (
      <ResourcesBlock
        sheet={vitalsProps.sheet}
        layoutVariant="modular"
        onAdjustResource={vitalsProps.onAdjustResource}
        onAddResource={vitalsProps.onAddResource}
      />
    ),
    actionsNode: <ActionsPanel {...modularBoardProps} />,
    spellsNode: <SpellsPanel {...modularBoardProps} />,
    featuresNode: (
      <FeaturesBlock
        sheet={boardProps.sheet}
        rawChar={boardProps.rawChar}
        onRollCheck={boardProps.onRollCheck}
        onRollInlineExpression={boardProps.onRollInlineExpression}
        onOpenBuilderDrawer={boardProps.onOpenBuilderDrawer}
      />
    ),
  };

  const combatDrawerNode = (
    <SummonCombatDrawer
      encounter={store.encounter}
      encounterList={store.encounterList}
      partyLevels={store.characterList.map((c) => c.classes.reduce((s, x) => s + x.level, 0))}
      pendingConcDc={store.pendingConcDc}
      onSwitchEncounter={store.switchEncounter}
      onCreateEncounter={store.createEncounter}
      onDuplicateEncounter={store.duplicateEncounter}
      onDeleteEncounter={store.deleteEncounter}
      onAddPartyToEncounter={store.addPartyToEncounter}
      onOpenBattlemap={() =>
        !isPlayerRole ? setDmSection('battlemap') : uiMode === 'unified' ? setUnifiedView('vtt') : setBattlemapOpen(true)
      }
      onNextTurn={store.stepCombatTurn}
      onResetEncounter={store.resetEncounter}
      onAdjustCombatantHp={store.adjustCombatantHp}
      onSetCombatantInitiative={store.setCombatantInitiative}
      onMoveCombatantOrder={store.moveCombatantOrder}
      onToggleCombatantCondition={store.toggleCombatantCondition}
      onToggleCombatantEconomy={store.toggleCombatantEconomy}
      onRemoveCombatant={store.removeCombatant}
      playerView={effectivePlayerView}
      isPlayerRole={isPlayerRole}
      editableCombatantId={store.liveStatus.role === 'player' ? (store.claimedTokenId ?? store.rawChar.id) : undefined}
      onEndMyTurn={
        isPlayerRole && store.liveStatus.role === 'player' && store.claimedTokenId && store.encounter.combatants[store.encounter.activeTurnIndex]?.id === store.claimedTokenId
          ? store.endMyTurn
          : undefined
      }
      onRollAllInitiative={store.rollAllInitiative}
      onInspectCombatant={setInspectedCombatantId}
      onToggleCombatantHidden={store.toggleCombatantHidden}
      onSetCombatantSize={store.setCombatantSize}
      onAdjustLegendary={store.adjustLegendaryActions}
      onAdjustLegendaryResistances={store.adjustLegendaryResistances}
      onUseLegendaryResistance={store.useLegendaryResistance}
      onToggleOrRollRecharge={store.toggleOrRollRecharge}
      onAddTimedEffect={store.addTimedCombatEffect}
      onTriggerCombatantActivity={store.triggerCombatantActivity}
      onDropConcentration={store.dropConcentration}
      onRollConcentrationSave={store.rollConcentrationSave}
      selectedTargetIds={selectedTargetIds}
      onToggleTarget={(id) =>
        setSelectedTargetIds((prev) =>
          prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
        )
      }
      onClearTargets={() => setSelectedTargetIds([])}
      onTargetAttack={store.targetAttackCombatants}
      onTriggerMultiattack={store.triggerMultiattack}
      onTargetSave={store.targetSaveCombatants}
      onOpenEncounterBuilder={() => setEncounterBuilderOpen(true)}
      onStartCombat={store.startCombat}
      aiProposals={store.aiProposals}
      onDecideAiProposal={store.decideAiProposal}
      compendiumMonsters={store.effectiveCompendium.filter((e) => e.category === 'monster' && Boolean(e.monsterMeta))}
      hideBattlemapButton={isPlayerRole ? uiMode === 'unified' && unifiedView === 'vtt' : dmSection === 'battlemap'}
      onAddMonster={store.addMonsterToEncounter}
      onSpawnMonster={store.spawnMonsterFromCompendium}
    />
  );


  const rightSlotNode = isInDmStudio ? (
    combatDrawerNode
  ) : (
    <div className="right-slot">
      <div
        className="subpanel forge-row"
        role="tablist"
        aria-label="Right panel tabs"
        style={{ padding: '4px 8px', gap: 6, margin: '8px 10px 0', flexShrink: 0 }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={rightTab === 'combat'}
          className={`pill ${rightTab === 'combat' ? 'active' : ''}`}
          onClick={() => setRightTab('combat')}
        >
          Combat ({store.encounter.combatants.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={rightTab === 'inspector'}
          className={`pill ${rightTab === 'inspector' ? 'active' : ''}`}
          onClick={() => setRightTab('inspector')}
        >
          {inspectedItem ? `Inspector: ${inspectedItem.name}` : 'Inspector'}
        </button>
      </div>
      {rightTab === 'combat' ? (
        combatDrawerNode
      ) : (
        <div className="pane" style={{ padding: '10px 12px', overflowY: 'auto', flex: 1, minHeight: 0 }}>
          <Suspense fallback={null}>
            <ItemInspectorPanel
              item={inspectedItem}
              isPartyStashItem={Boolean(
                inspectedItem &&
                  !store.rawChar.items.some((it) => it.id === inspectedItem.id) &&
                  store.campaign?.partyStash?.some((it) => it.id === inspectedItem.id)
              )}
              sheet={store.resolvedSheet}
              sheetItems={store.rawChar.items}
              onTriggerActivity={triggerActivity}
              onRollInlineExpression={store.rollInlineExpression}
              onToggleEquipped={store.toggleItemEquipped}
              onTogglePrepared={store.toggleItemPrepared}
              onToggleSpellLimitExempt={store.toggleItemSpellLimitExempt}
              onToggleAttuned={store.toggleItemAttuned}
              onUpdateQuantity={store.updateItemQuantity}
              onUpdateContainer={store.updateItemContainer}
              onDepositToPartyStash={store.depositItemToPartyStash}
              onClaimPartyStashItem={store.claimPartyStashItem}
              onUpdatePartyStashQuantity={store.updatePartyStashQuantity}
              onUpdateMagic={store.updateItemMagic}
              onReportFix={(it) => {
                const entityId = entityIdForSheetItem(it.id, new Set(store.compendium.map((e) => e.id)));
                if (!entityId) return;
                setPaletteFixEntityId(entityId);
                setPaletteOpen(true);
              }}
              onRemoveItem={(id) => {
                store.removeSheetItem(id);
                setInspectedItemId(null);
              }}
              onBackToCombat={() => setRightTab('combat')}
            />
          </Suspense>
        </div>
      )}
    </div>
  );

  // "Whose turn is it": one row above every layout and at the top of the battlemap dialog.
  const turnStripNode = (
    <TurnStrip
      model={turnStripModel(store.encounter, {
        isPlayer: isPlayerRole,
        liveRole,
        myTokenId: store.claimedTokenId ?? store.rawChar.id,
        claimedTokenId: store.claimedTokenId,
        mySpeedFeet: store.resolvedSheet.speed.final,
        turnDoneCombatantId:
          store.lastTurnDone && store.lastTurnDone.round === store.encounter.round ? store.lastTurnDone.combatantId : null,
      })}
      onEndMyTurn={store.endMyTurn}
      onNextTurn={store.stepCombatTurn}
      onShowSummary={() => {
        const s = summarizeEncounter(
          store.encounter,
          store.consoleLines.map((l) => ({ message: l.text, timestamp: l.timestamp })),
        );
        store.appendLog(`Encounter Recap — ${s.summaryText}`, 'info');
      }}
      onOpenSoundSettings={() => ui.openSettings('sound')}
    />
  );

  const sharedBattlemapProps = {
    turnStripNode,
    onOpenSettings: ui.openSettings,
    onSetCombatantSize: store.setCombatantSize,
    onToggleCombatantHidden: store.toggleCombatantHidden,
    onRemoveCombatant: store.removeCombatant,
    encounter: store.encounter,
    playerView: effectivePlayerView,
    onTogglePlayerView: () => setPlayerView((v) => !v),
    onMoveToken: store.moveCombatantToken,
    onMoveTokens: store.moveCombatants,
    onToggleMapLight: store.toggleMapLightAt,
    onClearMapLights: store.clearMapLights,
    equipmentLight: lightFromEquipment(store.rawChar.items),
    onSetMapImage: store.setEncounterMapImage,
    onAddTemplate: store.addMapTemplate,
    onClearTemplates: store.clearMapTemplates,
    onToggleFogCells: store.toggleFogCells,
    onFillAllFog: store.fillAllFog,
    onClearAllFog: store.clearAllFog,
    onSetTerrainCell: store.setTerrainCell,
    onToggleDoor: store.toggleMapDoor,
    onSetCombatantLight: store.setCombatantLight,
    onSetCombatantDarkvision: store.setCombatantDarkvision,
    onClearTerrain: store.clearTerrain,
    onUpdateMapSettings: store.updateEncounterMapSettings,
    dmTools: !isPlayerRole,
    scenes: store.scenes,
    onSaveScene: store.saveCurrentMapAsScene,
    onLoadScene: store.loadSceneToEncounter,
    onDeleteScene: store.deleteScene,
    onAddSketchStroke: store.addMapSketchStroke,
    onClearSketches: store.clearMapSketches,
    activePings: store.activePings,
    onPing: store.broadcastMapPing,
    selectedTargetIds,
    onToggleTarget: (id: string) =>
      setSelectedTargetIds((prev) =>
        prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
      ),
    onSetTargets: setSelectedTargetIds,
    resolvedActions: Object.values(store.resolvedSheet.actionsByEconomy).flat(),
    onTriggerActivity: (
      act: TriggerArgs[0],
      slot?: TriggerArgs[1],
      ritual?: TriggerArgs[2],
      targetIdsOverride?: string[]
    ) => store.triggerActivity(act, slot, ritual, targetIdsOverride ?? selectedTargetIds),
    onSetTokenPortrait: store.setCombatantPortrait,
    onSetTokenVision: store.setCombatantVision,
    onAdjustTokenHp: store.adjustCombatantHp,
    onToggleTokenCondition: store.toggleCombatantCondition,
    onToggleCombatantEconomy: store.toggleCombatantEconomy,
    onResolveManeuver: store.resolveCombatManeuver,
    onResolveOpportunityAttack: store.resolveOpportunityAttack,
    pendingReactionPrompt: store.pendingReactionPrompt,
    onClearReactionPrompt: store.clearPendingReactionPrompt,
    pendingSentinelPrompt: store.pendingSentinelPrompt,
    onClearSentinelPrompt: store.clearPendingSentinelPrompt,
    pendingOaPrompt: store.pendingOaPrompt,
    onClearOaPrompt: store.clearPendingOaPrompt,
    pendingRepeatSavePrompts: store.pendingRepeatSavePrompts,
    onClearRepeatSavePrompt: store.clearPendingRepeatSavePrompt,
    onResolveRepeatSavePrompt: store.resolveRepeatSavePrompt,
    onEscapeGrapple: store.escapeCombatantGrapple,
    onReleaseGrapple: store.releaseGrapple,
    onStandUpCombatant: store.standUpCombatant,
    onInspectToken: setInspectedCombatantId,
    ownedCharacterId: store.claimedTokenId ?? store.rawChar.id,
    activeCharSpeedFeet: store.resolvedSheet.speed.final,
    onDashCombatant: store.dashCombatant,
    onDisengageCombatant: store.disengageCombatant,
    onDodgeCombatant: store.dodgeCombatant,
    onHelpCombatant: store.helpCombatant,
    onReadyCombatantAction: store.readyCombatantAction,
    onTriggerReadyAction: store.triggerReadyAction,
    onHideCombatant: store.hideCombatant,
    onUtilizeCombatant: store.utilizeCombatant,
    onSetTokenElevation: store.setCombatantElevation,
    onSetTokenMount: store.setCombatantMount,
    onSetTokenMountControl: store.setCombatantMountControl,
    onResolveForcedDismountSave: store.resolveForcedDismountSave,
    onFallToken: store.resolveCombatantFall,
    onResetTokenMovement: store.resetCombatantMovement,
    onClearTokenCurse: store.clearCombatantCurse,
    onHoldTokenBreath: store.startCombatantHoldBreath,
    onClearTokenBreath: store.clearCombatantBreath,
    pcConMods: Object.fromEntries(
      [...store.characterList, store.rawChar]
        .filter((ch) => ch.baseAbilities?.con !== undefined)
        .map((ch) => [ch.id, Math.floor((ch.baseAbilities.con + (ch.bonusAbilities?.con ?? 0) - 10) / 2)])
    ),
    pcStrScores: Object.fromEntries(
      [...store.characterList, store.rawChar]
        .filter((ch) => ch.baseAbilities?.str !== undefined)
        .map((ch) => [ch.id, ch.baseAbilities.str + (ch.bonusAbilities?.str ?? 0)])
    ),
    onOpenPopOutPlayer: () => {
      window.open('?player=1', 'dnd-forge-player-display', 'width=1280,height=800');
    },
  };

  const sharedDmHubProps = {
    binderJump: ui.binderJump,
    onConsumeBinderJump: ui.clearBinderJump,
    shopJump: ui.shopJump,
    onConsumeShopJump: ui.clearShopJump,
    onJumpToBinder: ui.jumpToBinderEntry,
    onJumpToShop: ui.jumpToShop,
    scenes: store.scenes,
    onOpenScene: (sceneId: string) => {
      void store.loadSceneToEncounter(sceneId);
      ui.setDmSection('battlemap');
    },
    tableToolsNode,
    campaignPacksApi: {
      campaignPacks: store.campaign.packs ?? [],
      installedPacks: store.packs.filter((p) => !isHiddenPseudoPack(p)),
      link: store.linkCampaignPack,
      linkInstalled: store.linkInstalledPack,
      update: store.updateCampaignPack,
      setEnabled: store.setCampaignPackOn,
      remove: store.removeCampaignPackLink,
    },
    campaign: store.campaign,
    campaignList: store.campaignList,
    characterList: store.characterList,
    activeCharacterName: store.rawChar.name,
    activeCharacterGp: store.rawChar.currency?.gp ?? 0,
    activeCharacterItems: store.rawChar.items,
    encounter: store.encounter,
    onCreateCampaign: store.createCampaign,
    onDeleteCampaign: store.deleteCampaign,
    onUpsertEntry: store.upsertCampaignEntry,
    onDeleteEntry: store.deleteCampaignEntry,
    onAdvanceClock: store.advanceCampaignClock,
    onAddTimer: store.addClockTimer,
    onSetWeather: store.setCampaignWeather,
    onAddPartyLoot: store.addPartyLoot,
    onDistributeGold: store.distributeGoldToParty,
    onBuyShopItem: store.buyShopItemForActiveCharacter,
    onUpsertShop: store.upsertCampaignShop,
    onDeleteShop: store.deleteCampaignShop,
    onSellInventoryItem: store.sellInventoryItemForActiveCharacter,
    onUpdateBastion: store.updateCampaignBastion,
    onAwardXp: store.awardPartyXp,
    onMilestoneLevelUp: store.triggerPartyMilestoneLevelUp,
    onRollExpression: store.rollInlineExpression,
    activeSharedHandout: store.activeSharedHandout,
    onShareHandout: store.shareHandoutToPlayers,
    onHideHandout: store.hideSharedHandout,
    activeSharedShopId: store.activeSharedShop?.shopId ?? null,
    onShareShop: store.shareShopToPlayers,
    onCloseSharedShop: store.hideSharedShop,
    pendingShopRequests: store.pendingShopRequests,
    onApproveShopRequest: store.approveShopBuyRequest,
    onDismissShopRequest: store.dismissShopBuyRequest,
    onSetWorldMapImage: store.setWorldMapImage,
    onUpsertWorldMapPin: store.upsertWorldMapPin,
    onDeleteWorldMapPin: store.deleteWorldMapPin,
    onAssignLootToCharacter: store.assignLootItemToCharacter,
    onUpsertDowntime: store.upsertDowntimeProject,
    onAdvanceDowntime: store.advanceDowntimeDays,
    onDeleteDowntime: store.deleteDowntimeProject,
    onSyncCampaignRepo: store.syncCampaignExternalRepo,
    onPushCampaignRepo: store.pushCampaignToRepo,
    onPromptPartyRoll: store.sendRollRequestToPeers,
    onLogBastionEvent: (msg: string) => store.appendLog(msg, 'info'),
    onSpawnImprovEncounter: (enc: { monsters: Array<{ name: string; count: number }> }) => {
      const allMobs = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).filter(
        (e) => e.category === 'monster'
      );
      for (const entry of enc.monsters) {
        const match = allMobs.find((m) => m.name === entry.name);
        if (match?.monsterMeta) {
          for (let i = 0; i < entry.count; i++) {
            store.addMonsterToEncounter(
              match.name,
              match.monsterMeta.ac,
              match.monsterMeta.hp,
              match.monsterMeta.dexModifier,
              match.activities,
              match.monsterMeta.cr,
              match.monsterMeta,
              match.entries.join(' ')
            );
          }
        }
      }
    },
    onPrintPacket: () => ui.printDocument(makePrintRequest('packet')),
  };

  return {
    triggerActivity,
    rollCheck: store.rollCheck,
    vitalsNode,
    vitalsRightNode,
    descriptionNode,
    companionsNode,
    concentrationChipNode,
    tableToolsNode,
    actionBoardNode,
    sheetBlocks,
    combatDrawerNode,
    rightSlotNode,
    turnStripNode,
    sharedBattlemapProps,
    sharedDmHubProps,
  };
}

export type AppPanels = ReturnType<typeof buildAppPanels>;
