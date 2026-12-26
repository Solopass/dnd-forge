import { effectiveSpeedFeet } from '../../engine/combat-maneuvers';
import { sizeToGridCells } from '../../engine/dm-tools';
import { computeDragMovementAndOa, computeRangeAndCover } from '../../engine/vtt-aoe';
import type { ResolvedActivity } from '../../types/character';
import type { CombatEncounterState } from '../../types/combat';
import { CELL_PX, type MapMode } from './battlemapUtils';

interface BattlemapRangeCoverBadgeProps {
  encounter: CombatEncounterState;
  hoveredTokenId: string;
  ownedCharacterId?: string;
  selectedTokenId: string | null;
  mode: MapMode;
  selectedAction?: ResolvedActivity;
}

/** Dashed line and badge showing distance, range status, and cover when hovering a target token. */
export function BattlemapRangeCoverBadge({
  encounter,
  hoveredTokenId,
  ownedCharacterId,
  selectedTokenId,
  mode,
  selectedAction,
}: BattlemapRangeCoverBadgeProps) {
  const hovered = encounter.combatants.find((c) => c.id === hoveredTokenId);
  const attacker =
    (ownedCharacterId
      ? encounter.combatants.find((c) => c.id === ownedCharacterId)
      : undefined) ??
    (selectedTokenId ? encounter.combatants.find((c) => c.id === selectedTokenId) : undefined) ??
    encounter.combatants[encounter.activeTurnIndex];
  if (!hovered || !attacker || hovered.id === attacker.id || hovered.hidden) return null;
  if (mode !== 'target' && !selectedAction) return null;
  const info = computeRangeAndCover(attacker, hovered, encounter, selectedAction);
  const aSpan = sizeToGridCells(attacker.size);
  const tSpan = sizeToGridCells(hovered.size);
  const ax = ((attacker.x ?? 0) + aSpan / 2) * CELL_PX;
  const ay = ((attacker.y ?? 0) + aSpan / 2) * CELL_PX;
  const tx = ((hovered.x ?? 0) + tSpan / 2) * CELL_PX;
  const ty = ((hovered.y ?? 0) + tSpan / 2) * CELL_PX;
  const mx = (ax + tx) / 2;
  const my = (ay + ty) / 2;
  const coverLabel =
    info.cover === 'three_quarters'
      ? ' • 3/4 Cover (+5 AC)'
      : info.cover === 'half'
        ? ' • Half Cover (+2 AC)'
        : '';
  const rangeLabel =
    info.rangeStatus === 'out_of_range'
      ? ' [Out of Range]'
      : info.rangeStatus === 'long_range'
        ? ' [Long Range]'
        : '';
  const badgeText = `${info.distanceFeet} ft${rangeLabel}${coverLabel}`;
  const lineStroke =
    info.rangeStatus === 'out_of_range'
      ? 'var(--accent-red-dark)'
      : info.rangeStatus === 'long_range'
        ? 'var(--accent-amber-dark)'
        : 'var(--accent-blue-dark)';
  return (
    <g className="no-pointer">
      <line
        x1={ax}
        y1={ay}
        x2={tx}
        y2={ty}
        stroke={lineStroke}
        strokeWidth={2}
        strokeDasharray="5 4"
      />
      <rect
        x={mx - Math.max(48, badgeText.length * 3.5)}
        y={my - 11}
        width={Math.max(96, badgeText.length * 7)}
        height={20}
        rx={5}
        fill="var(--bg-base-dark)"
        stroke={lineStroke}
        strokeWidth={1}
      />
      <text
        x={mx}
        y={my + 3}
        textAnchor="middle"
        fill="var(--text-primary-dark)"
        fontSize={10}
        fontWeight={700}
      >
        {badgeText}
      </text>
    </g>
  );
}

interface BattlemapDragCueProps {
  encounter: CombatEncounterState;
  dragPreview: { id: string; x: number; y: number; origX: number; origY: number };
  ownedCharacterId?: string;
  activeCharSpeedFeet: number;
}

/** Dashed drag vector and floating cost/OA badge while dragging a token. */
export function BattlemapDragCue({
  encounter,
  dragPreview,
  ownedCharacterId,
  activeCharSpeedFeet,
}: BattlemapDragCueProps) {
  const dragged = encounter.combatants.find((c) => c.id === dragPreview.id);
  if (!dragged) return null;
  const span = sizeToGridCells(dragged.size);
  const rawSpeed =
    dragged.speedFeet ??
    (dragged.id === ownedCharacterId || dragged.characterId === ownedCharacterId
      ? activeCharSpeedFeet
      : 30);
  const info = computeDragMovementAndOa(
    dragged,
    dragPreview.origX,
    dragPreview.origY,
    dragPreview.x,
    dragPreview.y,
    encounter,
    effectiveSpeedFeet(dragged, rawSpeed, encounter.activeEffects)
  );
  const ox = (dragPreview.origX + span / 2) * CELL_PX;
  const oy = (dragPreview.origY + span / 2) * CELL_PX;
  const nx = (dragPreview.x + span / 2) * CELL_PX;
  const ny = (dragPreview.y + span / 2) * CELL_PX;
  const oaSuffix = info.oaThreats.length > 0 ? ` • ⚠ OA (${info.oaThreats.join(', ')})` : '';
  const costText =
    info.usedMovementFeet > 0
      ? `${info.totalMoveFeet} (${info.moveCostFeet}+${info.usedMovementFeet})`
      : `${info.moveCostFeet}`;
  const label = `${costText}/${info.maxSpeedFeet} ft${oaSuffix}`;
  const color =
    info.oaThreats.length > 0 || info.overBudget
      ? 'var(--accent-red-dark)'
      : 'var(--accent-blue-dark)';
  return (
    <g className="no-pointer">
      <line x1={ox} y1={oy} x2={nx} y2={ny} stroke={color} strokeWidth={2} strokeDasharray="4 4" />
      <rect
        x={nx - Math.max(44, label.length * 3.5)}
        y={ny - span * CELL_PX * 0.5 - 24}
        width={Math.max(88, label.length * 7)}
        height={18}
        rx={5}
        fill="var(--bg-base-dark)"
        stroke={color}
        strokeWidth={1}
      />
      <text
        x={nx}
        y={ny - span * CELL_PX * 0.5 - 12}
        textAnchor="middle"
        fill="var(--text-primary-dark)"
        fontSize={10}
        fontWeight={700}
      >
        {label}
      </text>
    </g>
  );
}
