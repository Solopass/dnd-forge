import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { WIDGET_LABELS } from '../src/engine/layout-engine';
import {
  BUILTIN_PRESETS,
  decodePresetText,
  encodePresetCode,
  MAX_NAME_LENGTH,
  MAX_PRESET_BYTES,
  MAX_PRESETS,
  PRESET_BASES,
  PRESET_CODE_PREFIX,
  PRESET_FILE_SUFFIX,
  presetFileName,
  presetFileText,
  presetShownBlocks,
} from '../src/engine/layout-preset';

export const DEFAULT_LAYOUTS_DIR = 'src/custom-content/layouts';

function collectJsonFiles(targets: string[]): string[] {
  const files: string[] = [];
  for (const target of targets) {
    const abs = resolve(target);
    if (!existsSync(abs)) {
      throw new Error(`Path not found: ${target}`);
    }
    const st = statSync(abs);
    if (st.isDirectory()) {
      for (const entry of readdirSync(abs)) {
        if (entry.toLowerCase().endsWith('.json')) {
          files.push(join(abs, entry));
        }
      }
    } else if (st.isFile()) {
      files.push(abs);
    }
  }
  return files.sort((a, b) => a.localeCompare(b));
}

export function validateLayoutFiles(targets: string[] = [DEFAULT_LAYOUTS_DIR]): {
  checked: number;
  valid: number;
  errors: Array<{ file: string; message: string }>;
  summaries: string[];
} {
  const files = collectJsonFiles(targets);
  const errors: Array<{ file: string; message: string }> = [];
  const summaries: string[] = [];

  for (const file of files) {
    try {
      const raw = readFileSync(file, 'utf8');
      if (Buffer.byteLength(raw, 'utf8') > MAX_PRESET_BYTES) {
        throw new Error(`File exceeds ${MAX_PRESET_BYTES} bytes.`);
      }
      const preset = decodePresetText(raw);
      const blocks = presetShownBlocks(preset);
      summaries.push(`OK  ${file} — "${preset.name}" (${preset.base}, ${preset.size}%, ${blocks.length} visible)`);
    } catch (err) {
      errors.push({ file, message: err instanceof Error ? err.message : String(err) });
    }
  }

  return {
    checked: files.length,
    valid: files.length - errors.length,
    errors,
    summaries,
  };
}

export function encodeLayoutFile(filePath: string): string {
  const raw = readFileSync(resolve(filePath), 'utf8');
  if (Buffer.byteLength(raw, 'utf8') > MAX_PRESET_BYTES) {
    throw new Error(`File exceeds ${MAX_PRESET_BYTES} bytes.`);
  }
  const preset = decodePresetText(raw);
  return encodePresetCode(preset);
}

export function decodeLayoutInput(input: string): { json: string; suggestedFile: string } {
  const trimmed = input.trim();
  // Avoid calling existsSync/resolve on long inline SRL1: codes or JSON (Windows MAX_PATH).
  const isInline = trimmed.startsWith(PRESET_CODE_PREFIX) || trimmed.startsWith('{');
  const text = !isInline && existsSync(resolve(trimmed)) ? readFileSync(resolve(trimmed), 'utf8') : trimmed;
  const preset = decodePresetText(text);
  return { json: presetFileText(preset), suggestedFile: presetFileName(preset) };
}

export function buildLayoutSchemaSummary(): Record<string, unknown> {
  return {
    v: 1,
    fileSuffix: PRESET_FILE_SUFFIX,
    codePrefix: PRESET_CODE_PREFIX,
    maxPresets: MAX_PRESETS,
    maxBytes: MAX_PRESET_BYTES,
    maxNameLength: MAX_NAME_LENGTH,
    bases: PRESET_BASES,
    sizeRange: [80, 120],
    modularGapValues: ['tight', 'normal', 'wide'],
    modularColSpans: [3, 4, 5, 6, 7, 8, 9, 10, 12],
    modularHeightPresets: ['auto', 'compact', 'tall'],
    modularAccents: ['default', 'brand', 'gold'],
    modularSizes: ['small', 'normal', 'large'],
    modularWidgetIds: Object.keys(WIDGET_LABELS),
    exampleModular: {
      v: 1,
      name: 'My Custom Layout',
      base: 'modular',
      size: 100,
      modular: {
        gap: 'normal',
        widgets: [{ id: 'vitals', colSpan: 4, heightPreset: 'auto', visible: true }],
      },
    },
  };
}

function usage(): string {
  return [
    'Usage: bun run scripts/layout-tool.ts <command> [args]',
    '',
    'Commands:',
    `  validate [path ...]          Validate layout JSON file(s) or folder (default: ${DEFAULT_LAYOUTS_DIR})`,
    '  encode <file.json>           Encode a layout JSON file into an SRL1: share code',
    '  decode <code|file> [--out p] Decode an SRL1: code or JSON file to normalized JSON',
    '  list-builtins                List all built-in layout presets',
    '  schema                       Print valid preset schema, bases, widget IDs, and an example as JSON',
  ].join('\n');
}

function main(): void {
  const [, , cmd, ...args] = process.argv;

  try {
    if (!cmd || cmd === '--help' || cmd === '-h') {
      console.log(usage());
      return;
    }

    if (cmd === 'validate') {
      const targets = args.length > 0 ? args : [DEFAULT_LAYOUTS_DIR];
      const result = validateLayoutFiles(targets);
      if (result.checked === 0) {
        console.log(`No .json layout files found in ${targets.join(', ')}.`);
        return;
      }
      for (const line of result.summaries) console.log(line);
      for (const err of result.errors) console.error(`ERR ${err.file} — ${err.message}`);
      console.log(`Validated ${result.valid}/${result.checked} layout file(s).`);
      if (result.errors.length > 0) process.exit(1);
      return;
    }

    if (cmd === 'encode') {
      const file = args[0];
      if (!file) throw new Error('Missing file path for encode.');
      console.log(encodeLayoutFile(file));
      return;
    }

    if (cmd === 'decode') {
      const input = args[0];
      if (!input) throw new Error('Missing SRL1: code or file path for decode.');
      const outIdx = args.indexOf('--out');
      let outPath: string | undefined;
      if (outIdx >= 0) {
        outPath = args[outIdx + 1];
        if (!outPath) throw new Error('Missing output file path after --out.');
      }
      const { json, suggestedFile } = decodeLayoutInput(input);
      if (outPath) {
        const absOut = resolve(outPath);
        mkdirSync(dirname(absOut), { recursive: true });
        writeFileSync(absOut, `${json}\n`, 'utf8');
        console.log(`Wrote normalized layout to ${outPath} (suggested name: ${suggestedFile}).`);
      } else {
        console.log(json);
      }
      return;
    }

    if (cmd === 'list-builtins') {
      for (const p of BUILTIN_PRESETS) {
        console.log(`${p.id}\t${p.base}\t${p.size}%\t"${p.name}"\t${presetFileName(p)}`);
      }
      return;
    }

    if (cmd === 'schema') {
      console.log(JSON.stringify(buildLayoutSchemaSummary(), null, 2));
      return;
    }

    throw new Error(`Unknown command: ${cmd}\n\n${usage()}`);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

if (import.meta.main) {
  main();
}
