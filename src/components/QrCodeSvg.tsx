import { useMemo } from 'react';
import { generateQrMatrix } from '../engine/qr-svg';

interface QrCodeSvgProps {
  value: string;
  label?: string;
  size?: number;
}

/**
 * Pure-SVG QR code preview for short room codes or pairing links (zero external deps, zero inline styles).
 */
export function QrCodeSvg({ value, label = 'QR code', size = 112 }: QrCodeSvgProps) {
  const matrix = useMemo(() => generateQrMatrix(value), [value]);
  if (!matrix || matrix.length === 0) return null;

  const quiet = 2;
  const dim = matrix.length + quiet * 2;
  const rects: string[] = [];
  for (let r = 0; r < matrix.length; r++) {
    const row = matrix[r];
    if (!row) continue;
    for (let c = 0; c < row.length; c++) {
      if (row[c]) {
        rects.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
      }
    }
  }

  return (
    <svg
      className="qr-code-svg"
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${dim} ${dim}`}
      shapeRendering="crispEdges"
    >
      <rect width={dim} height={dim} fill="#ffffff" />
      <path d={rects.join('')} fill="#111111" />
    </svg>
  );
}
