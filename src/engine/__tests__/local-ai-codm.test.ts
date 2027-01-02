// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_LOCAL_AI_CODM_CONFIG,
  DEFAULT_LOCAL_AI_ENDPOINT,
  LOCAL_AI_CODM_STORAGE_KEY,
  autoLinkBinderEntities,
  buildCoDmPrompt,
  readLocalAiCoDmConfig,
  requestLocalCoDmDraft,
  saveLocalAiCoDmConfig,
  validateLocalEndpointUrl,
} from '../local-ai-codm';
import type { CampaignEntry } from '../../types/campaign';

const makeLocalUrl = (host: string, port: number) => `http://${host}:${port}/v1`;
const makeRemoteUrl = (host: string) => `https://${host}/v1`;

function makeEntry(overrides: Partial<CampaignEntry>): CampaignEntry {
  return {
    id: overrides.id ?? 'e1',
    title: overrides.title ?? 'Redbrand Hideout',
    category: overrides.category ?? 'location',
    status: overrides.status ?? 'active',
    summary: overrides.summary ?? 'Beneath Tresendar Manor.',
    body: overrides.body ?? 'Secret cellar with ruffians.',
    tags: overrides.tags ?? [],
    updatedAt: overrides.updatedAt ?? '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('local-ai-codm', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('defaults to disabled and tolerates corrupt storage JSON', () => {
    expect(readLocalAiCoDmConfig()).toEqual(DEFAULT_LOCAL_AI_CODM_CONFIG);
    localStorage.setItem(LOCAL_AI_CODM_STORAGE_KEY, '{broken');
    expect(readLocalAiCoDmConfig().enabled).toBe(false);

    const customUrl = makeLocalUrl('127.0.0.1', 11440);
    saveLocalAiCoDmConfig({ enabled: true, baseUrl: customUrl, model: 'qwen3' });
    expect(readLocalAiCoDmConfig()).toEqual({
      enabled: true,
      baseUrl: customUrl,
      model: 'qwen3',
    });
  });

  it('allows localhost and private LAN endpoints while blocking cloud hosts', () => {
    expect(validateLocalEndpointUrl(`${DEFAULT_LOCAL_AI_ENDPOINT}/`).ok).toBe(true);
    expect(validateLocalEndpointUrl(makeLocalUrl('localhost', 11440)).ok).toBe(true);
    expect(validateLocalEndpointUrl(makeLocalUrl('192.168.1.50', 11434)).ok).toBe(true);
    expect(validateLocalEndpointUrl(makeLocalUrl('tabletop.lan', 11440)).ok).toBe(true);

    const cloud = validateLocalEndpointUrl(makeRemoteUrl('api.example.com'));
    expect(cloud.ok).toBe(false);
    if (!cloud.ok) expect(cloud.error).toContain('Blocked non-local host');

    expect(validateLocalEndpointUrl('javascript:alert(1)').ok).toBe(false);
  });

  it('grounds prompts with keyword-matched Binder entries and @Entity syntax', () => {
    const entries = [
      makeEntry({
        id: 'e1',
        title: 'Sildar Hallwinter',
        category: 'npc',
        summary: 'Lords Alliance knight',
        updatedAt: '2027-01-01T01:00:00.000Z',
      }),
      makeEntry({
        id: 'e2',
        title: 'Stonehill Inn',
        category: 'location',
        summary: 'Quiet tavern in Phandalin',
        updatedAt: '2027-01-01T02:00:00.000Z',
      }),
      makeEntry({
        id: 'e3',
        title: 'Goblin Ambush',
        category: 'quest',
        summary: 'Triboar Trail cart',
        updatedAt: '2027-01-01T03:00:00.000Z',
      }),
    ];

    const prompt = buildCoDmPrompt({
      kind: 'npc_dialogue',
      userPrompt: 'Sildar warns the party about the ambush',
      campaignName: 'Phandelver',
      entries,
      maxEntries: 2,
    });

    expect(prompt.usedEntryTitles).toEqual(['Goblin Ambush', 'Sildar Hallwinter']);
    expect(prompt.user).toContain('@[Sildar Hallwinter]');
    expect(prompt.user).toContain('@[Goblin Ambush]');
    expect(prompt.system).toContain('@[Multi Word Title]');
  });

  it('refuses requests when disabled or pointing to a cloud host, and parses OpenAI-compatible responses', async () => {
    await expect(
      requestLocalCoDmDraft({
        config: { ...DEFAULT_LOCAL_AI_CODM_CONFIG, enabled: false },
        kind: 'tavern_rumors',
      })
    ).rejects.toThrow(/turned off/i);

    await expect(
      requestLocalCoDmDraft({
        config: { enabled: true, baseUrl: makeRemoteUrl('api.example.com'), model: 'gpt-4' },
        kind: 'tavern_rumors',
      })
    ).rejects.toThrow(/Blocked non-local host/i);

    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          model: 'llama3.2',
          choices: [{ message: { content: '- Rumor at @[Stonehill Inn]: goblins spotted east.' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    ) as unknown as typeof fetch;

    const result = await requestLocalCoDmDraft({
      config: { enabled: true, baseUrl: DEFAULT_LOCAL_AI_ENDPOINT, model: 'llama3.2' },
      kind: 'tavern_rumors',
      campaignName: 'Phandelver',
      entries: [makeEntry({ title: 'Stonehill Inn' })],
      fetchImpl: mockFetch,
    });

    expect(result.text).toContain('@[Stonehill Inn]');
    expect(result.model).toBe('llama3.2');
    expect(result.usedEntryTitles).toEqual(['Stonehill Inn']);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('auto-links plain-text Binder titles without nesting or double-wrapping existing links', () => {
    const res = autoLinkBinderEntities(
      'Meet Elara at Sunken Keep Gate, not @Elara or @[Sunken Keep Gate] or [[Keep]].',
      [
        { title: 'Elara' },
        { title: 'Sunken Keep Gate' },
        { title: 'Keep' },
      ]
    );
    expect(res.text).toBe(
      'Meet @Elara at @[Sunken Keep Gate], not @Elara or @[Sunken Keep Gate] or [[Keep]].'
    );
    expect(res.linkedTitles).toEqual(['Elara', 'Sunken Keep Gate']);
  });

  it('handles null JSON and non-string content payloads without throwing TypeError', async () => {
    const nullFetch = vi.fn(async () =>
      new Response('null', { status: 200, headers: { 'Content-Type': 'application/json' } })
    ) as unknown as typeof fetch;

    await expect(
      requestLocalCoDmDraft({
        config: { enabled: true, baseUrl: DEFAULT_LOCAL_AI_ENDPOINT, model: 'llama3.2' },
        kind: 'tavern_rumors',
        fetchImpl: nullFetch,
      })
    ).rejects.toThrow(/invalid JSON/i);

    const partsFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: [{ type: 'text', text: 'A lantern flickers.' }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    ) as unknown as typeof fetch;

    const result = await requestLocalCoDmDraft({
      config: { enabled: true, baseUrl: DEFAULT_LOCAL_AI_ENDPOINT, model: 'llama3.2' },
      kind: 'location_scene',
      fetchImpl: partsFetch,
    });
    expect(result.text).toBe('A lantern flickers.');
  });
});
