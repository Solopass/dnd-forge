// Helpers for the combat, battlemap and Live Table specs: forced dice, a test paladin, and a ready-made encounter.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { setRole } from './app';
import { buildTestCharacter, importCharacter } from './characters';

/** Pins `Math.random` in this tab: the app rolls dice with it, so d20 = floor(v * 20) + 1 (0 -> 1, 0.5 -> 11, 0.999 -> 20). Lasts until the next reload. */
export async function setRandom(page: Page, v: number): Promise<void> {
  await page.evaluate((x) => {
    Math.random = () => x;
  }, v);
}

/** An SRD 5.1 spell straight from the built-in JSON (the paladin preset has no concentration spell besides Bless). */
function srdSpell(id: string): Record<string, unknown> {
  const file = join(import.meta.dir, '../../../src/custom-content/spells/srd-2014-spells.json');
  const spell = (JSON.parse(readFileSync(file, 'utf8')) as Array<{ id: string }>).find((e) => e.id === id);
  if (!spell) throw new Error(`${id} not found in the SRD JSON`);
  return spell as Record<string, unknown>;
}

/**
 * Test paladin (2014 Human Soldier, level 5): STR 15 DEX 10 CON 14 INT 8 WIS 12 CHA 13 (+1 each from Human) = STR 16 DEX 11 CON 15 INT 9 WIS 13 CHA 14,
 * proficiency +3. AC 18 (chain mail 16 + shield 2). HP 44 = 10 + 4 * 6 + 5 * 2. Javelin and longsword attack +6 (STR +3, proficiency +3).
 * 1st-level slots 4, 2nd-level slots 2. Carries Bless, Cure Wounds, Divine Smite and, added here, Shield of Faith.
 */
export function testPaladin(id = 'e2e-pal', name = 'Test Paladin', extraSpellIds: string[] = []) {
  return buildTestCharacter(
    { id, name, className: 'Paladin', level: 5, speciesName: 'Human', backgroundName: 'Soldier', ruleset: '2014', baseAbilities: { str: 15, dex: 10, con: 14, int: 8, wis: 12, cha: 13 } },
    (c) => {
      for (const spellId of ['srd14-spl-shield-of-faith', ...extraSpellIds]) (c.items as unknown as Array<Record<string, unknown>>).push({ ...srdSpell(spellId), prepared: true });
    }
  );
}

/** As DM: add a custom foe (AC 14, HP 40, "Strike" +4 1d8+2) and an SRD 2014 Steam Mephit (DEX-save breath), then the party. Ends in `finalRole`. */
export async function buildEncounter(page: Page, finalRole: 'dm' | 'player' = 'player'): Promise<void> {
  await setRole(page, 'dm');
  await page.getByRole('button', { name: '+ Add Creature' }).click();
  await page.getByLabel('Enemy or NPC name').fill('Dummy');
  await page.getByLabel('Enemy AC').fill('14');
  await page.getByLabel('Enemy HP').fill('40');
  await page.getByRole('button', { name: '+Add', exact: true }).click();
  await page.getByLabel('Search compendium monsters').fill('Steam Mephit');
  await page.getByLabel('Quick add SRD monster').selectOption('srd14-mob-steam-mephit');
  await page.getByRole('button', { name: '+Spawn' }).click();
  await page.getByRole('button', { name: '+ Party' }).click();
  await setRole(page, finalRole);
}

/** Imports the test paladin (player role: the Roster button is there) and builds the encounter. */
export async function setupCombat(page: Page, extraSpellIds: string[] = []): Promise<void> {
  await importCharacter(page, testPaladin('e2e-pal', 'Test Paladin', extraSpellIds));
  await buildEncounter(page);
}

/** The drawer row of one combatant. */
export const combatantRow = (page: Page, name: string) => page.locator('[data-combatant-row]').filter({ hasText: name });

/** A combatant's "current/max" HP as the DM sees it (switches to DM and back). */
export async function hpAsDm(page: Page, name: string, back: 'dm' | 'player' = 'player'): Promise<[number, number]> {
  await setRole(page, 'dm');
  const text = await page.locator('.combat-drawer').first().innerText();
  const m = new RegExp(`${name}\\s*\\n\\s*(\\d+)\\s*/\\s*(\\d+)`).exec(text);
  await setRole(page, back);
  if (!m) throw new Error(`no HP row for ${name} in the combat drawer:\n${text.slice(0, 600)}`);
  return [Number(m[1]), Number(m[2])];
}

/** Text of the pinned "Last roll" card in the console bar. */
export async function lastRoll(page: Page): Promise<string> {
  return (await page.locator('[aria-label="Last roll"]').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
}

export const useButton = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).first();

/** Waits until the page text contains `what` (string or regex); throws with the start of the text when it never does. */
export async function seeText(page: Page, what: string | RegExp, ms = 6000): Promise<void> {
  const t0 = Date.now();
  let t = '';
  while (Date.now() - t0 < ms) {
    t = await page.locator('body').innerText();
    if (typeof what === 'string' ? t.includes(what) : what.test(t)) return;
    await page.waitForTimeout(150);
  }
  throw new Error(`the page never showed ${String(what)}. Page text starts: ${t.slice(0, 400).replace(/\n/g, ' | ')}`);
}
