import { useState } from 'react';
import { CampaignPacksPanel, type CampaignPacksApi } from '../CampaignPacksPanel';
import { buildCampaignPackTemplate, parseRepoSlug } from '../../engine/campaign-repo-sync';
import { dividePartyXp, splitCurrency } from '../../engine/party-tools';
import { computeCharacterSheet } from '../../engine/rules-math';
import type { CampaignRecord, ExternalRepoConfig } from '../../types/campaign';
import type { RawCharacterState } from '../../types/character';
import type { SkillKey } from '../../types/core';
import { useContextMenu } from '../ContextMenuProvider';
import type { ContextMenuItem } from '../ContextMenu';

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
  const contextMenu = useContextMenu();
  const [promptDc, setPromptDc] = useState('12');
  const [splitGp, setSplitGp] = useState('0');
  const [splitSp, setSplitSp] = useState('0');
  const [splitCp, setSplitCp] = useState('0');
  const [splitXp, setSplitXp] = useState('0');
  const [splitCount, setSplitCount] = useState(String(Math.max(1, characterList.length || 4)));
  const [groupSkill, setGroupSkill] = useState<SkillKey>('stealth');
  const [groupDc, setGroupDc] = useState('12');
  const [groupResults, setGroupResults] = useState<
    Array<{ id: string; name: string; d20: number; mod: number; total: number }>
  >([]);

  const partySize = Math.max(1, Number.parseInt(splitCount, 10) || characterList.length || 4);
  const coinShare = splitCurrency(
    {
      gp: Number.parseInt(splitGp, 10) || 0,
      sp: Number.parseInt(splitSp, 10) || 0,
      cp: Number.parseInt(splitCp, 10) || 0,
    },
    partySize
  );
  const xpShare = dividePartyXp(Number.parseInt(splitXp, 10) || 0, partySize);

  const GROUP_SKILLS: ReadonlyArray<{ key: SkillKey; label: string }> = [
    { key: 'acrobatics', label: 'Acrobatics' },
    { key: 'animal_handling', label: 'Animal Handling' },
    { key: 'arcana', label: 'Arcana' },
    { key: 'athletics', label: 'Athletics' },
    { key: 'deception', label: 'Deception' },
    { key: 'history', label: 'History' },
    { key: 'insight', label: 'Insight' },
    { key: 'intimidation', label: 'Intimidation' },
    { key: 'investigation', label: 'Investigation' },
    { key: 'medicine', label: 'Medicine' },
    { key: 'nature', label: 'Nature' },
    { key: 'perception', label: 'Perception' },
    { key: 'performance', label: 'Performance' },
    { key: 'persuasion', label: 'Persuasion' },
    { key: 'religion', label: 'Religion' },
    { key: 'sleight_of_hand', label: 'Sleight of Hand' },
    { key: 'stealth', label: 'Stealth' },
    { key: 'survival', label: 'Survival' },
  ];

  const rollGroupCheck = () => {
    const rows = characterList.map((ch) => {
      const sheet = computeCharacterSheet(ch);
      const mod = sheet.skills[groupSkill]?.final ?? 0;
      const d20 = Math.floor(Math.random() * 20) + 1;
      const total = d20 + mod;
      return { id: ch.id, name: ch.name, d20, mod, total };
    });
    setGroupResults(rows);
  };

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
                    <tr
                      key={pc.id}
                      className="dm-hub__tr-2"
                      onContextMenu={(e) => {
                        const items: ContextMenuItem[] = [{ key: 'g-pc', group: pc.name }];
                        if (onOpenCharacterSheet) {
                          items.push({
                            key: 'open-sheet',
                            label: 'Open character sheet',
                            onSelect: () => onOpenCharacterSheet(pc.id),
                          });
                        }
                        items.push({
                          key: 'copy-stats',
                          label: 'Copy PC stats summary',
                          onSelect: () => {
                            try {
                              void navigator.clipboard?.writeText(
                                `${pc.name} — AC ${resolved.ac.final}, HP ${resolved.hp.current}/${resolved.hp.max}, Pass. Perc ${resolved.passivePerception}, Pass. Insight ${resolved.passiveInsight}`
                              );
                            } catch {
                              // ignore clipboard failure
                            }
                          },
                        });
                        contextMenu.openFromEvent(e, `${pc.name} actions`, items);
                      }}
                    >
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

      <details className="card forge-stack">
        <summary className="forge-section-label mb-0">
          COIN SPLIT &amp; XP DIVIDER
        </summary>
        <div className="forge-row wrap gap-2">
          <label className="forge-row gap-2 text-sm">
            <span className="forge-muted">Party:</span>
            <input
              aria-label="Split party size"
              type="number"
              min={1}
              className="forge-input tabular dm-hub__input-3"
              value={splitCount}
              onChange={(e) => setSplitCount(e.target.value)}
            />
          </label>
          <label className="forge-row gap-2 text-sm">
            <span className="forge-muted">gp:</span>
            <input aria-label="Split gold" type="number" min={0} className="forge-input tabular dm-hub__input-3" value={splitGp} onChange={(e) => setSplitGp(e.target.value)} />
          </label>
          <label className="forge-row gap-2 text-sm">
            <span className="forge-muted">sp:</span>
            <input aria-label="Split silver" type="number" min={0} className="forge-input tabular dm-hub__input-3" value={splitSp} onChange={(e) => setSplitSp(e.target.value)} />
          </label>
          <label className="forge-row gap-2 text-sm">
            <span className="forge-muted">cp:</span>
            <input aria-label="Split copper" type="number" min={0} className="forge-input tabular dm-hub__input-3" value={splitCp} onChange={(e) => setSplitCp(e.target.value)} />
          </label>
          <span className="text-sm tabular">
            Each:{' '}
            <strong>
              {coinShare.perMember.pp > 0 ? `${coinShare.perMember.pp} pp ` : ''}
              {coinShare.perMember.gp} gp, {coinShare.perMember.sp} sp, {coinShare.perMember.cp} cp
            </strong>
            {coinShare.remainderCp > 0 ? ` (${coinShare.remainderCp} cp leftover)` : ''}
          </span>
        </div>
        <div className="forge-row wrap gap-2">
          <label className="forge-row gap-2 text-sm">
            <span className="forge-muted">Total XP:</span>
            <input aria-label="Total encounter XP" type="number" min={0} className="forge-input tabular dm-hub__input-3" value={splitXp} onChange={(e) => setSplitXp(e.target.value)} />
          </label>
          <span className="text-sm tabular">
            Each: <strong>{xpShare.perMemberXp} XP</strong>
            {xpShare.remainderXp > 0 ? ` (${xpShare.remainderXp} XP leftover)` : ''}
          </span>
        </div>
      </details>

      {characterList.length > 0 && (
        <details className="card forge-stack">
          <summary className="forge-section-label mb-0">
            GROUP SKILL CHECK
          </summary>
          <div className="forge-row wrap gap-2">
            <select
              aria-label="Group check skill"
              className="forge-input dm-hub__input-9"
              value={groupSkill}
              onChange={(e) => {
                setGroupSkill(e.target.value as SkillKey);
                setGroupResults([]);
              }}
            >
              {GROUP_SKILLS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
            <label className="forge-row gap-2 text-sm">
              <span className="forge-muted">DC:</span>
              <input
                aria-label="Group check DC"
                type="number"
                min={1}
                className="forge-input tabular dm-hub__input-3"
                value={groupDc}
                onChange={(e) => setGroupDc(e.target.value)}
              />
            </label>
            <button type="button" className="btn btn-primary" onClick={rollGroupCheck}>
              Roll Group Check
            </button>
            {onPromptPartyRoll && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const label = GROUP_SKILLS.find((s) => s.key === groupSkill)?.label ?? groupSkill;
                  const dcVal = Math.max(1, Number.parseInt(groupDc, 10) || 10);
                  onPromptPartyRoll(`Group ${label}`, 'check', groupSkill, dcVal);
                }}
              >
                Prompt Live Table
              </button>
            )}
          </div>
          {groupResults.length > 0 && (() => {
            const currentDc = Math.max(1, Number.parseInt(groupDc, 10) || 10);
            const evaluated = groupResults.map((r) => ({ ...r, passed: r.total >= currentDc }));
            const passCount = evaluated.filter((r) => r.passed).length;
            const groupPassed = passCount >= Math.ceil(evaluated.length / 2);
            return (
              <div className="forge-stack gap-1 text-sm">
                <div>
                  <strong>{groupPassed ? 'Group Succeeds' : 'Group Fails'}</strong>{' '}
                  <span className="forge-muted">
                    ({passCount}/{evaluated.length} met DC {currentDc})
                  </span>
                </div>
                <div className="forge-row wrap gap-2">
                  {evaluated.map((r) => (
                    <span key={r.id} className={`badge tabular ${r.passed ? '' : 'badge--danger'}`}>
                      {r.name}: {r.total} ({r.d20}{r.mod >= 0 ? `+${r.mod}` : r.mod}) {r.passed ? 'PASS' : 'FAIL'}
                    </span>
                  ))}
                </div>
              </div>
            );
          })()}
        </details>
      )}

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
