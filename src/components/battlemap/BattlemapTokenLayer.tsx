import type { MouseEvent as ReactMouseEvent } from 'react';
import { getQualitativeHealthLabel, sizeToGridCells } from '../../engine/dm-tools';
import { effectiveSpeedFeet } from '../../engine/combat-maneuvers';
import { evaluateSqueezing, isTokenInWater } from '../../engine/environment-rules';
import type { CombatEncounterState, CombatantNode } from '../../types/combat';
import { TokenPortrait } from '../EntityImage';
import { CELL_PX, getInitials, getTokenColor, type MapMode } from './battlemapUtils';

interface BattlemapTokenLayerProps {
  encounter: CombatEncounterState;
  visibleCombatants: CombatantNode[];
  cols: number;
  rows: number;
  gridFeet: number;
  embedded: boolean;
  playerView: boolean;
  mode: MapMode;
  ownedCharacterId?: string;
  activeCharSpeedFeet: number;
  dragPreview: { id: string; x: number; y: number; origX: number; origY: number } | null;
  groupDelta: { dx: number; dy: number } | null;
  selectedSet: Set<string>;
  targetSet: Set<string>;
  aoeHitSet: Set<string>;
  selectedTokenId: string | null;
  hasGroupMove: boolean;
  onToggleTarget?: (combatantId: string) => void;
  onTokenContextMenu?: (e: ReactMouseEvent<SVGGElement>, node: CombatantNode) => void;
  setHoveredTokenId: (next: string | null | ((prev: string | null) => string | null)) => void;
  setSelectedTokenId: (id: string | null) => void;
  setSelectedIds: (next: string[] | ((prev: string[]) => string[])) => void;
  setDragPreview: (preview: { id: string; x: number; y: number; origX: number; origY: number } | null) => void;
}

