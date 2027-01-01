import React from 'react';
import type { MapLight, MapPin, TerrainCell } from '../../types/combat';
import { CELL_PX } from './battlemapUtils';

export interface ActivePing {
  id: string;
  x: number;
  y: number;
  color: string;
}

export const BattlemapTerrainAndGrid: React.FC<{
  terrainCells: readonly TerrainCell[];
  cols: number;
  rows: number;
  gridOpacity: number;
  gridType?: 'square' | 'hex';
  playerView?: boolean;
}> = ({ terrainCells, cols, rows, gridOpacity, gridType = 'square', playerView = false }) => (
  <>
    {/* Terrain markers */}
    {terrainCells.map((cell) => {
      const elevationBadge = cell.elevationFeet ? (
        <text
          x={cell.x * CELL_PX + CELL_PX - 4}
          y={cell.y * CELL_PX + 12}
          textAnchor="end"
          fontSize={9}
          fontWeight={700}
          fill="var(--text-primary-dark)"
        >
          {`${cell.elevationFeet > 0 ? '+' : ''}${cell.elevationFeet}ft`}
        </text>
      ) : null;
      if (cell.kind === 'door') {
        const x0 = cell.x * CELL_PX + 2;
        const y0 = cell.y * CELL_PX + 2;
        const size = CELL_PX - 4;
        return (
          <g key={`ter-${cell.x}-${cell.y}`} className="no-pointer">
            <rect
              x={x0}
              y={y0}
              width={size}
              height={size}
              rx={3}
              fill="color-mix(in srgb, var(--accent-amber-dark) 18%, transparent)"
              stroke="var(--accent-amber-dark)"
              strokeWidth={1.5}
              strokeDasharray={cell.doorOpen ? '4 3' : undefined}
            />
            {cell.doorOpen ? (
              <line
                x1={x0 + 6}
                y1={y0 + 6}
                x2={x0 + size - 8}
                y2={y0 + 16}
                stroke="var(--accent-amber-dark)"
                strokeWidth={3}
                strokeLinecap="round"
              />
            ) : (
              <line
                x1={x0 + 4}
                y1={y0 + size / 2}
                x2={x0 + size - 4}
                y2={y0 + size / 2}
                stroke="var(--accent-amber-dark)"
                strokeWidth={4}
                strokeLinecap="round"
              />
            )}
            {elevationBadge}
          </g>
        );
      }
      if (cell.kind === 'window') {
        const x0 = cell.x * CELL_PX + 2;
        const y0 = cell.y * CELL_PX + 2;
        const size = CELL_PX - 4;
        return (
          <g key={`ter-${cell.x}-${cell.y}`} className="no-pointer">
            <rect
              x={x0}
              y={y0}
              width={size}
              height={size}
              rx={2}
              fill="color-mix(in srgb, var(--accent-blue-dark) 14%, transparent)"
              stroke="var(--accent-blue-dark)"
              strokeWidth={1.5}
              strokeDasharray="3 2"
            />
            <line
              x1={x0 + 4}
              y1={y0 + size / 2}
              x2={x0 + size - 4}
              y2={y0 + size / 2}
              stroke="var(--accent-blue-dark)"
              strokeWidth={3}
              strokeLinecap="round"
            />
            {elevationBadge}
          </g>
        );
      }
      if (cell.kind === 'secret' && !(playerView && !cell.revealed)) {
        const x0 = cell.x * CELL_PX + 2;
        const y0 = cell.y * CELL_PX + 2;
        const size = CELL_PX - 4;
        const open = Boolean(cell.revealed && cell.doorOpen);
        return (
          <g key={`ter-${cell.x}-${cell.y}`} className="no-pointer">
            <rect
              x={x0}
              y={y0}
              width={size}
              height={size}
              rx={3}
              fill={open ? 'color-mix(in srgb, var(--accent-purple-dark) 16%, transparent)' : 'color-mix(in srgb, var(--text-secondary-dark) 72%, transparent)'}
              stroke="var(--accent-purple-dark)"
              strokeWidth={1.5}
              strokeDasharray={open ? '4 3' : undefined}
            />
            <text
              x={x0 + size / 2}
              y={y0 + size / 2 + 4}
              textAnchor="middle"
              fontSize={12}
              fontWeight={700}
              fill="var(--text-primary-dark)"
            >
              S
            </text>
            {elevationBadge}
          </g>
        );
      }
      const fill =
        cell.kind === 'wall' || cell.kind === 'secret'
          ? 'color-mix(in srgb, var(--text-secondary-dark) 72%, transparent)'
          : cell.kind === 'hazard'
            ? 'color-mix(in srgb, var(--accent-red-dark) 32%, transparent)'
            : cell.kind === 'difficult'
              ? 'color-mix(in srgb, var(--accent-amber-dark) 35%, transparent)'
              : 'color-mix(in srgb, var(--accent-blue-dark) 35%, transparent)';
      return (
        <g key={`ter-${cell.x}-${cell.y}`} className="no-pointer">
          <rect
            x={cell.x * CELL_PX + 1}
            y={cell.y * CELL_PX + 1}
            width={CELL_PX - 2}
            height={CELL_PX - 2}
            rx={3}
            fill={fill}
            stroke={
              cell.kind === 'wall' || cell.kind === 'secret'
                ? 'var(--text-secondary-dark)'
                : cell.kind === 'hazard'
                  ? 'var(--accent-red-dark)'
                  : cell.kind === 'water'
                    ? 'var(--accent-blue-dark)'
                    : 'var(--accent-amber-dark)'
            }
            strokeWidth={cell.kind === 'wall' || cell.kind === 'secret' ? 1.5 : 1}
            strokeDasharray={cell.kind === 'difficult' || cell.kind === 'hazard' ? '4 2' : cell.kind === 'water' ? '2 2' : undefined}
          />
          {cell.kind === 'hazard' && (
            <text
              x={cell.x * CELL_PX + CELL_PX / 2}
              y={cell.y * CELL_PX + CELL_PX / 2 + 5}
              textAnchor="middle"
              fontSize={16}
              fontWeight={700}
              fill="var(--accent-red-dark)"
            >
              !
            </text>
          )}
          {elevationBadge}
        </g>
      );
    })}

    {/* Grid lines (square or pointy-top hex) */}
    {gridType === 'hex' ? (
      <g className="no-pointer">
        {Array.from({ length: rows }).flatMap((_, r) =>
          Array.from({ length: cols }).map((__, c) => {
            const cx = c * CELL_PX + CELL_PX / 2 + (r % 2 === 1 ? CELL_PX / 2 : 0);
            const cy = r * CELL_PX + CELL_PX / 2;
            const rx = CELL_PX * 0.5;
            const ry = CELL_PX * 0.56;
            const pts = [
              `${cx},${cy - ry}`,
              `${cx + rx},${cy - ry * 0.5}`,
              `${cx + rx},${cy + ry * 0.5}`,
              `${cx},${cy + ry}`,
              `${cx - rx},${cy + ry * 0.5}`,
              `${cx - rx},${cy - ry * 0.5}`,
            ].join(' ');
            return (
              <polygon
                key={`hex-${c}-${r}`}
                points={pts}
                fill="none"
                stroke="var(--text-secondary-dark)"
                strokeOpacity={gridOpacity}
                strokeWidth={1}
              />
            );
          })
        )}
      </g>
    ) : (
      <>
        {Array.from({ length: cols + 1 }).map((_, i) => (
          <line
            key={`v-${i}`}
            x1={i * CELL_PX}
            y1={0}
            x2={i * CELL_PX}
            y2={rows * CELL_PX}
            stroke="var(--text-secondary-dark)"
            strokeOpacity={gridOpacity}
            strokeWidth={1}
          />
        ))}
        {Array.from({ length: rows + 1 }).map((_, j) => (
          <line
            key={`h-${j}`}
            x1={0}
            y1={j * CELL_PX}
            x2={cols * CELL_PX}
            y2={j * CELL_PX}
            stroke="var(--text-secondary-dark)"
            strokeOpacity={gridOpacity}
            strokeWidth={1}
          />
        ))}
      </>
    )}
  </>
);

