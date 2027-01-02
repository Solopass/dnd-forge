import { Suspense } from 'react';
import { BattlemapModal, ModularCanvas } from '../lazy';
import type { AppLayoutProps } from '../types';

export function ModularLayout({ store, ui, panels }: AppLayoutProps) {
  const {
    modularEdit,
    isPlayerRole,
    handleChangeLayout,
    setGearOpen,
  } = ui;
  const {
    combatDrawerNode,
    descriptionNode,
    companionsNode,
    tableToolsNode,
    sheetBlocks,
    sharedBattlemapProps,
    triggerActivity,
  } = panels;
  return (
    <Suspense fallback={null}>
      <ModularCanvas
        layout={modularEdit.layout}
        onChangeLayout={modularEdit.editing ? modularEdit.update : handleChangeLayout}
        isEditing={modularEdit.editing}
        canUndoEdit={modularEdit.canUndo}
        canRedoEdit={modularEdit.canRedo}
        onUndoEdit={modularEdit.undo}
        onRedoEdit={modularEdit.redo}
        sheet={store.resolvedSheet}
        rawChar={store.rawChar}
        sheetBlocks={sheetBlocks}
        onTriggerActivity={triggerActivity}
        onRollInlineExpression={store.rollInlineExpression}
        onLog={store.appendLog}
        onToggleEquipped={store.toggleItemEquipped}
        onToggleAttuned={store.toggleItemAttuned}
        onOpenGearDrawer={() => setGearOpen(true)}
        encounter={store.encounter}
        combatDrawerNode={combatDrawerNode}
        descriptionNode={descriptionNode}
        companionsNode={companionsNode}
        tableToolsNode={tableToolsNode}
        miniVttNode={
          <Suspense fallback={null}>
            <BattlemapModal isOpen embedded onClose={() => {}} {...sharedBattlemapProps} />
          </Suspense>
        }
        consoleLines={store.consoleLines}
        isPlayerRole={isPlayerRole}
        campaign={store.campaign}
        characterList={store.characterList}
        onAdvanceClock={store.advanceCampaignClock}
        onAssignLootToCharacter={store.assignLootItemToCharacter}
        onDistributeGold={store.distributeGoldToParty}
        onUpdateQuantity={store.updateItemQuantity}
        onUpdateContainer={store.updateItemContainer}
        onUpdateCurrency={store.updateCurrency}
        onSimplifyCurrency={store.simplifyCurrency}
        onDepositToPartyStash={store.depositItemToPartyStash}
        onClaimPartyStashItem={store.claimPartyStashItem}
        onAddPartyStashItem={store.addPartyStashItem}
      />
    </Suspense>
  );
}
