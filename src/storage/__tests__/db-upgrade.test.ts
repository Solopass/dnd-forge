// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { DndForgeDatabase, CURRENT_SCHEMA_VERSION } from '../db';
import { moveSourceTier, readStoredSourcePriority, saveSourcePriority } from '../source-priority';

describe('Dexie v3 -> v8 (Duplicates decisions + content fixes + packs)', () => {
  it('keeps every existing record and adds an empty dupDecisions table', async () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(8);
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
    expect(db.verno).toBe(8);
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

describe('Dexie v4 -> v8 (content fixes table, then packs)', () => {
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
    expect(db.verno).toBe(8);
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

describe('Dexie v5 -> v8 (packs table + packId index, then game log)', () => {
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
    expect(db.verno).toBe(8);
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

describe('Dexie v6 -> v8 (game log table)', () => {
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
    expect(db.verno).toBe(8);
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

describe('Dexie v7 -> v8 (replay tables)', () => {
  it('keeps every record and adds empty replayFrames and replayAssets tables', async () => {
    const name = 'dnd-forge-local-db';
    await Dexie.delete(name);
    const old = new Dexie(name);
    old.version(7).stores({
      characters: 'id, name, ruleset',
      compendium: 'id, name, category, source, ruleset, searchTokens, packId',
      encounters: 'id, name',
      campaigns: 'id, name',
      scenes: 'id, name',
      dupDecisions: 'id',
      contentFixes: 'id, entityId, status',
      packs: 'id',
      gameLog: '++seq, campaignId, [campaignId+timestamp]',
    });
    await old.open();
    await old.table('characters').put({ id: 'c1', name: 'Old Hero', ruleset: '2014' });
    await old.table('gameLog').add({ campaignId: 'camp1', timestamp: 5, kind: 'chat', senderId: 's', senderName: 'Ann', visibility: 'public', tone: 'info', text: 'old line' });
    old.close();

    const db = new DndForgeDatabase();
    await db.open();
    expect(db.verno).toBe(8);
    expect((await db.characters.get('c1'))?.name).toBe('Old Hero');
    expect((await db.gameLog.toArray())[0]?.text).toBe('old line');
    expect(await db.replayFrames.count()).toBe(0);
    expect(await db.replayAssets.count()).toBe(0);
    db.close();
    await Dexie.delete(name);
  });
});

describe('replay storage', () => {
  const frame = (sessionId: string, timestamp: number, data: object, kind: 'key' | 'diff' = 'diff') => ({ sessionId, campaignId: 'c1', timestamp, kind, data: data as never });

  it('appends frames, stores a picture once, loads in time order, deletes a session and cleans unused pictures', async () => {
    const { db, appendReplayFrames, loadReplayFrames, getReplayAssets, deleteReplaySession, countReplayFrames, lastReplayFrameTime, loadGameLogRange } = await import('../db');
    await db.delete();
    await db.open();
    await appendReplayFrames([frame('s1', 30, { id: 'e' }, 'key'), frame('s1', 10, { a: 1 }), frame('s2', 20, { map: 'asset:aaa' }, 'key')], { aaa: 'data:image/png;base64,AAA' });
    await appendReplayFrames([frame('s1', 40, { b: 1 })], { aaa: 'data:image/png;base64,AAA' });
    expect(await db.replayAssets.count()).toBe(1);
    expect((await loadReplayFrames('s1')).map((f) => f.timestamp)).toEqual([10, 30, 40]);
    expect(await countReplayFrames('s2')).toBe(1);
    expect(await lastReplayFrameTime('s1')).toBe(40);
    expect(await lastReplayFrameTime('none')).toBeNull();
    expect(Object.keys(await getReplayAssets(['aaa', 'zzz']))).toEqual(['aaa']);

    // s2 still uses the picture: deleting s1 keeps it; deleting s2 removes it
    expect(await deleteReplaySession('s1')).toEqual({ frames: 3, assets: 0 });
    expect(await db.replayAssets.count()).toBe(1);
    expect(await deleteReplaySession('s2')).toEqual({ frames: 1, assets: 1 });
    expect(await db.replayAssets.count()).toBe(0);

    await db.gameLog.bulkAdd([
      { campaignId: 'c1', timestamp: 5, kind: 'chat', senderId: 's', senderName: 'A', visibility: 'public', tone: 'info', text: 'a' },
      { campaignId: 'c1', timestamp: 15, kind: 'chat', senderId: 's', senderName: 'A', visibility: 'public', tone: 'info', text: 'b' },
      { campaignId: 'c2', timestamp: 15, kind: 'chat', senderId: 's', senderName: 'A', visibility: 'public', tone: 'info', text: 'other' },
    ]);
    expect((await loadGameLogRange('c1', 10, 20)).map((r) => r.text)).toEqual(['b']);
    await db.delete();
  });

  it('is in backups by default, can be left out, and a backup without replays does not wipe them on replace', async () => {
    const { db, appendReplayFrames, exportFullBundle, importBackupBundle } = await import('../db');
    await db.delete();
    await db.open();
    await appendReplayFrames([frame('s1', 10, { id: 'e' }, 'key')], { aaa: 'data:image/png;base64,AAA' });
    const full = JSON.parse(JSON.stringify(await exportFullBundle()));
    expect(full.replayFrames).toHaveLength(1);
    expect(full.replayAssets).toHaveLength(1);
    const lean = JSON.parse(JSON.stringify(await exportFullBundle({ includeReplays: false })));
    expect(lean.replayFrames).toBeUndefined();
    expect(lean.replayAssets).toBeUndefined();

    await importBackupBundle(lean, 'replace');
    expect(await db.replayFrames.count()).toBe(1);
    await importBackupBundle(full, 'merge');
    expect(await db.replayFrames.count()).toBe(1);
    await importBackupBundle(full, 'replace');
    expect(await db.replayFrames.count()).toBe(1);
    expect(await db.replayAssets.count()).toBe(1);
    await db.delete();
  });

  it('rejects invalid or newer backup bundles before replace and reports skipped record types', async () => {
    const { db, CURRENT_SCHEMA_VERSION, exportFullBundle, importBackupBundle } = await import('../db');
    await db.delete();
    await db.open();
    await db.characters.put({ id: 'keep-me', name: 'Keeper', ruleset: '2024', items: [] } as never);

    await expect(importBackupBundle({ app: 'other', schemaVersion: CURRENT_SCHEMA_VERSION, characters: [] }, 'replace')).rejects.toThrow(/dnd-forge/);
    await expect(importBackupBundle({ app: 'dnd-forge', schemaVersion: CURRENT_SCHEMA_VERSION + 1, characters: [] }, 'replace')).rejects.toThrow(/Unsupported/);
    await expect(importBackupBundle({ app: 'dnd-forge', schemaVersion: 0, characters: [] }, 'replace')).rejects.toThrow(/schemaVersion/);
    expect(await db.characters.count()).toBe(1);

    const bundle = JSON.parse(JSON.stringify(await exportFullBundle())) as Record<string, unknown>;
    bundle.compendium = [null];
    bundle.encounters = ['bad'];
    bundle.campaigns = [{}];
    bundle.scenes = [123];
    bundle.dupDecisions = [{ id: 'd1' }];
    bundle.contentFixes = [{ id: 'f1' }];
    bundle.packs = [{ id: 'p1' }];
    bundle.gameLog = [{ text: 'missing fields' }];
    bundle.replayFrames = [{ sessionId: 's1' }];
    bundle.replayAssets = [{ hash: 'h1' }];
    const res = await importBackupBundle(bundle, 'merge');
    expect(res.warnings.length).toBeGreaterThanOrEqual(10);
    await db.delete();
  });

  it('marks data changed when adoptEntityIds updates records', async () => {
    const { db, adoptEntityIds } = await import('../db');
    const { pendingChangeSince, resetChangeTracker } = await import('../change-tracker');
    await db.delete();
    await db.open();
    resetChangeTracker();
    await db.contentFixes.put({ id: 'fix-1', entityId: 'old-1', patch: { name: 'New' }, status: 'approved', updatedAt: 'x' } as never);
    const done = await adoptEntityIds(new Map([['old-1', 'new-1']]));
    expect(done.fixes).toBe(1);
    expect(pendingChangeSince()).not.toBeNull();
    await db.delete();
  });

  it('keeps assets referenced by concurrent frame appends when deleting a session', async () => {
    const { db, appendReplayFrames, deleteReplaySession, getReplayAssets } = await import('../db');
    await db.delete();
    await db.open();
    await appendReplayFrames([frame('s1', 10, { map: 'asset:shared' }, 'key')], { shared: 'data:image/png;base64,SHARED' });
    await Promise.all([
      deleteReplaySession('s1'),
      appendReplayFrames([frame('s2', 20, { map: 'asset:shared' }, 'key')], { shared: 'data:image/png;base64,SHARED' }),
    ]);
    const assets = await getReplayAssets(['shared']);
    expect(assets.shared).toBe('data:image/png;base64,SHARED');
    await db.delete();
  });

  it('refuses replace when characters has only malformed entries and keeps replays when replayFrames is empty/invalid', async () => {
    const { db, CURRENT_SCHEMA_VERSION, appendReplayFrames, importBackupBundle } = await import('../db');
    await db.delete();
    await db.open();
    await db.characters.put({ id: 'keep-me', name: 'Keeper', ruleset: '2024', items: [] } as never);
    await appendReplayFrames([frame('s1', 10, { id: 'e' }, 'key')], { aaa: 'data:image/png;base64,AAA' });

    await expect(
      importBackupBundle({ app: 'dnd-forge', schemaVersion: CURRENT_SCHEMA_VERSION, characters: [{}] }, 'replace')
    ).rejects.toThrow(/no valid characters/i);
    expect(await db.characters.count()).toBe(1);

    await importBackupBundle(
      {
        app: 'dnd-forge',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        characters: [{ id: 'c2', name: 'New Hero', ruleset: '2024', items: [] }],
        replayFrames: [],
        replayAssets: [{ hash: 'bad' }],
      },
      'replace'
    );
    expect(await db.characters.get('c2')).toBeDefined();
    expect(await db.replayFrames.count()).toBe(1);
    expect(await db.replayAssets.count()).toBe(1);
    await db.delete();
  });

  it('preserves timestamp ordering when merging gameLog rows', async () => {
    const { db, CURRENT_SCHEMA_VERSION, appendGameLog, loadGameLog, importBackupBundle } = await import('../db');
    await db.delete();
    await db.open();
    const row = (timestamp: number, text: string) => ({
      campaignId: 'c1',
      timestamp,
      kind: 'chat' as const,
      senderId: 's1',
      senderName: 'Ann',
      visibility: 'public' as const,
      tone: 'info' as const,
      text,
    });
    await appendGameLog([row(10, 't10'), row(30, 't30')]);
    await importBackupBundle(
      {
        app: 'dnd-forge',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        characters: [],
        gameLog: [row(20, 't20'), row(5, 't05'), row(40, 't40')],
      },
      'merge'
    );
    const ordered = await loadGameLog('c1', { limit: 10 });
    expect(ordered.map((r) => r.text)).toEqual(['t40', 't30', 't20', 't10', 't05']);
    await db.delete();
  });

  it('adoptEntityIds guards missing items, matches only numeric suffixes, and preserves existing dupDecisions', async () => {
    const { db, adoptEntityIds } = await import('../db');
    const { nearGroupId } = await import('../../engine/compendium-dedupe');
    await db.delete();
    await db.open();
    await db.characters.bulkPut([
      { id: 'c-no-items', name: 'Broken', ruleset: '2024' } as never,
      {
        id: 'c-with-items',
        name: 'Mage',
        ruleset: '2024',
        items: [{ id: 'x-fire-1700000000000' }, { id: 'x-fire-bolt-123' }],
      } as never,
    ]);
    const oldGroup = nearGroupId(['x-fire', 'other']);
    const targetGroup = nearGroupId(['new-fire', 'other']);
    await db.dupDecisions.bulkPut([
      { id: oldGroup, memberIds: ['x-fire', 'other'], action: 'keep-both', decidedAt: 'old' },
      { id: targetGroup, memberIds: ['new-fire', 'other'], action: 'keep-one', decidedAt: 'new' },
    ]);

    const done = await adoptEntityIds(new Map([['x-fire', 'new-fire']]));
    expect(done.characterItems).toBe(1);
    const mage = (await db.characters.get('c-with-items')) as unknown as { items: Array<{ id: string }> };
    expect(mage.items.map((i) => i.id)).toEqual(['new-fire-1700000000000', 'x-fire-bolt-123']);
    // existing target decision is preserved, not overwritten
    expect((await db.dupDecisions.get(targetGroup))?.action).toBe('keep-one');
    expect(await db.dupDecisions.get(oldGroup)).toBeUndefined();
    await db.delete();
  });

  it('replace mode preserves optional tables omitted from older backups and clears explicit empty arrays', async () => {
    const { db, CURRENT_SCHEMA_VERSION, appendGameLog, savePack, importBackupBundle } = await import('../db');
    await db.delete();
    await db.open();
    await db.campaigns.put({ id: 'camp-keep', name: 'Keeper Campaign' } as never);
    await db.scenes.put({ id: 'scene-keep', name: 'Keeper Scene' } as never);
    await db.dupDecisions.put({ id: 'a|b', memberIds: ['a', 'b'], action: 'keep-both', decidedAt: 'now' });
    await db.contentFixes.put({
      id: 'fix-keep', entityId: 'e1', baseSnapshotHash: 'h', patch: { range: '30 ft' }, note: 'n', author: 'A',
      status: 'approved', createdAt: 'now', reviewedAt: 'now',
    });
    await savePack({ id: 'pack-keep', name: 'Keep Pack', version: '1.0.0', repo: 'a/b', ref: '', installedAt: 'now' });
    await appendGameLog([
      { campaignId: 'camp-keep', timestamp: 1, kind: 'chat', senderId: 's1', senderName: 'Ann', visibility: 'public', tone: 'info', text: 'kept' },
    ]);

    // Older backup omits optional tables entirely -> existing local tables survive
    await importBackupBundle(
      { app: 'dnd-forge', schemaVersion: CURRENT_SCHEMA_VERSION, characters: [{ id: 'c1', name: 'Hero', ruleset: '2024', items: [] }] },
      'replace'
    );
    expect(await db.campaigns.get('camp-keep')).toBeDefined();
    expect(await db.scenes.get('scene-keep')).toBeDefined();
    expect(await db.dupDecisions.get('a|b')).toBeDefined();
    expect(await db.contentFixes.get('fix-keep')).toBeDefined();
    expect(await db.packs.get('pack-keep')).toBeDefined();
    expect(await db.gameLog.count()).toBe(1);

    // Explicit empty array clears that table
    await importBackupBundle(
      {
        app: 'dnd-forge',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        characters: [{ id: 'c1', name: 'Hero', ruleset: '2024', items: [] }],
        gameLog: [],
      },
      'replace'
    );
    expect(await db.gameLog.count()).toBe(0);
    expect(await db.campaigns.get('camp-keep')).toBeDefined();
    await db.delete();
  });

  it('replace mode preserves replayAssets when replayFrames are restored without replayAssets', async () => {
    const { db, CURRENT_SCHEMA_VERSION, appendReplayFrames, importBackupBundle } = await import('../db');
    await db.delete();
    await db.open();
    await appendReplayFrames([frame('s1', 10, { map: 'asset:aaa' }, 'key')], { aaa: 'data:image/png;base64,AAA' });

    await importBackupBundle(
      {
        app: 'dnd-forge',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        characters: [],
        replayFrames: [frame('s2', 20, { map: 'asset:aaa' }, 'key')],
      },
      'replace'
    );
    expect((await db.replayFrames.toArray()).map((f) => f.sessionId)).toEqual(['s2']);
    expect((await db.replayAssets.get('aaa'))?.dataUrl).toBe('data:image/png;base64,AAA');
    await db.delete();
  });

  it('merge mode keeps gameLog events that share text/timestamp/sender but differ in kind or visibility', async () => {
    const { db, CURRENT_SCHEMA_VERSION, appendGameLog, importBackupBundle } = await import('../db');
    await db.delete();
    await db.open();
    const base = { campaignId: 'c1', timestamp: 100, senderId: 's1', senderName: 'Ann', tone: 'info' as const, text: 'same' };
    await appendGameLog([{ ...base, kind: 'chat', visibility: 'public' }]);

    await importBackupBundle(
      {
        app: 'dnd-forge',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        characters: [],
        gameLog: [
          { ...base, kind: 'chat', visibility: 'public' }, // exact duplicate -> skipped
          { ...base, kind: 'chat', visibility: 'dm' }, // different visibility -> kept
          { ...base, kind: 'system', visibility: 'public' }, // different kind -> kept
        ],
      },
      'merge'
    );
    const rows = await db.gameLog.toArray();
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => `${r.kind}:${r.visibility}`)).toEqual(['chat:public', 'chat:dm', 'system:public']);
    await db.delete();
  });
});
