import { FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { pickImage } from '../../lib/image-upload';
import { buildBacklinkIndex, normalizeWikiKey, parseWikiLinks, resolveWikiTarget } from '../../engine/wiki-links';
import { buildCampaignTimeline } from '../../engine/campaign-timeline';
import {
  type CoDmPromptKind,
  type LocalAiCoDmConfig,
  autoLinkBinderEntities,
  readLocalAiCoDmConfig,
  requestLocalCoDmDraft,
} from '../../engine/local-ai-codm';
import type {
  CampaignCategory,
  CampaignEntry,
  CampaignRecord,
  SharedHandoutPayload,
} from '../../types/campaign';

const CATEGORIES: Array<{ key: 'all' | CampaignCategory; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'session', label: 'Sessions' },
  { key: 'npc', label: 'NPCs' },
  { key: 'location', label: 'Locations' },
  { key: 'quest', label: 'Quests' },
  { key: 'faction', label: 'Factions' },
  { key: 'handout', label: 'Handouts' },
];

interface BinderTabProps {
  campaign: CampaignRecord;
  activeSharedHandout?: SharedHandoutPayload | null;
  initialSearch?: { query: string; nonce: number } | null;
  onConsumeInitialSearch?: () => void;
  onJumpToShop?: (shopId: string) => void;
  scenes?: Array<{ id: string; name: string }>;
  onOpenScene?: (sceneId: string) => void;
  onUpsertEntry: (entry: Omit<CampaignEntry, 'updatedAt'>) => void;
  onDeleteEntry: (entryId: string) => void;
  onShareHandout?: (entry: CampaignEntry) => void;
  onHideHandout?: () => void;
}

