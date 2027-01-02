import { useEffect, useRef, useState } from 'react';
import { ModalDialog } from './ModalDialog';
import {
  TOKEN_RING_COLORS,
  planCircularTokenCrop,
  renderCircularTokenDataUrl,
  type TokenRingStyle,
} from '../lib/image-upload';

interface TokenCropperModalProps {
  isOpen: boolean;
  imageSrc: string | null;
  tokenName?: string;
  initialRing?: TokenRingStyle;
  onClose: () => void;
  onApply: (dataUrl: string) => void;
}

const PREVIEW_SIZE = 240;
const RING_OPTIONS: ReadonlyArray<{ id: TokenRingStyle; label: string }> = [
  { id: 'none', label: 'No Ring' },
  { id: 'ally', label: 'Ally' },
  { id: 'foe', label: 'Foe' },
  { id: 'neutral', label: 'Neutral' },
  { id: 'gold', label: 'Boss / Gold' },
];

export function TokenCropperModal({
  isOpen,
  imageSrc,
  tokenName,
  initialRing = 'ally',
  onClose,
  onApply,
}: TokenCropperModalProps) {
  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [ring, setRing] = useState<TokenRingStyle>(initialRing);
  const [previewBg, setPreviewBg] = useState<'dark' | 'light'>('dark');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{ x: number; y: number; startPanX: number; startPanY: number } | null>(null);
  const sessionRef = useRef(0);
  const viewRef = useRef({ zoom, panX, panY, ring, previewBg });
  viewRef.current = { zoom, panX, panY, ring, previewBg };

  useEffect(() => {
    sessionRef.current += 1;
    dragRef.current = null;
    setSaving(false);
    if (!isOpen) return;
    setZoom(1);
    setPanX(0);
    setPanY(0);
    setRing(initialRing);
    setError(null);
  }, [isOpen, imageSrc, initialRing]);

  useEffect(() => {
    if (!isOpen || !imageSrc) {
      imgRef.current = null;
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      imgRef.current = img;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      const v = viewRef.current;
      drawPreview(ctx, img, v.zoom, v.panX, v.panY, v.ring, v.previewBg);
    };
    img.onerror = () => {
      if (!cancelled) setError('Could not load image for cropping.');
    };
    img.src = imageSrc;
    return () => {
      cancelled = true;
    };
  }, [isOpen, imageSrc]);

  useEffect(() => {
    const img = imgRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!isOpen || !img || !ctx) return;
    drawPreview(ctx, img, zoom, panX, panY, ring, previewBg);
  }, [isOpen, zoom, panX, panY, ring, previewBg]);

  const handleApply = async () => {
    if (!imageSrc || saving) return;
    const activeSession = sessionRef.current;
    setSaving(true);
    setError(null);
    try {
      const dataUrl = await renderCircularTokenDataUrl(imageSrc, { zoom, panX, panY, ring });
      if (sessionRef.current !== activeSession) return;
      onApply(dataUrl);
      onClose();
    } catch (e) {
      if (sessionRef.current !== activeSession) return;
      setError(e instanceof Error ? e.message : 'Failed to crop token image.');
    } finally {
      if (sessionRef.current === activeSession) {
        setSaving(false);
      }
    }
  };

  return (
    <ModalDialog
      isOpen={isOpen && Boolean(imageSrc)}
      onClose={onClose}
      title={tokenName ? `Crop Token: ${tokenName}` : 'Crop Circular Token'}
    >
      <div className="forge-stack gap-3">
        <div className="forge-row-center">
          <canvas
            ref={canvasRef}
            width={PREVIEW_SIZE}
            height={PREVIEW_SIZE}
            tabIndex={0}
            className="subpanel"
            aria-label="Circular token preview (drag or use arrow keys to pan, scroll or +/- to zoom)"
            onPointerDown={(e) => {
              e.currentTarget.focus();
              e.currentTarget.setPointerCapture(e.pointerId);
              dragRef.current = { x: e.clientX, y: e.clientY, startPanX: panX, startPanY: panY };
            }}
            onPointerMove={(e) => {
              if (!dragRef.current) return;
              const dx = (e.clientX - dragRef.current.x) / (PREVIEW_SIZE / 2);
              const dy = (e.clientY - dragRef.current.y) / (PREVIEW_SIZE / 2);
              setPanX(Math.max(-1, Math.min(1, dragRef.current.startPanX - dx)));
              setPanY(Math.max(-1, Math.min(1, dragRef.current.startPanY - dy)));
            }}
            onPointerUp={(e) => {
              if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
              dragRef.current = null;
            }}
            onPointerCancel={() => {
              dragRef.current = null;
            }}
            onLostPointerCapture={() => {
              dragRef.current = null;
            }}
            onWheel={(e) => {
              e.preventDefault();
              const delta = e.deltaY < 0 ? 0.1 : -0.1;
              setZoom((z) => Number(Math.max(1, Math.min(4, z + delta)).toFixed(1)));
            }}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 0.15 : 0.05;
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                setPanX((p) => Number(Math.max(-1, Math.min(1, p - step)).toFixed(2)));
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                setPanX((p) => Number(Math.max(-1, Math.min(1, p + step)).toFixed(2)));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setPanY((p) => Number(Math.max(-1, Math.min(1, p - step)).toFixed(2)));
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setPanY((p) => Number(Math.max(-1, Math.min(1, p + step)).toFixed(2)));
              } else if (e.key === '+' || e.key === '=') {
                e.preventDefault();
                setZoom((z) => Number(Math.max(1, Math.min(4, z + 0.1)).toFixed(1)));
              } else if (e.key === '-' || e.key === '_') {
                e.preventDefault();
                setZoom((z) => Number(Math.max(1, Math.min(4, z - 0.1)).toFixed(1)));
              }
            }}
          />
        </div>

        <label className="forge-stack gap-1">
          <span className="muted-label">Zoom ({zoom.toFixed(1)}×)</span>
          <input
            type="range"
            min={1}
            max={4}
            step={0.1}
            value={zoom}
            aria-label="Token zoom"
            onChange={(e) => setZoom(Number(e.target.value))}
          />
        </label>

        <div className="forge-row wrap gap-3">
          <label className="forge-stack gap-1">
            <span className="muted-label">Horizontal Pan</span>
            <input
              type="range"
              min={-1}
              max={1}
              step={0.05}
              value={panX}
              aria-label="Horizontal pan"
              onChange={(e) => setPanX(Number(e.target.value))}
            />
          </label>
          <label className="forge-stack gap-1">
            <span className="muted-label">Vertical Pan</span>
            <input
              type="range"
              min={-1}
              max={1}
              step={0.05}
              value={panY}
              aria-label="Vertical pan"
              onChange={(e) => setPanY(Number(e.target.value))}
            />
          </label>
        </div>

        <div className="pill-row" role="group" aria-label="Token border ring">
          {RING_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`pill ${ring === opt.id ? 'active' : ''}`}
              aria-pressed={ring === opt.id}
              onClick={() => setRing(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="pill-row" role="group" aria-label="Preview grid background">
          <button
            type="button"
            className={`pill ${previewBg === 'dark' ? 'active' : ''}`}
            aria-pressed={previewBg === 'dark'}
            onClick={() => setPreviewBg('dark')}
          >
            Dark Grid
          </button>
          <button
            type="button"
            className={`pill ${previewBg === 'light' ? 'active' : ''}`}
            aria-pressed={previewBg === 'light'}
            onClick={() => setPreviewBg('light')}
          >
            Light Grid
          </button>
        </div>

        {error && <div className="builder-error" role="alert">{error}</div>}

        <div className="forge-row-between">
          <button
            type="button"
            className="btn"
            onClick={() => {
              setZoom(1);
              setPanX(0);
              setPanY(0);
            }}
          >
            Reset
          </button>
          <div className="forge-row gap-2">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void handleApply()}>
              {saving ? 'Cropping...' : 'Apply Token'}
            </button>
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}

