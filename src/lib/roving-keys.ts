import type { KeyboardEvent } from 'react';

/**
 * Arrow-key movement for a tablist or menu: put it on the container's onKeyDown. Arrow keys move between the
 * items matched by `selector` (wrapping), Home and End jump to the ends. In a tablist the item is also
 * clicked, so the tab opens as focus moves; a menu only moves focus.
 */
export function handleRovingKeys(
  e: KeyboardEvent<HTMLElement>,
  selector: string,
  opts: { activate?: boolean; vertical?: boolean } = {}
): void {
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>(selector)].filter((el) => !el.hasAttribute('disabled'));
  if (items.length === 0) return;
  const current = items.indexOf(document.activeElement as HTMLElement);
  const prevKey = opts.vertical ? 'ArrowUp' : 'ArrowLeft';
  const nextKey = opts.vertical ? 'ArrowDown' : 'ArrowRight';
  let target: number;
  if (e.key === nextKey) target = current < 0 ? 0 : (current + 1) % items.length;
  else if (e.key === prevKey) target = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
  else if (e.key === 'Home') target = 0;
  else if (e.key === 'End') target = items.length - 1;
  else return;
  e.preventDefault();
  const el = items[target];
  if (!el) return;
  el.focus();
  if (opts.activate) el.click();
}
