import './styles/tokens.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/utilities.css';
import './styles/print.css';
import { useSheetStore } from './state/useSheetStore';
import { SEED_CHARACTER, SEED_ENCOUNTER } from './state/seed';
import { useAppUiState } from './components/app/useAppUiState';
import { buildAppPanels } from './components/app/panels';
import { TopBar } from './components/app/TopBar';
import { AppBanners } from './components/app/AppBanners';
import { AppModals } from './components/app/AppModals';
import { PrintRoot } from './components/print/PrintRoot';
import { DmLayout } from './components/app/layouts/DmLayout';
import { ModularLayout } from './components/app/layouts/ModularLayout';
import { ClassicLayout } from './components/app/layouts/ClassicLayout';
import { UnifiedLayout } from './components/app/layouts/UnifiedLayout';
import { FeatChoicesProvider } from './components/FeatChoicesContext';
import { SheetRefreshProvider } from './components/SheetRefreshContext';
import { ContextMenuProvider } from './components/ContextMenuProvider';
import { CustomizeBar, ModularCustomizeBar } from './components/app/CustomizeBar';
import { DiceTrayOverlay } from './components/DiceTrayOverlay';
import { TurnAssistantBanner } from './components/TurnAssistantBanner';

export function App() {
  const store = useSheetStore(SEED_CHARACTER, SEED_ENCOUNTER);
  const ui = useAppUiState(store);
  const panels = buildAppPanels(store, ui);
  const { shellClass, isPlayerRole, modularMode, uiMode } = ui;

  return (
    <ContextMenuProvider>
    <SheetRefreshProvider updates={store.sheetItemUpdates} refresh={store.refreshSheetItems}>
    <FeatChoicesProvider open={ui.setFeatChoicesFor}>
    <div className={shellClass} data-strip={isPlayerRole && !modularMode && uiMode === 'classic' ? ui.columns.config.strip : undefined}>
      <TopBar store={store} ui={ui} />

      <AppBanners store={store} ui={ui} />

      {panels.turnStripNode}

      <TurnAssistantBanner
        enabled={isPlayerRole && ui.turnAssistantEnabled}
        character={store.rawChar}
        onSelectAction={(label, slot) => {
          store.appendLog?.(`${store.rawChar.name} used ${slot.toUpperCase()}: ${label}.`, 'info');
        }}
      />

      {ui.columns.editing && (
        <CustomizeBar
          kind={ui.columns.kind}
          config={ui.columns.config}
          onChange={ui.columns.update}
          onDone={ui.columns.done}
          onCancel={ui.columns.cancel}
          onReset={ui.columns.reset}
          onOpenPresets={() => ui.setLayoutPresetsOpen(true)}
        />
      )}

      {ui.modularEdit.editing && (
        <ModularCustomizeBar
          layout={ui.modularEdit.layout}
          onChange={ui.modularEdit.update}
          onDone={ui.modularEdit.done}
          onCancel={ui.modularEdit.cancel}
          onReset={ui.modularEdit.reset}
          onOpenThemeStudio={() => ui.setThemeStudioOpen(true)}
          onOpenPresets={() => ui.setLayoutPresetsOpen(true)}
        />
      )}

      {!isPlayerRole ? (
        <DmLayout store={store} ui={ui} panels={panels} />
      ) : modularMode ? (
        <ModularLayout store={store} ui={ui} panels={panels} />
      ) : uiMode === 'classic' ? (
        <ClassicLayout store={store} ui={ui} panels={panels} />
      ) : (
        <UnifiedLayout store={store} ui={ui} panels={panels} />
      )}

      <AppModals store={store} ui={ui} panels={panels} />

      <DiceTrayOverlay
        roll={ui.activeDiceRoll}
        enabled={ui.diceTrayEnabled}
        onDismiss={ui.dismissDiceRoll}
      />

      <PrintRoot request={ui.printRequest} store={store} ui={ui} />
    </div>
    </FeatChoicesProvider>
    </SheetRefreshProvider>
    </ContextMenuProvider>
  );
}
