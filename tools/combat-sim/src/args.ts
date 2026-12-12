/** Command line of `bun run sim`. Pure; a bad input gives a plain message. */
import { CLASS_NAMES, SIM_SCENARIOS, member, openMap, type MonsterSpec, type SimScenario } from './scenarios';

export interface SimArgs {
  list: boolean;
  scenarios: SimScenario[];
  fights: number;
  seed: number;
  replay: number | null;
  maxRounds?: number;
  out?: string;
  keepAll: boolean;
  /** The arguments a replay command needs besides the scenario and seed. */
  customArgs: string;
}

export const USAGE = `bun run sim --scenario <id|all> [--fights N] [--seed S] [--max-rounds N] [--out DIR] [--keep-all]
bun run sim --scenario <id> --replay <seed>
bun run sim --party fighter,wizard --level 5 --monsters "Ogre,Goblin x3" [--fights N]
bun run sim --list`;

export type ParsedArgs = { ok: true; args: SimArgs } | { ok: false; message: string };

const FLAGS = ['--scenario', '--fights', '--seed', '--replay', '--party', '--level', '--monsters', '--max-rounds', '--out'];

function whole(value: string, flag: string, min: number, max: number): number {
  const n = Number(value);
  if (!/^\d+$/.test(value) || n < min || n > max) throw new Error(`${flag} needs a whole number from ${min} to ${max}, not "${value}"`);
  return n;
}

export function parseMonsters(text: string): MonsterSpec[] {
  const specs: MonsterSpec[] = [];
  for (const [i, part] of text.split(',').map((p) => p.trim()).filter(Boolean).entries()) {
    const m = /^(.*?)(?:\s+x\s*(\d+))?$/i.exec(part);
    const count = m?.[2] ? whole(m[2], '--monsters count', 1, 12) : 1;
    specs.push({ name: m?.[1]?.trim() ?? part, count, at: { x: 8, y: 1 + ((i * 3) % 10) } });
  }
  if (specs.length === 0) throw new Error('--monsters is empty');
  return specs;
}

export function parseArgs(argv: readonly string[]): ParsedArgs {
  const values = new Map<string, string>();
  let list = false;
  let keepAll = false;
  try {
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i] as string;
      if (a === '--list') list = true;
      else if (a === '--keep-all') keepAll = true;
      else if (FLAGS.includes(a)) {
        const v = argv[++i];
        if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value`);
        values.set(a, v);
      } else throw new Error(`unknown argument "${a}"`);
    }
    const number = (flag: string, min: number, max: number) => whole(values.get(flag) as string, flag, min, max);
    const args: SimArgs = {
      list,
      scenarios: [],
      fights: values.has('--fights') ? number('--fights', 1, 10_000) : 10,
      seed: values.has('--seed') ? number('--seed', 0, 2 ** 31) : 1,
      replay: values.has('--replay') ? number('--replay', 0, 2 ** 31) : null,
      keepAll,
      customArgs: '',
      ...(values.has('--max-rounds') ? { maxRounds: number('--max-rounds', 1, 200) } : {}),
      ...(values.has('--out') ? { out: values.get('--out') as string } : {}),
    };
    if (list) return { ok: true, args };
    const rounds = args.maxRounds ? ` --max-rounds ${args.maxRounds}` : '';
    const scenario = values.get('--scenario');
    const party = values.get('--party');
    const monsters = values.get('--monsters');
    if (party !== undefined || monsters !== undefined || values.has('--level')) {
      if (scenario && scenario !== 'custom') throw new Error('use --scenario or --party/--monsters, not both');
      if (!party || !monsters) throw new Error('a custom fight needs both --party and --monsters');
      const level = values.has('--level') ? number('--level', 1, 20) : 3;
      const classes = party.split(',').map((p) => p.trim()).filter(Boolean).map((p) => {
        const found = CLASS_NAMES.find((c) => c.toLowerCase() === p.toLowerCase());
        if (!found) throw new Error(`unknown class "${p}" (${CLASS_NAMES.join(', ')})`);
        return found;
      });
      if (classes.length === 0 || classes.length > 6) throw new Error('--party needs one to six classes');
      args.scenarios = [{ id: 'custom', description: 'Custom fight', party: classes.map((c) => member(c, level)), monsters: parseMonsters(monsters), map: openMap(), seatLights: [], beats: [], maxRounds: 30 }];
      args.customArgs = `--party ${classes.join(',').toLowerCase()} --level ${level} --monsters "${monsters}"${rounds}`;
      return { ok: true, args };
    }
    if (!scenario) throw new Error('say what to fight: --scenario <id|all>, --party with --monsters, or --list');
    if (scenario === 'all') {
      if (args.replay !== null) throw new Error('--replay needs one scenario, not "all"');
      args.scenarios = [...SIM_SCENARIOS];
    } else {
      const one = SIM_SCENARIOS.find((s) => s.id === scenario);
      if (!one) throw new Error(`unknown scenario "${scenario}" (${SIM_SCENARIOS.map((s) => s.id).join(', ')})`);
      args.scenarios = [one];
    }
    args.customArgs = rounds;
    return { ok: true, args };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}
