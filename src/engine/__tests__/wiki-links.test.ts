import { describe, expect, it } from 'vitest';
import { buildBacklinkIndex, parseWikiLinks, resolveWikiTarget } from '../wiki-links';

describe('wiki-links', () => {
  it('parses plain and aliased wiki links and skips empty or unmatched brackets', () => {
    const links = parseWikiLinks('Meet [[Captain Mara]] at [[Silverkeep|the Keep]], ignore [[]] and [[broken.');
    expect(links.map((l) => ({ target: l.target, label: l.label }))).toEqual([
      { target: 'Captain Mara', label: 'Captain Mara' },
      { target: 'Silverkeep', label: 'the Keep' },
    ]);
  });

  it('resolves targets case-insensitively and builds deduplicated backlink indices', () => {
    const notes = [
      { id: 'n1', title: 'Captain Mara', body: 'Guards [[Silverkeep]].' },
      { id: 'n2', title: 'Session 1', body: 'Talked to [[captain mara]] twice: [[Captain Mara|Mara]].' },
    ];
    expect(resolveWikiTarget('silverkeep', notes)).toBeUndefined();
    expect(resolveWikiTarget('CAPTAIN MARA', notes)?.id).toBe('n1');

    const backlinks = buildBacklinkIndex(notes);
    expect(backlinks.get('silverkeep')).toEqual(['n1']);
    expect(backlinks.get('captain mara')).toEqual(['n2']);
  });

  it('parses @Word and @[Multi Word] mentions while ignoring email addresses', () => {
    const links = parseWikiLinks(
      'Ping @Vael and @[Captain Mara] at user@example.com; see [[Silverkeep]].'
    );
    expect(links.map((l) => ({ target: l.target, label: l.label }))).toEqual([
      { target: 'Vael', label: 'Vael' },
      { target: 'Captain Mara', label: 'Captain Mara' },
      { target: 'Silverkeep', label: 'Silverkeep' },
    ]);

    const backlinks = buildBacklinkIndex([
      { id: 'n1', title: 'Captain Mara', body: 'Met @[Captain Mara] and [[Captain Mara]].' },
    ]);
    expect(backlinks.get('captain mara')).toEqual(['n1']);
  });
});
