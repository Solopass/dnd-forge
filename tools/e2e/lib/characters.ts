// Test characters: built with the app's own `buildCharacterFromPreset`, loaded through the real Import JSON button.
import type { Locator, Page } from 'playwright-core';
import { buildCharacterFromPreset, type NewCharacterPresetInput } from '../../../src/engine/classes';
import type { RawCharacterState } from '../../../src/types/character';

export type { NewCharacterPresetInput, RawCharacterState };

/** Builds a character exactly as the New Character dialog would, then lets the spec adjust it. */
export function buildTestCharacter(
  input: NewCharacterPresetInput,
  adjust?: (c: RawCharacterState) => void
): RawCharacterState {
  const c = buildCharacterFromPreset(input);
  adjust?.(c);
  return c;
}

/** Top bar Roster button -> Character Manager -> Import JSON -> file. Leaves the imported character active. */
export async function importCharacter(page: Page, char: RawCharacterState): Promise<void> {
  await openCharacterManager(page);
  const dlg = page.locator('dialog[open]').first();
  await dlg.locator('input[type="file"][accept*="json"]').setInputFiles({
    name: `${char.id}.json`,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(char)),
  });
  await page.getByText(`Imported character: ${char.name}`).first().waitFor({ state: 'visible', timeout: 15_000 });
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').first().waitFor({ state: 'hidden', timeout: 5_000 }).catch(() => undefined);
}

export async function openCharacterManager(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Roster/ }).click();
  await page.locator('dialog[open]').first().waitFor({ state: 'visible', timeout: 10_000 });
}

// ---- New Character dialog, driven through its visible controls ---------------------------------------------

export interface NewCharacterUi {
  name?: string;
  ruleset: '2014' | '2024';
  className: string;
  species?: string;
  background?: string;
  level?: number;
  /** 2024 background points. */
  bgPlusTwo?: string;
  bgPlusOne?: string;
  /** The 2024 origin feat when it asks for a spell list (Magic Initiate). */
  magicInitiate?: { list: string; ability: string; cantrips: string[]; spell: string };
  /** One entry per feat slot of the starting level: the feat's name from the "Level N feat" select. */
  slotFeats?: Record<number, string>;
}

const selectIn = (dlg: Locator, label: string) => dlg.locator(`label:has(> span.forge-label:text-is("${label}")) select`);

/** + New -> fill the dialog -> Create. The new character becomes the active one. */
export async function createCharacterViaUi(page: Page, o: NewCharacterUi): Promise<void> {
  // a dialog left open by an earlier failed check would block the click
  while (await page.locator('dialog[open]').count()) await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '+ New' }).click();
  const dlg = page.locator('dialog[open]');
  await dlg.waitFor({ state: 'visible', timeout: 10_000 });
  if (o.name) await dlg.locator('label:has(> span.forge-label:text-is("CHARACTER NAME")) input').fill(o.name);
  await dlg.getByRole('button', { name: `5e (${o.ruleset})`, exact: true }).click();
  await selectIn(dlg, 'CLASS').selectOption(o.className);
  if (o.species) await selectIn(dlg, 'SPECIES').selectOption(o.species);
  if (o.background) await selectIn(dlg, 'BACKGROUND').selectOption(o.background);
  if (o.level) await dlg.locator('label:has(> span.forge-label:text-is("STARTING LEVEL")) input').fill(String(o.level));
  if (o.bgPlusTwo) await dlg.getByLabel('Background +2').selectOption(o.bgPlusTwo);
  if (o.bgPlusOne) await dlg.getByLabel('Background +1').selectOption(o.bgPlusOne);
  if (o.magicInitiate) {
    const m = o.magicInitiate;
    await dlg.getByLabel('Spell list').selectOption(m.list);
    await dlg.getByLabel('Spellcasting ability').selectOption(m.ability);
    const fc = dlg.locator('[data-testid="feat-choices"]');
    for (const n of [...m.cantrips, m.spell]) await fc.getByRole('button', { name: n, exact: true }).click();
  }
  for (const [lvl, feat] of Object.entries(o.slotFeats ?? {})) {
    await dlg.getByLabel(`Level ${lvl} slot`).selectOption('feat');
    await dlg.getByLabel(`Level ${lvl} feat`).selectOption({ label: feat });
  }
  await dlg.getByRole('button', { name: /^Create / }).click();
  await dlg.waitFor({ state: 'hidden', timeout: 15_000 });
}

// ---- Level-Up wizard ---------------------------------------------------------------------------------------

