// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompendiumEntity } from '../../types/compendium';
import {
  ENCOUNTER_WAVES_KEY,
  WAVES_CHANGED_EVENT,
  popNextWave,
  readWaveQueue,
  resolvePresetMonsters,
  saveWaveQueue,
} from '../encounter-waves';

const makeMonster = (id: string, name: string): CompendiumEntity => ({
  id,
  name,
  source: 'SRD',
  ruleset: '2014',
  category: 'monster',
  entries: [],
  monsterMeta: { ac: 15, hp: 7, dexModifier: 2, cr: '1/4', size: 'small' },
  activities: [],
});

describe('encounter-waves storage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('persists, reads queued waves, and broadcasts WAVES_CHANGED_EVENT', () => {
    const spy = vi.fn();
    window.addEventListener(WAVES_CHANGED_EVENT, spy);
    const wave = {
      id: 'w-1',
      name: 'Ambush',
      items: [{ entityId: 'goblin', name: 'Goblin', count: 2 }],
    };
    saveWaveQueue([wave]);
    expect(readWaveQueue()).toEqual([wave]);
    expect(localStorage.getItem(ENCOUNTER_WAVES_KEY)).toContain('Ambush');
    expect(spy).toHaveBeenCalledTimes(1);
    window.removeEventListener(WAVES_CHANGED_EVENT, spy);
  });

  it('filters malformed entries from localStorage', () => {
    localStorage.setItem(
      ENCOUNTER_WAVES_KEY,
      JSON.stringify([
        null,
        { id: 123, name: 'bad', items: [] },
        { id: 'ok', name: 'Valid Wave', items: [{ entityId: 'g', name: 'Goblin', count: 1 }] },
      ])
    );
    expect(readWaveQueue()).toHaveLength(1);
    expect(readWaveQueue()[0]?.id).toBe('ok');
  });

  it('resolves monsters by id or case-insensitive name and clamps bad counts', () => {
    const monsters = [makeMonster('goblin-1', 'Goblin')];
    const byName = resolvePresetMonsters(
      { id: 'w-2', name: 'Name fallback', items: [{ entityId: 'missing', name: 'goblin', count: 3 }] },
      monsters
    );
    expect(byName).toHaveLength(3);
    expect(byName[0]?.id).toBe('goblin-1');

    const badCount = resolvePresetMonsters(
      { id: 'w-3', name: 'NaN count', items: [{ entityId: 'goblin-1', name: 'Goblin', count: Number.NaN }] },
      monsters
    );
    expect(badCount).toHaveLength(1);
  });

  it('popNextWave removes the head only when monsters resolve', () => {
    const monsters = [makeMonster('goblin', 'Goblin')];
    saveWaveQueue([
      { id: 'w-bad', name: 'Missing', items: [{ entityId: 'ghost-id', name: 'Nonexistent', count: 1 }] },
      { id: 'w-good', name: 'Backup', items: [{ entityId: 'goblin', name: 'Goblin', count: 2 }] },
    ]);

    const failed = popNextWave(monsters);
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.waveName).toBe('Missing');
    expect(readWaveQueue()).toHaveLength(2);

    saveWaveQueue([{ id: 'w-good', name: 'Backup', items: [{ entityId: 'goblin', name: 'Goblin', count: 2 }] }]);
    const ok = popNextWave(monsters);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.result.wave.name).toBe('Backup');
      expect(ok.result.monsters).toHaveLength(2);
      expect(ok.result.remaining).toHaveLength(0);
    }
    expect(readWaveQueue()).toHaveLength(0);
  });
});
