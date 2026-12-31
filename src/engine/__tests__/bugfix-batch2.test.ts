import { describe, expect, it, vi } from 'vitest';
import type { ResolvedActivity, ResolvedCharacterSheet } from '../../types/character';
import { planActivityRoll } from '../activity-roll';
import { checkCommandPermission, runCommands, type CommandHandlers } from '../command-api';
import { convertCsvToSidererollList, convertRawEntityToSidereroll } from '../content-converter';
import { detectFormat, runImportPipeline } from '../import-pipeline';
import { createWebRtcTransport } from '../live-transport';

describe('command-api mount permission & token resolution (03c1167)', () => {
  it('requires both riderId and mountId to belong to ownedTokenId in player mode', () => {
    const ctx = { liveRole: 'player' as const, ownedTokenId: 'pc-1' };
    expect(checkCommandPermission({ type: 'mount', riderId: 'pc-1', mountId: 'enemy-1' }, ctx).ok).toBe(false);
    expect(checkCommandPermission({ type: 'mount', riderId: 'other-1', mountId: 'pc-1' }, ctx).ok).toBe(false);
    expect(checkCommandPermission({ type: 'mount', riderId: 'pc-1', mountId: 'pc-1' }, ctx).ok).toBe(true);
  });

  it('resolves mountId through resolveTokenId before checking permissions', async () => {
    const mount = vi.fn();
    const handlers: CommandHandlers = {
      resolveTokenId: (q = '') => (q === 'Pony' ? 'enemy-pony' : q === 'Hero' ? 'pc-1' : q),
      roll: vi.fn(),
      log: vi.fn(),
      dash: vi.fn(),
      disengage: vi.fn(),
      dodge: vi.fn(),
      help: vi.fn(),
      hide: vi.fn(),
      utilize: vi.fn(),
      endTurn: vi.fn(),
      moveToken: vi.fn(),
      setElevation: vi.fn(),
      mount,
      dismount: vi.fn(),
      setMountControl: vi.fn(),
      holdBreath: vi.fn(),
      surfaceBreath: vi.fn(),
      toggleCondition: vi.fn(),
      adjustHp: vi.fn(),
      resolveRepeatSave: vi.fn(),
      setHouseRule: vi.fn(),
    };
    const res = await runCommands(
      [{ type: 'mount', riderId: 'Hero', mountId: 'Pony' }],
      handlers,
      { liveRole: 'player', ownedTokenId: 'pc-1' }
    );
    expect(res.ok).toBe(false);
    expect(mount).not.toHaveBeenCalled();
  });
});

describe('content-converter defensive guards (03c1167)', () => {
  it('slugifies unicode names and falls back to hash for symbol-only names', () => {
    const cafe = convertRawEntityToSidereroll({ name: 'Café Blade', category: 'weapon', dmg1: '1d6' }, 'weapon');
    expect(cafe?.id).toContain('cafe-blade');

    const symbols = convertRawEntityToSidereroll({ name: '!!!', category: 'gear' }, 'gear');
    expect(symbols?.id).toMatch(/-u[0-9a-z]+$/);
  });

  it('falls back invalid categories and avoids inventing 1d8 for weapons without damage dice', () => {
    const fallback = convertRawEntityToSidereroll({ name: 'Mystery Item', category: 'bogus_cat' }, 'gear');
    expect(fallback?.category).toBe('gear');

    const noDmgWeapon = convertRawEntityToSidereroll({ name: 'Wooden Stick', category: 'weapon' }, 'weapon');
    expect(noDmgWeapon?.activities).toEqual([]);
  });

  it('accepts finite numeric names and suffixes duplicate CSV entity IDs', () => {
    const numeric = convertRawEntityToSidereroll({ name: 42, category: 'gear' }, 'gear');
    expect(numeric?.name).toBe('42');

    const list = convertCsvToSidererollList('name,category\nTorch,gear\nTorch,gear\nTorch,gear', 'gear');
    expect(list.map((e) => e.id)).toEqual([
      'custom-gear-torch',
      'custom-gear-torch-2',
      'custom-gear-torch-3',
    ]);
  });
});

describe('import-pipeline CSV detection & bundle validation (03c1167)', () => {
  it('detects CSV with quoted commas in header without miscounting delimiters', () => {
    const csv = 'name,"notes, extra",category\n"Iron Sword","Sharp, steel",weapon';
    expect(detectFormat(csv)).toBe('csv');
  });

  it('rejects malformed backup characters missing id, name, items, or classes', () => {
    const bundle = JSON.stringify({
      app: 'dnd-forge',
      compendium: [],
      characters: [
        { id: 'c1', name: 'Bad Char' },
        { id: 'c2', name: 'Good Char', items: [], classes: [] },
      ],
    });
    const res = runImportPipeline(bundle, { name: 'backup.json' });
    expect(res.characters).toHaveLength(1);
    expect(res.characters[0]?.id).toBe('c2');
    expect(res.rejected.some((r) => /missing id, name, items, or classes/i.test(r.reason))).toBe(true);
  });
});

describe('activity-roll negative ability mod (03c1167)', () => {
  it('keeps negative abilityMod when attackAbility is omitted', () => {
    const sheet = {
      proficiencyBonus: { final: 3 },
      abilities: {
        str: { modifier: -2 },
        dex: { modifier: 0 },
        con: { modifier: 0 },
        int: { modifier: 0 },
        wis: { modifier: 0 },
        cha: { modifier: 0 },
      },
      critThreshold: 20,
      riders: [],
      rollConditions: [],
      classes: [],
      totalLevel: 5,
    } as unknown as ResolvedCharacterSheet;
    const activity = {
      id: 'act-1',
      name: 'Weak Swing',
      type: 'attack',
      activation: 'action',
      computedAttackBonus: 1,
      computedDamage: '1d4',
      computedSaveDc: null,
      range: '5 ft',
    } as unknown as ResolvedActivity;
    const plan = planActivityRoll(sheet, activity, {
      mode: 'normal',
      targeted: true,
      critRule: 'standard',
    });
    expect(plan.targetAttack?.abilityMod).toBe(-2);
  });
});

describe('live-transport restartIce guard (03c1167)', () => {
  it('does not throw when RTCPeerConnection.restartIce is unavailable', async () => {
    const fakePc = {
      iceGatheringState: 'complete',
      localDescription: { type: 'offer', sdp: 'v=0\r\n' },
      createOffer: vi.fn(async () => ({ type: 'offer' as const, sdp: 'v=0\r\n' })),
      setLocalDescription: vi.fn(async () => undefined),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      createDataChannel: vi.fn(() => ({
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        close: vi.fn(),
      })),
      close: vi.fn(),
    };
    const FakeCtor = function FakeRTCPeerConnection() {
      return fakePc;
    } as unknown as typeof RTCPeerConnection;

    const transport = createWebRtcTransport({ RTCPeerConnection: FakeCtor });
    const link = transport.createLink({
      onOpen: vi.fn(),
      onClose: vi.fn(),
      onMessage: vi.fn(),
      onState: vi.fn(),
    });
    const sdp = await link.restartIce?.();
    expect(sdp?.type).toBe('offer');
  });
});
