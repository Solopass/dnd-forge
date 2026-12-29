import type { CombatLogEntry } from '../types/combat';

export interface SessionRecapStats {
  totalEntries: number;
  maxRound: number;
  crits: string[];
  fumbles: string[];
  downed: string[];
  xpNotes: string[];
  lootNotes: string[];
  highlights: string[];
}

export function extractSessionRecapStats(entries: readonly CombatLogEntry[]): SessionRecapStats {
  const stats: SessionRecapStats = {
    totalEntries: entries.length,
    maxRound: 0,
    crits: [],
    fumbles: [],
    downed: [],
    xpNotes: [],
    lootNotes: [],
    highlights: [],
  };

  for (const entry of entries) {
    if (entry.round > stats.maxRound) stats.maxRound = entry.round;
    const msg = entry.message.trim();
    if (!msg) continue;

    if (entry.severity === 'crit') stats.crits.push(msg);
    else if (entry.severity === 'fumble') stats.fumbles.push(msg);

    if (/\b(defeated|killed|slain|drops? to 0|unconscious|is dead|fell)\b/i.test(msg)) {
      stats.downed.push(msg);
    }
    if (/\b\d+\s*xp\b/i.test(msg)) {
      stats.xpNotes.push(msg);
    }
    if (/\b(\d+\s*(?:gp|sp|cp|ep|pp)|loot|treasure|found|claimed)\b/i.test(msg)) {
      stats.lootNotes.push(msg);
    }
    if (entry.severity === 'warning' || entry.severity === 'crit') {
      stats.highlights.push(msg);
    }
  }

  return stats;
}

/**
 * Formats a session's combat/game log into a clean Markdown recap ready to paste
 * into the Campaign Binder or share with players.
 */
export function buildSessionRecapMarkdown(
  title: string,
  entries: readonly CombatLogEntry[],
  notes?: string
): string {
  const stats = extractSessionRecapStats(entries);
  const lines: string[] = [`# ${title.trim() || 'Session Recap'}`, ''];

  lines.push(`- **Rounds recorded:** ${stats.maxRound}`);
  lines.push(`- **Log events:** ${stats.totalEntries}`);
  lines.push(`- **Crits / Fumbles:** ${stats.crits.length} / ${stats.fumbles.length}`);
  lines.push('');

  const addSection = (heading: string, items: readonly string[], limit = 12) => {
    if (items.length === 0) return;
    lines.push(`## ${heading}`);
    for (const item of items.slice(0, limit)) lines.push(`- ${item}`);
    if (items.length > limit) lines.push(`- *(${items.length - limit} more omitted)*`);
    lines.push('');
  };

  addSection('Downed & Defeated', stats.downed);
  addSection('Critical Hits', stats.crits);
  addSection('Natural 1s & Fumbles', stats.fumbles);
  addSection('Loot & Rewards', stats.lootNotes);
  addSection('XP Awarded', stats.xpNotes);

  if (notes?.trim()) {
    lines.push('## DM Notes');
    lines.push(notes.trim());
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}
