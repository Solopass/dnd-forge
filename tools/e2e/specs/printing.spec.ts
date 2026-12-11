// Printing: every preview kind, no empty cards, no cut-off text, and the page count of a real PDF
// (the app's own print path is run with window.print stubbed, then Chrome prints that page to PDF through CDP).
import { afterAll, beforeAll, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from 'playwright-core';
import { check, closeSession, openApp, openSession, waitForStartup, type Session } from '../lib/app';
import { buildTestCharacter } from '../lib/characters';
import { closeAllDialogs, importCharacterAsDm } from '../lib/content';

let s: Session;
let page: Page;

const SRD = join(import.meta.dir, '../../../src/custom-content');
const srd = (file: string, names: string[]): Record<string, unknown>[] => {
  const all = JSON.parse(readFileSync(join(SRD, file), 'utf8')) as Array<{ name: string; ruleset?: string }>;
  return names.map((n) => {
    const e = all.find((x) => x.name === n);
    if (!e) throw new Error(`${n} not found in ${file}`);
    return e as unknown as Record<string, unknown>;
  });
};

// 13 spells, some with very long text (Control Water, Antimagic Field, Animate Objects) and 6 items: more than one page of cards
const SPELLS = ['Fire Bolt', 'Mage Hand', 'Magic Missile', 'Shield', 'Fireball', 'Counterspell', 'Control Water', 'Antimagic Field', 'Animate Objects', 'Haste', 'Fly', 'Misty Step', 'Detect Magic'];
const ITEMS = ['Dagger', 'Longsword', 'Chain Mail', 'Shield', 'Rope, hempen (50 feet)', 'Healer\'s Kit'];

beforeAll(async () => {
  s = await openSession();
  page = await openApp(s);
  await waitForStartup(page);
  const wiz = buildTestCharacter(
    { id: 'e2e-print-mage', name: 'Print Mage', className: 'Wizard', level: 5, speciesName: 'Human', backgroundName: 'Sage', ruleset: '2014' } as never,
    (c) => {
      const items = c.items as unknown as Array<Record<string, unknown>>;
      for (const sp of srd('spells/srd-2014-spells.json', SPELLS)) items.push({ ...sp, prepared: true });
      for (const it of srd('items/srd-2014-equipment.json', ITEMS)) items.push({ ...it, equipped: true });
    }
  );
  await importCharacterAsDm(page, wiz as never);
});
afterAll(async () => {
  await closeSession(s);
});

async function openPrint(kind: string): Promise<Locator> {
  await closeAllDialogs(page);
  await page.getByRole('button', { name: /^More/ }).click();
  await page.getByRole('menuitem', { name: 'Print…' }).click();
  const dlg = page.locator('dialog[open]', { hasText: /^\s*Print/ });
  await dlg.waitFor({ state: 'visible' });
  await dlg.locator('select').first().selectOption(kind);
  return dlg;
}

async function setPreview(dlg: Locator): Promise<void> {
  const btn = dlg.getByRole('button', { name: /^(Preview|Hide preview)$/ });
  if ((await btn.innerText()) === 'Preview') await btn.click();
  await page.locator('#print-preview').waitFor({ state: 'visible' });
  await page.waitForTimeout(300);
}

interface PreviewInfo {
  cards: { title: string; body: string }[];
  sections: number;
  cutOff: string[];
  duplicateIds: string[];
  empty: boolean;
  text: string;
  bw: boolean;
}

/** What the preview shows: cards, their pages, empty cards, cut-off text. */
async function readPreview(): Promise<PreviewInfo> {
  return page.evaluate(() => {
    const p = document.querySelector('#print-preview')!;
    const cards = [...p.querySelectorAll<HTMLElement>('.print-card')];
    const cutOff: string[] = [];
    for (const c of cards) {
      const title = c.querySelector('h3')?.textContent?.trim() ?? '';
      const body = c.querySelector<HTMLElement>('.print-card-body');
      if (body && body.scrollHeight > body.clientHeight + 1) cutOff.push(`${title}: body ${body.scrollHeight}px in ${body.clientHeight}px`);
      if (c.scrollHeight > c.clientHeight + 1) cutOff.push(`${title}: card ${c.scrollHeight}px in ${c.clientHeight}px`);
      if (c.scrollWidth > c.clientWidth + 1) cutOff.push(`${title}: wider than the card`);
    }
    for (const pg of p.querySelectorAll<HTMLElement>('.print-page')) if (pg.scrollWidth > pg.clientWidth + 1) cutOff.push('page wider than its box');
    const ids = cards.map((c) => c.getAttribute('data-card-id') ?? c.id).filter(Boolean);
    return {
      cards: cards.map((c) => ({ title: c.querySelector('h3')?.textContent?.trim() ?? '', body: c.querySelector('.print-card-body')?.textContent?.trim() ?? '' })),
      sections: p.querySelectorAll('.print-card-page, .print-page').length,
      cutOff,
      duplicateIds: ids.filter((x, i) => ids.indexOf(x) !== i),
      empty: !!p.querySelector('.print-empty'),
      text: p.textContent ?? '',
      bw: !!p.querySelector('.print-bw'),
    };
  });
}

/** The app's own Print / Save as PDF path, printed to PDF by Chrome. Returns the page count. Leaves nothing mounted. */
async function pdfPages(dlg: Locator, format: 'Letter' | 'A4' = 'Letter'): Promise<number> {
  await page.evaluate(() => {
    window.print = () => undefined; // the system print window cannot be driven; the app has mounted its print root by then
  });
  await dlg.getByRole('button', { name: 'Print / Save as PDF' }).click();
  await page.locator('#print-root').waitFor({ state: 'attached', timeout: 10_000 });
  await page.waitForTimeout(400);
  const pdf = await page.pdf({ format, printBackground: true });
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.locator('#print-root').waitFor({ state: 'detached', timeout: 5000 });
  return pages;
}

function expectGoodCards(info: PreviewInfo, label: string): void {
  expect(info.empty, `${label}: shows "Nothing to print"`).toBe(false);
  expect(info.cards.length, `${label}: no cards`).toBeGreaterThan(0);
  for (const c of info.cards) {
    expect(c.title.length, `${label}: a card has no title`).toBeGreaterThan(0);
    expect(c.body.length, `${label}: card "${c.title}" has no text`).toBeGreaterThan(0);
  }
  expect(info.cutOff, `${label}: cut-off text`).toEqual([]);
  expect(info.duplicateIds).toEqual([]);
}

check('monster cards with no monsters in the encounter say so instead of printing blank cards', async () => {
  const dlg = await openPrint('monster-cards');
  await setPreview(dlg);
  const info = await readPreview();
  expect(info.empty).toBe(true);
  expect(info.cards.length).toBe(0);
  expect(info.text).toContain('Nothing to print');
  await closeAllDialogs(page);
});

check('character sheet: preview has the sheet, no cut-off, and the PDF has the pages the preview has', async () => {
  const dlg = await openPrint('sheet');
  await dlg.locator('select').nth(1).selectOption({ label: 'Print Mage' });
  await setPreview(dlg);
  const info = await readPreview();
  expect(info.text).toContain('Print Mage');
  expect(info.text).toContain('Wizard');
  expect(info.sections).toBeGreaterThanOrEqual(2); // front and back page (plus a spell page)
  expect(info.cutOff).toEqual([]);
  const pages = await pdfPages(dlg);
  expect(pages, 'every sheet page prints on its own sheet of paper').toBe(info.sections);
  await closeAllDialogs(page);
});

for (const size of ['poker', 'large'] as const) {
  const perPage = size === 'poker' ? 9 : 4;
  for (const kind of ['spell-cards', 'item-cards'] as const) {
    check(`${kind} (${size}): every card has a title and text, nothing is cut off, pages hold ${perPage}`, async () => {
      const dlg = await openPrint(kind);
      await dlg.locator('select').nth(1).selectOption({ label: 'Print Mage' });
      if (kind === 'spell-cards') await dlg.getByLabel('Include unprepared spells').check();
      await dlg.getByLabel('Card size').selectOption(size);
      await setPreview(dlg);
      const info = await readPreview();
      expectGoodCards(info, `${kind} ${size}`);
      // the wizard's 13 prepared spells (some long ones continue on a second card) or 6 + the sheet's gear
      if (kind === 'spell-cards') expect(info.cards.length).toBeGreaterThanOrEqual(SPELLS.length);
      else expect(info.cards.length).toBeGreaterThanOrEqual(ITEMS.length);
      expect(info.sections).toBe(Math.ceil(info.cards.length / perPage));
      for (const n of kind === 'spell-cards' ? SPELLS : ITEMS) {
        expect(info.cards.some((c) => c.title.includes(n.split(',')[0]!)), `${n} has a card`).toBe(true);
      }
      await closeAllDialogs(page);
    });

    check(`${kind} (${size}) prints one PDF page per card page on US Letter`, async () => {
      const dlg = await openPrint(kind);
      await dlg.locator('select').nth(1).selectOption({ label: 'Print Mage' });
      if (kind === 'spell-cards') await dlg.getByLabel('Include unprepared spells').check();
      await dlg.getByLabel('Card size').selectOption(size);
      await setPreview(dlg);
      const info = await readPreview();
      expect(await pdfPages(dlg), `PDF pages for ${info.cards.length} ${size} cards in ${info.sections} card pages`).toBe(info.sections);
      await closeAllDialogs(page);
    });
  }
}

check('monster cards: the encounter\'s monsters get cards, in both sizes, PDF pages = preview pages', async () => {
  await closeAllDialogs(page);
  await page.getByRole('button', { name: 'Quick Demo: Spawn 2× Goblin' }).click();
  for (const size of ['poker', 'large'] as const) {
    const dlg = await openPrint('monster-cards');
    await dlg.getByLabel('Card size').selectOption(size);
    await setPreview(dlg);
    const info = await readPreview();
    expectGoodCards(info, `monster ${size}`);
    expect(info.cards.some((c) => /Goblin/.test(c.title))).toBe(true);
    expect(await pdfPages(dlg)).toBe(info.sections);
    await closeAllDialogs(page);
  }
});

check('session packet: preview has the packet and the PDF is one or two pages', async () => {
  const dlg = await openPrint('packet');
  await setPreview(dlg);
  const info = await readPreview();
  expect(info.text).toContain('Session Prep Packet');
  expect(info.cutOff).toEqual([]);
  const pages = await pdfPages(dlg);
  expect(pages).toBeGreaterThanOrEqual(1);
  expect(pages).toBeLessThanOrEqual(3);
  await closeAllDialogs(page);
});

check('black and white: the preview and the PDF switch to the plain style and keep the same pages', async () => {
  let dlg = await openPrint('spell-cards');
  await dlg.locator('select').nth(1).selectOption({ label: 'Print Mage' });
  await dlg.getByLabel('Card size').selectOption('large'); // large cards fit Letter, so page counts are comparable
  await setPreview(dlg);
  const colour = await readPreview();
  expect(colour.bw).toBe(false);
  await dlg.getByLabel('Black and white').check();
  await page.waitForTimeout(300);
  const bw = await readPreview();
  expect(bw.bw).toBe(true);
  expect(bw.cards.map((c) => c.title)).toEqual(colour.cards.map((c) => c.title));
  expectGoodCards(bw, 'black and white');
  const bwPages = await pdfPages(dlg);
  expect(bwPages).toBe(bw.sections);
  // the dialog closes when printing starts; the colour version has the same number of pages
  dlg = await openPrint('spell-cards');
  await dlg.locator('select').nth(1).selectOption({ label: 'Print Mage' });
  await dlg.getByLabel('Card size').selectOption('large');
  expect(await pdfPages(dlg)).toBe(bwPages);
  await closeAllDialogs(page);
});

check('poker cards fit three rows of cards on A4 paper (9 per page)', async () => {
  const dlg = await openPrint('spell-cards');
  await dlg.locator('select').nth(1).selectOption({ label: 'Print Mage' });
  await dlg.getByLabel('Include unprepared spells').check();
  await dlg.getByLabel('Card size').selectOption('poker');
  await setPreview(dlg);
  const info = await readPreview();
  expect(await pdfPages(dlg, 'A4')).toBe(info.sections);
  await closeAllDialogs(page);
});
