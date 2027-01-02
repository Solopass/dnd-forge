import type { CampaignEntry } from '../types/campaign';

export const LOCAL_AI_CODM_STORAGE_KEY = 'dnd-forge-local-ai-codm';

export type CoDmPromptKind = 'npc_dialogue' | 'tavern_rumors' | 'encounter_twist' | 'location_scene';

export interface LocalAiCoDmConfig {
  enabled: boolean;
  baseUrl: string;
  model: string;
}

const DEFAULT_PROTOCOL = 'http:';
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 11434;

export const DEFAULT_LOCAL_AI_ENDPOINT = `${DEFAULT_PROTOCOL}//${DEFAULT_HOST}:${DEFAULT_PORT}/v1`;

export const DEFAULT_LOCAL_AI_CODM_CONFIG: LocalAiCoDmConfig = {
  enabled: false,
  baseUrl: DEFAULT_LOCAL_AI_ENDPOINT,
  model: 'llama3.2',
};

export function readLocalAiCoDmConfig(): LocalAiCoDmConfig {
  try {
    const raw = localStorage.getItem(LOCAL_AI_CODM_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LOCAL_AI_CODM_CONFIG };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_LOCAL_AI_CODM_CONFIG };
    const rec = parsed as Record<string, unknown>;
    return {
      enabled: rec.enabled === true,
      baseUrl:
        typeof rec.baseUrl === 'string' && rec.baseUrl.trim()
          ? rec.baseUrl.trim()
          : DEFAULT_LOCAL_AI_CODM_CONFIG.baseUrl,
      model:
        typeof rec.model === 'string' && rec.model.trim()
          ? rec.model.trim()
          : DEFAULT_LOCAL_AI_CODM_CONFIG.model,
    };
  } catch {
    return { ...DEFAULT_LOCAL_AI_CODM_CONFIG };
  }
}

export function saveLocalAiCoDmConfig(config: LocalAiCoDmConfig): void {
  try {
    localStorage.setItem(LOCAL_AI_CODM_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // best effort in restricted storage environments
  }
}

/**
 * Validates that an endpoint URL targets localhost or a private LAN host (RFC-1918 / `.local` / `.lan`).
 * Enforces the zero-cloud / zero-telemetry Local AI Co-DM guarantee.
 */
export function validateLocalEndpointUrl(rawUrl: string): { ok: true; normalizedUrl: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return { ok: false, error: `Enter a local OpenAI-compatible endpoint URL (for example ${DEFAULT_LOCAL_AI_ENDPOINT}).` };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Endpoint URL is not a valid URL.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Endpoint URL must use http or https.' };
  }
  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  const isLanSuffix = host.endsWith('.lan') || host.endsWith('.local');
  const isPrivateIpv4 =
    /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(host);

  if (!isLoopback && !isLanSuffix && !isPrivateIpv4) {
    return {
      ok: false,
      error: `Blocked non-local host "${host}". Local AI Co-DM only connects to localhost or private LAN endpoints.`,
    };
  }
  return { ok: true, normalizedUrl: trimmed };
}

const KIND_INSTRUCTIONS: Record<CoDmPromptKind, string> = {
  npc_dialogue:
    'Draft 3–4 short lines of in-character NPC dialogue, a quick vocal/mannerism cue, and 1 secret or leverage hook the DM can drop at the table.',
  tavern_rumors:
    'Draft 3 concise tavern rumors (2 true or half-true, 1 misleading) tied to the campaign world, each 1–2 sentences long.',
  encounter_twist:
    'Draft a tactical mid-combat twist (environment shift, reinforcement angle, or unexpected parley option) that keeps the fight dynamic without breaking 5e pacing.',
  location_scene:
    'Draft a vivid 3-sentence read-aloud box covering sight, sound, and smell, followed by 2 interactive details players can investigate.',
};

function tokenizeQuery(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);
}

/**
 * Builds a compact, Binder-grounded prompt for a local LLM.
 * Prioritizes Binder entries whose title/summary/body match the user's focus prompt,
 * then falls back to the most recently updated entries (max 6 entries total).
 */
