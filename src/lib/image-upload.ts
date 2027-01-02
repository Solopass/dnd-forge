/**
 * Browser-side image upload helper: downscales and recompresses a picked image before it is stored as
 * a data URL, so IndexedDB, backups and live-table messages stay small. Uses canvas, so it lives here
 * and not in the engine. SVG and GIF are stored as they are (re-encoding would flatten them).
 */

export const MAX_EDGE_MAP = 1600;
export const MAX_EDGE_SMALL = 512; // avatars and token portraits
export const MAX_EDGE_ICON = 128; // compact entity icons
export const TARGET_BYTES = 300 * 1024;
export const TARGET_BYTES_ICON = 40 * 1024;
const QUALITIES = [0.85, 0.75, 0.65, 0.55, 0.45];

export type UploadKind = 'map' | 'avatar' | 'icon';

export const maxEdgeFor = (kind: UploadKind): number =>
  kind === 'icon' ? MAX_EDGE_ICON : kind === 'avatar' ? MAX_EDGE_SMALL : MAX_EDGE_MAP;

export const targetBytesFor = (kind: UploadKind): number =>
  kind === 'icon' ? TARGET_BYTES_ICON : TARGET_BYTES;

/** Size after fitting inside maxEdge on the longer side; never enlarges. */
export function planDownscale(width: number, height: number, maxEdge: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (!(longest > maxEdge)) return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
  const k = maxEdge / longest;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

/** Centered square crop rectangle inside an image of `width x height` pixels. */
export function planSquareCrop(width: number, height: number): { sx: number; sy: number; size: number } {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const size = Math.min(w, h);
  return {
    sx: Math.floor((w - size) / 2),
    sy: Math.floor((h - size) / 2),
    size,
  };
}

/** Bytes a data URL decodes to (base64 part only). */
export function dataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - pad;
}

export interface EncodableCanvas {
  toDataURL(type?: string, quality?: number): string;
}

/**
 * Encodes as WebP, lowering quality until the result fits `targetBytes`. When the browser cannot
 * encode WebP (it answers with PNG) JPEG is used instead. Returns the smallest attempt if none fits.
 */
export function encodeWithinBudget(canvas: EncodableCanvas, targetBytes = TARGET_BYTES): string {
  let type = 'image/webp';
  let best = '';
  for (const q of QUALITIES) {
    let out = canvas.toDataURL(type, q);
    if (type === 'image/webp' && !out.startsWith('data:image/webp')) {
      type = 'image/jpeg';
      out = canvas.toDataURL(type, q);
    }
    if (!best || dataUrlBytes(out) < dataUrlBytes(best)) best = out;
    if (dataUrlBytes(out) <= targetBytes) return out;
  }
  return best;
}

/** Hard cap for pass-through SVG/GIF files that cannot be canvas-recompressed. */
export const MAX_PASS_THROUGH_BYTES = 2 * 1024 * 1024;

/** True for formats that must not be re-encoded. */
export const isPassThroughImage = (mime: string): boolean => mime === 'image/svg+xml' || mime === 'image/gif';

function assertImageFile(file: File): void {
  if (file.type && !file.type.startsWith('image/')) {
    throw new Error('Selected file is not an image.');
  }
}

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('unreadable file')));
    reader.onerror = () => reject(reader.error ?? new Error('unreadable file'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('not an image'));
    img.src = src;
  });
}

/**
 * Picked file -> compressed, EXIF-stripped data URL. Rejects non-image files, oversized pass-through
 * SVG/GIF files, and decode/canvas failures so callers can report an error cleanly.
 */
export async function fileToImageDataUrl(file: File, kind: UploadKind): Promise<string> {
  assertImageFile(file);
  if (isPassThroughImage(file.type)) {
    if (file.size > MAX_PASS_THROUGH_BYTES) {
      throw new Error(`Image exceeds ${Math.round(MAX_PASS_THROUGH_BYTES / (1024 * 1024))} MB limit.`);
    }
    const original = await readAsDataUrl(file);
    if (dataUrlBytes(original) > MAX_PASS_THROUGH_BYTES) {
      throw new Error(`Image exceeds ${Math.round(MAX_PASS_THROUGH_BYTES / (1024 * 1024))} MB limit.`);
    }
    return original;
  }
  const original = await readAsDataUrl(file);
  const img = await loadImage(original);
  const { width, height } = planDownscale(img.naturalWidth, img.naturalHeight, maxEdgeFor(kind));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  ctx.drawImage(img, 0, 0, width, height);
  return encodeWithinBudget(canvas, targetBytesFor(kind));
}

/**
 * Picked file -> centered square, EXIF-stripped token portrait data URL compressed to `MAX_EDGE_SMALL`.
 * Rejects non-image files, oversized pass-through SVG/GIF files, and decode/canvas failures.
 */
