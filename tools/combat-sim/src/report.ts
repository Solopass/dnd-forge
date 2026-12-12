/** Turns fight results into the play-by-play, the JSONL events, `summary.md` and the console table. Pure text. */
import type { FightResult } from './fight';

export const replayCommand = (scenarioId: string, seed: number, customArgs = ''): string =>
  `bun run sim ${scenarioId === 'custom' ? customArgs.trim() : `--scenario ${scenarioId}${customArgs}`} --replay ${seed}`;

export const failed = (r: FightResult): boolean => r.broken.length > 0 || r.errors.length > 0;

export function playByPlay(r: FightResult): string {
  const head = `# ${r.scenarioId}, seed ${r.seed}: ${r.outcome} after ${r.rounds} round(s)`;
  const body = r.events.map((e) => {
    if (e.type === 'round') return `\n== ${e.text}`;
    if (e.type === 'turn') return `\n${e.text}`;
    if (e.type === 'broken') return `  !! BROKEN ${e.text}`;
    if (e.type === 'gap') return `  ?? app gap ${e.text}`;
    if (e.type === 'error') return `  !! ERROR ${e.text}`;
    return `  ${e.text.replace(/\n/g, '\n  ')}`;
  });
  const errors = r.errors.length > 0 ? ['', '== Errors', ...r.errors] : [];
  return [head, ...body, ...errors, ''].join('\n');
}

export const jsonl = (r: FightResult): string => r.events.map((e) => JSON.stringify(e)).join('\n') + '\n';

export interface ScenarioTotals {
  scenarioId: string;
  fights: number;
  wins: number;
  losses: number;
  unfinished: number;
  errored: number;
  avgRounds: number;
  broken: number;
  gaps: number;
  errors: number;
  damagePerFight: Record<string, number>;
}

export function totals(scenarioId: string, results: FightResult[]): ScenarioTotals {
  const damage: Record<string, number> = {};
  for (const r of results) for (const [name, n] of Object.entries(r.damageBy)) damage[name] = (damage[name] ?? 0) + n;
  const count = (o: FightResult['outcome']) => results.filter((r) => r.outcome === o).length;
  const sum = (f: (r: FightResult) => number) => results.reduce((n, r) => n + f(r), 0);
  return {
    scenarioId,
    fights: results.length,
    wins: count('party_wins'),
    losses: count('monsters_win'),
    unfinished: count('max_rounds'),
    errored: count('error'),
    avgRounds: sum((r) => r.rounds) / Math.max(1, results.length),
    broken: sum((r) => r.broken.length),
    gaps: sum((r) => r.gaps.length),
    errors: sum((r) => r.errors.length),
    damagePerFight: Object.fromEntries(Object.entries(damage).map(([k, v]) => [k, Math.round((v / Math.max(1, results.length)) * 10) / 10])),
  };
}

export function consoleTable(rows: ScenarioTotals[]): string {
  const head = ['scenario', 'fights', 'win%', 'loss', 'unfin', 'rounds', 'broken', 'errors', 'gaps'];
  const cells = rows.map((t) => [t.scenarioId, t.fights, Math.round((100 * t.wins) / Math.max(1, t.fights)), t.losses, t.unfinished, t.avgRounds.toFixed(1), t.broken, t.errors, t.gaps].map(String));
  const width = head.map((h, i) => Math.max(h.length, ...cells.map((c) => c[i]?.length ?? 0)));
  return [head, ...cells].map((c) => c.map((v, i) => v.padEnd(width[i] ?? 0)).join('  ').trimEnd()).join('\n');
}

export function summary(rows: ScenarioTotals[], results: FightResult[], customArgs: string): string {
  const out = ['# Combat simulation', '', '```', consoleTable(rows), '```', '', '## Damage dealt per fight', ''];
  for (const t of rows) {
    const damage = Object.entries(t.damagePerFight).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ');
    out.push(`- ${t.scenarioId}: ${damage || 'none'}`);
  }
  const section = (title: string, pick: (r: FightResult) => Array<{ rule: string; text: string }>) => {
    // one entry per rule and scenario, with the first seed that shows it
    const groups = new Map<string, { n: number; r: FightResult; text: string }>();
    for (const r of results) {
      for (const f of pick(r)) {
        const k = `${r.scenarioId} / ${f.rule}`;
        const g = groups.get(k);
        if (g) g.n += 1;
        else groups.set(k, { n: 1, r, text: f.text });
      }
    }
    out.push('', `## ${title}`, '');
    if (groups.size === 0) out.push('None.');
    for (const [k, g] of groups) out.push(`- **${k}** (${g.n}x). Seed ${g.r.seed}: ${g.text.split('\n')[0]}`, `  - \`${replayCommand(g.r.scenarioId, g.r.seed, customArgs)}\``);
  };
  section('Broken rules', (r) => r.broken.map((f) => ({ rule: f.rule, text: f.message })));
  section('Errors', (r) => r.errors.map((e) => ({ rule: 'error', text: e })));
  section('Known app gaps (reported, not failing)', (r) => r.gaps.map((f) => ({ rule: f.rule, text: f.message })));
  return out.join('\n') + '\n';
}
