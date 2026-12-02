// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { DndForgeDatabase, CURRENT_SCHEMA_VERSION } from '../db';
import { moveSourceTier, readStoredSourcePriority, saveSourcePriority } from '../source-priority';

describe('Dexie v3 -> v7 (Duplicates decisions + content fixes + packs)', () => {
  it('keeps every existing record and adds an empty dupDecisions table', async () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(7);
    const name = 'dnd-forge-local-db';
    await Dexie.delete(name);
    // an old install: schema version 3, with data
    const old = new Dexie(name);
    old.version(3).stores({
      characters: 'id, name, ruleset',
      compendium: 'id, name, category, source, ruleset, searchTokens',
      encounters: 'id, name',
      campaigns: 'id, name',
      scenes: 'id, name',
    });
    await old.open();
    await old.table('characters').put({ id: 'c1', name: 'Old Hero', ruleset: '2014' });
    await old.table('compendium').put({ id: 'e1', name: 'Old Spell', category: 'spell', source: 'Mine', ruleset: '2014', searchTokens: 'old spell' });
    old.close();

    const db = new DndForgeDatabase();
    await db.open();
    expect(db.verno).toBe(7);
    expect((await db.characters.get('c1'))?.name).toBe('Old Hero');
    expect((await db.compendium.get('e1'))?.name).toBe('Old Spell');
    expect(await db.dupDecisions.count()).toBe(0);
    await db.dupDecisions.put({ id: 'a|b', memberIds: ['a', 'b'], action: 'keep-both', decidedAt: 'now' });
    expect((await db.dupDecisions.get('a|b'))?.action).toBe('keep-both');
    expect(await db.packs.count()).toBe(0);
    db.close();
    await Dexie.delete(name);
  });
});

describe('Dexie v4 -> v7 (content fixes table, then packs)', () => {
  it('keeps every existing record (including duplicate decisions) and adds an empty contentFixes table', async () => {
    const name = 'dnd-forge-local-db';
    await Dexie.delete(name);
    const old = new Dexie(name);
    old.version(4).stores({
      characters: 'id, name, ruleset',
      compendium: 'id, name, category, source, ruleset, searchTokens',
      encounters: 'id, name',
      campaigns: 'id, name',
      scenes: 'id, name',
      dupDecisions: 'id',
    });
    await old.open();
    await old.table('characters').put({ id: 'c1', name: 'Old Hero', ruleset: '2014', items: [{ id: 'i1', name: '+1 Longsword' }] });
    await old.table('compendium').put({ id: 'e1', name: 'Old Spell', category: 'spell', source: 'Mine', ruleset: '2014', searchTokens: 'old spell' });
    await old.table('dupDecisions').put({ id: 'a|b', memberIds: ['a', 'b'], action: 'keep-both', decidedAt: 'then' });
    old.close();

    const db = new DndForgeDatabase();
    await db.open();
    expect(db.verno).toBe(7);
    expect((await db.characters.get('c1'))?.name).toBe('Old Hero');
    expect(((await db.characters.get('c1')) as unknown as { items: Array<{ name: string }> }).items[0]!.name).toBe('+1 Longsword');
    expect((await db.compendium.get('e1'))?.name).toBe('Old Spell');
    expect((await db.dupDecisions.get('a|b'))?.action).toBe('keep-both');
    expect(await db.contentFixes.count()).toBe(0);
    await db.contentFixes.put({
      id: 'fix-1', entityId: 'e1', baseSnapshotHash: 'h', patch: { range: '60 feet' }, note: 'typo', author: 'Player',
      status: 'proposed', createdAt: 'now', reviewedAt: null,
    });
    expect((await db.contentFixes.where('entityId').equals('e1').toArray()).length).toBe(1);
    expect((await db.contentFixes.where('status').equals('proposed').toArray()).length).toBe(1);
    db.close();
    await Dexie.delete(name);
  });
});

