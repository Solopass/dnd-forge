import { Suspense, useRef } from 'react';
import { resizeColumn } from '../../../engine/column-layout';
import { BackpackIcon, DiceIcon, MapIcon, SettingsIcon, SwordsIcon } from '../../Icons';
import { BattlemapModal } from '../lazy';
import { ColumnEdge, RightColumn, columnVars, useEdgeTarget } from '../ColumnLayout';
import type { AppLayoutProps } from '../types';

export function UnifiedLayout({ store, ui, panels }: AppLayoutProps) {
  const {
    setBuilderOpen,
    setGearOpen,
    setEncounterBuilderOpen,
    unifiedView,
    setUnifiedView,
    isPlayerRole,
    effectivePlayerView,
    isCombatActive,
    charLevel,
    columns,
  } = ui;
  const {
    vitalsNode,
    vitalsRightNode,
    actionBoardNode,
    rightSlotNode,
    sheetBlocks,
    sharedBattlemapProps,
  } = panels;
  const cfg = columns.config;
  const flat = columns.narrow;
  const icons = cfg.rail === 'icons' && !flat;
  const splitRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const findLeft = useEdgeTarget(splitRef, 'aside[aria-label="Character Vitals"]');
  const findRight = useEdgeTarget(mainRef, '.right-column, .right-slot');
  const onSheet = unifiedView === 'sheet';
  return (
    <div className={`unified-shell ${icons ? 'unified-shell--icons' : ''}`} style={columnVars(cfg, flat)}>
      <nav className="unified-rail" aria-label="Unified workspace navigation">
        <button
          type="button"
          className={`unified-rail-btn ${unifiedView === 'sheet' ? 'active' : ''}`}
          aria-label="Play Sheet"
          title="Play Sheet (character vitals and actions)"
          aria-current={unifiedView === 'sheet' ? 'page' : undefined}
          onClick={() => setUnifiedView('sheet')}
        >
          <span className="forge-row gap-2"><SwordsIcon size={14} /> <span className="unified-rail-btn__label">Play Sheet</span></span>
          <span className="badge unified-rail-btn__badge">Lvl {charLevel}</span>
        </button>
        <button
          type="button"
          className={`unified-rail-btn ${unifiedView === 'vtt' ? 'active' : ''}`}
          aria-label="Tactical VTT"
          title="Tactical VTT (full battlemap and combat view)"
          aria-current={unifiedView === 'vtt' ? 'page' : undefined}
          onClick={() => setUnifiedView('vtt')}
        >
          <span className="forge-row gap-2"><MapIcon size={14} /> <span className="unified-rail-btn__label">Tactical VTT</span></span>
          <span className={`badge unified-rail-btn__badge ${isCombatActive ? 'unified-rail-btn__badge--live' : ''}`}>{isCombatActive ? `Live R${store.encounter.round}` : `Rnd ${store.encounter.round}`}</span>
        </button>
        <hr className="unified-rail-rule" />
        <button type="button" className="unified-rail-btn" title="Build & Stats" aria-label="Build & Stats" onClick={() => setBuilderOpen(true)}>
          <span className="forge-row gap-2"><SettingsIcon size={14} /> <span className="unified-rail-btn__label">Build &amp; Stats</span></span>
        </button>
        <button type="button" className="unified-rail-btn" title="Gear & Spells" aria-label="Gear & Spells" onClick={() => setGearOpen(true)}>
          <span className="forge-row gap-2"><BackpackIcon size={14} /> <span className="unified-rail-btn__label">Gear &amp; Spells</span></span>
          <span className="badge unified-rail-btn__badge">{store.resolvedSheet.attunementCount}/3</span>
        </button>
        {!isPlayerRole && (
          <button type="button" className="unified-rail-btn" title="Encounter Forge" aria-label="Encounter Forge" onClick={() => setEncounterBuilderOpen(true)}>
            <span className="forge-row gap-2"><DiceIcon size={14} /> <span className="unified-rail-btn__label">Encounter Forge</span></span>
          </button>
        )}
      </nav>

      <div className="unified-main-with-combat" ref={mainRef}>
        <div className="unified-main-col">
          {unifiedView !== 'sheet' && (
            <div className="subpanel forge-row-between unified-vtt-bar">
              <div className="forge-row gap-3 wrap">
                <span className="badge tabular">
                  Round {store.encounter.round} • Turn:{' '}
                  {store.encounter.combatants[store.encounter.activeTurnIndex]?.name ?? 'None'}
                </span>
                {store.consoleLines.length > 0 && (
                  <span className="forge-muted unified-vtt-latest">
                    Latest: {store.consoleLines[0]?.text}
                  </span>
                )}
              </div>
              <button type="button" className="btn" onClick={() => setUnifiedView('sheet')}>
                ← Play Sheet
              </button>
            </div>
          )}
          {unifiedView === 'sheet' && (
            <div className="unified-sheet-split" ref={splitRef} data-cols={vitalsNode ? "lc" : "c"}>
              {vitalsNode}
              {actionBoardNode}
              {columns.editing && !flat && vitalsNode && (
                <ColumnEdge side="left" reserve={0} containerRef={splitRef} findTarget={findLeft} onResize={(px) => columns.update((c) => resizeColumn(c, "left", px))} onReset={() => columns.update((c) => resizeColumn(c, "left", null))} />
              )}
            </div>
          )}
          {unifiedView === 'vtt' && (
            <div className="pane center-stage-pane unified-vtt-pane">
              <details className="subpanel unified-vtt-hp">
                <summary className="unified-vtt-hp__summary">
                  <span className="forge-section-label">Vitals &amp; Rest</span>
                  <span className="badge tabular">
                    HP {store.resolvedSheet.hp.current}/{store.resolvedSheet.hp.max}
                    {store.resolvedSheet.hp.temp > 0 ? ` (+${store.resolvedSheet.hp.temp})` : ''}
                  </span>
                </summary>
                <div className="forge-stack unified-vtt-hp__body">
                  {sheetBlocks.hpNode}
                  {sheetBlocks.restNode}
                </div>
              </details>
              <div className="center-battlemap-slot unified-vtt-map-slot">
                <Suspense fallback={null}>
                  <BattlemapModal
                    isOpen
                    embeddedFull
                    onClose={() => setUnifiedView('sheet')}
                    {...sharedBattlemapProps}
                    playerView={effectivePlayerView}
                  />
                </Suspense>
              </div>
              {actionBoardNode}
            </div>
          )}
        </div>
        <RightColumn blocksNode={onSheet ? vitalsRightNode : null} combatNode={rightSlotNode} />
        {columns.editing && !flat && (
          <ColumnEdge side="right" reserve={300} containerRef={mainRef} findTarget={findRight} onResize={(px) => columns.update((c) => resizeColumn(c, "right", px))} onReset={() => columns.update((c) => resizeColumn(c, "right", null))} />
        )}
      </div>
    </div>
  );
}
