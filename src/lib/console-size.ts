/** Dice tray + log bar size: normal, expanded, or collapsed to one line (input + Roll + last roll). */
export type ConsoleSize = 'normal' | 'expanded' | 'collapsed';

export const CONSOLE_SIZE_KEY = 'sidereroll-console-size';
/** At or below this viewport height the bar starts collapsed (laptops: the sheet needs the room). */
export const SHORT_VIEWPORT_PX = 800;
/** Narrower screens (phones) keep the full bar: the quick dice and Send stay one tap away. */
export const LAPTOP_MIN_WIDTH_PX = 900;

function isConsoleSize(v: unknown): v is ConsoleSize {
  return v === 'normal' || v === 'expanded' || v === 'collapsed';
}

/** The remembered choice, else collapsed on a short viewport, else normal. Never throws (storage can be blocked). */
export function readConsoleSize(viewportHeight: number, viewportWidth: number = LAPTOP_MIN_WIDTH_PX): ConsoleSize {
  try {
    const stored = localStorage.getItem(CONSOLE_SIZE_KEY);
    if (isConsoleSize(stored)) return stored;
  } catch {
    // storage blocked: fall through to the default
  }
  return viewportHeight > 0 && viewportHeight <= SHORT_VIEWPORT_PX && viewportWidth >= LAPTOP_MIN_WIDTH_PX ? 'collapsed' : 'normal';
}

export function saveConsoleSize(size: ConsoleSize): void {
  try {
    localStorage.setItem(CONSOLE_SIZE_KEY, size);
  } catch {
    // remembering the size is a convenience only
  }
}
