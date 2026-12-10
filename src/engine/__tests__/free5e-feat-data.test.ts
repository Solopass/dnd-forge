import { describe, expect, it } from 'vitest';
import { applyFree5eFeatData, FREE5E_FEAT_DATA } from '../free5e-feat-data';
import { parseFree5eFeatMarkdown } from '../free5e-parser';
import { sanitizeEntity } from '../import-normalize';
import { MODIFIER_TARGETS } from '../content-vocabulary';

const WORDS: Record<number, string> = { 1: 'one', 2: 'two', 3: 'three', 5: 'five', 10: 'ten', 20: 'twenty' };
const mentions = (text: string, n: number): boolean => new RegExp(`(^|[^0-9])${n}([^0-9]|$)`).test(text) || (WORDS[n] !== undefined && new RegExp(`\\b${WORDS[n]}\\b`, 'i').test(text));

describe('Free5e feat table', () => {
  it('every number in a row is in its snippet', () => {
    for (const [id, row] of Object.entries(FREE5E_FEAT_DATA)) {
      expect(id).toMatch(/^free5e-feat-[a-z0-9-]+$/);
      expect(row.snippet.length, id).toBeGreaterThan(10);
      expect(row.snippet.length, id).toBeLessThan(400);
      const inc = row.feat?.abilityIncrease;
      if (inc) {
        expect(mentions(row.snippet, inc.points), `${id} points`).toBe(true);
        if (/maximum of/.test(row.snippet)) expect(mentions(row.snippet, inc.cap), `${id} cap`).toBe(true);
      }
      for (const m of row.modifiers ?? []) {
        expect(mentions(row.snippet, m.value), `${id} modifier ${m.target}`).toBe(true);
        expect(MODIFIER_TARGETS as readonly string[]).toContain(m.target);
      }
      const sp = row.feat?.grants?.spells;
      if (sp) {
        expect(mentions(row.snippet, sp.cantrips), `${id} cantrips`).toBe(true);
        expect(/1st-level/.test(row.snippet) && sp.level1 === 1, `${id} level 1 spell`).toBe(true);
      }
      if (row.feat?.repeatable) expect(row.snippet).toMatch(/multiple times/);
    }
  });

  it('the ids are the ones the Free5e importer gives', () => {
    expect(parseFree5eFeatMarkdown('### Destiny’s Call\n- text')?.id).toBe('free5e-feat-destiny-s-call');
    expect(parseFree5eFeatMarkdown('### Mystical Talent\n- text')?.id).toBe('free5e-feat-mystical-talent');
    expect(parseFree5eFeatMarkdown('### Hardy Adventurer\n- text')?.id).toBe('free5e-feat-hardy-adventurer');
  });

  it('applies to a parsed page and survives cleaning; other entries are untouched', () => {
    const page = parseFree5eFeatMarkdown('### Empathic\n**Prerequisite:**\nWisdom 13 or higher\n- Your Wisdom or Charisma score increases by 1, to a maximum of 20.')!;
    // the sync order: the pipeline cleans the page (reads the Prerequisite line), then the table is applied
    const cleaned = sanitizeEntity(page as unknown as Record<string, unknown>, { idPrefix: 'x' } as never);
    if (!cleaned.ok) throw new Error(cleaned.reason);
    const done = applyFree5eFeatData(cleaned.entity);
    const res = sanitizeEntity(done as unknown as Record<string, unknown>, { idPrefix: 'x' } as never);
    if (!res.ok) throw new Error(res.reason);
    expect(res.entity.feat).toMatchObject({ type: 'general', prerequisite: { abilities: { anyOf: [{ ability: 'wis', min: 13 }] } }, abilityIncrease: { points: 1, from: ['wis', 'cha'], cap: 20 } });
    const speed = applyFree5eFeatData({ ...page, id: 'free5e-feat-skirmisher', name: 'Skirmisher' });
    expect(speed.modifiers).toEqual([{ target: 'speed.walk', value: 10 }]);
    const other = { ...page, id: 'free5e-feat-unknown' };
    expect(applyFree5eFeatData(other)).toBe(other);
  });
});