export async function openLevelUp(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Level Up', exact: true }).click();
  const dlg = page.locator('dialog[open]');
  await dlg.waitFor({ state: 'visible', timeout: 10_000 });
  return dlg;
}

// ---- Reading the sheet (Beyond Classic text) ----------------------------------------------------------------

export interface SheetNumbers {
  ac: number;
  initiative: string;
  spellDc: string;
  hp: { current: number; max: number };
  /** "1st-Level Slots" -> [current, max] and every other resource pool. */
  pools: Record<string, [number, number]>;
}

/** Reads the visible sheet text. The page must show a character sheet (any layout). */
export async function readSheet(page: Page): Promise<SheetNumbers> {
  const t = (await page.locator('body').innerText()).replace(/\r/g, '');
  const num = (re: RegExp, what: string): string => {
    const m = re.exec(t);
    if (!m) throw new Error(`readSheet: ${what} not found on the page`);
    return m[1]!;
  };
  const hp = /HP\s*(\d+)\s*\/\s*\n?\s*(\d+)/.exec(t);
  const pools: SheetNumbers['pools'] = {};
  for (const m of t.matchAll(/\n([^\n]+?)\n-\n(\d+)\/(\d+)\n\+/g)) pools[m[1]!.trim()] = [Number(m[2]), Number(m[3])];
  return {
    ac: Number(num(/\nAC\n(\d+)\n/, 'AC')),
    initiative: num(/\nINIT\n([+-]\d+)\n/, 'INIT'),
    spellDc: /SPELL DC\n([^\n]+)\n/.exec(t)?.[1] ?? 'none', // non-casters have no DC
    hp: { current: Number(hp?.[1] ?? NaN), max: Number(hp?.[2] ?? NaN) },
    pools,
  };
}

export interface SheetWant {
  ac?: number;
  initiative?: string;
  spellDc?: string;
  hpMax?: number;
  hpCurrent?: number;
  pools?: Record<string, [number, number]>;
}

/** Waits (up to `timeout` ms) until the visible sheet shows every number in `want`; on timeout throws with what it saw. */
export async function expectSheet(page: Page, want: SheetWant, timeout = 6_000): Promise<SheetNumbers> {
  const t0 = Date.now();
  let last: SheetNumbers | undefined;
  let diff: string[] = [];
  while (Date.now() - t0 < timeout) {
    try {
      last = await readSheet(page);
      diff = [];
      const chk = (what: string, got: unknown, exp: unknown) => {
        if (exp !== undefined && JSON.stringify(got) !== JSON.stringify(exp)) diff.push(`${what}: expected ${JSON.stringify(exp)}, saw ${JSON.stringify(got)}`);
      };
      chk('AC', last.ac, want.ac);
      chk('INIT', last.initiative, want.initiative);
      chk('SPELL DC', last.spellDc, want.spellDc);
      chk('max HP', last.hp.max, want.hpMax);
      chk('current HP', last.hp.current, want.hpCurrent);
      for (const [k, v] of Object.entries(want.pools ?? {})) chk(`pool "${k}"`, last.pools[k], v);
      if (diff.length === 0) return last;
    } catch (e) {
      diff = [String((e as Error).message)];
    }
    await page.waitForTimeout(150);
  }
  throw new Error(`sheet numbers are not what the SRD says:\n  ${diff.join('\n  ')}`);
}

/** The modifier shown next to a skill in the skills list, e.g. `skillBonus(page, 'Arcana')` -> '+2'. */
export async function skillBonus(page: Page, skill: string): Promise<string> {
  const t = await page.locator('body').innerText();
  const m = new RegExp(`[●○]\\s*${skill}\\n([+-]\\d+)`).exec(t);
  if (!m) throw new Error(`skill "${skill}" not found in the skills list`);
  return m[1]!;
}

/** Waits for a value the page computes (a re-render after Apply, an Undo) and returns it, or throws with the last value. */
export async function waitForValue<T>(page: Page, read: () => Promise<T>, want: T, what: string, timeout = 6_000): Promise<void> {
  const t0 = Date.now();
  let last: T | undefined;
  while (Date.now() - t0 < timeout) {
    try {
      last = await read();
      if (JSON.stringify(last) === JSON.stringify(want)) return;
    } catch {
      /* not rendered yet */
    }
    await page.waitForTimeout(150);
  }
  throw new Error(`${what}: expected ${JSON.stringify(want)}, saw ${JSON.stringify(last)}`);
}