describe('Dexie v5 -> v7 (packs table + packId index, then game log)', () => {
  it('keeps every record, stamps legacy Free5e entries with the free5e pack and indexes packId', async () => {
    const name = 'dnd-forge-local-db';
    await Dexie.delete(name);
    const old = new Dexie(name);
    old.version(5).stores({
      characters: 'id, name, ruleset',
      compendium: 'id, name, category, source, ruleset, searchTokens',
      encounters: 'id, name',
      campaigns: 'id, name',
      scenes: 'id, name',
      dupDecisions: 'id',
      contentFixes: 'id, entityId, status',
    });
    await old.open();
    await old.table('characters').put({ id: 'c1', name: 'Old Hero', ruleset: '2014' });
    await old.table('compendium').bulkPut([
      { id: 'e1', name: 'Old Spell', category: 'spell', source: 'Mine', ruleset: '2014', searchTokens: 'old spell' },
      { id: 'free5e-spl-alarm', name: 'Alarm', category: 'spell', source: 'Free5e (Solopass/free5e)', ruleset: '2014', searchTokens: 'alarm' },
    ]);
    await old.table('dupDecisions').put({ id: 'a|b', memberIds: ['a', 'b'], action: 'keep-both', decidedAt: 'then' });
    await old.table('contentFixes').put({
      id: 'fix-1', entityId: 'e1', baseSnapshotHash: 'h', patch: { range: '60 feet' }, note: 'typo', author: 'Player',
      status: 'proposed', createdAt: 'now', reviewedAt: null,
    });
    old.close();

    const db = new DndForgeDatabase();
    await db.open();
    expect(db.verno).toBe(7);
    expect((await db.characters.get('c1'))?.name).toBe('Old Hero');
    expect((await db.compendium.get('e1'))?.name).toBe('Old Spell');
    expect((await db.compendium.get('e1'))?.packId).toBeUndefined();
    expect((await db.compendium.get('free5e-spl-alarm'))?.packId).toBe('free5e');
    expect((await db.dupDecisions.get('a|b'))?.action).toBe('keep-both');
    expect((await db.contentFixes.get('fix-1'))?.status).toBe('proposed');
    const packs = await db.packs.toArray();
    expect(packs.map((p) => p.id)).toEqual(['free5e']);
    expect(packs[0]?.repo).toBe('Solopass/free5e');
    expect((await db.compendium.where('packId').equals('free5e').toArray()).map((e) => e.id)).toEqual(['free5e-spl-alarm']);
    db.close();
    await Dexie.delete(name);
  });
});

describe('source priority setting', () => {
  it('defaults to Mine > SRD 2024 > SRD 2014 > Free5e, saves, reloads and repairs bad data', () => {
    localStorage.clear();
    expect(readStoredSourcePriority()).toEqual(['mine', 'srd2024', 'srd2014', 'free5e']);
    saveSourcePriority(moveSourceTier(readStoredSourcePriority(), 'free5e', -1));
    expect(readStoredSourcePriority()).toEqual(['mine', 'srd2024', 'free5e', 'srd2014']);
    localStorage.setItem('dnd-forge-source-priority', '{oops');
    expect(readStoredSourcePriority()).toEqual(['mine', 'srd2024', 'srd2014', 'free5e']);
    expect(moveSourceTier(['mine', 'srd2024'], 'mine', -1)).toEqual(['mine', 'srd2024']);
  });
});

describe('backup bundle includes packs', () => {
  it('exports installed packs and restores them (replace mode)', async () => {
    const { db, exportFullBundle, importBackupBundle, savePack } = await import('../db');
    await db.delete();
    await db.open();
    await savePack({ id: 'p1', name: 'Pack One', version: '1.0.0', repo: 'Someone/p1', ref: '', installedAt: 'now' });
    const bundle = await exportFullBundle();
    expect(bundle.packs?.map((p) => p.id)).toEqual(['p1']);
    await db.packs.clear();
    await importBackupBundle(JSON.parse(JSON.stringify(bundle)), 'replace');
    expect((await db.packs.get('p1'))?.name).toBe('Pack One');
    await db.delete();
  });
});

