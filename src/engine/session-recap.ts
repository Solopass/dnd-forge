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
  maxDamageHit: number | null;
  topCritActor: string | null;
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
    maxDamageHit: null,
    topCritActor: null,
  };
  const critCounts = new Map<string, number>();

  for (const entry of entries) {
    if (entry.round > stats.maxRound) stats.maxRound = entry.round;
    const msg = entry.message.trim();
    if (!msg) continue;

    if (entry.severity === 'crit') {
      stats.crits.push(msg);
      const actorMatch = msg.match(/^([A-Z][\w' -]{0,27}?)\s+(?:scored|rolled|critically hits?|crit|hits?|dealt)\b/);
      if (actorMatch?.[1]) {
        const actor = actorMatch[1].trim();
        critCounts.set(actor, (critCounts.get(actor) ?? 0) + 1);
      }
    } else if (entry.severity === 'fumble') {
      stats.fumbles.push(msg);
    }

    const dmgMatch = msg.match(/\b(\d+)\s+(?:[a-z]+\s+)?damage\b/i);
    if (dmgMatch?.[1]) {
      const dmg = Number.parseInt(dmgMatch[1], 10);
      if (Number.isFinite(dmg) && (stats.maxDamageHit === null || dmg > stats.maxDamageHit)) {
        stats.maxDamageHit = dmg;
      }
    }

    if (/\b(defeated|killed|slain|drops? to 0|dropped to 0|is dead)\b|\b(?<!no longer )unconscious\b|\bfell (?:unconscious|at 0|to 0)\b/i.test(msg)) {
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

  let bestActor: string | null = null;
  let bestCount = 0;
  for (const [actor, count] of critCounts.entries()) {
    if (count > bestCount) {
      bestActor = actor;
      bestCount = count;
    }
  }
  stats.topCritActor = bestActor;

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
    for (const item of items.slice(0, limit)) lines.push(`- ${item.replace(/\r?\n+/g, ' ').trim()}`);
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

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface TavernGazetteOptions {
  campaignName?: string;
  dateLabel?: string;
  weather?: string;
  notes?: string;
}

/**
 * Generates a self-contained, printable "Tavern Gazette" broadsheet HTML document
 * summarizing a session's combat/game log. All user strings are HTML-escaped.
 */
export function buildTavernGazetteHtml(
  title: string,
  entries: readonly CombatLogEntry[],
  options: TavernGazetteOptions = {}
): string {
  const stats = extractSessionRecapStats(entries);
  const masthead = escapeHtml(options.campaignName?.trim() || 'The Forge Chronicle');
  const headline = escapeHtml(title.trim() || 'Tales from the Last Watch');
  const metaParts = [
    options.dateLabel?.trim() || 'Latest Dispatch',
    options.weather?.trim() ? `Weather: ${options.weather.trim()}` : '',
    `Rounds: ${stats.maxRound}`,
    `Events: ${stats.totalEntries}`,
  ].filter(Boolean);

  const renderSection = (heading: string, items: readonly string[], limit = 10) => {
    if (items.length === 0) return '';
    const lis = items
      .slice(0, limit)
      .map((item) => `<li>${escapeHtml(item)}</li>`)
      .join('');
    const more = items.length > limit ? `<li class="more">+${items.length - limit} more entries recorded</li>` : '';
    return `<section><h2>${escapeHtml(heading)}</h2><ul>${lis}${more}</ul></section>`;
  };

  const notesHtml = options.notes?.trim()
    ? `<section class="notes"><h2>From the Chronicler's Desk</h2><p>${escapeHtml(options.notes.trim()).replace(/\n/g, '<br>')}</p></section>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${headline} — ${masthead}</title>
<style>
  body { font-family: Georgia, "Times New Roman", serif; background: #f6efe2; color: #241b14; margin: 0; padding: 32px; }
  .sheet { max-width: 780px; margin: 0 auto; background: #fffaf0; border: 2px solid #5c4028; padding: 28px 34px; box-shadow: 0 8px 24px rgba(0,0,0,0.08); }
  header { text-align: center; border-bottom: 3px double #5c4028; padding-bottom: 12px; margin-bottom: 18px; }
  .masthead { font-size: 0.9rem; letter-spacing: 0.22em; text-transform: uppercase; color: #6b4b2e; }
  h1 { margin: 6px 0 8px; font-size: 2rem; line-height: 1.15; }
  .meta { font-size: 0.85rem; color: #5c4a38; }
  .stats { display: flex; justify-content: center; gap: 24px; margin: 14px 0 20px; padding: 8px 0; border-top: 1px solid #c9b79c; border-bottom: 1px solid #c9b79c; font-size: 0.92rem; }
  .cols { columns: 2; column-gap: 28px; }
  section { break-inside: avoid; margin-bottom: 18px; }
  h2 { font-size: 1.05rem; text-transform: uppercase; letter-spacing: 0.08em; border-bottom: 1px solid #b59f82; padding-bottom: 3px; margin: 0 0 8px; color: #4a321e; }
  ul { margin: 0; padding-left: 18px; font-size: 0.92rem; line-height: 1.45; }
  li { margin-bottom: 4px; }
  li.more { font-style: italic; color: #6e5a44; }
  .notes { column-span: all; border-top: 1px solid #c9b79c; padding-top: 12px; }
  @media print { body { background: #fff; padding: 0; } .sheet { border: none; box-shadow: none; } }
</style>
</head>
<body>
  <article class="sheet">
    <header>
      <div class="masthead">${masthead}</div>
      <h1>${headline}</h1>
      <div class="meta">${escapeHtml(metaParts.join(' · '))}</div>
    </header>
    <div class="stats">
      <span><strong>${stats.crits.length}</strong> Critical Hits</span>
      <span><strong>${stats.fumbles.length}</strong> Natural 1s</span>
      <span><strong>${stats.downed.length}</strong> Fallen / Defeated</span>
      <span><strong>${stats.lootNotes.length}</strong> Spoils Noted</span>
      ${stats.maxDamageHit !== null ? `<span><strong>${stats.maxDamageHit}</strong> Biggest Hit</span>` : ''}
      ${stats.topCritActor ? `<span>MVP Crits: <strong>${escapeHtml(stats.topCritActor)}</strong></span>` : ''}
    </div>
    <div class="cols">
      ${renderSection('Downed & Defeated', stats.downed)}
      ${renderSection('Heroic Strikes (Crits)', stats.crits)}
      ${renderSection('Ill Omens (Natural 1s)', stats.fumbles)}
      ${renderSection('Loot & Coin', stats.lootNotes)}
      ${renderSection('Experience Gained', stats.xpNotes)}
    </div>
    ${notesHtml}
  </article>
</body>
</html>`;
}

export function openTavernGazettePrint(html: string): boolean {
  if (typeof window === 'undefined') return false;
  // 'noopener,noreferrer' makes window.open('', '_blank', ...) return null in modern browsers.
  const win = window.open('', '_blank');
  if (!win) return false;
  win.opener = null;
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  window.setTimeout(() => {
    try {
      win.print();
    } catch {
      // user can still print manually from the opened tab
    }
  }, 150);
  return true;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Wraps plain-text occurrences of known Campaign Binder titles in @Entity or
 * @[Multi Word] mention syntax so saved session chronicles populate backlinks.
 * Leaves headings, existing @mentions, and [[wiki links]] untouched.
 */
export function autoLinkBinderEntities(text: string, titles: readonly string[]): string {
  const unique = Array.from(
    new Set(
      titles
        .map((t) => t.trim())
        .filter((t) => t.length >= 3)
    )
  ).sort((a, b) => b.length - a.length);

  if (!text || unique.length === 0) return text;

  const lines = text.split('\n');
  return lines
    .map((line) => {
      if (line.trimStart().startsWith('#')) return line;
      let out = line;
      for (const title of unique) {
        const mention = /\s/.test(title) ? `@[${title}]` : `@${title}`;
        const pattern = new RegExp(`(?<![@\\w\\[])\\b${escapeRegExp(title)}\\b(?![\\w\\]])`, 'g');
        // Split around already-formed @[...] or [[...]] tokens so we don't double-wrap.
        const segments = out.split(/(@\[[^\]]+\]|\[\[[^\]]+\]\])/g);
        out = segments
          .map((seg) => (seg.startsWith('@[') || seg.startsWith('[[') ? seg : seg.replace(pattern, () => mention)))
          .join('');
      }
      return out;
    })
    .join('\n');
}
