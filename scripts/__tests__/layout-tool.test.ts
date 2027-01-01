import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  decodeLayoutInput,
  encodeLayoutFile,
  validateLayoutFiles,
} from '../layout-tool';
import { BUILTIN_PRESETS, presetFileText, PRESET_CODE_PREFIX } from '../../src/engine/layout-preset';

describe('scripts/layout-tool', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'dnd-forge-layout-tool-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('validates good JSON presets and flags invalid ones', () => {
    const goodPath = join(dir, 'good.sidereroll-layout.json');
    const badPath = join(dir, 'bad.sidereroll-layout.json');
    writeFileSync(goodPath, presetFileText(BUILTIN_PRESETS[0]!), 'utf8');
    writeFileSync(badPath, JSON.stringify({ base: 'unknown', name: 'Bad' }), 'utf8');

    const res = validateLayoutFiles([dir]);
    expect(res.checked).toBe(2);
    expect(res.valid).toBe(1);
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0]?.file).toBe(badPath);
    expect(res.summaries[0]).toContain('Standard');
  });

  it('round-trips a layout JSON file through SRL1 encode and decode', () => {
    const sample = BUILTIN_PRESETS.find((p) => p.base === 'modular')!;
    const filePath = join(dir, 'sample.sidereroll-layout.json');
    writeFileSync(filePath, presetFileText(sample), 'utf8');

    const code = encodeLayoutFile(filePath);
    expect(code.startsWith(PRESET_CODE_PREFIX)).toBe(true);

    const decoded = decodeLayoutInput(code);
    expect(decoded.suggestedFile).toMatch(/\.sidereroll-layout\.json$/);
    const parsed = JSON.parse(decoded.json);
    expect(parsed.name).toBe(sample.name);
    expect(parsed.base).toBe('modular');
    expect(parsed.size).toBe(sample.size);
  });

  it('decodes from a file containing an SRL1 share code', () => {
    const sample = BUILTIN_PRESETS[0]!;
    const jsonPath = join(dir, 'classic.sidereroll-layout.json');
    writeFileSync(jsonPath, presetFileText(sample), 'utf8');
    const code = encodeLayoutFile(jsonPath);

    const codePath = join(dir, 'share.txt');
    writeFileSync(codePath, code, 'utf8');

    const decoded = decodeLayoutInput(codePath);
    expect(JSON.parse(decoded.json).base).toBe('classic');
  });

  it('exposes accurate schema metadata matching src/types/layout.ts', async () => {
    const { buildLayoutSchemaSummary } = await import('../layout-tool');
    const schema = buildLayoutSchemaSummary();
    expect(schema.modularGapValues).toEqual(['tight', 'normal', 'wide']);
    expect(schema.modularColSpans).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 12]);
    expect(schema.modularHeightPresets).toEqual(['auto', 'compact', 'tall']);
    expect(schema.modularAccents).toEqual(['default', 'brand', 'gold']);
    expect(schema.modularSizes).toEqual(['small', 'normal', 'large']);
    expect(Array.isArray(schema.modularWidgetIds)).toBe(true);
    expect((schema.modularWidgetIds as string[]).includes('vitals')).toBe(true);
  });

  it('rejects oversized files in encodeLayoutFile', () => {
    const bigPath = join(dir, 'big.sidereroll-layout.json');
    writeFileSync(bigPath, 'x'.repeat(33 * 1024), 'utf8');
    expect(() => encodeLayoutFile(bigPath)).toThrow(/exceeds/i);
  });
});
