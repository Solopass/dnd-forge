// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchPackFromGitHub } from '../campaign-repo-sync';
import { applySpellLists, free5eSpellListClass, parseSpellListPage } from '../free5e-parser';
import { extractSrdSpellcasterClasses, spellOnClassList } from '../classes';
import { stubGitHub } from './fakeGithub';

const LIST_MD = [
  '### Testmage Spells',
  '<!-- a comment -->',
  '',
  '#### Cantrips (0 Level)',
  '',
  '- [Test Spark](#Test_Spark_test_spark) (concentration)',
  '- [Not A Real Spell](#Not_A_Real_Spell_x) <!-- previously "Other" -->',
  '',
  '#### 1st Level',
  '',
  '- [Test Spark](#Test_Spark_test_spark)',
].join('\n');

const SPELL_MD = [
  '[_metadata_:spell_name]:- "Test Spark"',
  '[_metadata_:level]:- "1"',
  '[_metadata_:school]:- "Evocation"',
  '',
  '#### Test Spark',
  '',
  '*1st-level evocation*',
  '',
  '**Casting Time:** 1 action',
  '',
  'A synthetic spark.',
].join('\n');

afterEach(() => vi.unstubAllGlobals());

describe('Free5e class spell lists', () => {
  it('parses spell names and class from a list page', () => {
    expect(free5eSpellListClass('en-US/Characters_Codex/06_Spellcasting/Spell_Lists/Testmage_Spells.md')).toBe('testmage');
    expect(parseSpellListPage(LIST_MD)).toEqual(['Test Spark', 'Not A Real Spell']);
  });

  it('applySpellLists sets classes by normalized name and reports unmatched names', () => {
    const spell = { id: 's', name: 'Test  Spark', category: 'spell' } as never;
    const res = applySpellLists([spell], { testmage: ['test spark', 'Ghost'] });
    expect(res.matched).toBe(1);
    expect(res.entities[0]).toMatchObject({ classes: ['testmage'] });
    expect(res.unmatched).toEqual(['testmage: Ghost']);
  });

  it('sync assigns classes so the spell is offered to that class', async () => {
    stubGitHub({
      'Solopass/free5e': {
        sha: 'a'.repeat(40),
        files: {
          'en-US/Characters_Codex/06_Spellcasting/Spell_Descriptions/T/Test_Spark.md': SPELL_MD,
          'en-US/Characters_Codex/06_Spellcasting/Spell_Lists/Testmage_Spells.md': LIST_MD,
        },
      },
    });
    const res = await fetchPackFromGitHub({ owner: 'Solopass', repo: 'free5e', branch: 'main' });
    const spell = res.entities.find((e) => e.name === 'Test Spark');
    expect(spell?.classes).toEqual(['testmage']);
    expect(res.warnings.join(' ')).toMatch(/1 spells assigned.*1 listed names matched no spell/);
    expect(spellOnClassList(spell!, new Set(['testmage']))).toBe(true);
    expect(spellOnClassList(spell!, extractSrdSpellcasterClasses(['Wizard']))).toBe(false);
  });
});

describe('catch-up for existing Free5e installs', () => {
  const stored = { id: 'free5e-spl-test-spark', name: 'Test Spark', category: 'spell', source: 'Free5e', ruleset: '2014', entries: ['x'], activities: [] } as never;

  it('returns only the spells whose classes changed, from the list pages alone', async () => {
    stubGitHub({
      'Solopass/free5e': {
        files: { 'en-US/Characters_Codex/06_Spellcasting/Spell_Lists/Testmage_Spells.md': LIST_MD },
      },
    });
    const { fetchFree5eSpellClassPatch } = await import('../campaign-repo-sync');
    const changed = await fetchFree5eSpellClassPatch([stored]);
    expect(changed?.map((e) => e.classes)).toEqual([['testmage']]);
    expect(await fetchFree5eSpellClassPatch(changed!)).toEqual([]);
  });

  it('returns null when offline so the caller retries later', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new Error('offline');
    });
    const { fetchFree5eSpellClassPatch } = await import('../campaign-repo-sync');
    expect(await fetchFree5eSpellClassPatch([stored])).toBeNull();
  });
});
