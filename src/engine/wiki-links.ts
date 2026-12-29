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

/** Extracts `[[Target]]` and `[[Target|Display Label]]` tokens from Markdown note text. */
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
  return out;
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
