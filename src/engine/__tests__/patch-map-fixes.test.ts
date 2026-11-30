import { describe, expect, it } from 'vitest';
import type { CompendiumEntity } from '../../types/compendium';
import { applyFixes, isPatchablePath, patchMapToFixes } from '../content-fixes';

const rope: CompendiumEntity = { id: 'p:rope', name: 'Rope', source: 'T', ruleset: '2014', category: 'gear', entries: ['Rope.'], activities: [] };

describe('patch map as reviewable fixes', () => {
  it('turns a patch map into proposed fixes that apply like any fix once approved', () => {
    const { fixes, skipped } = patchMapToFixes({ 'p:rope': { weight: 10, name: 'Rope' }, 'p:gone': { weight: 1 }, spellLists: {} }, [rope]);
    expect(fixes).toHaveLength(1);
    expect(fixes[0]).toMatchObject({ entityId: 'p:rope', status: 'proposed', patch: { weight: 10 } });
    expect(skipped).toHaveLength(2);
    const approved = { ...fixes[0]!, status: 'approved' as const };
    expect(applyFixes(rope, [approved]).weight).toBe(10);
  });

  it('knows which paths are patchable', () => {
    expect(['weight', 'monsterMeta.cr', 'activities.a1.damageFormula'].every(isPatchablePath)).toBe(true);
    expect(['id', 'quantity', 'packId', 'activities.a1', 'a.b'].some(isPatchablePath)).toBe(false);
  });
});
