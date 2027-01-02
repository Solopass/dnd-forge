import { themeForScheme } from '../../engine/themes';
import { previewRest } from '../../engine/change-summary';
import { computeSpawnFormation, type SpawnFormation } from '../../engine/spawn-formations';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { StatusConsole, CommandPalette } from '../SummonCombatDrawer';
import { ModalDialog } from '../ModalDialog';
import { ToastStack } from '../ToastStack';
import { detectRulesetPreset } from '../../engine/ruleset-config';
import {
  BattlemapModal,
  CharacterBuilderDrawer,
  CharacterManagerModal,
  EncounterBuilderModal,
  EquipmentSpellDrawer,
  HomebrewBuilderModal,
  PrintDialog,
  ReplayModal,
  ImportPreviewModal,
  LevelUpModal,
  LiveTableModal,
  MonsterStatblockModal,
  NewCharacterModal,
  RulesetModal,
  SettingsModal,
  ShortRestModal,
  ThemeStudioModal,
  LayoutPresetsDialog,
  WelcomeDialog,
} from './lazy';
import type { AppLayoutProps } from './types';
import type { ContentFixApi } from '../ContentFixesReview';
import type { PackApi } from '../PacksPanel';
import type { SpellListApi } from '../SpellListEditor';
import { HOMEBREW_LISTS_PACK_ID } from '../../engine/spell-list-editor';
import { isHiddenPseudoPack } from '../../engine/table-tools';
import { entityIdForSheetItem } from '../../engine/content-fixes';
import { featChoiceSpec } from '../../engine/feat-choices';
import { buildPackSpellListIndex, spellOnClassList } from '../../engine/classes';
import { FeatChoicesDialog } from '../FeatChoicesDialog';
import { buildQuickActions } from './quickActions';
import starterParty from '../../custom-content/characters/starter-party.json';
import starterParty2024 from '../../custom-content/characters/starter-party-2024.json';

const FIRST_RUN_KEY = 'sidereroll-first-run-done';

