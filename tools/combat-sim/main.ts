/** The `bun run sim` program (loaded by run.ts through Vite): runs the fights one after another and writes the logs. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { BUILTIN_CONTENT_PACKS } from '../../src/engine/srd-packs';
import { parseArgs, USAGE } from './src/args';
import { runFight, type FightResult } from './src/fight';
import { loadFullLibrary, needMonsters } from './src/loader';
import { buildParty } from './src/party';
import { consoleTable, failed, jsonl, playByPlay, replayCommand, summary, totals, type ScenarioTotals } from './src/report';
import { SIM_SCENARIOS } from './src/scenarios';

/** Full logs are always kept for failed fights and for this many fights per scenario. */
const KEEP_FIRST = 2;

export async function main(argv: string[], root: string): Promise<number> {
  const parsed = parseArgs(argv);
  if (!parsed.ok) {
    console.error(`sim: ${parsed.message}\n\n${USAGE}`);
    return 2;
  }
  const args = parsed.args;
  if (args.list) {
    for (const s of SIM_SCENARIOS) console.log(`${s.id.padEnd(18)} ${s.description}`);
    return 0;
  }
  const library = await loadFullLibrary();
  const known = new Set([...library, ...BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities)].filter((e) => e.category === 'monster').map((e) => e.name));
  for (const m of args.scenarios.flatMap((s) => s.monsters)) {
    if (known.has(m.name)) continue;
    const near = [...known].filter((n) => n.toLowerCase().includes(m.name.toLowerCase())).slice(0, 5);
    console.error(`sim: no monster called "${m.name}"${near.length ? ` (did you mean ${near.join(', ')}?)` : ''}`);
    return 2;
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const dir = resolve(args.out ?? join(root, 'tools/combat-sim/runs', stamp));
  mkdirSync(dir, { recursive: true });
  const all: FightResult[] = [];
  const rows: ScenarioTotals[] = [];
  let peak = 0;
  const started = performance.now();
  for (const scenario of args.scenarios) {
    needMonsters(scenario.monsters.map((m) => m.name));
    const party = buildParty(scenario.party, library);
    const results: FightResult[] = [];
    const count = args.replay !== null ? 1 : args.fights;
    for (let i = 0; i < count; i++) {
      const seed = args.replay ?? args.seed + i;
      const r = await runFight(scenario, seed, party, args.maxRounds ? { maxRounds: args.maxRounds } : {});
      peak = Math.max(peak, process.memoryUsage().rss);
      results.push(r);
      if (args.replay !== null) console.log(playByPlay(r));
      if (args.keepAll || failed(r) || i < KEEP_FIRST) {
        writeFileSync(join(dir, `fight-${scenario.id}-${seed}.log`), playByPlay(r));
        writeFileSync(join(dir, `fight-${scenario.id}-${seed}.jsonl`), jsonl(r));
      }
    }
    all.push(...results);
    rows.push(totals(scenario.id, results));
    if (args.scenarios.length > 1) console.log(`done ${scenario.id}: ${results.length} fight(s)`);
  }
  const seconds = (performance.now() - started) / 1000;
  writeFileSync(join(dir, 'summary.md'), summary(rows, all, args.customArgs));
  console.log(`\n${consoleTable(rows)}\n`);
  for (const r of all.filter(failed).slice(0, 10)) {
    const first = r.broken[0] ? `${r.broken[0].rule}: ${r.broken[0].message}` : (r.errors[0] ?? '').split('\n')[0];
    console.log(`FAILED ${r.scenarioId} seed ${r.seed}: ${first}\n  ${replayCommand(r.scenarioId, r.seed, args.customArgs)}`);
  }
  console.log(`${all.length} fight(s) in ${seconds.toFixed(1)} s (${Math.round((1000 * seconds) / Math.max(1, all.length))} ms each), peak memory ${Math.round(peak / 1e6)} MB. Logs: ${dir}`);
  return all.some(failed) ? 1 : 0;
}
