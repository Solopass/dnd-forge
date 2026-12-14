/**
 * Writes the six ability scores, the proficient saving throws and the condition immunities into the built-in SRD monsters
 * (`src/custom-content/monsters/srd-*-monsters.json`) and into `src/engine/srd-monster-abilities.ts` (the hand-made ones),
 * from the 5e-bits SRD database (SRD 5.1 / 5.2, CC-BY-4.0). Its two monster files are cached in
 * `local-content/srd-monsters-cache/` (git-ignored), so a rerun works offline. Idempotent.
 * A listed save that is not modifier + proficiency bonus is a source error: left out and printed.
 * Run: `bun run srd:monster-abilities` (`--refresh` downloads again). Network: never in tests or CI.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CompendiumEntity, MonsterStatMeta } from '../src/types/compendium';
import type { AbilityKey } from '../src/types/core';
import { detectFormat, serializeJson } from '../src/engine/pack-patch';
import { cleanAbilityScores, savesText, type AbilityScores } from '../src/engine/monster-abilities';
import { BUILTIN_CONTENT_PACKS } from '../src/engine/srd-packs';

interface SourceMonster {
  index: string;
  name: string;
  proficiency_bonus: number;
  type: string;
  subtype?: string;
  condition_immunities?: Array<{ name: string }>;
  proficiencies?: Array<{ value: number; proficiency: { index: string } }>;
}
type Stats = { abilities: AbilityScores; saves?: string; conditionImmunities: string[]; creatureType: string };

const root = resolve(import.meta.dir, '..');
const cacheDir = resolve(root, 'local-content/srd-monsters-cache');
const refresh = process.argv.includes('--refresh');
const problems: string[] = [];

async function source(year: string): Promise<SourceMonster[]> {
  const cacheFile = resolve(cacheDir, `bulk-${year}.json`);
  if (refresh || !existsSync(cacheFile)) {
    const res = await fetch(`https://raw.githubusercontent.com/5e-bits/5e-database/main/src/${year}/en/5e-SRD-Monsters.json`, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`${year} monsters: HTTP ${res.status}`);
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(cacheFile, await res.text());
  }
  return JSON.parse(readFileSync(cacheFile, 'utf8')) as SourceMonster[];
}

function statsOf(year: string, m: SourceMonster): Stats {
  const abilities = cleanAbilityScores(m);
  if (!abilities || Object.keys(abilities).length !== 6) throw new Error(`${year} ${m.name}: ability scores are missing`);
  const saves: Partial<Record<AbilityKey, number>> = {};
  for (const p of m.proficiencies ?? []) {
    const key = /^saving-throw-(\w+)$/.exec(p.proficiency.index)?.[1] as AbilityKey | undefined;
    if (!key) continue;
    const expected = Math.floor((abilities[key]! - 10) / 2) + m.proficiency_bonus;
    if (p.value === expected) saves[key] = p.value;
    else problems.push(`${year} ${m.name}: ${key} save ${p.value} left out (${key} ${abilities[key]} with proficiency is ${expected})`);
  }
  const text = savesText(saves);
  const creatureType = `${m.type}${m.subtype ? ` (${m.subtype})` : ''}`.toLowerCase();
  return { creatureType, abilities, ...(text ? { saves: text } : {}), conditionImmunities: (m.condition_immunities ?? []).map((c) => c.name.toLowerCase()) };
}

/** The same record with the two fields in their place (after dexModifier, after speeds). */
function withStats(meta: MonsterStatMeta, stats: Stats): MonsterStatMeta {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (k === 'abilities' || k === 'saves' || k === 'conditionImmunities' || k === 'creatureType') continue;
    out[k] = v;
    if (k === 'dexModifier') out.abilities = stats.abilities;
    if (k === 'size') out.creatureType = stats.creatureType;
    if (k === 'speeds' && stats.saves) out.saves = stats.saves;
  }
  if (stats.saves) out.saves ??= stats.saves;
  out.creatureType ??= stats.creatureType;
  if (stats.conditionImmunities.length > 0) out.conditionImmunities = stats.conditionImmunities;
  return out as unknown as MonsterStatMeta;
}

const byName: Record<string, Map<string, Stats>> = {};
for (const year of ['2014', '2024']) {
  const stats = new Map((await source(year)).map((m) => [m.name, statsOf(year, m)]));
  byName[year] = stats;
  const file = resolve(root, `src/custom-content/monsters/srd-${year}-monsters.json`);
  const text = readFileSync(file, 'utf8');
  const entities = JSON.parse(text.replace(/^﻿/, '')) as CompendiumEntity[];
  const next = entities.map((e) => {
    const s = stats.get(e.name);
    if (!s || !e.monsterMeta) throw new Error(`${e.id}: not in the source`);
    return { ...e, monsterMeta: withStats(e.monsterMeta, s) };
  });
  const out = serializeJson(next, detectFormat(text));
  if (out !== text) writeFileSync(file, out);
  console.log(`${out === text ? 'Unchanged' : 'Wrote'} ${year}: ${next.length} monsters, ${next.filter((e) => e.monsterMeta.saves).length} with proficient saves`);
}

// hand-made monsters: their SRD 5.1 namesake, with three that the source names differently or has only in SRD 5.2
const ALIAS: Record<string, string> = { Werewolf: 'Werewolf, Hybrid Form', Vampire: 'Vampire, Vampire Form' };
const rows = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities)
  .filter((e) => e.category === 'monster' && !/^srd(14|24)-/.test(e.id))
  .map((e) => {
    const s = byName['2014']!.get(ALIAS[e.name] ?? e.name) ?? byName['2024']!.get(e.name);
    if (!s) problems.push(`${e.id} ${e.name}: not in the source, no ability scores`);
    else if (Math.floor((s.abilities.dex! - 10) / 2) !== e.monsterMeta?.dexModifier) problems.push(`${e.id} ${e.name}: Dexterity modifier differs from the source`);
    return s ? `  '${e.id}': { creatureType: '${s.creatureType}', abilities: ${JSON.stringify(s.abilities).replace(/"/g, '').replace(/,/g, ', ').replace(/:/g, ': ').replace('{', '{ ').replace('}', ' }')}${s.saves ? `, saves: '${s.saves}'` : ''}${s.conditionImmunities.length > 0 ? `, conditionImmunities: [${s.conditionImmunities.map((c) => `'${c}'`).join(', ')}]` : ''} },` : '';
  })
  .filter(Boolean);
const table = `import type { MonsterStatMeta } from '../types/compendium';

/** Creature types, ability scores, proficient saves and condition immunities of the hand-made SRD monsters. Written by \`bun run srd:monster-abilities\`: do not edit by hand. */
export const HAND_MONSTER_ABILITIES: Readonly<Record<string, Pick<MonsterStatMeta, 'abilities' | 'saves' | 'conditionImmunities' | 'creatureType'>>> = {
${rows.join('\n')}
};
`;
const tableFile = resolve(root, 'src/engine/srd-monster-abilities.ts');
if (!existsSync(tableFile) || readFileSync(tableFile, 'utf8').replace(/\r\n/g, '\n') !== table) writeFileSync(tableFile, table);
console.log(`Hand-made monsters: ${rows.length}`);
for (const p of problems) console.log(`  problem: ${p}`);
