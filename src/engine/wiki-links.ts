export interface WikiLinkToken {
  raw: string;
  target: string;
  label: string;
  start: number;
  end: number;
}

export interface WikiNoteRef {
  id: string;
  title: string;
  body: string;
}

const WIKI_LINK_RE = /\[\[([^\[\]]+?)\]\]/g;
const MENTION_BRACKET_RE = /(^|[\s([{"'])@\[([^\[\]]+?)\]/g;
const MENTION_WORD_RE = /(^|[\s([{"'])@([A-Za-z][A-Za-z0-9_-]*)/g;

/**
 * Extracts `[[Target]]`, `[[Target|Display Label]]`, `@[Multi Word]`, and `@SingleWord`
 * cross-link tokens from Markdown note text (ignoring email addresses like `user@example.com`).
 */
export function parseWikiLinks(text: string): WikiLinkToken[] {
  const out: WikiLinkToken[] = [];
  if (!text) return out;
  for (const match of text.matchAll(WIKI_LINK_RE)) {
    const raw = match[0];
    const inner = (match[1] ?? '').trim();
    if (!inner) continue;
    const pipeIdx = inner.indexOf('|');
    const target = (pipeIdx >= 0 ? inner.slice(0, pipeIdx) : inner).trim();
    const label = (pipeIdx >= 0 ? inner.slice(pipeIdx + 1) : target).trim();
    if (!target) continue;
    const start = match.index ?? 0;
    out.push({ raw, target, label: label || target, start, end: start + raw.length });
  }
  const overLap = (start: number, end: number) =>
    out.some((tok) => start < tok.end && end > tok.start);
  for (const match of text.matchAll(MENTION_BRACKET_RE)) {
    const lead = match[1] ?? '';
    const inner = (match[2] ?? '').trim();
    if (!inner) continue;
    const start = (match.index ?? 0) + lead.length;
    const raw = `@[${match[2]}]`;
    const end = start + raw.length;
    if (overLap(start, end)) continue;
    out.push({ raw, target: inner, label: inner, start, end });
  }
  for (const match of text.matchAll(MENTION_WORD_RE)) {
    const lead = match[1] ?? '';
    const word = (match[2] ?? '').trim();
    if (!word) continue;
    const start = (match.index ?? 0) + lead.length;
    const raw = `@${word}`;
    const end = start + raw.length;
    if (overLap(start, end)) continue;
    out.push({ raw, target: word, label: word, start, end });
  }
  return out.sort((a, b) => a.start - b.start);
}

export function normalizeWikiKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Resolves a wiki link target against a list of named entities or notes (case-insensitive). */
export function resolveWikiTarget<T extends { id: string; title: string }>(
  target: string,
  items: readonly T[]
): T | undefined {
  const key = normalizeWikiKey(target);
  if (!key) return undefined;
  return items.find((item) => normalizeWikiKey(item.title) === key);
}

/**
 * Builds a backlink index mapping each normalized note title to the note IDs
 * that reference it via `[[Wiki Links]]`.
 */
export function buildBacklinkIndex(notes: readonly WikiNoteRef[]): Map<string, string[]> {
  const index = new Map<string, string[]>();
  for (const note of notes) {
    const seenInNote = new Set<string>();
    for (const link of parseWikiLinks(note.body)) {
      const key = normalizeWikiKey(link.target);
      if (!key || seenInNote.has(key)) continue;
      seenInNote.add(key);
      const list = index.get(key) ?? [];
      list.push(note.id);
      index.set(key, list);
    }
  }
  return index;
}