export const BattlemapVisionAndFog: React.FC<{
  cols: number;
  rows: number;
  gridFeet: number;
  visibleCells: Set<string> | null;
  dimCells: Set<string> | null;
  fogSet: Set<string>;
  playerView: boolean;
  mapLights: readonly MapLight[] | undefined;
  selectBox: { x0: number; y0: number; x1: number; y1: number; add: boolean } | null;
  activePings: readonly ActivePing[];
  pins?: readonly MapPin[];
  onPinClick?: (pin: MapPin) => void;
  onPinPointerDown?: (e: React.PointerEvent<SVGGElement>, pin: MapPin) => void;
  draggingPin?: { id: string; x: number; y: number } | null;
}> = ({ cols, rows, gridFeet, visibleCells, dimCells, fogSet, playerView, mapLights, selectBox, activePings, pins = [], onPinClick, onPinPointerDown, draggingPin }) => {
  const [hoveredPinId, setHoveredPinId] = React.useState<string | null>(null);
  const mapW = cols * CELL_PX;
  const mapH = rows * CELL_PX;
  const visiblePins = pins.filter((pin) => !playerView || !pin.dmOnly);
  const hoveredPin = !draggingPin && hoveredPinId ? visiblePins.find((p) => p.id === hoveredPinId && p.note) ?? null : null;
  return (
  <>
    {/* Dynamic Vision Line-of-Sight Darkness */}
    {visibleCells &&
      Array.from({ length: rows }).map((_, y) =>
        Array.from({ length: cols }).map((__, x) => {
          const key = `${x},${y}`;
          if (fogSet.has(key)) return null;
          if (visibleCells.has(key)) {
            if (!dimCells?.has(key)) return null;
            return (
              <rect
                key={`dim-${key}`}
                x={x * CELL_PX}
                y={y * CELL_PX}
                width={CELL_PX}
                height={CELL_PX}
                className={`no-pointer battlemap__dim${playerView ? ' battlemap__dim--player' : ''}`}
              />
            );
          }
          return (
            <rect
              key={`los-${key}`}
              x={x * CELL_PX}
              y={y * CELL_PX}
              width={CELL_PX}
              height={CELL_PX}
              className={`no-pointer battlemap__dark${playerView ? ' battlemap__dark--player' : ''}`}
            />
          );
        })
      )}

    {/* Fog of War overlay */}
    {Array.from(fogSet).map((key) => {
      const [fxRaw, fyRaw] = key.split(',');
      const fx = Number.parseInt(fxRaw ?? '', 10);
      const fy = Number.parseInt(fyRaw ?? '', 10);
      if (Number.isNaN(fx) || Number.isNaN(fy)) return null;
      return (
        <rect
          key={`fog-${key}`}
          x={fx * CELL_PX}
          y={fy * CELL_PX}
          width={CELL_PX}
          height={CELL_PX}
          fill={playerView ? '#05070b' : 'color-mix(in srgb, var(--bg-base-dark) 56%, transparent)'}
          stroke={playerView ? 'none' : 'color-mix(in srgb, var(--text-secondary-dark) 20%, transparent)'}
          className="no-pointer"
        />
      );
    })}

    {/* Map lights (DM only: players see the lit cells, not the fixtures) */}
    {!playerView &&
      (mapLights ?? []).map((l) => {
        const cx = (l.x + 0.5) * CELL_PX;
        const cy = (l.y + 0.5) * CELL_PX;
        const safeGridFeet = gridFeet > 0 ? gridFeet : 5;
        return (
          <g key={l.id} className={`no-pointer${l.flicker ? ' battlemap__map-light--flicker' : ''}`}>
            {l.dimFeet > 0 && (
              <circle
                cx={cx}
                cy={cy}
                r={((l.brightFeet + l.dimFeet) / safeGridFeet) * CELL_PX}
                className="battlemap__map-light-dim"
                {...(l.color ? { stroke: l.color, fill: l.color, fillOpacity: 0.08 } : {})}
              />
            )}
            {l.brightFeet > 0 && (
              <circle
                cx={cx}
                cy={cy}
                r={(l.brightFeet / safeGridFeet) * CELL_PX}
                className="battlemap__map-light-bright"
                {...(l.color ? { stroke: l.color, fill: l.color, fillOpacity: 0.14 } : {})}
              />
            )}
            <circle
              cx={cx}
              cy={cy}
              r={7}
              className="battlemap__map-light-core"
              {...(l.color ? { fill: l.color } : {})}
            >
              <title>{`Map light ${l.brightFeet}/${l.brightFeet + l.dimFeet} ft${l.color ? ` (${l.color})` : ''}${l.flicker ? ' • flicker' : ''}`}</title>
            </circle>
          </g>
        );
      })}

    {/* Drag-select box */}
    {selectBox && (
      <rect
        x={Math.min(selectBox.x0, selectBox.x1) * CELL_PX}
        y={Math.min(selectBox.y0, selectBox.y1) * CELL_PX}
        width={(Math.abs(selectBox.x1 - selectBox.x0) + 1) * CELL_PX}
        height={(Math.abs(selectBox.y1 - selectBox.y0) + 1) * CELL_PX}
        className="no-pointer battlemap__select-box"
      />
    )}

    {/* Live Map Pings */}
    {activePings.map((ping) => (
      <g key={ping.id} className="no-pointer">
        <circle
          cx={ping.x * CELL_PX + CELL_PX / 2}
          cy={ping.y * CELL_PX + CELL_PX / 2}
          r={CELL_PX * 0.55}
          fill="none"
          stroke={ping.color}
          strokeWidth={3}
        />
        <circle
          cx={ping.x * CELL_PX + CELL_PX / 2}
          cy={ping.y * CELL_PX + CELL_PX / 2}
          r={CELL_PX * 0.9}
          fill="none"
          stroke={ping.color}
          strokeWidth={1.5}
          strokeDasharray="4 3"
          opacity={0.75}
        />
      </g>
    ))}

    {/* Map Pins / Room Notes */}
    {visiblePins.map((pin) => {
        const displayPos = draggingPin?.id === pin.id ? draggingPin : pin;
        const cx = displayPos.x * CELL_PX + CELL_PX / 2;
        const cy = displayPos.y * CELL_PX + CELL_PX / 2;
        const fill = pin.color ?? (pin.dmOnly ? 'var(--accent-purple-dark)' : 'var(--accent-amber-dark)');
        const tooltip = pin.note ? `${pin.label}: ${pin.note}` : pin.label;
        const shortLabel = pin.label.slice(0, 12);
        const tagW = Math.max(24, shortLabel.length * 6.5 + 10);
        const labelX = Math.max(2, Math.min(Math.max(2, mapW - tagW - 2), cx - tagW / 2));
        const flipAbove = cy + 31 > mapH;
        const labelY = flipAbove ? Math.max(2, cy - 29) : cy + 14;
        return (
          <g
            key={pin.id}
            role="button"
            tabIndex={0}
            aria-label={`Map pin: ${pin.label}${pin.dmOnly ? ' (DM only)' : ''}`}
            onPointerEnter={() => setHoveredPinId(pin.id)}
            onPointerLeave={() => setHoveredPinId((prev) => (prev === pin.id ? null : prev))}
            onPointerDown={(e) => {
              e.stopPropagation();
              setHoveredPinId(null);
              onPinPointerDown?.(e, pin);
            }}
            onClick={(e) => {
              e.stopPropagation();
              onPinClick?.(pin);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                onPinClick?.(pin);
              }
            }}
          >
            <title>{tooltip}</title>
            <polygon
              points={`${cx},${cy - 12} ${cx + 11},${cy} ${cx},${cy + 12} ${cx - 11},${cy}`}
              fill={fill}
              stroke="var(--bg-base-dark)"
              strokeWidth={2}
            />
            <text
              x={cx}
              y={cy + 3.5}
              textAnchor="middle"
              fontSize={9.5}
              fontWeight={700}
              fill="var(--text-primary-dark)"
              className="no-pointer"
            >
              {pin.dmOnly ? 'DM' : 'P'}
            </text>
            <rect
              x={labelX}
              y={labelY}
              width={tagW}
              height={15}
              rx={3}
              fill="var(--bg-base-dark)"
              stroke={fill}
              strokeWidth={1}
              className="no-pointer"
            />
            <text
              x={labelX + tagW / 2}
              y={labelY + 10.5}
              textAnchor="middle"
              fontSize={9}
              fontWeight={600}
              fill="var(--text-primary-dark)"
              className="no-pointer"
            >
              {shortLabel}
            </text>
          </g>
        );
      })}
    {hoveredPin && (() => {
      const cx = hoveredPin.x * CELL_PX + CELL_PX / 2;
      const cy = hoveredPin.y * CELL_PX + CELL_PX / 2;
      const rawNote = (hoveredPin.note ?? '').trim();
      const maxChars = 42;
      const maxLines = 3;
      const noteLines: string[] = [];
      if (rawNote) {
        const words = rawNote.split(/\s+/);
        let cur = '';
        let truncated = false;
        for (const word of words) {
          const candidate = cur ? `${cur} ${word}` : word;
          if (candidate.length <= maxChars) {
            cur = candidate;
          } else {
            if (cur) noteLines.push(cur);
            if (noteLines.length >= maxLines) {
              truncated = true;
              cur = '';
              break;
            }
            cur = word.length > maxChars ? word.slice(0, maxChars - 1) : word;
          }
        }
        if (cur && noteLines.length < maxLines) noteLines.push(cur);
        else if (cur) truncated = true;
        if (truncated && noteLines.length > 0) {
          const last = noteLines[noteLines.length - 1]!;
          noteLines[noteLines.length - 1] = last.length >= maxChars ? `${last.slice(0, maxChars - 1)}…` : `${last}…`;
        }
      }
      const headerText = (hoveredPin.dmOnly ? `${hoveredPin.label} (DM)` : hoveredPin.label).slice(0, 32);
      const longestLine = Math.max(headerText.length, ...noteLines.map((l) => l.length), 0);
      const boxW = Math.min(248, Math.max(96, longestLine * 5.6 + 16));
      const boxH = 22 + Math.max(1, noteLines.length) * 11.5;
      const boxX = Math.max(4, Math.min(Math.max(4, mapW - boxW - 4), cx - boxW / 2));
      const boxY = cy - boxH - 18 >= 4 ? cy - boxH - 18 : Math.min(Math.max(4, mapH - boxH - 4), cy + 32);
      return (
        <g data-testid="map-pin-tooltip" className="no-pointer">
          <rect
            x={boxX}
            y={boxY}
            width={boxW}
            height={boxH}
            rx={4}
            fill="var(--bg-base-dark)"
            stroke={hoveredPin.color ?? (hoveredPin.dmOnly ? 'var(--accent-purple-dark)' : 'var(--accent-amber-dark)')}
            strokeWidth={1.25}
          />
          <text
            x={boxX + 8}
            y={boxY + 13}
            fontSize={9.5}
            fontWeight={700}
            fill="var(--text-primary-dark)"
          >
            {headerText}
          </text>
          {noteLines.map((line, idx) => (
            <text
              key={idx}
              x={boxX + 8}
              y={boxY + 26 + idx * 11.5}
              fontSize={8.5}
              fill="var(--text-muted-dark)"
            >
              {line}
            </text>
          ))}
        </g>
      );
    })()}
  </>
  );
};