/** Token clip-paths (for `<defs>`) and rendered combatant tokens with rings, portraits, HP bars, light auras, and condition pips. */
export function BattlemapTokenLayer({
  encounter,
  visibleCombatants,
  cols,
  rows,
  gridFeet,
  embedded,
  playerView,
  mode,
  ownedCharacterId,
  activeCharSpeedFeet,
  dragPreview,
  groupDelta,
  selectedSet,
  targetSet,
  aoeHitSet,
  selectedTokenId,
  hasGroupMove,
  onToggleTarget,
  onTokenContextMenu,
  setHoveredTokenId,
  setSelectedTokenId,
  setSelectedIds,
  setDragPreview,
}: BattlemapTokenLayerProps) {
  return (
    <>
      {visibleCombatants.map((node, idx) => {
        const encIdx = encounter.combatants.findIndex((c) => c.id === node.id);
        const fallbackIdx = encIdx >= 0 ? encIdx : idx;
        const span = sizeToGridCells(node.size);
        const baseGx = Math.max(0, Math.min(cols - span, node.x ?? (node.kind === 'pc' ? 2 : 12 + (fallbackIdx % 5))));
        const baseGy = Math.max(0, Math.min(rows - span, node.y ?? 2 + (fallbackIdx % 6)));
        const gx = dragPreview?.id === node.id ? dragPreview.x : groupDelta && selectedSet.has(node.id) ? baseGx + groupDelta.dx : baseGx;
        const gy = dragPreview?.id === node.id ? dragPreview.y : groupDelta && selectedSet.has(node.id) ? baseGy + groupDelta.dy : baseGy;
        const cx = (gx + span / 2) * CELL_PX;
        const cy = (gy + span / 2) * CELL_PX;
        const r = span * CELL_PX * 0.38;
        const isActive = encounter.combatants[encounter.activeTurnIndex]?.id === node.id;
        const isTargeted = targetSet.has(node.id);
        const isSelected = selectedTokenId === node.id;
        const fill = getTokenColor(node);
        const hpPct = node.hp.max > 0 ? Math.max(0, Math.min(1, node.hp.current / node.hp.max)) : 0;
        const hideNumeric = playerView && node.kind !== 'pc';

        return (
          <g
            key={node.id}
            opacity={node.hidden ? 0.5 : 1}
            style={{
              cursor:
                embedded || mode !== 'move'
                  ? embedded
                    ? 'default'
                    : 'pointer'
                  : !playerView || node.id === ownedCharacterId
                    ? 'grab'
                    : 'not-allowed',
            }}
            onMouseEnter={() => setHoveredTokenId(node.id)}
            onMouseLeave={() => setHoveredTokenId((prev) => (prev === node.id ? null : prev))}
            onContextMenu={(e) => {
              if (embedded || !onTokenContextMenu) return;
              onTokenContextMenu(e, node);
            }}
            onPointerDown={(e) => {
              if (embedded) return;
              if (mode === 'target') {
                e.stopPropagation();
                onToggleTarget?.(node.id);
                setSelectedTokenId(node.id);
                return;
              }
              if (mode === 'move') {
                if (playerView && node.id !== ownedCharacterId) {
                  e.stopPropagation();
                  onToggleTarget?.(node.id);
                  setSelectedTokenId(node.id);
                  return;
                }
                e.stopPropagation();
                if (!playerView && hasGroupMove && e.shiftKey) {
                  // Shift+click adds or removes the token from the group selection
                  setSelectedIds((prev) => {
                    const seed = prev.length === 0 && selectedTokenId && selectedTokenId !== node.id ? [selectedTokenId] : prev;
                    return seed.includes(node.id) ? seed.filter((id) => id !== node.id) : [...seed, node.id];
                  });
                  setSelectedTokenId(node.id);
                  return;
                }
                if (!selectedSet.has(node.id)) setSelectedIds([]);
                try {
                  e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId);
                } catch {
                  // ignore synthetic event capture errors
                }
                setSelectedTokenId(node.id);
                setDragPreview({ id: node.id, x: baseGx, y: baseGy, origX: baseGx, origY: baseGy });
              }
            }}
          >
            <title>
              {(() => {
                const rawSpeed =
                  node.speedFeet ??
                  (node.id === ownedCharacterId || node.characterId === ownedCharacterId
                    ? activeCharSpeedFeet
                    : 30);
                const effSpeed = effectiveSpeedFeet(node, rawSpeed, encounter.activeEffects);
                const speedLabel = effSpeed < rawSpeed ? `Speed ${effSpeed}/${rawSpeed} ft` : `Speed ${effSpeed} ft`;
                return hideNumeric
                  ? `${node.name} • ${getQualitativeHealthLabel(node.hp.current, node.hp.max)} • ${speedLabel}`
                  : `${node.name} (${(node.size ?? 'medium').toUpperCase()}) • HP ${node.hp.current}/${node.hp.max} • AC ${node.ac} • ${speedLabel}`;
              })()}
            </title>
            {aoeHitSet.has(node.id) && (
              <circle
                cx={cx}
                cy={cy}
                r={r + 7}
                fill="none"
                stroke="#f59e0b"
                strokeWidth={2.5}
                strokeDasharray="5 3"
              />
            )}
            {isActive && (
              <circle
                cx={cx}
                cy={cy}
                r={r + 4}
                fill="none"
                stroke="var(--text-primary-dark)"
                strokeWidth={2.5}
                strokeDasharray="4 2"
              />
            )}
            {isTargeted && (
              <circle
                cx={cx}
                cy={cy}
                r={r + 7}
                fill="none"
                stroke="var(--accent-red-dark)"
                strokeWidth={2}
              />
            )}
            {selectedSet.has(node.id) && (
              <circle cx={cx} cy={cy} r={r + 6} fill="none" className="battlemap__group-ring" />
            )}
            {isSelected && !isTargeted && !embedded && selectedSet.size < 2 && (
              <circle
                cx={cx}
                cy={cy}
                r={r + 6}
                fill="none"
                stroke="var(--accent-blue-dark)"
                strokeWidth={1.5}
              />
            )}
            <circle cx={cx} cy={cy} r={r} fill={fill} opacity={0.92} stroke="var(--bg-base-dark)" strokeWidth={2} />
            <TokenPortrait
              href={node.portraitUrl}
              x={cx - r}
              y={cy - r}
              size={r * 2}
              clipPath={`url(#token-clip-${node.id})`}
              fallback={
                <text
                  x={cx}
                  y={cy + 4}
                  textAnchor="middle"
                  fill="var(--bg-base-dark)"
                  fontSize={span > 1 ? 15 : 12}
                  fontWeight={800}
                >
                  {getInitials(node.name)}
                  {span > 1 ? ` (${span}x)` : ''}
                </text>
              }
            />
            {!hideNumeric && (
              <>
                <rect x={cx - r * 0.8} y={cy + r - 4} width={r * 1.6} height={4} rx={2} fill="var(--bg-base-dark)" />
                <rect
                  x={cx - r * 0.8}
                  y={cy + r - 4}
                  width={r * 1.6 * hpPct}
                  height={4}
                  rx={2}
                  fill={hpPct > 0.5 ? 'var(--accent-green-dark)' : hpPct > 0.25 ? 'var(--accent-amber-dark)' : 'var(--accent-red-dark)'}
                />
              </>
            )}
            {(node.lightBrightFeet || node.lightDimFeet) && (
              <>
                {node.lightDimFeet && node.lightDimFeet > 0 && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={((node.lightBrightFeet ?? 0) + node.lightDimFeet) / gridFeet * CELL_PX}
                    fill="#f59e0b"
                    fillOpacity={0.04}
                    stroke="#f59e0b"
                    strokeOpacity={0.22}
                    strokeDasharray="4 4"
                    className="no-pointer"
                  />
                )}
                {node.lightBrightFeet && node.lightBrightFeet > 0 && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={(node.lightBrightFeet / gridFeet) * CELL_PX}
                    fill="#f59e0b"
                    fillOpacity={0.08}
                    stroke="#f59e0b"
                    strokeOpacity={0.35}
                    className="no-pointer"
                  />
                )}
              </>
            )}
            {(encounter.activeEffects.some((eff) => eff.sourceCombatantId === node.id && eff.isConcentration) ||
              node.conditions.some((c) => c.toLowerCase() === 'concentrating')) && (
              <circle
                cx={cx}
                cy={cy}
                r={r + 3.5}
                fill="none"
                stroke="#f59e0b"
                strokeWidth={2}
                strokeDasharray="6 3"
                className="no-pointer"
              />
            )}
            {node.conditions.slice(0, 3).map((cond, cIdx) => {
              const condLow = cond.toLowerCase();
              const pipColor =
                condLow.includes('prone')
                  ? '#f59e0b'
                  : condLow.includes('blind') || condLow.includes('stun') || condLow.includes('paralyz')
                    ? '#f85149'
                    : '#a855f7';
              return (
                <circle
                  key={`${node.id}-cond-${cond}`}
                  cx={cx + r - 3 - cIdx * 7}
                  cy={cy - r + 3}
                  r={3}
                  fill={pipColor}
                  stroke="var(--bg-base-dark)"
                  strokeWidth={1}
                  className="no-pointer"
                />
              );
            })}
            {(() => {
              const badges: Array<{ key: string; label: string; title: string; fill: string }> = [];
              if (node.mountedOnId) {
                const mountName = encounter.combatants.find((c) => c.id === node.mountedOnId)?.name;
                badges.push({
                  key: 'mounted',
                  label: 'M',
                  title: mountName ? `Mounted on ${mountName}` : 'Mounted',
                  fill: '#d97706',
                });
              }
              if (isTokenInWater(node, encounter.map?.terrainCells)) {
                const isChoking = node.chokeRoundsRemaining !== undefined;
                const isHolding = !isChoking && node.breathRoundsRemaining !== undefined;
                badges.push({
                  key: 'water',
                  label: isChoking
                    ? `${node.chokeRoundsRemaining}r`
                    : isHolding
                      ? `B:${node.breathRoundsRemaining}`
                      : 'W',
                  title: isChoking
                    ? `In water (${node.chokeRoundsRemaining} choking round${node.chokeRoundsRemaining === 1 ? '' : 's'} left)`
                    : isHolding
                      ? `Holding breath (${node.breathRoundsRemaining} round${node.breathRoundsRemaining === 1 ? '' : 's'} left before choking)`
                      : 'In water',
                  fill: isChoking && node.chokeRoundsRemaining === 0 ? '#dc2626' : '#0284c7',
                });
              }
              if (evaluateSqueezing(node).active) {
                badges.push({
                  key: 'squeeze',
                  label: 'SQ',
                  title: 'Squeezing (2x move cost, dis. on attacks & DEX saves)',
                  fill: '#7c3aed',
                });
              }
              if ((node.elevationFeet ?? 0) > 0) {
                badges.push({
                  key: 'elev',
                  label: `E:${node.elevationFeet}`,
                  title: `Elevated ${node.elevationFeet} ft above the grid`,
                  fill: '#475569',
                });
              }
              if (badges.length === 0) return null;
              let cursorX = cx - r;
              return badges.map((b) => {
                const width = b.label.length >= 4 ? 21 : b.label.length > 1 ? 15 : 11;
                const bx = cursorX + width / 2 - 4;
                cursorX += width + 2;
                const by = cy - r + 1;
                return (
                  <g key={`${node.id}-env-${b.key}`} className="no-pointer">
                    <title>{b.title}</title>
                    <rect
                      x={bx - width / 2}
                      y={by - 5}
                      width={width}
                      height={10}
                      rx={3}
                      fill={b.fill}
                      stroke="var(--bg-base-dark)"
                      strokeWidth={1}
                    />
                    <text
                      x={bx}
                      y={by + 2.8}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize={6.5}
                      fontWeight={800}
                    >
                      {b.label}
                    </text>
                  </g>
                );
              });
            })()}
          </g>
        );
      })}
    </>
  );
}
