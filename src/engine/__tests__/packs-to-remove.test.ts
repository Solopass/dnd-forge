import { describe, expect, it } from 'vitest';
import { packsToRemove } from '../campaign-packs';
import type { InstalledPack } from '../../types/pack';

const pack = (id: string, repo: string, managed?: boolean): InstalledPack => ({
  id,
  name: id,
  version: '1.0.0',
  repo,
  ref: '',
  installedAt: '2026-01-01T00:00:00.000Z',
  ...(managed ? { managedByCampaign: true } : {}),
});

describe('packsToRemove (the DM unlinked a pack)', () => {
  const sha = 'a'.repeat(40);

  it('lists table-installed packs the host no longer names, and nothing else', () => {
    const installed = [pack('a', 'Someone/alpha', true), pack('b', 'Someone/beta', true), pack('mine', 'Someone/mine')];
    expect(packsToRemove(installed, [{ owner: 'Someone', repo: 'beta', sha }]).map((p) => p.id)).toEqual(['a']);
  });

  it('never returns personal packs, even for an empty host list', () => {
    expect(packsToRemove([pack('mine', 'Someone/mine')], [])).toEqual([]);
    expect(packsToRemove([pack('a', 'Someone/alpha', true)], []).map((p) => p.id)).toEqual(['a']);
  });

  it('matches repos case-insensitively', () => {
    expect(packsToRemove([pack('a', 'someone/alpha', true)], [{ owner: 'SOMEONE', repo: 'Alpha', sha }])).toEqual([]);
  });
});
