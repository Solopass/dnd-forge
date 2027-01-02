import { useEffect, useRef, useState } from 'react';
import {
  type GeneratedEncounter,
  generateRandomEncounter,
  generateRandomNpc,
  generateRandomTavern,
} from '../../engine/improv';
import {
  DEFAULT_LOCAL_AI_ENDPOINT,
  type CoDmPromptKind,
  type LocalAiCoDmConfig,
  type LocalCoDmDraftResult,
  autoLinkBinderEntities,
  readLocalAiCoDmConfig,
  requestLocalCoDmDraft,
  saveLocalAiCoDmConfig,
} from '../../engine/local-ai-codm';
import type { CampaignEntry } from '../../types/campaign';
import type { RawCharacterState } from '../../types/character';

interface ImprovTabProps {
  characterList: RawCharacterState[];
  campaignName?: string;
  binderEntries?: readonly CampaignEntry[];
  onUpsertEntry: (entry: Omit<CampaignEntry, 'updatedAt'>) => void;
  onSpawnImprovEncounter?: (enc: GeneratedEncounter) => void;
}

const CODM_KIND_LABELS: Record<CoDmPromptKind, string> = {
  npc_dialogue: 'NPC Dialogue & Hook',
  tavern_rumors: 'Tavern Rumors',
  encounter_twist: 'Encounter Twist',
  location_scene: 'Scene Read-Aloud',
};

const CODM_KIND_CATEGORY: Record<CoDmPromptKind, CampaignEntry['category']> = {
  npc_dialogue: 'npc',
  tavern_rumors: 'session',
  encounter_twist: 'quest',
  location_scene: 'location',
};

