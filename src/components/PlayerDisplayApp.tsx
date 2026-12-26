import { lazy, Suspense, useEffect, useState } from 'react';
import { getQualitativeHealthLabel } from '../engine/dm-tools';
import { SharedHandoutPayload } from '../types/campaign';
import { CombatEncounterState, MapPingEvent } from '../types/combat';

const BattlemapModal = lazy(() =>
  import('./BattlemapModal').then((m) => ({ default: m.BattlemapModal }))
);

const EMPTY_ENCOUNTER: CombatEncounterState = {
  id: 'player-wait',
  name: 'Waiting for DM Sync…',
  round: 1,
  activeTurnIndex: 0,
  combatants: [],
  activeEffects: [],
  log: [],
};

export function PlayerDisplayApp() {
  const [encounter, setEncounter] = useState<CombatEncounterState>(EMPTY_ENCOUNTER);
  const [sharedHandout, setSharedHandout] = useState<SharedHandoutPayload | null>(null);
  const [pings, setPings] = useState<MapPingEvent[]>([]);
  const [synced, setSynced] = useState(false);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel('dnd-forge-player-display');
    ch.onmessage = (evt: MessageEvent) => {
      if (evt.data?.type === 'sync_state') {
        if (evt.data.encounter) setEncounter(evt.data.encounter as CombatEncounterState);
        setSharedHandout((evt.data.sharedHandout as SharedHandoutPayload | null) ?? null);
        setPings(Array.isArray(evt.data.pings) ? (evt.data.pings as MapPingEvent[]) : []);
        setSynced(true);
      }
    };
    ch.postMessage({ type: 'request_sync' });
    return () => ch.close();
  }, []);

  const visibleCombatants = encounter.combatants.filter((c) => !c.hidden || c.kind === 'pc');
  const activeId = encounter.combatants[encounter.activeTurnIndex]?.id;

  return (
    <main className="player-display-shell">
      <header className="panel forge-row-between player-display-header">
        <div className="forge-row">
          <strong>{encounter.name}</strong>
          <span className="badge tabular">Round {encounter.round}</span>
          <span className="badge">{synced ? 'Live Synced' : 'Awaiting DM Tab'}</span>
        </div>
        <span className="muted-label">Sidereroll • Player Display (No DM Spoilers)</span>
      </header>

      <div className="player-display-grid">
        <section className="panel player-display-map">
          <Suspense fallback={null}>
            <BattlemapModal
              isOpen
              embedded
              encounter={encounter}
              playerView
              dmTools={false}
              activePings={pings}
              onTogglePlayerView={() => {}}
              onClose={() => {}}
              onMoveToken={() => {}}
              onSetMapImage={() => {}}
              onAddTemplate={() => {}}
              onClearTemplates={() => {}}
              onToggleFogCells={() => {}}
              onFillAllFog={() => {}}
              onClearAllFog={() => {}}
              onSetTerrainCell={() => {}}
              onClearTerrain={() => {}}
              onUpdateMapSettings={() => {}}
            />
          </Suspense>
        </section>

        <aside className="panel forge-stack player-display-sidebar">
          <h2 className="panel-title">Initiative Order</h2>
          {visibleCombatants.length === 0 ? (
            <p className="muted-label">No visible combatants yet.</p>
          ) : (
            visibleCombatants.map((c) => {
              const isActive = c.id === activeId;
              const isPc = c.kind === 'pc';
              return (
                <div
                  key={c.id}
                  className={`subpanel forge-row-between player-display-row ${isActive ? 'is-active' : ''}`}
                >
                  <div>
                    <div className={`player-display-name ${isActive ? 'is-active' : ''}`}>
                      {isActive ? '▶ ' : ''}
                      {c.name}
                    </div>
                    {c.conditions.length > 0 && (
                      <div className="muted-label">{c.conditions.join(', ')}</div>
                    )}
                  </div>
                  <span className="badge tabular">
                    {isPc
                      ? `${c.hp.current}/${c.hp.max} HP`
                      : getQualitativeHealthLabel(c.hp.current, c.hp.max)}
                  </span>
                </div>
              );
            })
          )}
        </aside>
      </div>

      {sharedHandout && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Shared Handout: ${sharedHandout.title}`}
          className="player-display-handout-backdrop"
        >
          <div className="panel forge-stack player-display-handout-card">
            <div className="forge-row-between">
              <h2 className="panel-title">{sharedHandout.title}</h2>
              <span className="badge">Shared by {sharedHandout.senderName}</span>
            </div>
            {sharedHandout.summary && <p className="player-display-handout-summary">{sharedHandout.summary}</p>}
            {sharedHandout.imageDataUrl && (
              <img
                src={sharedHandout.imageDataUrl}
                alt={sharedHandout.title}
                className="player-display-handout-img"
              />
            )}
            {sharedHandout.body && (
              <p className="player-display-handout-body">
                {sharedHandout.body}
              </p>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
