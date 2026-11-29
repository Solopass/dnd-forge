import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { BUILTIN_CONTENT_PACKS } from '../src/engine/srd-packs';
import { analyzePackFiles, formatPackDoctor } from '../src/engine/import-pipeline';
import { normalizeCustomEntity } from '../src/engine/custom-content-loader';
import { buildQualityReport, summarizeQuality } from '../src/engine/content-quality';
import { collectIds, fixPackJson, SAFE_REPAIR_CODES, type SafeRepairCode } from '../src/engine/pack-autofix';
import { CompendiumEntity, ItemCategory } from '../src/types/compendium';

export interface ValidationIssue {
  file: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface ValidationReport {
  totalFiles: number;
  totalEntities: number;
  byCategory: Record<string, number>;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const FOLDER_CATEGORY_MAP: Record<string, ItemCategory> = {
  spells: 'spell',
  items: 'gear',
  monsters: 'monster',
  features: 'feature',
};

export function validateCustomContentDir(repoRoot: string): ValidationReport {
  const customRoot = path.join(repoRoot, 'src', 'custom-content');
  const publicDir = path.join(repoRoot, 'public');
  const knownIds = new Set<string>(
    BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities.map((e) => e.id))
  );

  const report: ValidationReport = {
    totalFiles: 0,
    totalEntities: 0,
    byCategory: {},
    errors: [],
    warnings: [],
  };

  for (const [folder, defaultCategory] of Object.entries(FOLDER_CATEGORY_MAP)) {
    const dir = path.join(customRoot, folder);
    if (!fs.existsSync(dir)) continue;

    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
    for (const file of files) {
      report.totalFiles += 1;
      const relFile = path.relative(repoRoot, path.join(dir, file));
      let parsed: unknown;
      try {
        parsed = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      } catch (err) {
        report.errors.push({
          file: relFile,
          severity: 'error',
          message: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
        });
        continue;
      }

      const list = Array.isArray(parsed) ? parsed : [parsed];
      list.forEach((rawItem, idx) => {
        if (!rawItem || typeof rawItem !== 'object') {
          report.errors.push({ file: relFile, severity: 'error', message: `Entry #${idx} is not an object.` });
          return;
        }
        const obj = rawItem as Record<string, unknown>;
        const name = typeof obj.name === 'string' ? obj.name.trim() : '';
        if (!name) {
          report.errors.push({ file: relFile, severity: 'error', message: `Entry #${idx} is missing "name".` });
          return;
        }
        const category = (typeof obj.category === 'string' ? obj.category : defaultCategory) as string;
        const id =
          typeof obj.id === 'string' && obj.id.trim()
            ? obj.id.trim()
            : `custom-${category}-${slugify(name)}`;

        if (knownIds.has(id)) {
          report.errors.push({
            file: relFile,
            severity: 'error',
            message: `Duplicate id "${id}" (already exists in SRD or another custom file).`,
          });
        } else {
          knownIds.add(id);
        }

        if (category === 'monster' && (!obj.monsterMeta || typeof obj.monsterMeta !== 'object')) {
          report.errors.push({
            file: relFile,
            severity: 'error',
            message: `Monster "${name}" (${id}) is missing "monsterMeta" (ac, hp, dexModifier).`,
          });
        }

        const img = [obj.imageUrl, obj.image, obj.img, obj.portraitUrl, obj.tokenUrl].find(
          (v): v is string => typeof v === 'string' && v.trim().length > 0
        );
        if (img && img.startsWith('./')) {
          const assetPath = path.join(publicDir, img.slice(2));
          if (!fs.existsSync(assetPath)) {
            report.warnings.push({
              file: relFile,
              severity: 'warning',
              message: `Local image "${img}" not found at ${path.relative(repoRoot, assetPath)}.`,
            });
          }
        }

        if ((category === 'spell' || category === 'weapon') && (!Array.isArray(obj.activities) || obj.activities.length === 0)) {
          report.warnings.push({
            file: relFile,
            severity: 'warning',
            message: `${category} "${name}" has no activities[] (won't have a roll/cast button).`,
          });
        }

        report.totalEntities += 1;
        report.byCategory[category] = (report.byCategory[category] ?? 0) + 1;
      });
    }
  }

  return report;
}

function getOutputFolder(category: ItemCategory | 'character'): string {
  if (category === 'character') return 'characters';
  if (category === 'spell') return 'spells';
  if (category === 'monster') return 'monsters';
  if (category === 'feature' || category === 'feat' || category === 'infusion') return 'features';
  return 'items';
}

function verifyConvertedOutput(
  converted: CompendiumEntity[],
  repoRoot: string,
  outPath: string
): void {
  const relOut = path.relative(repoRoot, outPath);
  if (converted.length === 0) {
    console.warn(`[WARN] ${relOut}: 0 entities were extracted. Try --dump-text to inspect raw text.`);
    return;
  }

  const knownIds = new Set<string>(
    BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities.map((e) => e.id))
  );
  const localIds = new Set<string>();
  let errorCount = 0;