export function AppModals({ store, ui, panels }: AppLayoutProps) {
  const [newCharKey, setNewCharKey] = useState(0);
  const encounterPartyRoster = useMemo(() => {
    const encounterPcIds = new Set(
      store.encounter.combatants
        .filter((c) => c.kind === 'pc')
        .map((c) => c.characterId ?? c.id)
    );
    return store.characterList.map((c) => ({
      id: c.id,
      name: c.name,
      level: Math.max(1, c.classes.reduce((s, cl) => s + cl.level, 0)),
      inEncounter: encounterPcIds.has(c.id),
    }));
  }, [store.characterList, store.encounter.combatants]);
  // First start: ask who is playing and which layout (flag in localStorage; not in the Auto-DM flow).
  const [welcomeOpen, setWelcomeOpen] = useState(() => {
    try {
      if (window.location.hash.startsWith('#autodm=')) return false;
      return localStorage.getItem(FIRST_RUN_KEY) === null;
    } catch {
      return false;
    }
  });
  const closeWelcome = () => {
    try {
      localStorage.setItem(FIRST_RUN_KEY, '1');
    } catch {
      // ignore
    }
    setWelcomeOpen(false);
  };
  const {
    selectedTargetIds,
    paletteOpen,
    setPaletteOpen,
    openContentPacks,
    setTableRolePersisted,
    builderOpen,
    setBuilderOpen,
    gearOpen,
    setGearOpen,
    newCharOpen,
    setNewCharOpen,
    battlemapOpen,
    setBattlemapOpen,
    settingsOpen,
    setSettingsOpen,
    settingsSection,
    setSettingsSection,
    diceTrayEnabled,
    toggleDiceTray,
    turnAssistantEnabled,
    toggleTurnAssistant,
    rulesetOpen,
    setRulesetOpen,
    themeStudioOpen,
    setThemeStudioOpen,
    layoutPresetsOpen,
    setLayoutPresetsOpen,
    layoutPresets,
    currentPresetBase,
    captureLayoutPreset,
    applyLayoutPreset,
    modularEdit,
    customThemes,
    activeTheme,
    activeLayout,
    levelUpOpen,
    setLevelUpOpen,
    shortRestOpen,
    setShortRestOpen,
    charManagerOpen,
    setCharManagerOpen,
    paletteInitialCat,
    setPaletteInitialCat,
    paletteInitialRuleset,
    setPaletteInitialRuleset,
    paletteFixEntityId,
    setPaletteFixEntityId,
    paletteSection,
    setPaletteSection,
    paletteContentTab,
    setPaletteContentTab,
    liveTableOpen,
    setLiveTableOpen,
    encounterBuilderOpen,
    setEncounterBuilderOpen,
    homebrewOpen,
    setHomebrewOpen,
    homebrewSeed,
    openHomebrewBuilder,
    openPrintDialog,
    replayOpen,
    setReplayOpen,
    printDialogOpen,
    setPrintDialogOpen,
    printSeed,
    printDocument,
    effectivePlayerView,
    inspectedCombatantId,
    setInspectedCombatantId,
    uiMode,
    setUiMode,
    shortcutsOpen,
    setShortcutsOpen,
    consoleSize,
    setConsoleSize,
    inspectedPcId,
    setInspectedPcId,
    inspectedCombatant,
    isPlayerRole,
    handleApplyTheme,
    handleSaveCustomTheme,
    handleDeleteCustomTheme,
    setModularEnabled,
    handleExportActiveCharacter,
    handleExport,
    handleExportEncrypted,
  } = ui;

  // The theme change runs inside a view transition, so `activeTheme` lags a quick second click on
  // Light / Dark; the ref always holds the theme last asked for.
  const wantedThemeRef = useRef(activeTheme);
  useEffect(() => {
    wantedThemeRef.current = activeTheme;
  }, [activeTheme]);
  const {
    vitalsNode,
    actionBoardNode,
    sharedBattlemapProps,
  } = panels;
  const fixRole = isPlayerRole ? 'player' : 'dm';
  const fixApi: ContentFixApi = {
    role: fixRole,
    fixes: store.contentFixes,
    entities: store.compendium,
    getEffective: (id) => store.effectiveCompendium.find((e) => e.id === id),
    propose: async (id, edited, note) => {
      const r = await store.proposeContentFix(id, edited, note, fixRole);
      return r.ok ? { ok: true } : r;
    },
    review: async (id, decision, patch) => {
      const r = await store.reviewContentFix(id, decision, fixRole, patch);
      return r.ok ? { ok: true } : r;
    },
    remove: (id) => store.deleteContentFix(id, fixRole),
    patchAgainstOriginal: store.patchAgainstOriginal,
    exportFile: store.exportContentFixes,
    importText: store.importContentFixes,
  };
  const spellListApi: SpellListApi = {
    spells: store.effectiveCompendium.filter((e) => e.category === 'spell'),
    lists: store.packs.find((p) => p.id === HOMEBREW_LISTS_PACK_ID)?.spellLists ?? {},
    save: store.saveSpellList,
    download: (fileName, text) => {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  };
  const packApi: PackApi = {
    packs: store.packs.filter((p) => !isHiddenPseudoPack(p)),
    install: store.installPack,
    update: store.updatePack,
    uninstall: store.uninstallPack,
    checkUpdate: store.checkPackUpdate,
    tableSync: store.tablePackSync,
    retryTableSync: store.retryTablePackSync,
  };
  return (
    <>
      <StatusConsole
        lines={store.consoleLines}
        consoleSize={consoleSize}
        onCycleConsoleSize={() =>
          setConsoleSize((s) => (s === 'normal' ? 'expanded' : s === 'expanded' ? 'collapsed' : 'normal'))
        }
        onClearLog={store.clearConsoleLog}
        onRollExpression={store.rollInlineExpression}
        role={store.liveStatus.role}
        filter={store.gameLogFilter}
        onFilterChange={store.setGameLogFilter}
        onSendChat={store.sendChat}
        onSendWhisper={store.sendWhisperToDm}
        players={store.liveStatus.peers.map((p) => ({ seatId: p.seatId ?? p.id, name: p.name }))}
        onSendWhisperToPlayer={store.sendWhisperToPlayer}
        dmRollsHidden={store.dmRollsHidden}
        onToggleDmRolls={() => store.setDmRollsHidden(!store.dmRollsHidden)}
        canLoadOlder={store.canLoadOlderLog}
        onLoadOlder={store.loadOlderLog}
        canSpendInspiration={Boolean(store.rawChar.inspiration)}
        onSpendInspirationReroll={store.spendInspirationReroll}
      />

      <CommandPalette
        isOpen={paletteOpen}
        onClose={() => {
          setPaletteOpen(false);
          setPaletteInitialCat('all');
          setPaletteInitialRuleset('all');
          setPaletteFixEntityId(null);
          setPaletteSection('compendium');
          setPaletteContentTab(null);
        }}
        section={paletteSection}
        initialContentTab={paletteContentTab}
        isPlayerRole={isPlayerRole}
        activeCharacterId={store.rawChar.id}
        initialCategory={paletteInitialCat}
        initialRuleset={paletteInitialRuleset}
        ownedItemNames={store.rawChar.items.map((i) => i.name)}
        characterClasses={store.rawChar.classes.map((c) => c.className)}
        maxCastableSpellLevel={Math.max(
          0,
          ...store.resolvedSheet.resources
            .filter((r) => r.max > 0 && /^spell_slot_(\d+)$/.test(r.id))
            .map((r) => Number.parseInt(r.id.replace('spell_slot_', ''), 10)),
          ...(store.resolvedSheet.resources.some((r) => r.max > 0 && (r.id === 'pact_slot' || r.id === 'pact_magic' || r.id === 'auto_class_pact_magic'))
            ? [
                Math.min(
                  5,
                  Math.ceil(
                    store.rawChar.classes
                      .filter((c) => c.casterProgression === 'pact')
                      .reduce((s, c) => s + c.level, 0) / 2
                  )
                ),
              ]
            : [])
        )}
        searchCompendium={store.searchCompendium}
        onAddCompendiumItem={(entity) => {
          const newId = store.addCompendiumItemToSheet(entity);
          // a feat that asks for choices opens them right away
          if (newId && entity.category === 'feat' && featChoiceSpec(entity.feat)) ui.setFeatChoicesFor(newId);
        }}
        onInstallContentPack={store.installContentPack}
        onSyncFree5ePack={store.syncFree5ePack}
        free5eSyncing={store.free5eSyncing}
        free5eCount={store.compendium.filter((e) => e.id.startsWith('free5e-')).length}
        onImportDdbPdf={store.importDdbPdfFile}
        onImportHomebrew={store.importMarkdownHomebrew}
        onNewHomebrew={(kind) => {
          setPaletteOpen(false);
          setPaletteInitialCat('all');
          setPaletteInitialRuleset('all');
          setPaletteFixEntityId(null);
          setPaletteSection('compendium');
          setPaletteContentTab(null);
          openHomebrewBuilder(kind);
        }}
        onCopyAsHomebrew={(id) => {
          const draft = store.duplicateAsHomebrew(id);
          if (!draft) {
            store.pushToast('The builder cannot copy that kind of entry yet.', 'warn');
            return;
          }
          setPaletteOpen(false);
          setPaletteInitialCat('all');
          setPaletteInitialRuleset('all');
          setPaletteFixEntityId(null);
          setPaletteSection('compendium');
          setPaletteContentTab(null);
          openHomebrewBuilder(draft.kind, draft);
        }}
        onImportJsonText={store.importJsonFilePayload}
        allEntities={store.compendium}
        sourcePriority={store.sourcePriority}
        dupDecisions={store.dupDecisions.filter((d) => !d.orphaned)}
        onResolveDuplicate={store.resolveDuplicateGroup}
        onUndoDuplicate={store.undoDuplicateDecision}
        fixApi={fixApi}
        packApi={packApi}
        spellListApi={spellListApi}
        initialFixEntityId={paletteFixEntityId}
        quickActions={buildQuickActions(store, ui)}
      />

      {(() => {
        const featSpellIndex = ui.featChoicesFor ? buildPackSpellListIndex(store.packs) : undefined;
        const item = ui.featChoicesFor ? store.rawChar.items.find((i) => i.id === ui.featChoicesFor) ?? null : null;
        const feat = item?.feat ?? store.compendium.find((e) => e.id === (item ? entityIdForSheetItem(item.id, new Set(store.compendium.map((c) => c.id))) : null))?.feat;
        return (
          <FeatChoicesDialog
            item={item}
            sheet={store.rawChar}
            feat={feat}
            spellPool={store.compendium}
            onList={(sp, l) => spellOnClassList(sp, new Set([l]), featSpellIndex)}
            onApply={store.chooseFeat}
            onClose={() => ui.setFeatChoicesFor(null)}
          />
        );
      })()}

      <ModalDialog
        wide
        isOpen={inspectedPcId !== null}
        onClose={() => setInspectedPcId(null)}
        title={`${store.rawChar.name} — Character Sheet (DM Inspector)`}
      >
        <div className="pc-sheet-modal-grid">
          {vitalsNode}
          {actionBoardNode}
        </div>
      </ModalDialog>

      {store.pendingImport && (
        <Suspense fallback={null}>
          <ImportPreviewModal
            pending={store.pendingImport}
            onImport={() => void store.confirmPendingImport()}
            onChooseRuleset={store.chooseImportRuleset}
            onCancel={store.cancelPendingImport}
          />
        </Suspense>
      )}

      {replayOpen && (
        <Suspense fallback={null}>
          <ReplayModal
            isOpen={replayOpen}
            onClose={() => setReplayOpen(false)}
            api={{
              campaign: store.campaign,
              activeSession: store.activeSession,
              loadList: store.loadReplayList,
              loadData: store.loadReplayData,
              onStart: () => store.startSession(),
              onEnd: () => void store.endSession(),
              onRename: store.renameSession,
              onDelete: store.deleteSessionReplay,
              autoRecord: store.autoRecordSessions,
              onSetAutoRecord: store.setAutoRecordSessions,
              activeCharacterName: store.rawChar.name,
              onAddMacro: store.addMacro,
              onAddScriptMacro: store.addScriptMacro,
              onSaveToBinder: store.upsertCampaignEntry,
              onShareHandout: store.shareHandoutToPlayers,
            }}
          />
        </Suspense>
      )}

      <Suspense fallback={null}>
        <CharacterBuilderDrawer
          isOpen={builderOpen}
          character={store.rawChar}
          canDelete={store.characterList.length > 1}
          installedPacks={store.packs}
          onClose={() => setBuilderOpen(false)}
          onUpdateCharacter={store.persistCharacter}
          onApplySubclassGrants={store.applySubclassGrants}
          onOpenLevelUp={() => setLevelUpOpen(true)}
          onDuplicateCharacter={store.duplicateCharacter}
          onDeleteCharacter={() => store.deleteCharacter(store.rawChar.id)}
          onLog={store.appendLog}
        />
      </Suspense>

      {welcomeOpen && (
        <Suspense fallback={null}>
          <WelcomeDialog
            isOpen
            onClose={closeWelcome}
            onSelectRole={(role) => setTableRolePersisted(role)}
            onChoose={(role, layout) => {
              setTableRolePersisted(role);
              if (role === 'player') {
                setModularEnabled(layout === 'modular');
                if (layout !== 'modular') setUiMode(layout);
              }
              closeWelcome();
            }}
          />
        </Suspense>
      )}

      <Suspense fallback={null}>
        <NewCharacterModal
          key={newCharKey}
          isOpen={newCharOpen}
          onClose={() => {
            setNewCharOpen(false);
            // closing throws the draft away: a new key remounts the dialog with a blank form
            setNewCharKey((k) => k + 1);
          }}
          compendiumEntities={store.effectiveCompendium}
          installedPacks={store.packs}
          onCreate={store.createCharacterFromPreset}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CharacterManagerModal
          isOpen={charManagerOpen}
          onClose={() => setCharManagerOpen(false)}
          characters={store.characterList}
          activeCharacterId={store.rawChar.id}
          onSelectCharacter={(id) => store.switchCharacter(id)}
          onOpenNewCharacter={() => setNewCharOpen(true)}
          onOpenBuilderForActive={() => setBuilderOpen(true)}
          onDuplicateCharacter={store.duplicateCharacter}
          onDeleteCharacter={store.deleteCharacter}
          onImportDdbPdf={store.importDdbPdfFile}
          starterPartyLoaded={starterParty.every((c) => store.characterList.some((ch) => ch.id === c.id))}
          starterParty2024Loaded={starterParty2024.every((c) => store.characterList.some((ch) => ch.id === c.id))}
          onLoadStarterParty={async (ruleset = '2014') => {
            const party = ruleset === '2024' ? starterParty2024 : starterParty;
            const fileName = ruleset === '2024' ? 'starter-party-2024.json' : 'starter-party.json';
            const existingIds = new Set(store.characterList.map((c) => c.id));
            const missing = party.filter((c) => !existingIds.has(c.id));
            for (const raw of missing) {
              await store.importCharacterJsonText(JSON.stringify(raw), fileName);
            }
          }}
          onImportCharacterJsonText={store.importCharacterJsonText}
          onExportMarkdown={(c) => {
            const profSkills = Object.entries(c.skillProficiencies)
              .filter(([, level]) => level > 0)
              .map(([skill, level]) => `${skill.replace(/_/g, ' ')}${level === 2 ? ' (Expertise)' : ''}`);
            const spells = c.items.filter((it) => it.category === 'spell');
            const features = c.items.filter((it) => it.category === 'feature' || it.category === 'feat');
            const equipment = c.items.filter((it) => it.category !== 'spell' && it.category !== 'feature' && it.category !== 'feat');
            const detailLines = [
              c.details?.alignment ? `- **Alignment:** ${c.details.alignment}` : '',
              c.details?.size ? `- **Size:** ${c.details.size}` : '',
              c.details?.traits ? `- **Personality Traits:** ${c.details.traits}` : '',
              c.details?.ideals ? `- **Ideals:** ${c.details.ideals}` : '',
              c.details?.bonds ? `- **Bonds:** ${c.details.bonds}` : '',
              c.details?.flaws ? `- **Flaws:** ${c.details.flaws}` : '',
              c.details?.backstory ? `- **Backstory:** ${c.details.backstory}` : '',
            ].filter(Boolean);

            const lines = [
              `# ${c.name}`,
              `*${c.species} • ${c.classes.map((cl) => `${cl.className}${cl.subclassName ? ` (${cl.subclassName})` : ''} ${cl.level}`).join(' / ')} • ${c.background} (${c.ruleset})*`,
              '',
              `**HP:** ${c.hp.current}/${c.hp.max}${c.hp.temp ? ` (+${c.hp.temp} temp)` : ''}`,
              c.speeds ? `**Speeds:** Walk ${c.speeds.walk ?? 30}ft${c.speeds.fly ? `, Fly ${c.speeds.fly}ft` : ''}${c.speeds.swim ? `, Swim ${c.speeds.swim}ft` : ''}${c.speeds.climb ? `, Climb ${c.speeds.climb}ft` : ''}${c.speeds.burrow ? `, Burrow ${c.speeds.burrow}ft` : ''}` : '',
              c.senses ? `**Senses:** ${Object.entries(c.senses).filter(([, v]) => (v ?? 0) > 0).map(([k, v]) => `${k} ${v}ft`).join(', ') || 'Normal'}` : '',
              c.saveProficiencies.length > 0 ? `**Saving Throws:** ${c.saveProficiencies.map((s) => s.toUpperCase()).join(', ')}` : '',
              profSkills.length > 0 ? `**Skills:** ${profSkills.join(', ')}` : '',
              '',
              '## Ability Scores',
              ...(['str', 'dex', 'con', 'int', 'wis', 'cha'] as const).map((ab) => {
                const score = c.baseAbilities[ab] + c.bonusAbilities[ab];
                const mod = Math.floor((score - 10) / 2);
                return `- **${ab.toUpperCase()}:** ${score} (${mod >= 0 ? `+${mod}` : mod})`;
              }),
              '',
              c.structuredProficiencies
                ? `## Proficiencies & Languages\n- **Armor:** ${c.structuredProficiencies.armor.join(', ') || '—'}\n- **Weapons:** ${c.structuredProficiencies.weapons.join(', ') || '—'}\n- **Tools:** ${c.structuredProficiencies.tools.join(', ') || '—'}\n- **Languages:** ${c.structuredProficiencies.languages.join(', ') || 'Common'}\n`
                : c.notes?.proficiencies
                ? `## Proficiencies & Languages\n${c.notes.proficiencies}\n`
                : '',
              c.currency
                ? `## Currency\n- **CP:** ${c.currency.cp} | **SP:** ${c.currency.sp} | **EP:** ${c.currency.ep} | **GP:** ${c.currency.gp} | **PP:** ${c.currency.pp}\n`
                : '',
              features.length > 0 ? '## Features & Traits' : '',
              ...features.map((it) => `- **${it.name}** (${it.category})${it.entries[0] ? `: ${it.entries[0]}` : ''}`),
              features.length > 0 ? '' : '',
              spells.length > 0 ? '## Spells' : '',
              ...spells.map((it) => `- **${it.name}**${it.prepared ? ' *(Prepared)*' : ''}${it.source ? ` [${it.source}]` : ''}${it.entries[0] ? `: ${it.entries[0]}` : ''}`),
              spells.length > 0 ? '' : '',
              equipment.length > 0 ? '## Equipment' : '',
              ...equipment.map((it) => {
                const qty = it.quantity && it.quantity > 1 ? ` ×${it.quantity}` : '';
                const att = it.attuned ? ' *(Attuned)*' : '';
                return `- **${it.name}**${qty}${att} (${it.category})${it.entries[0] ? `: ${it.entries[0]}` : ''}`;
              }),
              detailLines.length > 0 ? '\n## Details & Backstory' : '',
              ...detailLines,
            ].filter(Boolean);
            const blob = new Blob([lines.join('\n')], { type: 'text/markdown' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'character'}.md`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }}
          onPushToCampaignRepo={store.pushCharacterToCampaignRepo}
          campaignRepoLabel={
            store.campaign.externalRepo
              ? `${store.campaign.externalRepo.owner}/${store.campaign.externalRepo.repo}`
              : undefined
          }
        />
      </Suspense>

      <Suspense fallback={null}>
        <LevelUpModal
          isOpen={levelUpOpen}
          character={store.rawChar}
          compendiumEntities={store.effectiveCompendium}
          installedPacks={store.packs}
          onClose={() => setLevelUpOpen(false)}
          onApplyLevelUp={store.applyLevelUpPlan}
        />
      </Suspense>

      <Suspense fallback={null}>
        <LiveTableModal
          isOpen={liveTableOpen}
          onClose={() => setLiveTableOpen(false)}
          activeCharacter={store.rawChar}
          liveStatus={store.liveStatus}
          onHostLocalRoom={store.hostLocalTable}
          onJoinLocalRoom={store.joinLocalTable}
          onCreateWebRtcInvite={store.createWebRtcInvite}
          onAcceptWebRtcInvite={store.acceptWebRtcInvite}
          onCompleteWebRtcReply={store.completeWebRtcReply}
          onCreateRejoinInvite={store.createRejoinInvite}
          onDismissInvite={store.dismissInvite}
          incomingCode={store.incomingLiveCode}
          turn={store.liveTurn}
          onSaveTurn={store.saveLiveTurn}
          onClearTurn={store.clearLiveTurn}
          onIncomingCodeHandled={store.clearIncomingLiveCode}
          onDisconnect={store.disconnectLiveTable}
          onPushEncounter={store.pushEncounterToPeers}
          onRequestResync={store.requestResync}
          onResyncEveryone={store.resyncEveryone}
          hostAuthoritativeStash={Boolean(store.campaign.hostAuthoritativeStash)}
          onSetHostAuthoritativeStash={store.setHostAuthoritativeStash}
          onKickPlayer={store.kickPlayer}
          onSetAiMode={store.setAiSeatMode}
          onShareCharacterToPeers={store.shareActiveCharacterToPeers}
          onImportCharacter={store.importSingleCharacter}
          onSendRollRequest={store.sendRollRequestToPeers}
          pcTokens={store.encounter.combatants
            .filter((c) => c.kind === 'pc')
            .map((c) => ({ id: c.id, name: c.name }))}
          claimedTokenId={store.claimedTokenId}
          onClaimToken={store.claimCombatantToken}
          onLog={store.appendLog}
        />
      </Suspense>

      <Suspense fallback={null}>
        <EquipmentSpellDrawer
          isOpen={gearOpen}
          onPrintSpellCards={() => {
            setGearOpen(false);
            openPrintDialog('spell-cards');
          }}
          items={store.rawChar.items}
          attunementCount={store.resolvedSheet.attunementCount}
          strScore={store.resolvedSheet.abilities.str.score.final}
          preparedCount={store.resolvedSheet.spellcasting.preparedCount}
          maxPrepared={store.resolvedSheet.spellcasting.maxPrepared}
          currency={store.rawChar.currency}
          notes={store.rawChar.notes}
          structuredProficiencies={store.rawChar.structuredProficiencies}
          details={store.rawChar.details}
          onClose={() => setGearOpen(false)}
          onToggleEquipped={store.toggleItemEquipped}
          onTogglePrepared={store.toggleItemPrepared}
          onToggleAttuned={store.toggleItemAttuned}
          onUpdateQuantity={store.updateItemQuantity}
          onUpdateContainer={store.updateItemContainer}
          onDepositToPartyStash={store.depositItemToPartyStash}
          onRemoveItem={store.removeSheetItem}
          onUpdateCurrency={store.updateCurrency}
          onSimplifyCurrency={store.simplifyCurrency}
          onUpdateNotes={store.updateCharacterNotes}
          onUpdateStructuredProficiencies={store.updateStructuredProficiencies}
          onUpdateDetails={store.updateDetails}
          onOpenHomebrewBuilder={() => {
            setGearOpen(false);
            openHomebrewBuilder('item');
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ShortRestModal
          isOpen={shortRestOpen}
          onClose={() => setShortRestOpen(false)}
          sheet={store.resolvedSheet}
          classes={store.rawChar.classes}
          onSpendHitDice={store.spendHitDiceBulk}
          onCompleteShortRest={() => store.takeRest('short_rest')}
          restPreview={previewRest(store.rawChar, 'short_rest')}
        />
      </Suspense>

      <Suspense fallback={null}>
        <BattlemapModal
          isOpen={battlemapOpen}
          onClose={() => setBattlemapOpen(false)}
          {...sharedBattlemapProps}
        />
      </Suspense>

      <Suspense fallback={null}>
        <EncounterBuilderModal
          isOpen={encounterBuilderOpen}
          onClose={() => setEncounterBuilderOpen(false)}
          partyLevels={store.characterList.map((c) => c.classes.reduce((s, cl) => s + cl.level, 0))}
          partyRoster={encounterPartyRoster}
          activeCharacterId={store.rawChar.id}
          ruleset={store.rawChar.ruleset === '2024' ? '2024' : '2014'}
          compendiumMonsters={store.effectiveCompendium.filter((e) => e.category === 'monster')}
          onSpawnMonsters={(monsters, formation?: SpawnFormation) => {
            const valid = monsters.filter((m) => Boolean(m.monsterMeta));
            const occupied = store.encounter.combatants
              .filter((c) => c.x !== undefined && c.y !== undefined)
              .map((c) => ({ x: c.x!, y: c.y! }));
            const pcs = store.encounter.combatants.filter((c) => c.kind === 'pc' && c.x !== undefined && c.y !== undefined);
            const partyAnchor = pcs.length > 0
              ? {
                  x: Math.round(pcs.reduce((s, c) => s + c.x!, 0) / pcs.length),
                  y: Math.round(pcs.reduce((s, c) => s + c.y!, 0) / pcs.length),
                }
              : undefined;
            const coords = computeSpawnFormation({
              count: valid.length,
              formation: formation ?? 'cluster',
              cols: store.encounter.map?.cols ?? 20,
              rows: store.encounter.map?.rows ?? 12,
              occupied,
              partyAnchor,
            });
            valid.forEach((m, i) => {
              const meta = m.monsterMeta!;
              store.addMonsterToEncounter(
                m.name,
                meta.ac,
                meta.hp,
                meta.dexModifier,
                m.activities,
                meta.cr,
                meta,
                (m.entries ?? []).join(' '),
                m.imageUrl,
                coords[i]
              );
            });
          }}
          onLaunchAndStart={(monsters, formation?: SpawnFormation) => {
            const valid = monsters.filter((m) => Boolean(m.monsterMeta));
            const occupied = store.encounter.combatants
              .filter((c) => c.x !== undefined && c.y !== undefined)
              .map((c) => ({ x: c.x!, y: c.y! }));
            const pcs = store.encounter.combatants.filter((c) => c.kind === 'pc' && c.x !== undefined && c.y !== undefined);
            const partyAnchor = pcs.length > 0
              ? {
                  x: Math.round(pcs.reduce((s, c) => s + c.x!, 0) / pcs.length),
                  y: Math.round(pcs.reduce((s, c) => s + c.y!, 0) / pcs.length),
                }
              : undefined;
            const coords = computeSpawnFormation({
              count: valid.length,
              formation: formation ?? 'cluster',
              cols: store.encounter.map?.cols ?? 20,
              rows: store.encounter.map?.rows ?? 12,
              occupied,
              partyAnchor,
            });
            valid.forEach((m, i) => {
              const meta = m.monsterMeta!;
              store.addMonsterToEncounter(
                m.name,
                meta.ac,
                meta.hp,
                meta.dexModifier,
                m.activities,
                meta.cr,
                meta,
                (m.entries ?? []).join(' '),
                m.imageUrl,
                coords[i]
              );
            });
            store.startEncounterAlert();
          }}
          onCreateCustomMonster={(entity) => {
            void store.createHomebrewEntity(entity, false);
          }}
          onPrintMonsterCards={() => {
            setEncounterBuilderOpen(false);
            openPrintDialog('monster-cards');
          }}
          onOpenMonsterBuilder={() => {
            setEncounterBuilderOpen(false);
            openHomebrewBuilder('monster');
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <PrintDialog
          isOpen={printDialogOpen}
          onClose={() => setPrintDialogOpen(false)}
          seed={printSeed}
          store={store}
          ui={ui}
          onPrint={(request) => {
            setPrintDialogOpen(false);
            printDocument(request);
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <HomebrewBuilderModal
          isOpen={homebrewOpen}
          onClose={() => setHomebrewOpen(false)}
          seed={homebrewSeed}
          extraClasses={store.packs.flatMap((p) => Object.keys(p.spellLists ?? {})).map((c) => c.charAt(0).toUpperCase() + c.slice(1))}
          onSave={store.saveBuiltEntity}
        />
      </Suspense>

      <Suspense fallback={null}>
        <MonsterStatblockModal
          combatant={inspectedCombatant}
          playerView={effectivePlayerView}
          selectedTargetIds={selectedTargetIds}
          onClose={() => setInspectedCombatantId(null)}
          onTriggerActivity={store.triggerCombatantActivity}
          onTargetAttack={store.targetAttackCombatants}
          onTargetSave={store.targetSaveCombatants}
          onAdjustLegendary={store.adjustLegendaryActions}
          onToggleOrRollRecharge={store.toggleOrRollRecharge}
          isRevealShown={Boolean(store.activeSharedHandout)}
          onHideReveal={store.hideSharedHandout}
          onShowToTable={(c, caption) => {
            const size = c.size ? `${c.size.charAt(0).toUpperCase()}${c.size.slice(1)}` : 'Medium';
            const type = c.monsterMeta?.creatureType ? ` ${c.monsterMeta.creatureType}` : '';
            store.shareHandoutToPlayers({
              id: `reveal-${c.id}`,
              category: 'handout',
              title: c.name,
              summary: caption || `${size}${type}`,
              body: caption ? `${size}${type}` : '',
              imageDataUrl: c.portraitUrl,
              tags: ['reveal'],
              status: 'active',
              updatedAt: new Date().toISOString(),
            });
          }}
        />

        <SettingsModal
          isOpen={settingsOpen}
          initialSection={settingsSection}
          onClose={() => {
            setSettingsOpen(false);
            setSettingsSection(null);
          }}
          diceTrayEnabled={diceTrayEnabled}
          onToggleDiceTray={toggleDiceTray}
          turnAssistantEnabled={turnAssistantEnabled}
          onToggleTurnAssistant={toggleTurnAssistant}
          uiMode={uiMode}
          onChangeUiMode={setUiMode}
          layoutsLocked={!isPlayerRole}
          rulesetPresetLabel={(() => {
            const p = detectRulesetPreset(store.houseRules);
            return p === '2014' ? '2014 Classic' : p === '2024' ? '2024 Revised' : 'Custom Mix';
          })()}
          onOpenRulesetModal={() => setRulesetOpen(true)}
          activeThemeName={activeTheme.name}
          onPickScheme={(scheme) => {
            const next = themeForScheme(wantedThemeRef.current, scheme);
            if (next.id === wantedThemeRef.current.id) return;
            wantedThemeRef.current = next;
            handleApplyTheme(next);
          }}
          onOpenThemeStudio={() => setThemeStudioOpen(true)}
          onExportBackup={handleExport}
          onExportEncryptedBackup={handleExportEncrypted}
          onImportBackup={async (file) => {
            await store.importJsonFilePayload(await file.text());
          }}
          backup={{
            status: store.backupStatus,
            onBackupNow: () => store.runBackupNow('manual'),
            onChooseFolder: store.chooseBackupFolder,
            onResumeFolder: store.resumeBackupFolder,
            onClearFolder: store.clearBackupFolder,
            onRequestPersist: store.requestPersist,
            onSetGithubRepo: store.setGithubBackupRepo,
            onSetIncludeReplays: store.setIncludeReplays,
            onRestoreMerge: async (text) => {
              await store.importJsonFilePayload(text);
            },
            onRestoreReplace: store.restoreBackupReplace,
          }}
          onExportActiveCharacter={handleExportActiveCharacter}
          onOpenPrint={() => openPrintDialog()}
          onOpenContentPacks={() => openContentPacks()}
          onShowWelcome={() => setWelcomeOpen(true)}
          sourcePriority={store.sourcePriority}
          onChangeSourcePriority={store.updateSourcePriority}
          onLog={store.appendLog}
        />

        <RulesetModal
          isOpen={rulesetOpen}
          onClose={() => setRulesetOpen(false)}
          houseRules={store.houseRules}
          onUpdateHouseRules={store.updateHouseRules}
        />

        <LayoutPresetsDialog
          isOpen={layoutPresetsOpen}
          onClose={() => setLayoutPresetsOpen(false)}
          presets={layoutPresets.presets}
          currentBase={currentPresetBase}
          onCapture={captureLayoutPreset}
          onAdd={layoutPresets.add}
          onRename={layoutPresets.rename}
          onRemove={layoutPresets.remove}
          onRestore={layoutPresets.restore}
          onUse={applyLayoutPreset}
          hotkeySlots={ui.presetHotkeys.hotkeys}
          onSetHotkeySlot={ui.presetHotkeys.setSlot}
          onResetHotkeys={ui.presetHotkeys.resetDefaults}
          layoutRules={ui.layoutRules.rules}
          activeCharacter={{ id: store.rawChar.id, name: store.rawChar.name }}
          onSetCombatPreset={ui.layoutRules.setCombatPreset}
          onSetOutOfCombatPreset={ui.layoutRules.setOutOfCombatPreset}
          onSetCharacterPreset={ui.layoutRules.setCharacterPreset}
        />

        <ThemeStudioModal
          isOpen={themeStudioOpen}
          onClose={() => setThemeStudioOpen(false)}
          activeTheme={activeTheme}
          customThemes={customThemes}
          onApplyTheme={handleApplyTheme}
          onSaveCustomTheme={handleSaveCustomTheme}
          onDeleteCustomTheme={handleDeleteCustomTheme}
          activeLayout={activeLayout}
          onApplyLayout={modularEdit.change}
          onEnterLayoutEditor={() => {
            setModularEnabled(true);
            modularEdit.start();
          }}
          houseRules={store.houseRules}
          onUpdateHouseRules={store.updateHouseRules}
          onLog={store.appendLog}
        />
      </Suspense>

      <ModalDialog
        isOpen={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        title="Keyboard Shortcuts & Quick Tips"
      >
        <div className="forge-stack">
          <div className="card forge-stack">
            <div className="card-header">
              <div className="forge-section-label">KEYBOARD SHORTCUTS</div>
            </div>
            <div className="forge-list-row">
              <span>Open the Compendium</span>
              <span className="badge tabular">Ctrl + K</span>
            </div>
            <div className="forge-list-row">
              <span>Undo / Redo last sheet or combat edit</span>
              <span className="badge tabular">Ctrl + Z / Ctrl + Y</span>
            </div>
            <div className="forge-list-row">
              <span>Nudge selected Battlemap token 1 cell</span>
              <span className="badge tabular">Arrow Keys</span>
            </div>
            <div className="forge-list-row">
              <span>Advance to next combat turn (when initiative is rolled)</span>
              <span className="badge tabular">Space</span>
            </div>
            <div className="forge-list-row">
              <span>Show / hide Keyboard Shortcuts</span>
              <span className="badge tabular">?</span>
            </div>
            <div className="forge-list-row">
              <span>Open context menu on focused row</span>
              <span className="badge tabular">Shift+F10</span>
            </div>
            <div className="forge-list-row">
              <span>Close active modal or dialog</span>
              <span className="badge tabular">Esc</span>
            </div>
          </div>
          <div className="card forge-stack">
            <div className="card-header">
              <div className="forge-section-label">LAYOUT PRESET HOTKEYS</div>
            </div>
            <div className="forge-list-row">
              <span>Switch to pinned layout preset slot 1–9</span>
              <span className="badge tabular">Alt + 1–9</span>
            </div>
            <div className="forge-list-row">
              <span>Cycle previous / next pinned preset</span>
              <span className="badge tabular">Alt + [ / Alt + ]</span>
            </div>
            <div className="forge-list-row">
              <span>Flip between current and previous preset</span>
              <span className="badge tabular">Alt + `</span>
            </div>
            <div className="forge-list-row">
              <span>Toggle Edit Blocks mode (in Modular Grid)</span>
              <span className="badge tabular">Alt + E</span>
            </div>
            {ui.presetHotkeys.pinned.length > 0 && (
              <div className="forge-stack">
                <div className="muted-label">YOUR PINNED SLOTS</div>
                {ui.presetHotkeys.pinned.map(({ slot, preset }) => (
                  <div key={slot} className="forge-list-row">
                    <span>{preset.name}</span>
                    <span className="badge badge--accent tabular">Alt + {slot}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="card forge-stack">
            <div className="card-header">
              <div className="forge-section-label">NAVIGATION &amp; FOCUS HOTKEYS</div>
            </div>
            <div className="forge-list-row">
              <span>Toggle Focus / Zen Mode (collapses top bar)</span>
              <span className="badge tabular">Alt + Z</span>
            </div>
            <div className="forge-list-row">
              <span>Open / toggle Tactical Battlemap</span>
              <span className="badge tabular">Alt + B</span>
            </div>
            <div className="forge-list-row">
              <span>Open Theme Studio</span>
              <span className="badge tabular">Alt + T</span>
            </div>
            <div className="forge-list-row">
              <span>Open Layout Presets manager</span>
              <span className="badge tabular">Alt + P</span>
            </div>
            <div className="forge-list-row">
              <span>Toggle Player View / DM Studio</span>
              <span className="badge tabular">Alt + M</span>
            </div>
            <div className="forge-list-row">
              <span>Focus Quick Roll / Dice input</span>
              <span className="badge tabular">Alt + R</span>
            </div>
          </div>
          <div className="card forge-stack">
            <div className="card-header">
              <div className="forge-section-label">QUICK WORKFLOW TIPS</div>
            </div>
            <div className="forge-muted">
              • Right-click tokens, map cells, actions, skills, items, log cards, or the top bar for quick actions &amp; Settings links. Hold <strong>Shift + Right-Click</strong> for the browser&apos;s native menu.<br />
              • Switch anytime between <strong>Beyond Classic</strong> and <strong>Unified Command</strong> in the topbar.<br />
              • Click the character crest in Classic mode to upload a custom portrait (auto-syncs to Battlemap tokens).<br />
              • Use <strong>Target</strong> in the Combat Drawer or Battlemap to roll attacks/saves directly against enemies.
            </div>
          </div>
        </div>
      </ModalDialog>

      <ToastStack
        toasts={store.toasts}
        suppressToasts={
          paletteOpen ||
          builderOpen ||
          gearOpen ||
          newCharOpen ||
          battlemapOpen ||
          settingsOpen ||
          levelUpOpen ||
          liveTableOpen ||
          encounterBuilderOpen ||
          homebrewOpen ||
          printDialogOpen ||
          shortcutsOpen ||
          Boolean(inspectedCombatantId)
        }
        onDismiss={store.dismissToast}
        undoToken={store.undoToken}
        onUndo={store.undo}
      />
    </>
  );
}