function drawPreview(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  zoom: number,
  panX: number,
  panY: number,
  ring: TokenRingStyle,
  previewBg: 'dark' | 'light'
) {
  const { sx, sy, sSize } = planCircularTokenCrop(
    img.naturalWidth,
    img.naturalHeight,
    zoom,
    panX,
    panY,
    PREVIEW_SIZE
  );
  const half = PREVIEW_SIZE / 2;
  const ringWidth = ring === 'none' ? 0 : 12;
  const clipRadius = half - ringWidth / 2;

  ctx.clearRect(0, 0, PREVIEW_SIZE, PREVIEW_SIZE);
  // Draw a subtle dark/light grid backdrop behind the circular token preview only (not baked into exported PNG).
  const cell = 24;
  const colorA = previewBg === 'dark' ? '#11161d' : '#d8dee4';
  const colorB = previewBg === 'dark' ? '#1c232d' : '#edf1f5';
  for (let y = 0; y < PREVIEW_SIZE; y += cell) {
    for (let x = 0; x < PREVIEW_SIZE; x += cell) {
      ctx.fillStyle = ((x / cell + y / cell) % 2 === 0) ? colorA : colorB;
      ctx.fillRect(x, y, cell, cell);
    }
  }
  ctx.save();
  ctx.beginPath();
  ctx.arc(half, half, clipRadius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(img, sx, sy, sSize, sSize, 0, 0, PREVIEW_SIZE, PREVIEW_SIZE);
  ctx.restore();

  if (ring !== 'none') {
    ctx.beginPath();
    ctx.arc(half, half, half - ringWidth / 2, 0, Math.PI * 2);
    ctx.lineWidth = ringWidth;
    ctx.strokeStyle = TOKEN_RING_COLORS[ring];
    ctx.stroke();
  }
}