  for (const entity of converted) {
    if (knownIds.has(entity.id) || localIds.has(entity.id)) {
      console.error(`[ERR]  ${relOut}: Duplicate id "${entity.id}" (${entity.name}).`);
      errorCount += 1;
    }
    localIds.add(entity.id);

    if (entity.category === 'monster' && !entity.monsterMeta) {
      console.error(`[ERR]  ${relOut}: Monster "${entity.name}" is missing monsterMeta.`);
      errorCount += 1;
    }
    if ((entity.category === 'spell' || entity.category === 'weapon') && entity.activities.length === 0) {
      console.warn(`[WARN] ${relOut}: ${entity.category} "${entity.name}" has no rollable activities[].`);
    }
  }

  const fullReport = validateCustomContentDir(repoRoot);
  for (const e of fullReport.errors) {
    console.error(`[ERR]  ${e.file}: ${e.message}`);
    errorCount += 1;
  }

  if (errorCount > 0) {
    console.error(`Verification failed with ${errorCount} error(s).`);
    process.exit(1);
  }
  console.log(`Verified ${converted.length} converted entities in ${relOut} (0 errors).`);
}

const PACK_SKIP_DIRS = new Set(['node_modules', '.git', '.github', '.vscode', 'dist']);
const PACK_BINARY = /\.(png|jpe?g|gif|webp|svg|ico|pdf|zip|woff2?|ttf|mp3|ogg|wav|mp4)$/i;

/** Every text file under `dir`, keyed by forward-slash path relative to it. */
function readPackFiles(dir: string): Record<string, string> {
  const files: Record<string, string> = {};
  const walk = (current: string) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || PACK_SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (!PACK_BINARY.test(entry.name) && fs.statSync(full).size < 20 * 1024 * 1024) {
        files[path.relative(dir, full).split(path.sep).join('/')] = fs.readFileSync(full, 'utf8');
      }
    }
  };
  walk(dir);
  return files;
}

/** "Pack doctor": reads a pack folder the way an install would and prints counts and the top problems. Returns the exit code. */
export async function runPackDoctor(dir: string): Promise<{ code: number; lines: string[] }> {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return { code: 1, lines: [`Not a folder: ${dir}`] };
  const analysis = await analyzePackFiles(readPackFiles(dir), path.basename(path.resolve(dir)));
  const kind = analysis.kind === 'v1' ? 'pack.json (v1)' : analysis.kind === 'v0' ? 'campaign-pack.json (v0)' : 'no manifest, loose files';
  const lines = [`Pack doctor: ${analysis.packName} [${analysis.packId}] - ${kind}`];
  for (const problem of analysis.manifestProblems) lines.push(`Manifest problem: ${problem}`);
  lines.push(...formatPackDoctor(analysis.report));
  for (const w of analysis.warnings.slice(0, 15)) lines.push(`Warning: ${w}`);
  if (analysis.warnings.length > 15) lines.push(`... and ${analysis.warnings.length - 15} more warnings`);
  const realRejects = analysis.report.rejected.length;
  const bad = analysis.manifestProblems.length + realRejects + analysis.report.unreadable.length;
  lines.push(
    bad > 0
      ? `FAILED: ${realRejects} rejected, ${analysis.report.unreadable.length} unreadable, ${analysis.manifestProblems.length} manifest problem(s). Repaired entries are fine but worth a look.`
      : analysis.report.accepted + analysis.report.characters === 0
        ? 'FAILED: nothing in this folder could be imported.'
        : `OK: ${analysis.report.accepted} entries and ${analysis.report.characters} character(s) import${analysis.report.repaired.length > 0 ? ` (${analysis.report.repaired.length} auto-repaired)` : ' cleanly'}.`
  );
  const failed = bad > 0 || analysis.report.accepted + analysis.report.characters === 0;
  return { code: failed ? 1 : 0, lines };
}

