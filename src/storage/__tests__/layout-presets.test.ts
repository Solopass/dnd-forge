// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { cleanPreset, type LayoutPreset } from '../../engine/layout-preset';
import { BUILTIN_LAYOUT_PRESETS, SAVED_LAYOUTS_STORAGE_KEY } from '../../engine/layout-engine';
import { PRESETS_KEY, readPresets, writePresets } from '../layout-presets';
import { exportFullBundle, importBackupBundle, db } from '../db';

const mk = (name: string): LayoutPreset => cleanPreset({ name, base: 'classic' })!;

beforeEach(async () => {
  localStorage.clear();
  await db.delete();
  await db.open();
});

describe('layout presets storage', () => {
  it('migrates old saved layouts once and keeps the old key', () => {
    localStorage.setItem(SAVED_LAYOUTS_STORAGE_KEY, JSON.stringify([{ ...BUILTIN_LAYOUT_PRESETS[1]!, id: 'layout-user-a', name: 'Old A' }]));
    const first = readPresets();
    expect(first.map((p) => [p.name, p.base])).toEqual([['Old A', 'modular']]);
    expect(localStorage.getItem(SAVED_LAYOUTS_STORAGE_KEY)).not.toBeNull();
    expect(readPresets()).toHaveLength(1); // not added a second time
    expect(JSON.parse(localStorage.getItem(PRESETS_KEY)!)).toHaveLength(1);
  });

  it('drops damaged entries and caps at 30', () => {
    localStorage.setItem(SAVED_LAYOUTS_STORAGE_KEY, '[]');
    localStorage.setItem(PRESETS_KEY, JSON.stringify([...Array.from({ length: 40 }, (_, i) => ({ id: `a${i}`, name: `n${i}`, base: 'classic' })), 'junk', { base: 'x' }]));
    expect(readPresets()).toHaveLength(30);
  });

  it('active layout key is never touched by reading presets', () => {
    localStorage.setItem('dnd-forge-active-layout', '{"id":"mine"}');
    readPresets();
    expect(localStorage.getItem('dnd-forge-active-layout')).toBe('{"id":"mine"}');
  });
});

describe('layout presets in backups', () => {
  it('export carries the presets; replace restore brings them back', async () => {
    writePresets([mk('One'), mk('Two')]);
    const bundle = await exportFullBundle();
    expect(bundle.layoutPresets).toHaveLength(2);
    localStorage.removeItem(PRESETS_KEY);
    localStorage.setItem('sidereroll-layout-presets-migrated', '1');
    await importBackupBundle(JSON.parse(JSON.stringify(bundle)), 'replace');
    expect(readPresets().map((p) => p.name).sort()).toEqual(['One', 'Two']);
  });

  it('a bundle without the key leaves local presets alone (replace and merge)', async () => {
    writePresets([mk('Keep')]);
    const bundle = JSON.parse(JSON.stringify(await exportFullBundle())) as Record<string, unknown>;
    delete bundle.layoutPresets;
    await importBackupBundle(bundle, 'replace');
    await importBackupBundle(bundle, 'merge');
    expect(readPresets().map((p) => p.name)).toEqual(['Keep']);
  });

  it('merge adds missing presets only; hostile entries are cleaned', async () => {
    const mine = mk('Mine');
    writePresets([mine]);
    const bundle = JSON.parse(JSON.stringify(await exportFullBundle())) as { layoutPresets: unknown[] };
    bundle.layoutPresets = [mine, { id: 'x1', name: '<b>New</b>', base: 'unified', columns: { leftWidth: 99999 } }, 'junk'];
    await importBackupBundle(bundle, 'merge');
    const list = readPresets();
    expect(list).toHaveLength(2);
    expect(list.find((p) => p.id === 'x1')!.name).not.toContain('<');
    expect(list.find((p) => p.id === 'x1')!.columns!.leftWidth).toBe(560);
  });
});