export async function fileToTokenPortraitDataUrl(file: File): Promise<string> {
  assertImageFile(file);
  if (isPassThroughImage(file.type)) {
    if (file.size > MAX_PASS_THROUGH_BYTES) {
      throw new Error(`Image exceeds ${Math.round(MAX_PASS_THROUGH_BYTES / (1024 * 1024))} MB limit.`);
    }
    const original = await readAsDataUrl(file);
    if (dataUrlBytes(original) > MAX_PASS_THROUGH_BYTES) {
      throw new Error(`Image exceeds ${Math.round(MAX_PASS_THROUGH_BYTES / (1024 * 1024))} MB limit.`);
    }
    return original;
  }
  const original = await readAsDataUrl(file);
  const img = await loadImage(original);
  const { sx, sy, size } = planSquareCrop(img.naturalWidth, img.naturalHeight);
  const target = Math.min(size, MAX_EDGE_SMALL);
  const canvas = document.createElement('canvas');
  canvas.width = target;
  canvas.height = target;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  ctx.drawImage(img, sx, sy, size, size, 0, 0, target, target);
  return encodeWithinBudget(canvas, TARGET_BYTES);
}

/** Calls `onDone` with the compressed data URL; `onFail` (optional) when the file is invalid or exceeds limits. */
export function pickImage(file: File | undefined, kind: UploadKind, onDone: (dataUrl: string) => void, onFail?: () => void): void {
  if (!file) return;
  fileToImageDataUrl(file, kind).then(onDone, () => onFail?.());
}

export type TokenRingStyle = 'none' | 'ally' | 'foe' | 'neutral' | 'gold';

export const TOKEN_RING_COLORS: Record<Exclude<TokenRingStyle, 'none'>, string> = {
  ally: '#38bdf8',
  foe: '#ef4444',
  neutral: '#a3a3a3',
  gold: '#eab308',
};

export interface CircularTokenCropPlan {
  sx: number;
  sy: number;
  sSize: number;
  outputSize: number;
}

/**
 * Pure source-rectangle calculation for an interactive circular token cropper.
 * `zoom` is clamped to [1, 4]; `panX` and `panY` are normalized offsets in [-1, 1].
 */
export function planCircularTokenCrop(
  width: number,
  height: number,
  zoom = 1,
  panX = 0,
  panY = 0,
  outputSize = MAX_EDGE_SMALL
): CircularTokenCropPlan {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const clampedZoom = Math.max(1, Math.min(4, Number.isFinite(zoom) ? zoom : 1));
  const clampedPanX = Math.max(-1, Math.min(1, Number.isFinite(panX) ? panX : 0));
  const clampedPanY = Math.max(-1, Math.min(1, Number.isFinite(panY) ? panY : 0));

  const baseSize = Math.min(w, h);
  const sSize = Math.max(1, Math.round(baseSize / clampedZoom));
  const maxOffsetX = Math.max(0, w - sSize);
  const maxOffsetY = Math.max(0, h - sSize);
  const sx = Math.round(((clampedPanX + 1) / 2) * maxOffsetX);
  const sy = Math.round(((clampedPanY + 1) / 2) * maxOffsetY);
  const target = Math.max(32, Math.min(MAX_EDGE_SMALL, Math.round(outputSize)));

  return { sx, sy, sSize, outputSize: target };
}

export interface RenderCircularTokenOptions {
  zoom?: number;
  panX?: number;
  panY?: number;
  ring?: TokenRingStyle;
  outputSize?: number;
}

/**
 * Renders a circular-clipped VTT token portrait with an optional colored border ring.
 * Uses WebP (which supports alpha transparency) when available, falling back to PNG so the
 * circular transparency mask is preserved.
 */
export async function renderCircularTokenDataUrl(
  src: string,
  opts: RenderCircularTokenOptions = {}
): Promise<string> {
  const img = await loadImage(src);
  const { sx, sy, sSize, outputSize } = planCircularTokenCrop(
    img.naturalWidth,
    img.naturalHeight,
    opts.zoom ?? 1,
    opts.panX ?? 0,
    opts.panY ?? 0,
    opts.outputSize ?? MAX_EDGE_SMALL
  );
  const canvas = document.createElement('canvas');
  canvas.width = outputSize;
  canvas.height = outputSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const half = outputSize / 2;
  const ringStyle = opts.ring ?? 'none';
  const ringWidth = ringStyle === 'none' ? 0 : Math.max(4, Math.round(outputSize * 0.055));
  const clipRadius = Math.max(1, half - ringWidth / 2);

  ctx.clearRect(0, 0, outputSize, outputSize);
  ctx.save();
  ctx.beginPath();
  ctx.arc(half, half, clipRadius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(img, sx, sy, sSize, sSize, 0, 0, outputSize, outputSize);
  ctx.restore();

  if (ringStyle !== 'none') {
    ctx.beginPath();
    ctx.arc(half, half, half - ringWidth / 2, 0, Math.PI * 2);
    ctx.lineWidth = ringWidth;
    ctx.strokeStyle = TOKEN_RING_COLORS[ringStyle];
    ctx.stroke();
  }

  // Prefer alpha-capable WebP within budget; fall back to PNG (not JPEG) to preserve circular alpha.
  let best = '';
  for (const q of QUALITIES) {
    const out = canvas.toDataURL('image/webp', q);
    if (!out.startsWith('data:image/webp')) {
      return canvas.toDataURL('image/png');
    }
    if (!best || dataUrlBytes(out) < dataUrlBytes(best)) best = out;
    if (dataUrlBytes(out) <= TARGET_BYTES) return out;
  }
  return best || canvas.toDataURL('image/png');
}