/** Everything `content:report` needs about a pack folder. */
export async function loadPackFolder(dir: string) {
  return analyzePackFiles(readPackFiles(dir), path.basename(path.resolve(dir)));
}

/** The bundled SRD JSON (src/custom-content/{monsters,spells,items,features}) read with fs and normalized like the app does (Bun has no import.meta.glob). */
export function loadBundledSrdEntities(): CompendiumEntity[] {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'src', 'custom-content');
  const out: CompendiumEntity[] = [];
  for (const [folder, cat] of Object.entries(FOLDER_CATEGORY_MAP)) {
    const dir = path.join(root, folder);
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      } catch {
        continue;
      }
      for (const raw of Array.isArray(parsed) ? parsed : [parsed]) {
        if (raw && typeof raw === 'object') {
          const e = normalizeCustomEntity(raw as Record<string, unknown>, cat);
          if (e) out.push(e);
        }
      }
    }
  }
  return out;
}

/** Builds the Markdown quality report of a pack folder. `againstDirs` are other packs to compare with, on top of the SRD built-ins. */
export async function runPackReport(dir: string, againstDirs: readonly string[] = []): Promise<{ markdown: string; summary: string; analysis: Awaited<ReturnType<typeof loadPackFolder>>; againstCount: number }> {
  const analysis = await loadPackFolder(dir);
  const against = [...BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities), ...loadBundledSrdEntities()];
  for (const other of againstDirs) against.push(...(await loadPackFolder(other)).result.accepted);
  const r = analysis.report;
  const markdown = buildQualityReport({
    packName: analysis.packName,
    entities: analysis.result.accepted,
    characters: analysis.result.characters,
    against,
    doctor: { files: r.files, accepted: r.accepted, repaired: r.repaired.length, rejected: r.rejected, unreadable: r.unreadable },
  });
  return { markdown, summary: summarizeQuality(analysis.result.accepted), analysis, againstCount: against.length };
}

/**
 * `content:validate --pack <dir> --fix`: applies the safe repairs listed in src/engine/pack-autofix.ts to the pack's JSON
 * files. Markdown / CSV / text files are never touched; those with pending repairs are listed as "fixable by hand".
 */
