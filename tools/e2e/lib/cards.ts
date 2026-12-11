// Breakdown cards: open one, read its rows, and check that the rows add up to the total and to the number shown.
import { expect } from 'bun:test';
import type { Locator, Page } from 'playwright-core';

export interface CardSection {
  title: string;
  /** Row label and the text of its value ("+3", "8", "sets 21", "at least 12", "2d6"). */
  rows: { label: string; value: string; ignored: boolean }[];
  total: number;
}

export async function readCard(card: Locator): Promise<CardSection[]> {
  return card.locator('.bd-list').evaluateAll((lists) =>
    lists.map((l) => ({
      title: l.querySelector('.bd-title')?.textContent?.trim() ?? '',
      rows: Array.from(l.querySelectorAll('.bd-row')).map((r) => ({
        label: (r.querySelector('.bd-label')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
        value: (r.querySelector('.bd-value')?.textContent ?? '').trim(),
        ignored: r.classList.contains('bd-row--ignored'),
      })),
      total: Number(/-?\d+/.exec(l.querySelector('.bd-total span:last-child')?.textContent ?? '')?.[0] ?? NaN),
    }))
  );
}

/** Sums a card the way a player would: plain numbers add, "sets N" replaces, "at least N" raises; greyed rows count nothing. */
export function sumSection(s: CardSection): number {
  let sum = 0;
  s.rows.forEach((r, i) => {
    if (r.ignored) return;
    const set = /^sets (-?\d+)$/.exec(r.value);
    const min = /^at least (-?\d+)$/.exec(r.value);
    if (set) sum = Number(set[1]);
    else if (min) sum = Math.max(sum, Number(min[1]));
    else if (/^[+-]?\d+$/.test(r.value)) sum += Number(r.value);
    else throw new Error(`card "${s.title}" row ${i + 1} "${r.label}" has a value this check cannot add: "${r.value}"`);
  });
  return sum;
}

/** Hover opens the card as a tooltip; a click pins it as a dialog. Returns the card locator. */
export async function openCard(page: Page, trigger: Locator, how: 'hover' | 'click'): Promise<Locator> {
  await trigger.scrollIntoViewIfNeeded();
  const anchor = trigger.locator('xpath=ancestor-or-self::*[contains(@class,"bd-anchor")][1]');
  if (how === 'hover') {
    await page.mouse.move(0, 0);
    await trigger.hover();
  } else {
    await trigger.click();
  }
  const card = anchor.locator('.bd-card');
  await card.waitFor({ state: 'visible', timeout: 5_000 });
  expect(await card.getAttribute('role'), `card opened by ${how}`).toBe(how === 'hover' ? 'tooltip' : 'dialog');
  return card;
}