export function ImprovTab({
  characterList,
  campaignName,
  binderEntries = [],
  onUpsertEntry,
  onSpawnImprovEncounter,
}: ImprovTabProps) {
  const [previewNpc, setPreviewNpc] = useState<Omit<CampaignEntry, 'id' | 'updatedAt'> | null>(null);
  const [previewTavern, setPreviewTavern] = useState<Omit<CampaignEntry, 'id' | 'updatedAt'> | null>(null);
  const [improvEnv, setImprovEnv] = useState<'Dungeon' | 'Forest' | 'Urban' | 'Underdark'>('Dungeon');
  const [previewEnc, setPreviewEnc] = useState<GeneratedEncounter | null>(null);

  const [coDmConfig, setCoDmConfig] = useState<LocalAiCoDmConfig>(() => readLocalAiCoDmConfig());
  const [coDmKind, setCoDmKind] = useState<CoDmPromptKind>('npc_dialogue');
  const [coDmFocus, setCoDmFocus] = useState('');
  const [coDmLoading, setCoDmLoading] = useState(false);
  const [coDmError, setCoDmError] = useState<string | null>(null);
  const [coDmDraft, setCoDmDraft] = useState<(LocalCoDmDraftResult & { kind: CoDmPromptKind; focus: string; linkedTitles: string[] }) | null>(null);
  const [coDmSaveCat, setCoDmSaveCat] = useState<CampaignEntry['category']>('npc');
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const updateCoDmConfig = (patch: Partial<LocalAiCoDmConfig>) => {
    if (patch.enabled === false) {
      abortRef.current?.abort();
      abortRef.current = null;
      setCoDmLoading(false);
    }
    setCoDmConfig((prev) => {
      const next = { ...prev, ...patch };
      saveLocalAiCoDmConfig(next);
      return next;
    });
  };

  const handleRunCoDm = async () => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const requestedKind = coDmKind;
    const requestedFocus = coDmFocus.trim();
    setCoDmLoading(true);
    setCoDmError(null);
    try {
      const res = await requestLocalCoDmDraft({
        config: coDmConfig,
        kind: requestedKind,
        userPrompt: requestedFocus,
        campaignName,
        entries: binderEntries,
        signal: ctrl.signal,
      });
      if (abortRef.current !== ctrl) return;
      const linked = autoLinkBinderEntities(res.text, binderEntries);
      setCoDmSaveCat(CODM_KIND_CATEGORY[requestedKind]);
      setCoDmDraft({ ...res, text: linked.text, linkedTitles: linked.linkedTitles, kind: requestedKind, focus: requestedFocus });
    } catch (err) {
      if (abortRef.current !== ctrl) return;
      setCoDmError(err instanceof Error ? err.message : 'Local AI request failed.');
    } finally {
      if (abortRef.current === ctrl) {
        abortRef.current = null;
        setCoDmLoading(false);
      }
    }
  };

  return (
    <div className="forge-stack">
      <div className="forge-grid-2 dm-hub__grid-2">
        <div className="card forge-stack">
          <div className="forge-section-label">ONE-CLICK NPC &amp; TAVERN GENERATORS</div>
          <div className="forge-row wrap">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setPreviewNpc(generateRandomNpc())}
            >
              Generate Random NPC
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setPreviewTavern(generateRandomTavern())}
            >
              Generate Random Tavern
            </button>
          </div>
          {previewNpc && (
            <div className="subpanel forge-stack dm-hub__subpanel-3">
              <strong>{previewNpc.title}</strong>
              <span className="muted-label">{previewNpc.summary}</span>
              <div className="pre-wrap text-md">{previewNpc.body}</div>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const id = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
                  onUpsertEntry({ id: `npc-${id}`, ...previewNpc });
                  setPreviewNpc(null);
                }}
              >
                Save NPC to Binder
              </button>
            </div>
          )}
          {previewTavern && (
            <div className="subpanel forge-stack dm-hub__subpanel-3">
              <strong>{previewTavern.title}</strong>
              <span className="muted-label">{previewTavern.summary}</span>
              <div className="pre-wrap text-md">{previewTavern.body}</div>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const id = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
                  onUpsertEntry({ id: `tav-${id}`, ...previewTavern });
                  setPreviewTavern(null);
                }}
              >
                Save Tavern to Binder
              </button>
            </div>
          )}
        </div>

        <div className="card forge-stack">
          <div className="forge-section-label">RANDOM ENCOUNTER GENERATOR</div>
          <div className="forge-row wrap">
            <select
              aria-label="Encounter environment"
              className="forge-input"
              value={improvEnv}
              onChange={(e) => setImprovEnv(e.target.value as typeof improvEnv)}
            >
              <option value="Dungeon">Dungeon</option>
              <option value="Forest">Forest</option>
              <option value="Urban">Urban</option>
              <option value="Underdark">Underdark</option>
            </select>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() =>
                setPreviewEnc(
                  generateRandomEncounter(
                    characterList.map((c) => c.classes.reduce((s, cl) => s + cl.level, 0)),
                    improvEnv
                  )
                )
              }
            >
              Roll Random Encounter
            </button>
          </div>
          {previewEnc && (
            <div className="subpanel forge-stack dm-hub__subpanel-3">
              <div className="forge-row-between">
                <strong>{previewEnc.title}</strong>
                <span className="badge tabular">
                  {previewEnc.difficulty} ({previewEnc.adjustedXp} XP)
                </span>
              </div>
              <div className="text-md">{previewEnc.hook}</div>
              {onSpawnImprovEncounter && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onSpawnImprovEncounter(previewEnc)}
                >
                  Spawn into Active Encounter
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="card forge-stack">
        <div className="forge-row-between wrap gap-2">
          <div>
            <div className="forge-section-label">LOCAL AI CO-DM (OPT-IN, LOCALHOST / LAN ONLY)</div>
            <span className="muted-label text-sm">
              Drafts table-ready improv grounded in your Campaign Binder using a local Ollama or llama.cpp server. Off by default; never calls cloud APIs.
            </span>
          </div>
          <label className="forge-row gap-1 text-sm">
            <input
              type="checkbox"
              checked={coDmConfig.enabled}
              onChange={(e) => updateCoDmConfig({ enabled: e.target.checked })}
            />
            Enable Local AI Co-DM
          </label>
        </div>

        {coDmConfig.enabled && (
          <div className="forge-stack gap-2">
            <div className="forge-row wrap gap-2">
              <label className="forge-row gap-1 text-sm">
                <span className="muted-label">Endpoint</span>
                <input
                  type="url"
                  className="forge-input"
                  aria-label="Local AI endpoint URL"
                  value={coDmConfig.baseUrl}
                  placeholder={DEFAULT_LOCAL_AI_ENDPOINT}
                  onChange={(e) => updateCoDmConfig({ baseUrl: e.target.value })}
                />
              </label>
              <label className="forge-row gap-1 text-sm">
                <span className="muted-label">Model</span>
                <input
                  type="text"
                  className="forge-input"
                  aria-label="Local AI model name"
                  value={coDmConfig.model}
                  placeholder="llama3.2"
                  onChange={(e) => updateCoDmConfig({ model: e.target.value })}
                />
              </label>
              <select
                aria-label="Co-DM prompt kind"
                className="forge-input"
                value={coDmKind}
                onChange={(e) => setCoDmKind(e.target.value as CoDmPromptKind)}
              >
                {(Object.keys(CODM_KIND_LABELS) as CoDmPromptKind[]).map((k) => (
                  <option key={k} value={k}>
                    {CODM_KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>

            <div className="forge-row wrap gap-2">
              <input
                type="text"
                className="forge-input enc-search-input"
                aria-label="Co-DM prompt focus"
                placeholder="Optional focus (e.g. suspicious innkeeper at Stonehill Inn)..."
                value={coDmFocus}
                onChange={(e) => setCoDmFocus(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={coDmLoading}
                onClick={() => void handleRunCoDm()}
              >
                {coDmLoading ? 'Drafting...' : 'Draft with Local AI'}
              </button>
              {coDmLoading && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    abortRef.current?.abort();
                    abortRef.current = null;
                    setCoDmLoading(false);
                  }}
                >
                  Cancel
                </button>
              )}
            </div>

            {coDmError && (
              <div className="builder-error" role="alert">
                {coDmError}
              </div>
            )}

            {coDmDraft && (
              <div className="subpanel forge-stack dm-hub__subpanel-3">
                <div className="forge-row-between wrap gap-2">
                  <strong>{CODM_KIND_LABELS[coDmDraft.kind]}</strong>
                  <span className="badge">{coDmDraft.model}</span>
                </div>
                {coDmDraft.usedEntryTitles.length > 0 && (
                  <span className="muted-label text-sm">
                    Grounded in Binder: {coDmDraft.usedEntryTitles.join(', ')}
                  </span>
                )}
                {coDmDraft.linkedTitles.length > 0 && (
                  <span className="muted-label text-sm">
                    Auto-linked: {coDmDraft.linkedTitles.join(', ')}
                  </span>
                )}
                <div className="pre-wrap text-md">{coDmDraft.text}</div>
                <div className="forge-row wrap gap-2">
                  <select
                    aria-label="Save draft category"
                    className="forge-input"
                    value={coDmSaveCat}
                    onChange={(e) => setCoDmSaveCat(e.target.value as CampaignEntry['category'])}
                  >
                    <option value="npc">Save as NPC</option>
                    <option value="location">Save as Location</option>
                    <option value="quest">Save as Quest</option>
                    <option value="session">Save as Session</option>
                    <option value="faction">Save as Faction</option>
                    <option value="handout">Save as Handout</option>
                  </select>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      const id = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
                      const title = coDmDraft.focus
                        ? `${CODM_KIND_LABELS[coDmDraft.kind]}: ${coDmDraft.focus.slice(0, 40)}`
                        : `${CODM_KIND_LABELS[coDmDraft.kind]} (Co-DM)`;
                      onUpsertEntry({
                        id: `codm-${id}`,
                        title,
                        category: coDmSaveCat,
                        status: 'active',
                        summary: `Drafted locally with ${coDmDraft.model}`,
                        body: coDmDraft.text,
                        tags: ['co-dm', 'improv'],
                      });
                      setCoDmDraft(null);
                    }}
                  >
                    Save Draft to Binder
                  </button>
                  <button type="button" className="btn" onClick={() => setCoDmDraft(null)}>
                    Dismiss
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