describe('Dexie v6 -> v7 (game log table)', () => {
  it('keeps every existing record and adds an empty, auto-numbered gameLog table', async () => {
    const name = 'dnd-forge-local-db';
    await Dexie.delete(name);
    const old = new Dexie(name);
    old.version(6).stores({
      characters: 'id, name, ruleset',
      compendium: 'id, name, category, source, ruleset, searchTokens, packId',
      encounters: 'id, name',
      campaigns: 'id, name',
      scenes: 'id, name',
      dupDecisions: 'id',
      contentFixes: 'id, entityId, status',
      packs: 'id',
    });
    await old.open();
    await old.table('characters').put({ id: 'c1', name: 'Old Hero', ruleset: '2014' });
    await old.table('campaigns').put({ id: 'camp1', name: 'Old Campaign' });
    await old.table('packs').put({ id: 'p1', name: 'Pack', version: '1', repo: 'a/b', ref: '', installedAt: 'then' });
    old.close();

    const db = new DndForgeDatabase();
    await db.open();
    expect(db.verno).toBe(7);
    expect((await db.characters.get('c1'))?.name).toBe('Old Hero');
    expect((await db.campaigns.get('camp1'))?.name).toBe('Old Campaign');
    expect((await db.packs.get('p1'))?.name).toBe('Pack');
    expect(await db.gameLog.count()).toBe(0);
    const a = await db.gameLog.add({ campaignId: 'camp1', timestamp: 1, kind: 'chat', senderId: 's', senderName: 'Ann', visibility: 'public', tone: 'info', text: 'hi' });
    const b = await db.gameLog.add({ campaignId: 'camp1', timestamp: 2, kind: 'chat', senderId: 's', senderName: 'Ann', visibility: 'public', tone: 'info', text: 'again' });
    expect(b).toBeGreaterThan(a);
    db.close();
    await Dexie.delete(name);
  });
});

describe('game log storage', () => {
  const ev = (campaignId: string, n: number) => ({
    campaignId,
    timestamp: n,
    kind: 'roll' as const,
    senderId: 's1',
    senderName: 'Ann',
    visibility: 'public' as const,
    tone: 'roll' as const,
    text: `line ${n}`,
  });

  it('appends in a batch, pages newest-first per campaign, and is exported and restored', async () => {
    const { db, appendGameLog, loadGameLog, exportFullBundle, importBackupBundle } = await import('../db');
    await db.delete();
    await db.open();
    await appendGameLog([ev('c1', 1), ev('c1', 2), ev('c2', 3), ev('c1', 4), ev('c1', 5)]);
    const last2 = await loadGameLog('c1', { limit: 2 });
    expect(last2.map((r) => r.text)).toEqual(['line 5', 'line 4']);
    const older = await loadGameLog('c1', { limit: 5, beforeSeq: last2[last2.length - 1]!.seq });
    expect(older.map((r) => r.text)).toEqual(['line 2', 'line 1']);

    const bundle = JSON.parse(JSON.stringify(await exportFullBundle()));
    expect(bundle.gameLog).toHaveLength(5);
    await importBackupBundle(bundle, 'replace');
    expect((await loadGameLog('c1', { limit: 10 })).map((r) => r.text)).toEqual(['line 5', 'line 4', 'line 2', 'line 1']);
    // merging the same backup again does not duplicate lines
    await importBackupBundle(bundle, 'merge');
    expect(await db.gameLog.count()).toBe(5);
    await db.delete();
  });

  it('is kept in slim backups', async () => {
    const { slimBundle } = await import('../../engine/backup-policy');
    const bundle = { compendium: [], gameLog: [ev('c1', 1)] };
    expect(slimBundle(bundle).gameLog).toHaveLength(1);
  });
});
