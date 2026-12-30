import { describe, expect, it } from 'vitest';
import {
  autoLinkBinderEntities,
  buildSessionRecapMarkdown,
  buildTavernGazetteHtml,
  extractSessionRecapStats,
} from '../session-recap';
import type { CombatLogEntry } from '../../types/combat';

const sampleLog: CombatLogEntry[] = [
  { id: '1', round: 1, timestamp: 1, message: 'Lyra scored a critical hit on Goblin for 18 damage!', severity: 'crit' },
  { id: '2', round: 1, timestamp: 2, message: 'Goblin is defeated.', severity: 'info' },
  { id: '3', round: 2, timestamp: 3, message: 'Bram rolled a natural 1.', severity: 'fumble' },
  { id: '4', round: 2, timestamp: 4, message: 'Party claimed 50 gp from the chest.', severity: 'info' },
  { id: '5', round: 2, timestamp: 5, message: 'Awarded 100 XP to the party.', severity: 'info' },
];

describe('session-recap', () => {
  it('extracts structured stats from combat log entries', () => {
    const stats = extractSessionRecapStats(sampleLog);
    expect(stats.totalEntries).toBe(5);
    expect(stats.maxRound).toBe(2);
    expect(stats.crits).toHaveLength(1);
    expect(stats.fumbles).toHaveLength(1);
    expect(stats.downed).toHaveLength(1);
    expect(stats.lootNotes).toHaveLength(1);
    expect(stats.xpNotes).toHaveLength(1);
  });

  it('builds a clean Markdown recap including optional DM notes', () => {
    const md = buildSessionRecapMarkdown('Session 4: Goblin Ambush', sampleLog, 'Cliffhanger at the bridge.');
    expect(md).toContain('# Session 4: Goblin Ambush');
    expect(md).toContain('**Rounds recorded:** 2');
    expect(md).toContain('## Critical Hits');
    expect(md).toContain('## Loot & Rewards');
    expect(md).toContain('## XP Awarded');
    expect(md).toContain('Cliffhanger at the bridge.');
  });

  it('builds a printable HTML tavern gazette and escapes untrusted text', () => {
    const html = buildTavernGazetteHtml('<script>alert(1)</script> Watch', sampleLog, {
      campaignName: 'Ashen Vale',
      weather: 'Rain',
      notes: 'Meet at the &Inn.',
    });
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('Ashen Vale');
    expect(html).toContain('Weather: Rain');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; Watch');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('Meet at the &amp;Inn.');
    expect(html).toContain('Heroic Strikes (Crits)');
    expect(html).toContain('<strong>18</strong> Biggest Hit');
    expect(html).toContain('MVP Crits: <strong>Lyra</strong>');
  });

  it('auto-links known binder entities without touching headings or existing mentions', () => {
    const md = '# Lyra and Harbor Tavern\n- Lyra met Captain Vane at Harbor Tavern.\n- Already @Lyra and @[Harbor Tavern].';
    const linked = autoLinkBinderEntities(md, ['Lyra', 'Harbor Tavern', 'Captain Vane', 'Al']);
    expect(linked).toBe(
      '# Lyra and Harbor Tavern\n- @Lyra met @[Captain Vane] at @[Harbor Tavern].\n- Already @Lyra and @[Harbor Tavern].'
    );
  });
});
