import { effectiveSpeedFeet } from '../../engine/combat-maneuvers';
import { sizeToGridCells } from '../../engine/dm-tools';
import type { CombatEncounterState, CombatantNode, MapSketchStroke } from '../../types/combat';
import { CELL_PX, type DraftAoE, type MapMode } from './battlemapUtils';

interface BattlemapAoeLayersProps {
  templates: NonNullable<CombatEncounterState['map']>['templates'];
  gridFeet: number;
  mode: MapMode;
  hoverCell: { x: number; y: number } | null;
  previewAngleDeg: number;
  draftAoE: DraftAoE | null;
  sketches: MapSketchStroke[];
  activeStroke: MapSketchStroke | null;
  movementTargetNode: CombatantNode | null;
  combatants: CombatantNode[];
  activeEffects: CombatEncounterState['activeEffects'];
  dragPreview: { id: string; x: number; y: number; origX: number; origY: number } | null;
  ownedCharacterId?: string;
  activeCharSpeedFeet: number;
  measureStart: { x: number; y: number } | null;
  measureWaypoints?: Array<{ x: number; y: number }>;
  measureEnd: { x: number; y: number } | null;
  measureFeet: number;
  measureStatus?: { label: string; tone: 'ok' | 'dash' | 'over' };
  movementTrail?: ReadonlyArray<{ x: number; y: number }>;
  aoeSizeFeet?: number;
}

