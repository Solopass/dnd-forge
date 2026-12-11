// Content & packs dialog, compendium search and the import preview, driven through their visible controls.
import type { Locator, Page } from 'playwright-core';

export const contentDialog = (page: Page): Locator => page.locator('dialog[open]', { hasText: /^\s*Content & packs/ });
export const previewDialog = (page: Page): Locator => page.locator('dialog[open]', { hasText: /^\s*Import preview:/ });

export async function closeAllDialogs(page: Page): Promise<void> {
  for (let i = 0; i < 6 && (await page.locator('dialog[open]').count()); i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
  }
}

/** More -> Content & packs..., optionally on one of its tabs. */
export async function openContent(page: Page, tab?: string): Promise<Locator> {
  await closeAllDialogs(page);
  await page.getByRole('button', { name: /^More/ }).click();
  await page.getByRole('menuitem', { name: 'Content & packs…' }).click();
  const dlg = contentDialog(page);
  await dlg.waitFor({ state: 'visible', timeout: 10_000 });
  if (tab) await dlg.getByRole('button', { name: tab, exact: true }).click();
  return dlg;
}

/** Ctrl+K, search, returns the dialog and its result rows. */
export async function searchCompendium(page: Page, query: string): Promise<{ dlg: Locator; rows: Locator }> {
  await closeAllDialogs(page);
  await page.keyboard.press('Control+k');
  const dlg = page.locator('dialog[open]').last();
  await dlg.getByLabel('Search compendium').fill(query);
  await page.waitForTimeout(700);
  return { dlg, rows: dlg.locator('.compendium__row') };
}

/** The search result rows as "Name CATEGORY • Source • Ruleset" text. */
export async function resultTexts(rows: Locator): Promise<string[]> {
  return (await rows.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
}

/** Pack list: add `owner/repo`, wait for the preview. Returns the preview dialog. */
export async function addPack(page: Page, spec: string): Promise<Locator> {
  const dlg = await openContent(page, 'SRD & DLC Packs');
  await dlg.getByPlaceholder('owner/repo or owner/repo@ref').fill(spec);
  await dlg.getByRole('button', { name: 'Add pack' }).click();
  const prev = previewDialog(page);
  await prev.waitFor({ state: 'visible', timeout: 30_000 });
  return prev;
}

/** Confirms the open import preview and waits until it is gone. */
export async function confirmPreview(page: Page): Promise<void> {
  const prev = previewDialog(page);
  await prev.getByRole('button', { name: 'Import', exact: true }).click();
  await prev.waitFor({ state: 'hidden', timeout: 60_000 });
}

/** Count of rows in one IndexedDB table of the app's database. */
export async function dbCount(page: Page, table: string, where?: { field: string; equals: string }): Promise<number> {
  return page.evaluate(
    ({ table, where }) =>
      new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('dnd-forge-local-db');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction(table).objectStore(table).getAll();
          all.onsuccess = () => {
            db.close();
            const rows = all.result as Record<string, unknown>[];
            resolve(where ? rows.filter((r) => r[where.field] === where.equals).length : rows.length);
          };
          all.onerror = () => reject(all.error);
        };
      }),
    { table, where }
  );
}

/** Top bar Party button (DM view) -> Character Manager -> Import JSON -> file. */
export async function importCharacterAsDm(page: Page, char: { id: string; name: string }): Promise<void> {
  await closeAllDialogs(page);
  await page.getByRole('button', { name: /^Party \(\d+\)$/ }).click();
  const dlg = page.locator('dialog[open]').last();
  await dlg.waitFor({ state: 'visible', timeout: 10_000 });
  await dlg.locator('input[type="file"][accept*="json"]').setInputFiles({
    name: `${char.id}.json`,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(char)),
  });
  await page.getByText(`Imported character: ${char.name}`).first().waitFor({ state: 'visible', timeout: 15_000 });
  await closeAllDialogs(page);
}
