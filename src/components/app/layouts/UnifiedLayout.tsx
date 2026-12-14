import { Suspense, useRef } from 'react';
import { resizeColumn } from '../../../engine/column-layout';
import { BackpackIcon, BookIcon, DiceIcon, MapIcon, SettingsIcon, SwordsIcon } from '../../Icons';
import { BattlemapModal } from '../lazy';
import { ColumnEdge, RightColumn, columnVars, useEdgeTarget } from '../ColumnLayout';
import type { AppLayoutProps } from '../types';

export function UnifiedLayout({ store, ui, panels }: AppLayoutProps) {
  const {
    setPaletteOpen,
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
          title="Play Sheet"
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
          title="Tactical VTT"
          aria-current={unifiedView === 'vtt' ? 'page' : undefined}
          onClick={() => setUnifiedView('vtt')}
        >
          <span className="forge-row gap-2"><MapIcon size={14} /> <span className="unified-rail-btn__label">Tactical VTT</span></span>
          <span className="badge unified-rail-btn__badge">{isCombatActive ? `Live R${store.encounter.round}` : `Rnd ${store.encounter.round}`}</span>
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
        <button type="button" className="unified-rail-btn" title="Compendium" aria-label="Compendium" onClick={() => setPaletteOpen(true)}>
          <span className="forge-row gap-2"><BookIcon size={14} /> <span className="unified-rail-btn__label">Compendium</span></span>
        </button>
      </nav>

      <div className="unified-main-with-combat" ref={mainRef}>
        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, height: '100%', overflow: 'hidden' }}>
          {unifiedView !== 'sheet' && (
            <div
              className="subpanel forge-row-between"
              style={{
                margin: '10px 14px 0',
                padding: '6px 10px',
                flexWrap: 'wrap',
                gap: 8,
                flexShrink: 0,
              }}
            >
              <div className="forge-row gap-3 wrap">
                <span className="badge tabular">
                  Round {store.encounter.round} • Turn:{' '}
                  {store.encounter.combatants[store.encounter.activeTurnIndex]?.name ?? 'None'}
                </span>
                {store.consoleLines.length > 0 && (
                  <span className="forge-muted" style={{ fontSize: 11, maxWidth: 460, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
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
            <div className="unified-sheet-split" ref={splitRef} data-cols={vitalsNode ? "lc" : "c"} style={{ flex: 1, minHeight: 0 }}>
              {vitalsNode}
              {actionBoardNode}
              {columns.editing && !flat && vitalsNode && (
                <ColumnEdge side="left" reserve={0} containerRef={splitRef} findTarget={findLeft} onResize={(px) => columns.update((c) => resizeColumn(c, "left", px))} onReset={() => columns.update((c) => resizeColumn(c, "left", null))} />
              )}
            </div>
          )}
          {unifiedView === 'vtt' && (
            <div className="pane center-stage-pane" style={{ padding: '10px 14px', flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="subpanel forge-stack unified-vtt-hp">
                {sheetBlocks.hpNode}
                {sheetBlocks.restNode}
              </div>
              <div className="center-battlemap-slot" style={{ flexShrink: 0 }}>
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