/** Placed AoE templates, movement range circle, draggable AoE draft, ghost preview, freehand sketches, and ruler. */
export function BattlemapAoeLayers({
  templates,
  gridFeet,
  mode,
  hoverCell,
  previewAngleDeg,
  draftAoE,
  sketches,
  activeStroke,
  movementTargetNode,
  combatants,
  activeEffects,
  dragPreview,
  ownedCharacterId,
  activeCharSpeedFeet,
  measureStart,
  measureWaypoints = [],
  measureEnd,
  measureFeet,
  measureStatus,
  movementTrail = [],
  aoeSizeFeet,
}: BattlemapAoeLayersProps) {
  return (
    <>
      {/* AoE Templates */}
      {templates.map((tpl) => {
        const cx = tpl.x * CELL_PX + CELL_PX / 2;
        const cy = tpl.y * CELL_PX + CELL_PX / 2;
        const pxSize = (tpl.radiusFeet / gridFeet) * CELL_PX;
        if (tpl.kind === 'sphere') {
          return (
            <circle
              key={tpl.id}
              cx={cx}
              cy={cy}
              r={pxSize}
              fill={tpl.color}
              stroke="var(--accent-red-dark)"
              strokeWidth={2}
            />
          );
        }
        if (tpl.kind === 'cone') {
          return (
            <polygon
              key={tpl.id}
              points={`${cx},${cy} ${cx + pxSize},${cy - pxSize * 0.55} ${cx + pxSize},${cy + pxSize * 0.55}`}
              transform={tpl.angleDeg ? `rotate(${tpl.angleDeg} ${cx} ${cy})` : undefined}
              fill={tpl.color}
              stroke="var(--accent-amber-dark)"
              strokeWidth={2}
            />
          );
        }
        if (tpl.kind === 'line') {
          return (
            <rect
              key={tpl.id}
              x={cx}
              y={cy - CELL_PX * 0.4}
              width={pxSize}
              height={CELL_PX * 0.8}
              transform={tpl.angleDeg ? `rotate(${tpl.angleDeg} ${cx} ${cy})` : undefined}
              fill={tpl.color}
              stroke="var(--accent-blue-dark)"
              strokeWidth={2}
            />
          );
        }
        return (
          <rect
            key={tpl.id}
            x={tpl.x * CELL_PX}
            y={tpl.y * CELL_PX}
            width={pxSize}
            height={pxSize}
            fill={tpl.color}
            stroke="var(--accent-purple-dark)"
            strokeWidth={2}
          />
        );
      })}

      {/* Movement Range Circle */}
      {movementTargetNode && (() => {
        const idx = combatants.findIndex((c) => c.id === movementTargetNode.id);
        const span = sizeToGridCells(movementTargetNode.size);
        const originX = dragPreview && dragPreview.id === movementTargetNode.id
          ? dragPreview.origX
          : (movementTargetNode.x ?? (movementTargetNode.kind === 'pc' ? 2 : 12 + (idx % 5)));
        const originY = dragPreview && dragPreview.id === movementTargetNode.id
          ? dragPreview.origY
          : (movementTargetNode.y ?? 2 + (idx % 6));
        const rawSpeed =
          movementTargetNode.speedFeet ??
          (movementTargetNode.id === ownedCharacterId || movementTargetNode.characterId === ownedCharacterId
            ? activeCharSpeedFeet
            : 30);
        const baseSpeed =
          effectiveSpeedFeet(movementTargetNode, rawSpeed, activeEffects) *
          (movementTargetNode.dashed ? 2 : 1);
        const remainingFeet = Math.max(0, baseSpeed - (movementTargetNode.movementUsedFeet ?? 0));
        if (remainingFeet <= 0) return null;
        const cx = (originX + span / 2) * CELL_PX;
        const cy = (originY + span / 2) * CELL_PX;
        const rPx = (remainingFeet / gridFeet) * CELL_PX;
        return (
          <g pointerEvents="none">
            <circle
              cx={cx}
              cy={cy}
              r={rPx}
              fill={movementTargetNode.dashed ? 'rgba(63, 185, 80, 0.08)' : 'rgba(88, 166, 255, 0.08)'}
              stroke={movementTargetNode.dashed ? '#3fb950' : '#58a6ff'}
              strokeWidth={2}
              strokeDasharray="6 4"
            />
          </g>
        );
      })()}

      {/* Interactive Draggable AoE Draft */}
      {draftAoE && (() => {
        const cx = draftAoE.x * CELL_PX + CELL_PX / 2;
        const cy = draftAoE.y * CELL_PX + CELL_PX / 2;
        const pxSize = (draftAoE.radiusFeet / gridFeet) * CELL_PX;
        const rot = draftAoE.angleDeg ? `rotate(${draftAoE.angleDeg} ${cx} ${cy})` : undefined;
        return (
          <g className="battlemap__aoe-draft" style={{ cursor: 'grab' }}>
            {draftAoE.kind === 'sphere' && (
              <circle
                cx={cx}
                cy={cy}
                r={pxSize}
                fill="rgba(248, 81, 73, 0.22)"
                stroke="#f85149"
                strokeWidth={2.5}
                strokeDasharray="6 4"
              />
            )}
            {draftAoE.kind === 'cone' && (
              <polygon
                points={`${cx},${cy} ${cx + pxSize},${cy - pxSize * 0.55} ${cx + pxSize},${cy + pxSize * 0.55}`}
                transform={rot}
                fill="rgba(245, 158, 11, 0.24)"
                stroke="#f59e0b"
                strokeWidth={2.5}
                strokeDasharray="6 4"
              />
            )}
            {draftAoE.kind === 'line' && (
              <rect
                x={cx}
                y={cy - CELL_PX * 0.4}
                width={pxSize}
                height={CELL_PX * 0.8}
                transform={rot}
                fill="rgba(88, 166, 255, 0.24)"
                stroke="#58a6ff"
                strokeWidth={2.5}
                strokeDasharray="6 4"
              />
            )}
            {draftAoE.kind === 'cube' && (
              <rect
                x={draftAoE.x * CELL_PX}
                y={draftAoE.y * CELL_PX}
                width={pxSize}
                height={pxSize}
                fill="rgba(163, 113, 247, 0.24)"
                stroke="#a371f7"
                strokeWidth={2.5}
                strokeDasharray="6 4"
              />
            )}
            <circle cx={cx} cy={cy} r={6} fill="#f0f6fc" stroke="#0d1117" strokeWidth={2} />
          </g>
        );
      })()}

      {/* AoE Ghost Hover Preview */}
      {hoverCell && (mode === 'sphere' || mode === 'cone' || mode === 'line' || mode === 'cube') && (() => {
        const radiusFeet = aoeSizeFeet ?? (mode === 'cone' ? 15 : mode === 'line' ? 30 : 20);
        const cx = hoverCell.x * CELL_PX + CELL_PX / 2;
        const cy = hoverCell.y * CELL_PX + CELL_PX / 2;
        const pxSize = (radiusFeet / gridFeet) * CELL_PX;
        if (mode === 'sphere') {
          return <circle cx={cx} cy={cy} r={pxSize} fill="var(--accent-red-dark)" fillOpacity={0.14} stroke="var(--accent-red-dark)" strokeWidth={1.5} strokeDasharray="5 4" className="no-pointer" />;
        }
        if (mode === 'cone') {
          return (
            <g className="no-pointer">
              <polygon
                points={`${cx},${cy} ${cx + pxSize},${cy - pxSize * 0.55} ${cx + pxSize},${cy + pxSize * 0.55}`}
                transform={previewAngleDeg ? `rotate(${previewAngleDeg} ${cx} ${cy})` : undefined}
                fill="var(--accent-amber-dark)"
                fillOpacity={0.14}
                stroke="var(--accent-amber-dark)"
                strokeWidth={1.5}
                strokeDasharray="5 4"
              />
              <rect x={cx + 8} y={cy - 22} width={38} height={16} rx={3} fill="var(--bg-base-dark)" stroke="var(--accent-amber-dark)" strokeWidth={1} />
              <text x={cx + 27} y={cy - 10.5} textAnchor="middle" fontSize={10} fontWeight={700} fill="var(--text-primary-dark)">
                {Math.round(previewAngleDeg)}°
              </text>
            </g>
          );
        }
        if (mode === 'line') {
          return (
            <g className="no-pointer">
              <rect
                x={cx}
                y={cy - CELL_PX * 0.4}
                width={pxSize}
                height={CELL_PX * 0.8}
                transform={previewAngleDeg ? `rotate(${previewAngleDeg} ${cx} ${cy})` : undefined}
                fill="var(--accent-blue-dark)"
                fillOpacity={0.14}
                stroke="var(--accent-blue-dark)"
                strokeWidth={1.5}
                strokeDasharray="5 4"
              />
              <rect x={cx + 8} y={cy - 22} width={38} height={16} rx={3} fill="var(--bg-base-dark)" stroke="var(--accent-blue-dark)" strokeWidth={1} />
              <text x={cx + 27} y={cy - 10.5} textAnchor="middle" fontSize={10} fontWeight={700} fill="var(--text-primary-dark)">
                {Math.round(previewAngleDeg)}°
              </text>
            </g>
          );
        }
        return <rect x={hoverCell.x * CELL_PX} y={hoverCell.y * CELL_PX} width={pxSize} height={pxSize} fill="var(--accent-purple-dark)" fillOpacity={0.14} stroke="var(--accent-purple-dark)" strokeWidth={1.5} strokeDasharray="5 4" className="no-pointer" />;
      })()}

      {/* Freehand Sketches */}
      {[...sketches, ...(activeStroke ? [activeStroke] : [])].map((stroke) => (
        <polyline
          key={stroke.id}
          fill="none"
          stroke={stroke.color}
          strokeWidth={stroke.width}
          strokeLinecap="round"
          strokeLinejoin="round"
          points={stroke.points.map((p) => `${p.x},${p.y}`).join(' ')}
          className="no-pointer"
        />
      ))}

      {/* Persistent Movement Trail for the Active Turn */}
      {movementTrail.length >= 2 && (
        <g className="no-pointer">
          {movementTrail.slice(1).map((pt, idx) => {
            const prev = movementTrail[idx]!;
            const fade = Math.max(0.22, Math.min(0.85, (idx + 1) / (movementTrail.length - 1)));
            return (
              <line
                key={`trail-${idx}-${pt.x}-${pt.y}`}
                x1={prev.x * CELL_PX + CELL_PX / 2}
                y1={prev.y * CELL_PX + CELL_PX / 2}
                x2={pt.x * CELL_PX + CELL_PX / 2}
                y2={pt.y * CELL_PX + CELL_PX / 2}
                stroke="var(--accent-blue-dark)"
                strokeWidth={3}
                strokeDasharray="4 4"
                strokeLinecap="round"
                strokeOpacity={fade}
              />
            );
          })}
          {movementTrail.slice(0, -1).map((pt, idx) => {
            const fade = Math.max(0.25, Math.min(0.8, (idx + 1) / movementTrail.length));
            return (
              <circle
                key={`trail-dot-${idx}-${pt.x}-${pt.y}`}
                cx={pt.x * CELL_PX + CELL_PX / 2}
                cy={pt.y * CELL_PX + CELL_PX / 2}
                r={3.5}
                fill="var(--accent-blue-dark)"
                fillOpacity={fade}
              />
            );
          })}
        </g>
      )}

      {/* Measurement Ruler */}
      {measureStart && measureEnd && (() => {
        const pts = [measureStart, ...measureWaypoints, measureEnd];
        const strokeColor =
          measureStatus?.tone === 'over'
            ? 'var(--accent-red-dark)'
            : measureStatus?.tone === 'dash'
              ? 'var(--accent-amber-dark)'
              : 'var(--accent-blue-dark)';
        const labelText = measureStatus ? `${measureFeet} ft · ${measureStatus.label}` : `${measureFeet} ft`;
        const boxWidth = Math.max(48, labelText.length * 7 + 14);
        return (
          <g className="no-pointer">
            <polyline
              fill="none"
              points={pts.map((p) => `${p.x * CELL_PX + CELL_PX / 2},${p.y * CELL_PX + CELL_PX / 2}`).join(' ')}
              stroke={strokeColor}
              strokeWidth={3}
              strokeDasharray="6 4"
            />
            {measureWaypoints.map((wp, idx) => (
              <circle
                key={`wp-${idx}-${wp.x}-${wp.y}`}
                cx={wp.x * CELL_PX + CELL_PX / 2}
                cy={wp.y * CELL_PX + CELL_PX / 2}
                r={4.5}
                fill={strokeColor}
                stroke="var(--bg-base-dark)"
                strokeWidth={1.5}
              />
            ))}
            <rect
              x={measureEnd.x * CELL_PX + 6}
              y={Math.max(4, measureEnd.y * CELL_PX - 14)}
              width={boxWidth}
              height={20}
              rx={4}
              fill="var(--bg-base-dark)"
              stroke={strokeColor}
            />
            <text
              x={measureEnd.x * CELL_PX + 6 + boxWidth / 2}
              y={Math.max(18, measureEnd.y * CELL_PX)}
              textAnchor="middle"
              fill="var(--text-primary-dark)"
              fontSize={11}
              fontWeight={700}
            >
              {labelText}
            </text>
          </g>
        );
      })()}
    </>
  );
}
