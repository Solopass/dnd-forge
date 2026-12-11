/** The sheet size setting: 80 to 120 %, default 100 %, per browser (localStorage). Applied as CSS `zoom` through `--ui-size`. */
export const UI_SIZE_KEY = 'sidereroll-ui-size';
export const UI_SIZE_MIN = 80;
export const UI_SIZE_MAX = 120;
export const UI_SIZE_DEFAULT = 100;

/** Any input to a whole percent inside the allowed range; anything that is not a number gives the default. */
export function clampUiSize(value: unknown): number {
  const n = typeof value === 'string' ? Number.parseFloat(value) : typeof value === 'number' ? value : Number.NaN;
  if (!Number.isFinite(n)) return UI_SIZE_DEFAULT;
  return Math.min(UI_SIZE_MAX, Math.max(UI_SIZE_MIN, Math.round(n)));
}

export function readUiSize(): number {
  try {
    return clampUiSize(localStorage.getItem(UI_SIZE_KEY));
  } catch {
    return UI_SIZE_DEFAULT;
  }
}

/** Puts the size on the page (`--ui-size` as a factor on the root element). Safe outside a browser. */
export function applyUiSize(percent: number, root: HTMLElement | undefined = typeof document === 'undefined' ? undefined : document.documentElement): void {
  root?.style.setProperty('--ui-size', String(clampUiSize(percent) / 100));
}

export function writeUiSize(percent: number): number {
  const size = clampUiSize(percent);
  try {
    if (size === UI_SIZE_DEFAULT) localStorage.removeItem(UI_SIZE_KEY);
    else localStorage.setItem(UI_SIZE_KEY, String(size));
  } catch {
    // storage unavailable: the size still applies until the page closes
  }
  applyUiSize(size);
  return size;
}
