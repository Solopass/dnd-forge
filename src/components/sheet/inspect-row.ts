import type { MouseEvent } from 'react';

const INTERACTIVE_DESCENDANT = 'button, a, select, input, textarea, label, [role="button"], [role="link"]';

/**
 * Click handler for list rows that open the Inspector.
 * Ignores non-primary clicks, active text selections, and clicks inside
 * nested interactive controls (buttons, selects, inputs, roll chips, etc.).
 */
export function handleInspectRowClick(
  event: MouseEvent<HTMLElement>,
  onInspect: (() => void) | undefined
): void {
  if (!onInspect || event.button !== 0) return;
  if (event.target instanceof Element && event.target.closest(INTERACTIVE_DESCENDANT)) return;
  if (typeof window !== 'undefined' && window.getSelection()?.toString()) return;
  onInspect();
}

/** Class modifier string for an inspectable list row. */
export function inspectRowClass(base: string, inspectable: boolean, isInspected: boolean): string {
  if (!inspectable) return base;
  return isInspected ? `${base} forge-list-row--inspectable forge-list-row--inspected` : `${base} forge-list-row--inspectable`;
}