export function BinderTab({
  campaign,
  activeSharedHandout,
  initialSearch,
  onConsumeInitialSearch,
  onJumpToShop,
  scenes = [],
  onOpenScene,
  onUpsertEntry,
  onDeleteEntry,
  onShareHandout,
  onHideHandout,
}: BinderTabProps) {
  const [catFilter, setCatFilter] = useState<'all' | CampaignCategory>('all');
  const [entrySearch, setEntrySearch] = useState(initialSearch?.query ?? '');
  const [focusEntryId, setFocusEntryId] = useState<string | null>(null);
  const timelineItems = useMemo(() => buildCampaignTimeline(campaign), [campaign]);
  useEffect(() => {
    if (!initialSearch) return;
    setCatFilter('all');
    setFocusEntryId(null);
    setEntrySearch(initialSearch.query);
    onConsumeInitialSearch?.();
  }, [initialSearch, onConsumeInitialSearch]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [entryCat, setEntryCat] = useState<CampaignCategory>('npc');
  const [entryTitle, setEntryTitle] = useState('');
  const [entrySummary, setEntrySummary] = useState('');
  const [entryBody, setEntryBody] = useState('');
  const [entryImage, setEntryImage] = useState<string | undefined>(undefined);
  const [entryStatus, setEntryStatus] = useState<CampaignEntry['status']>('active');
  const [entrySceneId, setEntrySceneId] = useState('');
  const [mentionQuery, setMentionQuery] = useState<{ start: number; end: number; query: string } | null>(null);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(0);
  const [coDmConfig] = useState<LocalAiCoDmConfig>(() => readLocalAiCoDmConfig());
  const [coDmLoading, setCoDmLoading] = useState(false);
  const [coDmError, setCoDmError] = useState<string | null>(null);
  const coDmAbortRef = useRef<AbortController | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (blurTimerRef.current !== null) {
        clearTimeout(blurTimerRef.current);
        blurTimerRef.current = null;
      }
      coDmAbortRef.current?.abort();
      coDmAbortRef.current = null;
    };
  }, []);

  const binderCoDmKind: CoDmPromptKind =
    entryCat === 'npc'
      ? 'npc_dialogue'
      : entryCat === 'location'
        ? 'location_scene'
        : entryCat === 'session'
          ? 'tavern_rumors'
          : 'encounter_twist';

  const handleDraftWithCoDm = async () => {
    coDmAbortRef.current?.abort();
    const ctrl = new AbortController();
    coDmAbortRef.current = ctrl;
    setCoDmLoading(true);
    setCoDmError(null);
    try {
      const res = await requestLocalCoDmDraft({
        config: coDmConfig,
        kind: binderCoDmKind,
        userPrompt: [entryTitle.trim(), entrySummary.trim()].filter(Boolean).join(' — '),
        campaignName: campaign.name,
        entries: campaign.entries,
        signal: ctrl.signal,
      });
      if (coDmAbortRef.current !== ctrl) return;
      const linked = autoLinkBinderEntities(res.text, campaign.entries);
      setEntryBody((prev) => (prev.trim() ? `${prev.trimEnd()}\n\n${linked.text}` : linked.text));
    } catch (err) {
      if (coDmAbortRef.current !== ctrl) return;
      setCoDmError(err instanceof Error ? err.message : 'Local AI request failed.');
    } finally {
      if (coDmAbortRef.current === ctrl) {
        coDmAbortRef.current = null;
        setCoDmLoading(false);
      }
    }
  };

  const backlinks = useMemo(() => buildBacklinkIndex(campaign.entries), [campaign.entries]);
  const entryById = useMemo(
    () => new Map(campaign.entries.map((e) => [e.id, e])),
    [campaign.entries]
  );

  const filteredEntries = campaign.entries.filter((e) => {
    if (focusEntryId) return e.id === focusEntryId;
    if (catFilter !== 'all' && e.category !== catFilter) return false;
    const q = entrySearch.trim().toLowerCase();
    if (!q) return true;
    return `${e.title} ${e.summary} ${e.body} ${e.tags.join(' ')}`.toLowerCase().includes(q);
  });

  const mentionSuggestions = useMemo(() => {
    if (!mentionQuery) return [];
    const q = mentionQuery.query.trim().toLowerCase();
    const matches = campaign.entries.filter(
      (e) => e.id !== editingId && (!q || e.title.toLowerCase().includes(q))
    );
    if (!q) return matches.slice(0, 6);
    const escapedQ = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wordStartRe = new RegExp(`[\\s\\-'(/]${escapedQ}`);
    const rank = (title: string) => {
      const lower = title.toLowerCase();
      if (lower.startsWith(q)) return 0;
      if (wordStartRe.test(lower)) return 1;
      return 2;
    };
    return matches
      .map((entry, idx) => ({ entry, idx, r: rank(entry.title) }))
      .sort((a, b) => a.r - b.r || a.idx - b.idx)
      .slice(0, 6)
      .map((item) => item.entry);
  }, [campaign.entries, editingId, mentionQuery]);

  const detectMention = (text: string, caret: number) => {
    const before = text.slice(0, caret);
    const match = before.match(/(^|[\s([{"'])@([^\s@\[\]]*)$/);
    if (!match) {
      setMentionQuery(null);
      setActiveSuggestionIdx(0);
      return;
    }
    const lead = match[1] ?? '';
    const query = match[2] ?? '';
    const start = (match.index ?? 0) + lead.length;
    setMentionQuery({ start, end: caret, query });
    setActiveSuggestionIdx(0);
  };

  const insertMention = (title: string) => {
    if (!mentionQuery) return;
    const token = /^[A-Za-z][A-Za-z0-9_-]*$/.test(title) ? `@${title}` : `@[${title}]`;
    const nextBody = `${entryBody.slice(0, mentionQuery.start)}${token} ${entryBody.slice(mentionQuery.end)}`;
    const nextCaret = mentionQuery.start + token.length + 1;
    setEntryBody(nextBody);
    setMentionQuery(null);
    setActiveSuggestionIdx(0);
    queueMicrotask(() => {
      if (bodyRef.current) {
        bodyRef.current.focus();
        bodyRef.current.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  const handleSaveEntry = (e: FormEvent) => {
    e.preventDefault();
    if (!entryTitle.trim()) return;
    onUpsertEntry({
      id: editingId ?? `entry-${Date.now().toString(36)}`,
      category: entryCat,
      title: entryTitle.trim(),
      summary: entrySummary.trim() || entryTitle.trim(),
      body: entryBody.trim(),
      tags: [],
      status: entryStatus,
      imageDataUrl: entryImage,
      sceneId: entryCat === 'location' && entrySceneId ? entrySceneId : undefined,
    });
    coDmAbortRef.current?.abort();
    coDmAbortRef.current = null;
    setCoDmLoading(false);
    setCoDmError(null);
    setEditingId(null);
    setEntryTitle('');
    setEntrySummary('');
    setEntryBody('');
    setEntryImage(undefined);
    setEntryStatus('active');
    setEntrySceneId('');
    setMentionQuery(null);
    setActiveSuggestionIdx(0);
  };

  return (
    <div className="forge-grid-2 dm-hub__grid-2">
      <div className="card forge-stack">
        <div className="forge-row-between">
          <div className="pill-row">
            {CATEGORIES.map((c) => (
              <button
                key={c.key}
                type="button"
                className={`pill ${catFilter === c.key ? 'active' : ''}`}
                onClick={() => {
                  setFocusEntryId(null);
                  setCatFilter(c.key);
                }}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
        <input
          aria-label="Search campaign binder"
          type="text"
          className="forge-input"
          placeholder="Search NPCs, sessions, locations, quests..."
          value={entrySearch}
          onChange={(e) => {
            setFocusEntryId(null);
            setEntrySearch(e.target.value);
          }}
        />
        <section className="dm-accordion" aria-label="Campaign binder entries">
          {filteredEntries.length === 0 ? (
            <div className="forge-muted">No matching entries in this folder.</div>
          ) : (
            filteredEntries.map((entry) => (
              <details key={entry.id} open={entry.pinned}>
                <summary>
                  <span>
                    [{entry.category.toUpperCase()}] <strong>{entry.title}</strong>{' '}
                    <span className="forge-muted text-sm">
                      — {entry.summary}
                    </span>
                  </span>
                </summary>
                <div className="forge-stack dm-hub__stack">
                  {entry.imageDataUrl && (
                    <img
                      src={entry.imageDataUrl}
                      alt={entry.title}
                      className="dm-hub__img"
                    />
                  )}
                  <div className="pre-wrap text-md">
                    {(() => {
                      const text = entry.body || entry.summary || '';
                      const links = parseWikiLinks(text);
                      if (links.length === 0) return text;
                      const parts: ReactNode[] = [];
                      let cursor = 0;
                      for (const link of links) {
                        if (link.start > cursor) parts.push(text.slice(cursor, link.start));
                        const resolved = resolveWikiTarget(link.target, campaign.entries);
                        parts.push(
                          <button
                            key={`${entry.id}-${link.start}-${link.raw}`}
                            type="button"
                            className={`pill ${resolved ? 'active' : ''}`}
                            title={resolved ? `Jump to ${resolved.title}` : `Search for ${link.target}`}
                            onClick={() => {
                              setCatFilter('all');
                              setEntrySearch(resolved ? resolved.title : link.target);
                            }}
                          >
                            {link.label}
                          </button>
                        );
                        cursor = link.end;
                      }
                      if (cursor < text.length) parts.push(text.slice(cursor));
                      return parts;
                    })()}
                  </div>
                  {(() => {
                    const links = parseWikiLinks(entry.body || '');
                    if (links.length === 0) return null;
                    const seen = new Set<string>();
                    const unique = links.filter((l) => {
                      const k = normalizeWikiKey(l.target);
                      if (seen.has(k)) return false;
                      seen.add(k);
                      return true;
                    });
                    return (
                      <div className="pill-row" aria-label="Linked binder entries">
                        {unique.map((link) => {
                          const resolved = resolveWikiTarget(link.target, campaign.entries);
                          return (
                            <button
                              key={link.raw}
                              type="button"
                              className={`pill ${resolved ? 'active' : ''}`}
                              title={resolved ? `Jump to ${resolved.title}` : `Search for ${link.target}`}
                              onClick={() => {
                                setCatFilter('all');
                                setEntrySearch(resolved ? resolved.title : link.target);
                              }}
                            >
                              {link.label}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })()}
                  {(() => {
                    const sourceIds = (backlinks.get(normalizeWikiKey(entry.title)) ?? []).filter(
                      (id) => id !== entry.id
                    );
                    if (sourceIds.length === 0) return null;
                    return (
                      <div className="forge-row wrap gap-2" aria-label="Referenced by">
                        <span className="forge-muted text-sm">Referenced by:</span>
                        {sourceIds.map((srcId) => {
                          const src = entryById.get(srcId);
                          if (!src) return null;
                          return (
                            <button
                              key={srcId}
                              type="button"
                              className="pill"
                              onClick={() => {
                                setCatFilter('all');
                                setEntrySearch(src.title);
                              }}
                            >
                              {src.title}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })()}
                  {(() => {
                    const linkedShops = (campaign.shops ?? []).filter((s) => s.locationEntryId === entry.id);
                    const linkedPins = (campaign.worldMapPins ?? []).filter((p) => p.entryId === entry.id);
                    if (linkedShops.length === 0 && linkedPins.length === 0) return null;
                    return (
                      <div className="forge-row wrap gap-2" aria-label="Linked world items">
                        {linkedShops.length > 0 && (
                          <>
                            <span className="forge-muted text-sm">Shops:</span>
                            {linkedShops.map((shop) =>
                              onJumpToShop ? (
                                <button
                                  key={shop.id}
                                  type="button"
                                  className="pill"
                                  onClick={() => onJumpToShop(shop.id)}
                                >
                                  {shop.name}
                                </button>
                              ) : (
                                <span key={shop.id} className="badge">
                                  {shop.name}
                                </span>
                              )
                            )}
                          </>
                        )}
                        {linkedPins.length > 0 && (
                          <>
                            <span className="forge-muted text-sm">Map pins:</span>
                            {linkedPins.map((pin) => (
                              <span key={pin.id} className="badge">
                                {pin.label}
                              </span>
                            ))}
                          </>
                        )}
                      </div>
                    );
                  })()}
                  <div className="forge-row wrap">
                    {onShareHandout && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        title={
                          entry.status === 'secret'
                            ? 'Warning: this entry is marked secret — sharing will reveal it to players.'
                            : undefined
                        }
                        onClick={() => onShareHandout(entry)}
                      >
                        Show to Players
                      </button>
                    )}
                    {onShareHandout && entry.status === 'secret' && (
                      <span className="badge">Secret — reveals to players</span>
                    )}
                    {entry.category === 'location' && entry.sceneId && (() => {
                      const linkedScene = scenes.find((s) => s.id === entry.sceneId);
                      if (onOpenScene && linkedScene) {
                        return (
                          <button
                            type="button"
                            className="btn"
                            onClick={() => onOpenScene(linkedScene.id)}
                          >
                            Open Map Scene
                          </button>
                        );
                      }
                      return (
                        <span className="badge">
                          {linkedScene ? `Map: ${linkedScene.name}` : 'Map scene missing'}
                        </span>
                      );
                    })()}
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setEditingId(entry.id);
                        setEntryCat(entry.category);
                        setEntryTitle(entry.title);
                        setEntrySummary(entry.summary);
                        setEntryBody(entry.body);
                        setEntryImage(entry.imageDataUrl);
                        setEntryStatus(entry.status);
                        setEntrySceneId(
                          entry.sceneId && scenes.some((s) => s.id === entry.sceneId) ? entry.sceneId : ''
                        );
                        setMentionQuery(null);
                        setActiveSuggestionIdx(0);
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => {
                        onDeleteEntry(entry.id);
                        if (editingId === entry.id) {
                          setEditingId(null);
                          setEntryTitle('');
                          setEntrySummary('');
                          setEntryBody('');
                          setEntryImage(undefined);
                          setEntryStatus('active');
                          setEntrySceneId('');
                          setMentionQuery(null);
                          setActiveSuggestionIdx(0);
                        }
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </details>
            ))
          )}
        </section>
      </div>

      <form onSubmit={handleSaveEntry} className="card forge-stack">
        <div className="forge-section-label">
          {editingId ? 'EDIT BINDER ENTRY' : 'NEW BINDER ENTRY'}
        </div>
        <div className="forge-grid-2">
          <label className="forge-field">
            <span className="forge-label">FOLDER</span>
            <select
              className="forge-input"
              value={entryCat}
              onChange={(e) => setEntryCat(e.target.value as CampaignCategory)}
            >
              <option value="session">Session Recap</option>
              <option value="npc">NPC</option>
              <option value="location">Location</option>
              <option value="quest">Quest</option>
              <option value="faction">Faction</option>
              <option value="handout">Player Handout</option>
            </select>
          </label>
          <label className="forge-field">
            <span className="forge-label">STATUS</span>
            <select
              className="forge-input"
              value={entryStatus}
              onChange={(e) => setEntryStatus(e.target.value as CampaignEntry['status'])}
            >
              <option value="active">Active</option>
              <option value="completed">Completed</option>
              <option value="secret">DM Secret</option>
            </select>
          </label>
        </div>
        {entryCat === 'location' && scenes.length > 0 && (
          <label className="forge-field">
            <span className="forge-label">LINKED MAP SCENE</span>
            <select
              aria-label="Linked map scene"
              className="forge-input"
              value={entrySceneId}
              onChange={(e) => setEntrySceneId(e.target.value)}
            >
              <option value="">None</option>
              {scenes.map((scene) => (
                <option key={scene.id} value={scene.id}>
                  {scene.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="forge-field">
          <span className="forge-label">TITLE</span>
          <input
            required
            type="text"
            className="forge-input"
            value={entryTitle}
            onChange={(e) => setEntryTitle(e.target.value)}
            placeholder="Captain Vane, Harbor Tavern..."
          />
        </label>
        <label className="forge-field">
          <span className="forge-label">SHORT SUMMARY</span>
          <input
            type="text"
            className="forge-input"
            value={entrySummary}
            onChange={(e) => setEntrySummary(e.target.value)}
            placeholder="Harbormaster who knows about the smuggling cove"
          />
        </label>
        <label className="forge-field">
          <span className="forge-label">DETAILS / DM NOTES</span>
          <textarea
            ref={bodyRef}
            rows={5}
            className="forge-input"
            value={entryBody}
            aria-activedescendant={
              mentionQuery && mentionSuggestions.length > 0
                ? `binder-mention-opt-${Math.min(activeSuggestionIdx, mentionSuggestions.length - 1)}`
                : undefined
            }
            onChange={(e) => {
              const val = e.target.value;
              setEntryBody(val);
              detectMention(val, e.target.selectionStart ?? val.length);
            }}
            onKeyDown={(e) => {
              if (!mentionQuery) return;
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setMentionQuery(null);
                setActiveSuggestionIdx(0);
                return;
              }
              if (mentionSuggestions.length === 0) return;
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveSuggestionIdx((i) => (i + 1) % mentionSuggestions.length);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveSuggestionIdx((i) => (i - 1 + mentionSuggestions.length) % mentionSuggestions.length);
              } else if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault();
                const picked = mentionSuggestions[Math.min(activeSuggestionIdx, mentionSuggestions.length - 1)];
                if (picked) insertMention(picked.title);
              }
            }}
            onFocus={() => {
              if (blurTimerRef.current !== null) {
                clearTimeout(blurTimerRef.current);
                blurTimerRef.current = null;
              }
            }}
            onBlur={() => {
              // Delay briefly so clicking a suggestion pill runs before clearing.
              if (blurTimerRef.current !== null) clearTimeout(blurTimerRef.current);
              blurTimerRef.current = setTimeout(() => {
                blurTimerRef.current = null;
                setMentionQuery(null);
              }, 120);
            }}
            placeholder="Motivations, clues, secret doors, [[Links]], @Name or @[Multi Word]..."
          />
          {mentionQuery && mentionSuggestions.length > 0 && (
            <div className="pill-row" role="listbox" aria-label="Entity mention suggestions">
              {mentionSuggestions.map((item, idx) => {
                const isSelected = idx === Math.min(activeSuggestionIdx, mentionSuggestions.length - 1);
                return (
                  <button
                    key={item.id}
                    id={`binder-mention-opt-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`pill ${isSelected ? 'active' : ''}`}
                    onMouseMove={() => {
                      if (activeSuggestionIdx !== idx) setActiveSuggestionIdx(idx);
                    }}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      insertMention(item.title);
                    }}
                  >
                    @{item.title}
                  </button>
                );
              })}
            </div>
          )}
        </label>
        <div className="forge-row wrap">
          <label className="btn clickable">
            Attach Handout / Portrait Image
            <input
              type="file"
              accept="image/*"
              className="is-hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                pickImage(file, 'map', (url) => setEntryImage(url));
                e.target.value = '';
              }}
            />
          </label>
          {entryImage && (
            <button type="button" className="btn" onClick={() => setEntryImage(undefined)}>
              Clear Image
            </button>
          )}
          {coDmConfig.enabled && (
            <>
              <button
                type="button"
                className="btn"
                disabled={coDmLoading}
                onClick={() => void handleDraftWithCoDm()}
              >
                {coDmLoading ? 'Drafting...' : 'Draft Notes (Local AI)'}
              </button>
              {coDmLoading && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    coDmAbortRef.current?.abort();
                    coDmAbortRef.current = null;
                    setCoDmLoading(false);
                  }}
                >
                  Cancel Draft
                </button>
              )}
            </>
          )}
        </div>
        {coDmError && (
          <div className="builder-error" role="alert">
            {coDmError}
          </div>
        )}
        {activeSharedHandout && onHideHandout && (
          <div className="subpanel forge-row-between dm-hub__subpanel">
            <span className="badge">Showing to Players: {activeSharedHandout.title}</span>
            <button type="button" className="btn" onClick={onHideHandout}>
              Hide Handout
            </button>
          </div>
        )}
        <div className="forge-row">
          <button type="submit" className="btn btn-primary">
            {editingId ? 'Save Changes' : 'Add to Campaign Binder'}
          </button>
          {editingId && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                coDmAbortRef.current?.abort();
                coDmAbortRef.current = null;
                setCoDmLoading(false);
                setCoDmError(null);
                setEditingId(null);
                setEntryTitle('');
                setEntrySummary('');
                setEntryBody('');
                setEntryImage(undefined);
                setEntryStatus('active');
                setEntrySceneId('');
                setMentionQuery(null);
                setActiveSuggestionIdx(0);
              }}
            >
              Cancel Edit
            </button>
          )}
        </div>
      </form>
      <details className="subpanel forge-stack" aria-label="Campaign timeline">
        <summary className="clickable">
          <strong>Campaign Timeline ({timelineItems.length})</strong>
        </summary>
        {timelineItems.length === 0 ? (
          <div className="forge-muted text-sm">No milestones yet.</div>
        ) : (
          <ul className="forge-stack">
            {timelineItems.map((item) => (
              <li key={item.id} className="forge-row-between wrap gap-2">
                <div>
                  <strong>{item.title}</strong>{' '}
                  <span className="badge">{item.kind}</span>
                  {item.detail && <div className="forge-muted text-sm">{item.detail}</div>}
                </div>
                <div className="forge-row gap-2">
                  {item.dateLabel && <span className="forge-muted text-xs">{item.dateLabel}</span>}
                  {item.entryId && (
                    <button
                      type="button"
                      className="btn text-sm"
                      onClick={() => {
                        setCatFilter('all');
                        setFocusEntryId(item.entryId ?? null);
                        setEntrySearch(item.title);
                      }}
                    >
                      Find
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </details>
    </div>
  );
}
