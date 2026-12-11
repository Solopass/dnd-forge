import { Suspense, cloneElement, isValidElement } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { BattlemapModal } from '../lazy';
import type { AppLayoutProps } from '../types';

export function ClassicLayout({ ui, panels }: AppLayoutProps) {
  const {
    centerStage,
    setCenterStage,
    showClassicCombat,
    mobileTab,
    setMobileTab,
    mobileTablistRef,
    effectivePlayerView,
    isCombatActive,
    showCenterBattlemap,
  } = ui;
  const {
    vitalsNode,
    actionBoardNode,
    rightSlotNode,
    sharedBattlemapProps,
  } = panels;
  // the stage pills ride in the board's tab row (they wrap below the tabs when there is no room)
  const stageNode = (
    <div className="pill-row beyond-stage">
      <button type="button" className={`pill ${!showCenterBattlemap ? 'active' : ''}`} onClick={() => setCenterStage('sheet')}>
        Actions &amp; Sheet
      </button>
      <button type="button" className={`pill ${showCenterBattlemap ? 'active' : ''}`} onClick={() => setCenterStage('battlemap')}>
        Active Battlemap {isCombatActive ? '• Combat Live' : ''}
      </button>
      <button
        type="button"
        className={`pill ${centerStage === 'auto' ? 'active' : ''}`}
        onClick={() => setCenterStage('auto')}
        title="Automatically show Battlemap above Actions & Sheet when combat is active"
      >
        Auto
      </button>
    </div>
  );
  const boardWithStage = isValidElement(actionBoardNode)
    ? cloneElement(actionBoardNode as ReactElement<{ stageNode?: ReactNode }>, { stageNode })
    : actionBoardNode;
  return (
    <>
      <div className="mobile-tab-bar" role="tablist" aria-label="Workspace panels" ref={mobileTablistRef}>
        {(
          [
            { key: 'vitals', label: 'Vitals & Skills' },
            { key: 'actions', label: 'Actions & Spells' },
            { key: 'combat', label: 'Combat & Encounter' },
          ] as const
        ).map((tab, idx, arr) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            id={`tab-${tab.key}`}
            className="mobile-tab"
            aria-selected={mobileTab === tab.key}
            tabIndex={mobileTab === tab.key ? 0 : -1}
            onClick={() => setMobileTab(tab.key)}
            onKeyDown={(e) => {
              let nextIdx: number | null = null;
              if (e.key === 'ArrowRight') nextIdx = (idx + 1) % arr.length;
              else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + arr.length) % arr.length;
              else if (e.key === 'Home') nextIdx = 0;
              else if (e.key === 'End') nextIdx = arr.length - 1;
              if (nextIdx !== null && arr[nextIdx]) {
                e.preventDefault();
                setMobileTab(arr[nextIdx]!.key);
                const buttons = mobileTablistRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                buttons?.[nextIdx]?.focus();
              }
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div
        className={`workspace-grid ${!showClassicCombat ? 'classic-no-combat' : ''}`}
        data-active-tab={mobileTab}
      >
        {vitalsNode}
        <div className="pane center-stage-pane" style={{ display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, gap: 10, padding: '10px 12px' }}>
          {showCenterBattlemap ? (
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="center-battlemap-slot" style={{ flexShrink: 0 }}>
                <Suspense fallback={null}>
                  <BattlemapModal
                    isOpen
                    embeddedFull
                    onClose={() => setCenterStage('sheet')}
                    {...sharedBattlemapProps}
                    playerView={effectivePlayerView}
                  />
                </Suspense>
              </div>
              {boardWithStage}
            </div>
          ) : (
            boardWithStage
          )}
        </div>
        {showClassicCombat && rightSlotNode}
      </div>
    </>
  );
}