export function buildCoDmPrompt(params: {
  kind: CoDmPromptKind;
  userPrompt?: string;
  campaignName?: string;
  entries?: readonly CampaignEntry[];
  maxEntries?: number;
}): {
  system: string;
  user: string;
  usedEntryTitles: string[];
} {
  const maxEntries = Math.max(0, Math.min(12, params.maxEntries ?? 6));
  const focus = (params.userPrompt ?? '').trim();
  const tokens = tokenizeQuery(focus);

  const scored = [...(params.entries ?? [])].map((entry) => {
    const haystack = `${entry.title} ${entry.summary ?? ''} ${entry.body ?? ''} ${(entry.tags ?? []).join(' ')}`.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (entry.title.toLowerCase().includes(tok)) score += 4;
      else if (haystack.includes(tok)) score += 1;
    }
    return { entry, score };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return String(b.entry.updatedAt ?? '').localeCompare(String(a.entry.updatedAt ?? ''));
  });

  const selected = scored.slice(0, maxEntries).map((s) => s.entry);
  const usedEntryTitles = selected.map((e) => e.title);

  const binderBlock =
    selected.length > 0
      ? selected
          .map((e) => {
            const snippet = (e.summary || e.body || '').replace(/\s+/g, ' ').trim().slice(0, 220);
            const mention = /\s/.test(e.title) ? `@[${e.title}]` : `@${e.title}`;
            return `- ${mention} (${e.category}): ${snippet || 'No summary yet.'}`;
          })
          .join('\n')
      : '(No campaign binder entries yet.)';

  const system = [
    'You are a concise tabletop D&D 5e Co-DM running locally for the Dungeon Master.',
    'Keep output immediately usable at the table (under 180 words, punchy bullet points or short read-aloud text).',
    'When referencing an existing campaign entry, use its exact @Title or @[Multi Word Title] mention so the app auto-links it.',
  ].join(' ');

  const user = [
    params.campaignName ? `Campaign: ${params.campaignName}` : 'Campaign: Active Table',
    `Task: ${KIND_INSTRUCTIONS[params.kind]}`,
    focus ? `DM Focus: ${focus}` : null,
    `Relevant Campaign Binder Entries:\n${binderBlock}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return { system, user, usedEntryTitles };
}

export interface LocalCoDmDraftResult {
  text: string;
  model: string;
  usedEntryTitles: string[];
}

export async function requestLocalCoDmDraft(params: {
  config: LocalAiCoDmConfig;
  kind: CoDmPromptKind;
  userPrompt?: string;
  campaignName?: string;
  entries?: readonly CampaignEntry[];
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<LocalCoDmDraftResult> {
  if (!params.config.enabled) {
    throw new Error('Local AI Co-DM is turned off. Enable it first to send a local request.');
  }
  const check = validateLocalEndpointUrl(params.config.baseUrl);
  if (!check.ok) {
    throw new Error(check.error);
  }
  const model = params.config.model.trim() || DEFAULT_LOCAL_AI_CODM_CONFIG.model;
  const prompt = buildCoDmPrompt({
    kind: params.kind,
    userPrompt: params.userPrompt,
    campaignName: params.campaignName,
    entries: params.entries,
  });

  const endpoint = check.normalizedUrl.endsWith('/chat/completions')
    ? check.normalizedUrl
    : `${check.normalizedUrl}/chat/completions`;
  const doFetch = params.fetchImpl ?? fetch;

  let response: Response;
  try {
    response = await doFetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: prompt.system },
          { role: 'user', content: prompt.user },
        ],
        temperature: 0.7,
        max_tokens: 450,
      }),
      signal: params.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Local AI request cancelled.');
    }
    throw new Error(
      `Could not reach ${endpoint}. Ensure your local server (Ollama / llama.cpp) is running and allows browser CORS.`
    );
  }

  if (!response.ok) {
    throw new Error(`Local AI server returned HTTP ${response.status} (${response.statusText || 'error'}).`);
  }

  let rawData: unknown;
  try {
    rawData = await response.json();
  } catch {
    throw new Error('Local AI server returned invalid JSON.');
  }
  if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
    throw new Error('Local AI server returned invalid JSON.');
  }
  const data = rawData as {
    choices?: Array<{ message?: { content?: unknown }; text?: unknown }>;
    message?: { content?: unknown };
    model?: unknown;
  };
  const rawContent =
    data.choices?.[0]?.message?.content ??
    data.choices?.[0]?.text ??
    data.message?.content ??
    '';
  const content =
    typeof rawContent === 'string'
      ? rawContent
      : Array.isArray(rawContent)
        ? rawContent
            .map((part) => (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : ''))
            .join('')
        : '';
  const text = content.trim();
  if (!text) {
    throw new Error('Local AI server returned an empty response.');
  }

  return {
    text,
    model: typeof data.model === 'string' && data.model.trim() ? data.model.trim() : model,
    usedEntryTitles: prompt.usedEntryTitles,
  };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Wraps unlinked plain-text mentions of Campaign Binder entry titles with `@Title` or `@[Multi Word Title]`
 * so they become clickable inline wiki links in the Binder. Existing `[[...]]`, `@[...]`, and `@Word` tokens
 * are preserved untouched.
 */
export function autoLinkBinderEntities(
  text: string,
  entries: readonly Pick<CampaignEntry, 'title'>[]
): { text: string; linkedTitles: string[] } {
  if (!text || entries.length === 0) return { text, linkedTitles: [] };

  const titles = [...new Set(entries.map((e) => e.title.trim()).filter((t) => t.length >= 3))].sort(
    (a, b) => b.length - a.length
  );
  if (titles.length === 0) return { text, linkedTitles: [] };

  const canonicalByLower = new Map<string, string>();
  for (const title of titles) {
    const key = title.toLowerCase();
    if (!canonicalByLower.has(key)) canonicalByLower.set(key, title);
  }

  // Single-pass alternation: longest titles match first, so shorter titles never nest inside longer ones.
  const titleAlternation = titles.map(escapeRegExp).join('|');
  const titleRe = new RegExp(`(^|[^\\w@\\[])(${titleAlternation})(?![\\w\\]])`, 'gi');

  // Split text into protected link/mention spans and plain-text spans.
  const protectedRe = /(\[\[[^\[\]]+?\]\]|@\[[^\[\]]+?\]|@[A-Za-z][A-Za-z0-9_-]*)/g;
  const linked = new Set<string>();
  const parts = text.split(protectedRe);

  const rewritten = parts.map((part, idx) => {
    // Odd indices are captured protected tokens; leave them untouched.
    if (idx % 2 === 1) return part;
    return part.replace(titleRe, (full, lead: string, matched: string) => {
      const canonical = canonicalByLower.get(matched.toLowerCase());
      if (!canonical) return full;
      const mention = /\s/.test(canonical) ? `@[${canonical}]` : `@${canonical}`;
      linked.add(canonical);
      return `${lead}${mention}`;
    });
  });

  return {
    text: rewritten.join(''),
    linkedTitles: [...linked],
  };
}