export async function runPackFix(dir: string): Promise<{ changed: string[]; lines: string[] }> {
  const files = readPackFiles(dir);
  const analysis = await analyzePackFiles(files, path.basename(path.resolve(dir)));
  const hasManifest = files['pack.json'] !== undefined || files['campaign-pack.json'] !== undefined;
  const jsonFiles = Object.keys(files)
    .filter((f) => f.toLowerCase().endsWith('.json') && f !== 'pack.json' && f !== 'campaign-pack.json' && !f.startsWith('characters/'))
    .sort();
  const usedIds = new Set<string>();
  for (const f of jsonFiles) for (const id of collectIds(files[f] ?? '')) usedIds.add(id);
  const totals: Partial<Record<SafeRepairCode, number>> = {};
  const changed: string[] = [];
  const lines: string[] = [];
  for (const f of jsonFiles) {
    const res = fixPackJson(files[f] ?? '', { ...(hasManifest ? { packId: analysis.packId } : {}), usedIds });
    if (res.invalid) {
      lines.push(`Skipped ${f}: not valid JSON (${res.invalid})`);
      continue;
    }
    for (const name of res.skippedIds) lines.push(`${f}: no id added to "${name}" (the name clashes with another id); fix by hand`);
    if (res.text === null) continue;
    fs.writeFileSync(path.join(dir, f), res.text, 'utf8');
    changed.push(f);
    const parts = SAFE_REPAIR_CODES.filter((c) => res.counts[c]).map((c) => {
      totals[c] = (totals[c] ?? 0) + (res.counts[c] ?? 0);
      return `${c} x${res.counts[c]}`;
    });
    lines.push(`Fixed ${f}: ${parts.join(', ')}`);
  }
  const hand = new Map<string, number>();
  for (const rep of analysis.result.repaired) {
    const file = rep.entity.packFile;
    if (file && !file.toLowerCase().endsWith('.json')) hand.set(file, (hand.get(file) ?? 0) + 1);
  }
  for (const [file, n] of [...hand].sort((a, b) => (a[0] < b[0] ? -1 : 1))) lines.push(`Fixable by hand (not a JSON file): ${file} (${n} entr${n === 1 ? 'y' : 'ies'} need repairs on import)`);
  lines.push(
    changed.length === 0
      ? 'Auto-fix: no files changed.'
      : `Auto-fix: ${changed.length} file(s) changed (${SAFE_REPAIR_CODES.filter((c) => totals[c]).map((c) => `${c} x${totals[c]}`).join(', ')}).`
  );
  return { changed, lines };
}

async function runCli() {
  const args = process.argv.slice(2);
  const cmd = args[0] ?? 'validate';
  const repoRoot = process.cwd();

  if (cmd === 'report') {
    const dir = args[args.indexOf('--pack') + 1];
    if (!args.includes('--pack') || !dir || dir.startsWith('--')) {
      console.error('Usage: bun run content:report --pack <folder> [--out <file>] [--against <folder>...]');
      process.exit(1);
    }
    const outIdx = args.indexOf('--out');
    const out = outIdx >= 0 ? args[outIdx + 1] : undefined;
    const against: string[] = [];
    for (let i = 0; i < args.length; i++) {
      if (args[i] !== '--against') continue;
      for (let j = i + 1; j < args.length && !args[j]!.startsWith('--'); j++) against.push(path.resolve(args[j]!));
    }
    const res = await runPackReport(path.resolve(dir), against);
    if (out) {
      fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
      fs.writeFileSync(path.resolve(out), res.markdown, 'utf8');
      console.log(`${res.analysis.packName}: ${res.summary}`);
      console.log(`Report written to ${out}`);
    } else {
      process.stdout.write(res.markdown);
    }
    process.exit(0);
  }

  if (cmd === 'validate' && args.includes('--pack')) {
    const dir = args[args.indexOf('--pack') + 1];
    if (!dir || dir.startsWith('--')) {
      console.error('Usage: bun run content:validate --pack <folder> [--fix]');
      process.exit(1);
    }
    if (args.includes('--fix')) {
      const fix = await runPackFix(path.resolve(dir));
      for (const line of fix.lines) console.log(line);
    }
    const res = await runPackDoctor(path.resolve(dir));
    for (const line of res.lines) console.log(line);
    process.exit(res.code);
  }

  if (cmd === 'validate') {
    const report = validateCustomContentDir(repoRoot);
    console.log(`Validated ${report.totalFiles} custom file(s), ${report.totalEntities} custom entities.`);
    if (Object.keys(report.byCategory).length > 0) {
      console.log('By category:', report.byCategory);
    }
    for (const w of report.warnings) console.warn(`[WARN] ${w.file}: ${w.message}`);
    for (const e of report.errors) console.error(`[ERR]  ${e.file}: ${e.message}`);
    if (report.errors.length > 0) process.exit(1);
    console.log('OK: All custom content passed validation.');
    return;
  }

  console.error(`Unknown command "${cmd}". Use "validate" or "report".`);
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void runCli();
}
