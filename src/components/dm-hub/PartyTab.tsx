import { useState } from 'react';
import { CampaignPacksPanel, type CampaignPacksApi } from '../CampaignPacksPanel';
import { buildCampaignPackTemplate, parseRepoSlug } from '../../engine/campaign-repo-sync';
import { computeCharacterSheet } from '../../engine/rules-math';
import type { CampaignRecord, ExternalRepoConfig } from '../../types/campaign';
import type { RawCharacterState } from '../../types/character';

interface PartyTabProps {
  campaign: CampaignRecord;
  characterList: RawCharacterState[];
  campaignPacksApi?: CampaignPacksApi;
  onOpenCharacterSheet?: (charId: string) => void;
  onPromptPartyRoll?: (label: string, kind: 'check' | 'save', key: string, dc?: number) => void;
  onSyncCampaignRepo?: (config: ExternalRepoConfig) => Promise<void>;
  onPushCampaignRepo?: (overrideConfig?: ExternalRepoConfig) => Promise<void>;
}

export function PartyTab({
  campaign,
  characterList,
  campaignPacksApi,
  onOpenCharacterSheet,
  onPromptPartyRoll,
  onSyncCampaignRepo,
  onPushCampaignRepo,
}: PartyTabProps) {
  const [promptDc, setPromptDc] = useState('12');

  return (
    <div className="forge-stack">
      <div className="card forge-stack">
        <div className="forge-row-between wrap gap-2">
          <span className="forge-section-label mb-0">
            PARTY CHEAT SHEET ({characterList.length} PCs)
          </span>
          <span className="forge-muted text-sm">
            Passive Perception, Insight, AC, HP &amp; Spell Save DC at a glance
          </span>
        </div>
        {characterList.length === 0 ? (
          <div className="forge-muted text-md">No player characters saved yet.</div>
        ) : (
          <div className="dm-hub__div">
            <table className="dm-hub__table">
              <thead>
                <tr className="dm-hub__tr">
                  <th className="dm-hub__th">Character</th>
                  <th className="dm-hub__th">AC</th>
                  <th className="dm-hub__th">HP</th>
                  <th className="dm-hub__th">Pass. Perc</th>
                  <th className="dm-hub__th">Pass. Insight</th>
                  <th className="dm-hub__th">Spell DC</th>
                  {onOpenCharacterSheet && <th className="dm-hub__th">Sheet</th>}
                </tr>
              </thead>
              <tbody className="tabular">
                {characterList.map((pc) => {
                  const resolved = computeCharacterSheet(pc);
                  return (
                    <tr key={pc.id} className="dm-hub__tr-2">
                      <td className="dm-hub__td">
                        <strong>{pc.name}</strong>{' '}
                        <span className="forge-muted text-sm">
                          ({pc.classes.map((c) => `${c.className} ${c.level}`).join('/')})
                        </span>
                      </td>
                      <td className="dm-hub__td">{resolved.ac.final}</td>
                      <td className="dm-hub__td">{resolved.hp.current}/{resolved.hp.max}</td>
                      <td className="dm-hub__td">{resolved.passivePerception}</td>
                      <td className="dm-hub__td">{resolved.passiveInsight}</td>
                      <td className="dm-hub__td">
                        {resolved.spellcasting.primaryAbility ? resolved.spellcasting.saveDc.final : '—'}
                      </td>
                      {onOpenCharacterSheet && (
                        <td className="dm-hub__td">
                          <button
                            type="button"
                            className="btn"
                            onClick={() => onOpenCharacterSheet(pc.id)}
                          >
                            Open Sheet
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {onPromptPartyRoll && (
        <div className="card forge-stack">
          <div className="forge-row-between wrap gap-2">
            <span className="forge-section-label mb-0">
              ONE-CLICK LIVE TABLE ROLL PROMPTS
            </span>
            <label className="forge-row gap-2 text-sm">
              <span className="forge-muted">DC:</span>
              <input
                type="number"
                className="forge-input tabular dm-hub__input-3"
                value={promptDc}
                onChange={(e) => setPromptDc(e.target.value)}
              />
            </label>
          </div>
          <div className="pill-row">
            {(
              [
                { label: 'Perception Check', kind: 'check', key: 'perception' },
                { label: 'Stealth Check', kind: 'check', key: 'stealth' },
                { label: 'Insight Check', kind: 'check', key: 'insight' },
                { label: 'Investigation Check', kind: 'check', key: 'investigation' },
                { label: 'CON Save', kind: 'save', key: 'con' },
                { label: 'DEX Save', kind: 'save', key: 'dex' },
                { label: 'WIS Save', kind: 'save', key: 'wis' },
              ] as const
            ).map((p) => {
              const dcNum = Number.parseInt(promptDc, 10);
              return (
                <button
                  key={p.label}
                  type="button"
                  className="btn"
                  onClick={() =>
                    onPromptPartyRoll(
                      p.label,
                      p.kind,
                      p.key,
                      !Number.isNaN(dcNum) && dcNum > 0 ? dcNum : undefined
                    )
                  }
                >
                  Prompt: {p.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {campaignPacksApi && <CampaignPacksPanel api={campaignPacksApi} />}

      {onSyncCampaignRepo && (
        <div className="card forge-stack">
          <div className="forge-row-between wrap gap-2">
            <span className="forge-section-label mb-0">
              EXTERNAL GITHUB REPO (<code>campaign-pack.json</code>)
            </span>
            {campaign.externalRepo?.lastSyncedAt && (
              <span className="badge tabular">
                Synced {new Date(campaign.externalRepo.lastSyncedAt).toLocaleTimeString()}
              </span>
            )}
          </div>
          <div className="forge-muted text-md">
            Link a GitHub repo (<code>owner/repo</code>) for this campaign&apos;s binder entries, custom DLC, and characters. Use Pack Path to keep multiple campaigns in one shared repo.
          </div>
          <form
            key={`${campaign.id}-${campaign.externalRepo?.lastSyncedAt ?? 'unsynced'}`}
            className="forge-row wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              const slug = parseRepoSlug(String(fd.get('repoSlug') || ''));
              const branch = String(fd.get('repoBranch') || 'main').trim() || 'main';
              const packPath = String(fd.get('repoPath') || 'campaign-pack.json').trim() || 'campaign-pack.json';
              if (!slug) return;
              void onSyncCampaignRepo({ owner: slug.owner, repo: slug.repo, branch, packPath });
            }}
          >
            <input
              name="repoSlug"
              type="text"
              className="forge-input dm-hub__input-4"
              defaultValue={
                campaign.externalRepo
                  ? `${campaign.externalRepo.owner}/${campaign.externalRepo.repo}`
                  : ''
              }
              placeholder="Solopass/dnd-campaign-vault"
            />
            <input
              name="repoBranch"
              type="text"
              className="forge-input dm-hub__input-5"
              defaultValue={campaign.externalRepo?.branch ?? 'main'}
              placeholder="main"
            />
            <input
              name="repoPath"
              type="text"
              className="forge-input dm-hub__input-6"
              defaultValue={campaign.externalRepo?.packPath ?? 'campaign-pack.json'}
              placeholder="campaign-pack.json"
              title="Manifest path inside the repo (e.g. campaign-pack.json or campaigns/strahd/campaign-pack.json)"
            />
            <button type="submit" className="btn btn-primary">
              Sync Repo
            </button>
            <button
              type="button"
              className="btn"
              onClick={() =>
                void onSyncCampaignRepo({
                  owner: 'Solopass',
                  repo: 'free5e',
                  branch: 'main',
                })
              }
              title="Pull native Free5e Markdown spells & feats directly from Solopass/free5e"
            >
              Sync Solopass/free5e
            </button>
            {onPushCampaignRepo && (
              <button
                type="button"
                className="btn"
                onClick={(e) => {
                  const form = e.currentTarget.closest('form');
                  if (!form) {
                    void onPushCampaignRepo();
                    return;
                  }
                  const fd = new FormData(form);
                  const slug = parseRepoSlug(String(fd.get('repoSlug') || ''));
                  const branch = String(fd.get('repoBranch') || 'main').trim() || 'main';
                  const packPath = String(fd.get('repoPath') || 'campaign-pack.json').trim() || 'campaign-pack.json';
                  if (!slug) {
                    void onPushCampaignRepo();
                    return;
                  }
                  void onPushCampaignRepo({ owner: slug.owner, repo: slug.repo, branch, packPath });
                }}
                title="Commit this campaign's binder entries and custom DLC back to GitHub (requires PAT in Settings)"
              >
                Push Pack
              </button>
            )}
            <button
              type="button"
              className="btn"
              onClick={() => {
                const blob = new Blob([buildCampaignPackTemplate(campaign.name)], {
                  type: 'application/json',
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'campaign-pack.json';
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}
            >
              Template
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
