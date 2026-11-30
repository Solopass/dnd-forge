// @ts-nocheck - uses Node fs/os/path and the Bun content script, which the app tsconfig has no types for
// @vitest-environment jsdom
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applyFixFileToPackFiles, patchPackFiles } from '../pack-patch';

const manifest = '{\n  "format": "dnd-forge-pack@1",\n  "id": "synth",\n  "name": "Synth Pack",\n  "version": "1.0.0",\n  "content": ["items/*", "spells/*"]\n}\n';
const rope = { id: 'synth-rope', name: 'Rope', category: 'gear', entries: ['Hempen rope.'], activities: [] };
const lamp = { name: 'Lamp', category: 'gear', entries: ['A lamp.'], activities: [] };
const spark = { name: 'Spark', category: 'spell', spellLevel: 1, entries: ['A spark.'], activities: [{ id: 'a1', name: 'Cast', type: 'attack', actionEconomy: 'action', damageFormula: '1d6' }] };
const files = () => ({
  'pack.json': manifest,
  'items/rope.json': `${JSON.stringify(rope, null, 2)}\n`,
  'items/misc.json': `${JSON.stringify([lamp, { ...lamp, name: 'Torch' }], null, '\t')}`,
  'spells/spark.json': `${JSON.stringify(spark, null, 2).replace(/\n/g, '\r\n')}\r\n`,
});

describe('patchPackFiles', () => {
  it('patches single-entity and array files, keeping each file\'s own formatting', async () => {
    const res = await patchPackFiles(files(), {
      'synth-rope': { weight: 10 },
      'synth:torch': { weight: 1 },
      'synth:spark': { classes: ['wizard'], 'activities.a1.damageFormula': '2d6' },
    });
    expect(res.rejected).toEqual([]);
    expect(res.applied).toHaveLength(3);
    const rope2 = res.changedFiles['items/rope.json'];
    expect(JSON.parse(rope2)).toMatchObject({ weight: 10 });
    expect(rope2.endsWith('}\n')).toBe(true);
    expect(rope2).toContain('\n  "name"'); // 2 spaces
    const misc = res.changedFiles['items/misc.json'];
    expect(misc).toContain('\n\t{'); // tabs kept
    expect(misc.endsWith('\n')).toBe(false); // no final newline kept
    const parsed = JSON.parse(misc);
    expect(parsed[0].weight).toBeUndefined();
    expect(parsed[1]).toMatchObject({ name: 'Torch', weight: 1 });
    const sp = res.changedFiles['spells/spark.json'];
    expect(sp).toContain('\r\n'); // CRLF kept
    expect(JSON.parse(sp)).toMatchObject({ classes: ['wizard'], activities: [{ damageFormula: '2d6' }] });
    expect(res.scoreAfter).toBeGreaterThanOrEqual(res.scoreBefore);
  });

  it('rejects bad ids, paths and values with a reason and leaves those files alone', async () => {
    const res = await patchPackFiles(files(), {
      nope: { weight: 1 },
      'synth-rope': { id: 'other' },
      'synth:lamp': { weight: 'heavy' },
      'synth:spark': { 'activities.zzz.damageFormula': '1d4' },
    });
    expect(res.applied).toEqual([]);
    expect(res.changedFiles).toEqual({});
    expect(res.rejected.map((r) => r.id).sort()).toEqual(['nope', 'synth-rope', 'synth:lamp', 'synth:spark']);
    expect(res.rejected.find((r) => r.id === 'synth:lamp').reason).toMatch(/dropped on import/);
  });

  it('merges spellLists into pack.json without duplicating', async () => {
    const f = { ...files(), 'pack.json': manifest.replace('"id": "synth",', '"id": "synth",\n  "spellLists": { "bard": ["Spark"] },') };
    const res = await patchPackFiles(f, { spellLists: { Bard: ['spark', 'Lamp Light'], artificer: ['Spark'] } });
    expect(res.rejected).toEqual([]);
    expect(JSON.parse(res.changedFiles['pack.json']).spellLists).toEqual({ bard: ['Spark', 'Lamp Light'], artificer: ['Spark'] });
  });
});

describe('applyFixFileToPackFiles', () => {
  it('uses approved fixes for this pack only', async () => {
    const fixFile = {
      fixes: [
        { entityId: 'synth-rope', status: 'approved', createdAt: '2026-01-01', patch: { weight: 5 } },
        { entityId: 'synth-rope', status: 'approved', createdAt: '2026-01-02', patch: { weight: 6 } },
        { entityId: 'synth:lamp', status: 'proposed', createdAt: '2026-01-01', patch: { weight: 1 } },
        { entityId: 'other:thing', status: 'approved', createdAt: '2026-01-01', patch: { weight: 1 } },
      ],
    };
    const res = await applyFixFileToPackFiles(files(), fixFile);
    expect([res.fixesUsed, res.notApproved, res.otherPack]).toEqual([2, 1, 1]);
    expect(JSON.parse(res.changedFiles['items/rope.json']).weight).toBe(6);
    expect(Object.keys(res.changedFiles)).toEqual(['items/rope.json']);
  });
});

describe('content:gaps and content:patch CLI functions', () => {
  const dirs: string[] = [];
  afterEach(() => dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
  const tmpPack = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-patch-'));
    dirs.push(dir);
    for (const [f, text] of Object.entries(files())) {
      fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      fs.writeFileSync(path.join(dir, f), text);
    }
    return dir;
  };
  const tool = async () => await import(/* @vite-ignore */ path.join(process.cwd(), 'scripts', 'content-tool.ts'));

  it('gaps output is capped and lists id | category | name | code', async () => {
    const dir = tmpPack();
    const t = await tool();
    const res = await t.runPackGaps(dir, { limit: 2 });
    expect(res.lines.length).toBe(4); // header, 2 rows, "N more"
    expect(res.lines[0]).toMatch(/^Gaps in synth: \d+/);
    expect(res.lines[1].split(' | ').length).toBeGreaterThanOrEqual(5);
    expect(res.lines[3]).toMatch(/more/);
    const only = await t.runPackGaps(dir, { codes: ['item-no-weight'], limit: 0 });
    expect(only.rows.map((r) => r.id).sort()).toEqual(['synth-rope', 'synth:lamp', 'synth:torch']);
  });

  it('dry-run writes nothing; a real run writes and the summary is short', async () => {
    const dir = tmpPack();
    const patchFile = path.join(dir, '..', `p-${path.basename(dir)}.json`);
    dirs.push(patchFile);
    fs.writeFileSync(patchFile, JSON.stringify({ 'synth-rope': { weight: 10 }, bad: { weight: 1 } }));
    const before = fs.readFileSync(path.join(dir, 'items', 'rope.json'), 'utf8');
    const t = await tool();
    const dry = await t.runPackPatch(dir, patchFile, true);
    expect(fs.readFileSync(path.join(dir, 'items', 'rope.json'), 'utf8')).toBe(before);
    expect(dry.lines.length).toBeLessThanOrEqual(10);
    expect(dry.lines[0]).toMatch(/^Dry run: would apply 1, rejected 1/);
    const real = await t.runPackPatch(dir, patchFile, false);
    expect(real.lines[0]).toMatch(/^Applied 1, rejected 1/);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'items', 'rope.json'), 'utf8')).weight).toBe(10);
  });
});
