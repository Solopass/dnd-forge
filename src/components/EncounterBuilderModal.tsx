import { useEffect, useMemo, useRef, useState } from 'react';
import { crToXp, evaluateEncounterDifficulty, evaluateEncounterDifficulty2024, generateEncounter, normalizeCr, type GeneratorDifficulty } from '../engine/encounter-math';
import { simulateEncounterDifficulty } from '../engine/encounter-sim';
import type { SpawnFormation } from '../engine/spawn-formations';
import { dedupeCompendium } from '../engine/compendium-dedupe';
import { readStoredSourcePriority } from '../storage/source-priority';
import { BUILTIN_CONTENT_PACKS } from '../engine/srd-packs';
import { CompendiumEntity, CreatureSize } from '../types/compendium';
import { ModalDialog } from './ModalDialog';
import { defaultIconForEntity } from '../engine/icon-catalog';
import { EntityImage } from './EntityImage';
import {
  ENCOUNTER_WAVES_KEY,
  WAVES_CHANGED_EVENT,
  type EncounterPreset,
  readEncounterPresets,
  readWaveQueue,
  resolvePresetMonsters as resolveWaveMonsters,
  saveEncounterPresets,
  saveWaveQueue,
} from '../storage/encounter-waves';

export interface EncounterPartyOption {
  id: string;
  name: string;
  level: number;
  inEncounter: boolean;
}

interface EncounterBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  partyLevels: number[];
  /** Optional named party roster; when provided, defaults to PCs in the current encounter. */
  partyRoster?: EncounterPartyOption[];
  activeCharacterId?: string;
  ruleset?: '2014' | '2024';
  compendiumMonsters?: CompendiumEntity[];
  onSpawnMonsters: (monsters: CompendiumEntity[], formation?: SpawnFormation) => void;
  onLaunchAndStart?: (monsters: CompendiumEntity[], formation?: SpawnFormation) => void;
  onCreateCustomMonster: (entity: CompendiumEntity) => void;
  /** Opens the full Homebrew Builder on its Monster tab. */
  onOpenMonsterBuilder?: () => void;
  /** Opens the Print dialog on monster cards. */
  onPrintMonsterCards?: () => void;
}

function defaultSelectedPartyIds(roster: EncounterPartyOption[], activeCharacterId?: string): string[] {
  const inEnc = roster.filter((p) => p.inEncounter).map((p) => p.id);
  if (inEnc.length > 0) return inEnc;
  if (activeCharacterId && roster.some((p) => p.id === activeCharacterId)) return [activeCharacterId];
  return roster.length > 0 ? [roster[0]!.id] : [];
}

export function EncounterBuilderModal({
  isOpen,
  onClose,
  partyLevels,
  partyRoster,
  activeCharacterId,
  ruleset,
  compendiumMonsters = [],
  onSpawnMonsters,
  onLaunchAndStart,
  onCreateCustomMonster,
  onOpenMonsterBuilder,
  onPrintMonsterCards,
}: EncounterBuilderModalProps) {
  const [tab, setTab] = useState<'builder' | 'forge'>('builder');
  const [query, setQuery] = useState('');
  const [crFilter, setCrFilter] = useState<'all' | 'low' | 'mid' | 'high' | 'boss'>('all');
  const [sizeFilter, setSizeFilter] = useState<'all' | CreatureSize>('all');
  const [rulesetFilter, setRulesetFilter] = useState<'all' | '2014' | '2024'>('all');
  const [staged, setStaged] = useState<Array<{ entity: CompendiumEntity; count: number }>>([]);
  const [spawnFormation, setSpawnFormation] = useState<SpawnFormation>('cluster');
  const [presets, setPresets] = useState<EncounterPreset[]>(readEncounterPresets);
  const [waveQueue, setWaveQueue] = useState<EncounterPreset[]>(readWaveQueue);
  const [presetName, setPresetName] = useState('');
  const [selectedPartyIds, setSelectedPartyIds] = useState<string[]>(() =>
    partyRoster ? defaultSelectedPartyIds(partyRoster, activeCharacterId) : []
  );
  const wasOpenRef = useRef(isOpen);
  const prevActiveCharRef = useRef(activeCharacterId);

  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    const activeCharChanged = prevActiveCharRef.current !== activeCharacterId;
    wasOpenRef.current = isOpen;
    prevActiveCharRef.current = activeCharacterId;
    if (!isOpen || !partyRoster) return;
    if (justOpened || activeCharChanged) {
      setSelectedPartyIds(defaultSelectedPartyIds(partyRoster, activeCharacterId));
      return;
    }
    const validIds = new Set(partyRoster.map((p) => p.id));
    setSelectedPartyIds((prev) => {
      const kept = prev.filter((id) => validIds.has(id));
      return kept.length === prev.length ? prev : kept;
    });
  }, [isOpen, partyRoster, activeCharacterId]);

  useEffect(() => {
    const syncWaves = () => setWaveQueue(readWaveQueue());
    const syncPresets = () => setPresets(readEncounterPresets());
    if (isOpen) {
      syncWaves();
      syncPresets();
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === ENCOUNTER_WAVES_KEY) syncWaves();
    };
    window.addEventListener(WAVES_CHANGED_EVENT, syncWaves);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(WAVES_CHANGED_EVENT, syncWaves);
      window.removeEventListener('storage', onStorage);
    };
  }, [isOpen]);

  // Encounter generator
  const [genDifficulty, setGenDifficulty] = useState<GeneratorDifficulty>('medium');
  const [genMax, setGenMax] = useState(6);
  const [genTheme, setGenTheme] = useState('');
  const [genSeed, setGenSeed] = useState<number | null>(null);
  const [genNote, setGenNote] = useState<{ ok: boolean; text: string } | null>(null);

  // Custom Monster Forge fields
  const [mName, setMName] = useState('');
  const [mCr, setMCr] = useState('3');
  const [mSize, setMSize] = useState<CreatureSize>('large');
  const [mAc, setMAc] = useState(15);
  const [mHp, setMHp] = useState(65);
  const [mDex, setMDex] = useState(2);
  const [mSpeed, setMSpeed] = useState('40 ft');
  const [mAtkName, setMAtkName] = useState('Multiattack Strike');
  const [mAtkBonus, setMAtkBonus] = useState('+6');
  const [mDmg, setMDmg] = useState('2d8+4');
  const [mDmgType, setMDmgType] = useState('slashing');
  const [mTraits, setMTraits] = useState('Pack Tactics or Magic Resistance.');

  const allMonsters = useMemo(() => {
    const map = new Map<string, CompendiumEntity>();
    for (const m of BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities)) {
      if (m.category === 'monster') map.set(m.id, m);
    }
    for (const m of compendiumMonsters) {
      if (m.category === 'monster') map.set(m.id, m);
    }
    return dedupeCompendium(Array.from(map.values()), readStoredSourcePriority());
  }, [compendiumMonsters]);

  const filteredMonsters = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allMonsters.filter((m) => {
      if (q && !m.name.toLowerCase().includes(q)) return false;
      if (rulesetFilter !== 'all' && m.ruleset !== rulesetFilter) return false;
      if (sizeFilter !== 'all' && (m.monsterMeta?.size ?? 'medium') !== sizeFilter) return false;
      const xp = crToXp(m.monsterMeta?.cr);
      if (crFilter === 'low' && xp > 200) return false;
      if (crFilter === 'mid' && (xp <= 200 || xp > 1800)) return false;
      if (crFilter === 'high' && (xp <= 1800 || xp > 8400)) return false;
      if (crFilter === 'boss' && xp <= 8400) return false;
      return true;
    });
  }, [allMonsters, query, rulesetFilter, sizeFilter, crFilter]);

  const effectivePartyLevels = useMemo(() => {
    if (partyRoster && partyRoster.length > 0) {
      const chosen = partyRoster.filter((p) => selectedPartyIds.includes(p.id)).map((p) => p.level);
      return chosen.length > 0 ? chosen : [1];
    }
    return partyLevels;
  }, [partyRoster, selectedPartyIds, partyLevels]);

  const is2024Rules = rulesetFilter === '2024' || (rulesetFilter === 'all' && ruleset === '2024');

  const stagedCrs = staged.flatMap((s) =>
    Array.from({ length: s.count }, () => s.entity.monsterMeta?.cr ?? '1')
  );
  const diff = useMemo(
    () => evaluateEncounterDifficulty(effectivePartyLevels, stagedCrs),
    [effectivePartyLevels, stagedCrs]
  );
  const diff2024 = useMemo(
    () => evaluateEncounterDifficulty2024(effectivePartyLevels, stagedCrs),
    [effectivePartyLevels, stagedCrs]
  );

  const simRisk = useMemo(() => {
    if (staged.length === 0 || effectivePartyLevels.length === 0) return null;
    const party = effectivePartyLevels.map((lvl, i) => ({
      id: `pc-${i}`,
      hp: Math.max(8, lvl * 7 + 4),
      ac: 14 + Math.floor(lvl / 4),
      attackBonus: 3 + Math.floor((lvl + 1) / 2),
      avgDamage: 5 + Math.round(lvl * 1.4),
      initiativeBonus: 1 + Math.floor(lvl / 6),
    }));
    const enemies = staged.flatMap((s) => {
      const meta = s.entity.monsterMeta;
      const normCr = normalizeCr(meta?.cr ?? '1');
      const crNum = normCr.includes('/')
        ? (() => {
            const [num = NaN, den = NaN] = normCr.split('/').map(Number);
            return Number.isFinite(num) && Number.isFinite(den) && den > 0 ? num / den : 0.5;
          })()
        : (() => {
            const parsed = Number.parseFloat(normCr);
            return Number.isFinite(parsed) ? parsed : 1;
          })();
      const atkBonus = Math.max(2, Math.min(16, Math.round(3 + crNum * 0.6)));
      const avgDmg = Math.max(3, Math.round(4 + crNum * 5));
      return Array.from({ length: s.count }, (_, idx) => ({
        id: `${s.entity.id}-${idx}`,
        hp: Math.max(4, meta?.hp ?? 12),
        ac: meta?.ac ?? 12,
        attackBonus: atkBonus,
        avgDamage: avgDmg,
        initiativeBonus: meta?.dexModifier ?? 0,
      }));
    });
    return simulateEncounterDifficulty(party, enemies, { trials: 80, seed: 42 });
  }, [effectivePartyLevels, staged]);

  const addToStage = (entity: CompendiumEntity) => {
    setStaged((prev) => {
      const existing = prev.find((p) => p.entity.id === entity.id);
      if (existing) {
        return prev.map((p) => (p.entity.id === entity.id ? { ...p, count: p.count + 1 } : p));
      }
      return [...prev, { entity, count: 1 }];
    });
  };

  const runGenerator = (seed: number) => {
    const res = generateEncounter({
      partyLevels: effectivePartyLevels,
      difficulty: genDifficulty,
      monsterPool: allMonsters,
      theme: genTheme,
      maxMonsters: genMax,
      seed,
      ...(rulesetFilter === 'all' ? {} : { ruleset: rulesetFilter }),
    });
    setGenSeed(seed);
    if (!res.ok) {
      setGenNote({ ok: false, text: res.reason });
      return;
    }
    setStaged(res.groups.map((g) => ({ entity: g.entity, count: g.count })));
    setGenNote({
      ok: true,
      text: `${res.evaluation.rating}: ${res.groups.map((g) => `${g.count} ${g.entity.name}`).join(', ')} (${res.evaluation.adjustedXp} adjusted XP, ${res.template})`,
    });
  };

  const handleSpawnStaged = (startCombat = false) => {
    const expanded = staged.flatMap((s) => Array.from({ length: s.count }, () => s.entity));
    if (expanded.length === 0) return;
    if (startCombat && onLaunchAndStart) {
      onLaunchAndStart(expanded, spawnFormation);
    } else {
      onSpawnMonsters(expanded, spawnFormation);
    }
    setStaged([]);
    onClose();
  };

  const handleSavePreset = () => {
    const clean = presetName.trim();
    if (!clean || staged.length === 0) return;
    const next: EncounterPreset[] = [
      {
        id: `enc-preset-${Date.now().toString(36)}`,
        name: clean,
        items: staged.map((s) => ({ entityId: s.entity.id, name: s.entity.name, count: s.count })),
      },
      ...presets,
    ];
    setPresets(next);
    saveEncounterPresets(next);
    setPresetName('');
  };

  const handleQueueStagedWave = () => {
    if (staged.length === 0) return;
    const label = presetName.trim() || `Wave ${waveQueue.length + 1}`;
    const next: EncounterPreset[] = [
      ...waveQueue,
      {
        id: `enc-wave-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        name: label,
        items: staged.map((s) => ({ entityId: s.entity.id, name: s.entity.name, count: s.count })),
      },
    ];
    setWaveQueue(next);
    saveWaveQueue(next);
    setPresetName('');
  };

  const handleQueuePresetWave = (preset: EncounterPreset) => {
    const next: EncounterPreset[] = [
      ...waveQueue,
      {
        ...preset,
        id: `enc-wave-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      },
    ];
    setWaveQueue(next);
    saveWaveQueue(next);
  };

  const handleSpawnNextWave = () => {
    const [head, ...rest] = waveQueue;
    if (!head) return;
    const list = resolvePresetMonsters(head);
    if (list.length === 0) {
      setGenNote({ ok: false, text: `Could not find any monsters for wave "${head.name}" in the compendium.` });
      return;
    }
    onSpawnMonsters(list, spawnFormation);
    setWaveQueue(rest);
    saveWaveQueue(rest);
    onClose();
  };

  const resolvePresetMonsters = (preset: EncounterPreset): CompendiumEntity[] =>
    resolveWaveMonsters(preset, allMonsters);

  const handleCreateCustom = (spawnNow: boolean) => {
    const clean = mName.trim();
    if (!clean) return;
    const entity: CompendiumEntity = {
      id: `custom-mob-${Date.now().toString(36)}`,
      name: clean,
      source: 'Custom Forge',
      ruleset: rulesetFilter === 'all' ? '2014' : rulesetFilter,
      category: 'monster',
      monsterMeta: {
        ac: Math.max(5, mAc),
        hp: Math.max(1, mHp),
        dexModifier: mDex,
        cr: mCr.trim() || '1',
        size: mSize,
        speeds: mSpeed.trim() || '30 ft',
      },
      activities: [
        {
          id: `act-${Date.now().toString(36)}`,
          name: mAtkName.trim() || 'Strike',
          type: 'attack',
          actionEconomy: 'action',
          attackBonusFormula: mAtkBonus.trim() || '+4',
          damageFormula: mDmg.trim() || '1d8+2',
          damageType: mDmgType.trim() || 'slashing',
        },
      ],
      entries: [mTraits.trim() || 'Custom forged creature.'],
    };
    onCreateCustomMonster(entity);
    if (spawnNow) {
      onSpawnMonsters([entity], spawnFormation);
    }
    setMName('');
    onClose();
  };

  return (
    <ModalDialog isOpen={isOpen} wide onClose={onClose} title="Encounter Builder & Monster Forge">
      <div className="forge-stack">
        <div className="pill-row">
          <button
            type="button"
            className={`pill ${tab === 'builder' ? 'active' : ''}`}
            onClick={() => setTab('builder')}
          >
            Encounter Builder
          </button>
          <button
            type="button"
            className={`pill ${tab === 'forge' ? 'active' : ''}`}
            onClick={() => setTab('forge')}
          >
            Custom Monster Forge
          </button>
        </div>

        {tab === 'builder' && (
          <div className="forge-stack">
            {partyRoster && partyRoster.length > 0 && (
              <div className="subpanel forge-row wrap gap-2" role="group" aria-label="Encounter party members">
                <span className="muted-label">Party ({selectedPartyIds.length}):</span>
                {partyRoster.map((pc) => {
                  const selected = selectedPartyIds.includes(pc.id);
                  return (
                    <button
                      key={pc.id}
                      type="button"
                      className={`pill ${selected ? 'active' : ''}`}
                      aria-pressed={selected}
                      onClick={() =>
                        setSelectedPartyIds((prev) =>
                          prev.includes(pc.id) ? prev.filter((id) => id !== pc.id) : [...prev, pc.id]
                        )
                      }
                    >
                      {pc.name} (Lv {pc.level})
                    </button>
                  );
                })}
                {partyRoster.length > 1 && (
                  <>
                    {partyRoster.some((p) => p.inEncounter) && (
                      <button
                        type="button"
                        className="pill"
                        onClick={() => setSelectedPartyIds(partyRoster.filter((p) => p.inEncounter).map((p) => p.id))}
                      >
                        In Encounter
                      </button>
                    )}
                    <button
                      type="button"
                      className="pill"
                      onClick={() => setSelectedPartyIds(partyRoster.map((p) => p.id))}
                    >
                      All
                    </button>
                  </>
                )}
              </div>
            )}

            <div className="subpanel forge-row-between enc-thresholds-bar">
              <div className="forge-row wrap">
                {is2024Rules ? (
                  <>
                    <span className="muted-label">2024 XP:</span>
                    <span className="badge tabular">Low {diff2024.budgets.low}</span>
                    <span className="badge tabular">Moderate {diff2024.budgets.moderate}</span>
                    <span className="badge tabular">High {diff2024.budgets.high}</span>
                  </>
                ) : (
                  <>
                    <span className="badge tabular">Easy {diff.thresholds.easy}</span>
                    <span className="badge tabular">Med {diff.thresholds.medium}</span>
                    <span className="badge tabular">Hard {diff.thresholds.hard}</span>
                    <span className="badge tabular">Deadly {diff.thresholds.deadly}</span>
                  </>
                )}
              </div>
              <div className="forge-row">
                <span className="badge tabular">
                  {is2024Rules ? (
                    <>Staged: <strong>{diff2024.rawXp} XP</strong> ({diff2024.rating})</>
                  ) : (
                    <>Staged: <strong>{diff.adjustedXp} adj XP</strong> ({diff.rating})</>
                  )}
                </span>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={staged.length === 0}
                  onClick={() => handleSpawnStaged(false)}
                >
                  Spawn ({stagedCrs.length})
                </button>
              </div>
            </div>

            <div className="subpanel forge-stack encgen">
              <div className="forge-row wrap gap-2">
                <span className="muted-label">Generate an encounter:</span>
                <select className="select" aria-label="Generator difficulty" value={genDifficulty} onChange={(e) => setGenDifficulty(e.target.value as GeneratorDifficulty)}>
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                  <option value="deadly">Deadly</option>
                </select>
                <label className="forge-row">
                  <span className="muted-label">Max monsters</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    className="input input-compact encgen__max"
                    value={genMax}
                    onChange={(e) => setGenMax(Math.max(1, Math.min(20, Number.parseInt(e.target.value, 10) || 1)))}
                  />
                </label>
                <input
                  type="text"
                  className="input encgen__filter"
                  aria-label="Generator filter"
                  placeholder="Filter: undead, dragon, goblin..."
                  value={genTheme}
                  onChange={(e) => setGenTheme(e.target.value)}
                />
                <button type="button" className="btn btn-primary" onClick={() => runGenerator(Date.now() % 2147483647)}>
                  Generate
                </button>
                {genSeed !== null && (
                  <button type="button" className="btn" onClick={() => runGenerator((genSeed + 1) % 2147483647)}>
                    Reroll
                  </button>
                )}
              </div>
              {genNote && (
                <div role="status" className={genNote.ok ? 'text-md' : 'builder-error'}>
                  {genNote.text}
                </div>
              )}
            </div>

            {presets.length > 0 && (
              <div className="forge-row wrap gap-2">
                <span className="muted-label">Saved Presets:</span>
                {presets.map((pr) => (
                  <span key={pr.id} className="subpanel forge-row enc-preset-chip">
                    <strong className="text-sm">{pr.name}</strong>
                    <button
                      type="button"
                      className="pill"
                      onClick={() => {
                        const byId = new Map<string, { entity: CompendiumEntity; count: number }>();
                        for (const item of pr.items) {
                          const found =
                            allMonsters.find((m) => m.id === item.entityId) ??
                            allMonsters.find((m) => m.name.toLowerCase() === item.name.toLowerCase());
                          if (!found) continue;
                          const prev = byId.get(found.id);
                          if (prev) prev.count += item.count;
                          else byId.set(found.id, { entity: found, count: item.count });
                        }
                        setStaged(Array.from(byId.values()));
                      }}
                    >
                      Load
                    </button>
                    <button
                      type="button"
                      className="pill"
                      title="Add this preset to the wave queue"
                      onClick={() => handleQueuePresetWave(pr)}
                    >
                      + Queue
                    </button>
                    <button
                      type="button"
                      className="pill"
                      title="Spawn this preset as a reinforcement wave without restarting combat"
                      onClick={() => {
                        const list = resolvePresetMonsters(pr);
                        if (list.length === 0) return;
                        onSpawnMonsters(list, spawnFormation);
                        onClose();
                      }}
                    >
                      + Wave
                    </button>
                    <button
                      type="button"
                      className="pill active"
                      onClick={() => {
                        const list = resolvePresetMonsters(pr);
                        if (list.length === 0) return;
                        if (onLaunchAndStart) onLaunchAndStart(list, spawnFormation);
                        else onSpawnMonsters(list, spawnFormation);
                        onClose();
                      }}
                    >
                      Launch!
                    </button>
                    <button
                      type="button"
                      className="pill"
                      onClick={() => {
                        const next = presets.filter((x) => x.id !== pr.id);
                        setPresets(next);
                        saveEncounterPresets(next);
                      }}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}

            {waveQueue.length > 0 && (
              <div className="subpanel forge-row wrap gap-2" aria-label="Encounter wave queue">
                <span className="muted-label">Wave Queue:</span>
                {waveQueue.map((wv, idx) => (
                  <span key={wv.id} className="forge-row enc-preset-chip">
                    <strong className="text-sm">
                      W{idx + 1}: {wv.name} ({wv.items.reduce((s, it) => s + it.count, 0)})
                    </strong>
                    <button
                      type="button"
                      className="pill"
                      aria-label={`Remove ${wv.name} from wave queue`}
                      onClick={() => {
                        const next = waveQueue.filter((x) => x.id !== wv.id);
                        setWaveQueue(next);
                        saveWaveQueue(next);
                      }}
                    >
                      ×
                    </button>
                  </span>
                ))}
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleSpawnNextWave}
                  title="Spawn Wave 1 as reinforcements without restarting initiative"
                >
                  Spawn Next Wave
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setWaveQueue([]);
                    saveWaveQueue([]);
                  }}
                >
                  Clear Queue
                </button>
              </div>
            )}

            <div className="forge-row wrap">
              <input
                type="text"
                className="input enc-search-input"
                aria-label="Search monsters by name"
                placeholder="Search monsters by name..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <select
                className="select"
                aria-label="Filter by CR tier"
                value={crFilter}
                onChange={(e) => setCrFilter(e.target.value as typeof crFilter)}
              >
                <option value="all">All CRs</option>
                <option value="low">CR 0–1 (Tier 1)</option>
                <option value="mid">CR 2–5 (Tier 2)</option>
                <option value="high">CR 6–12 (Tier 3)</option>
                <option value="boss">CR 13+ (Boss)</option>
              </select>
              <select
                className="select"
                aria-label="Filter by ruleset"
                value={rulesetFilter}
                onChange={(e) => setRulesetFilter(e.target.value as typeof rulesetFilter)}
              >
                <option value="all">All Rules ({allMonsters.length})</option>
                <option value="2024">2024 SRD 5.2</option>
                <option value="2014">2014 SRD 5.1</option>
              </select>
              <select
                className="select"
                aria-label="Filter by size"
                value={sizeFilter}
                onChange={(e) => setSizeFilter(e.target.value as typeof sizeFilter)}
              >
                <option value="all">All Sizes</option>
                <option value="tiny">Tiny</option>
                <option value="small">Small</option>
                <option value="medium">Medium</option>
                <option value="large">Large</option>
                <option value="huge">Huge</option>
                <option value="gargantuan">Gargantuan</option>
              </select>
            </div>

            <div className="table-wrapper enc-table-wrap">
              <table className="forge-table">
                <thead>
                  <tr>
                    <th>Monster</th>
                    <th>CR</th>
                    <th>Size</th>
                    <th>AC / HP</th>
                    <th>Add</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMonsters.slice(0, 80).map((m) => (
                    <tr key={m.id}>
                      <th scope="row">
                        <div className="forge-row gap-2">
                          <EntityImage src={m.imageUrl} icon={m.icon ?? defaultIconForEntity(m)} name={m.name} category="monster" size="thumb" />
                          <span>{m.name}</span>
                          <span className="badge enc-ruleset-badge">{m.ruleset}</span>
                        </div>
                      </th>
                      <td data-label="CR" className="tabular">{normalizeCr(m.monsterMeta?.cr ?? '1')}</td>
                      <td data-label="Size">{m.monsterMeta?.size ?? 'medium'}</td>
                      <td data-label="AC / HP" className="tabular">
                        AC {m.monsterMeta?.ac ?? 12} • {m.monsterMeta?.hp ?? 10} HP
                      </td>
                      <td data-label="Add">
                        <button type="button" className="btn" onClick={() => addToStage(m)}>
                          + Stage
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredMonsters.length > 80 && (
                    <tr>
                      <td colSpan={5} className="forge-muted text-sm">
                        Showing first 80 of {filteredMonsters.length} monsters — narrow your search to see more.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Below the table on purpose: staging must not push the rows under the cursor (audit D4) */}
            {staged.length > 0 && (
              <div className="forge-stack gap-2">
                <div className="pill-row">
                  {staged.map((s) => (
                    <button
                      key={s.entity.id}
                      type="button"
                      className="pill active"
                      title="Click to remove one"
                      onClick={() =>
                        setStaged((prev) =>
                          prev
                            .map((p) => (p.entity.id === s.entity.id ? { ...p, count: p.count - 1 } : p))
                            .filter((p) => p.count > 0)
                        )
                      }
                    >
                      {s.count}× {s.entity.name} (CR {s.entity.monsterMeta?.cr ?? '?'}) ×
                    </button>
                  ))}
                </div>
                {simRisk && (
                  <div className="subpanel forge-row wrap gap-2" aria-label="Simulated encounter risk">
                    <span className="badge tabular">Sim: {simRisk.difficulty.toUpperCase()}</span>
                    <span className="text-sm tabular">~{simRisk.expectedRounds} rd</span>
                    <span className="text-sm tabular">Party HP loss: {simRisk.avgPartyHpLossPct}%</span>
                    <span className="text-sm tabular">TPK risk: {simRisk.tpkRiskPct}%</span>
                  </div>
                )}
                <div className="forge-row wrap gap-2">
                  <input
                    type="text"
                    className="input enc-preset-input"
                    aria-label="Encounter preset name"
                    placeholder="Preset name (e.g. Goblin Ambush)..."
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn"
                    disabled={!presetName.trim()}
                    onClick={handleSavePreset}
                  >
                    Save Preset
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={handleQueueStagedWave}
                    title="Add the staged monsters to the wave queue"
                  >
                    Queue Wave
                  </button>
                  <select
                    className="select"
                    aria-label="Spawn formation"
                    value={spawnFormation}
                    onChange={(e) => setSpawnFormation(e.target.value as SpawnFormation)}
                    title="Battlemap placement formation for spawned monsters"
                  >
                    <option value="cluster">Formation: Cluster</option>
                    <option value="line">Formation: Battle Line</option>
                    <option value="ambush">Formation: Ambush Ring</option>
                    <option value="flank">Formation: Flank Pincer</option>
                  </select>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => handleSpawnStaged(false)}
                  >
                    Spawn ({staged.reduce((s, x) => s + x.count, 0)})
                  </button>
                  {onLaunchAndStart && (
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => handleSpawnStaged(true)}
                      title="Spawn monsters and immediately flash Roll Initiative!"
                    >
                      Launch &amp; Start!
                    </button>
                  )}
                </div>
              </div>
            )}

          </div>
        )}

        {tab === 'forge' && (
          <div className="subpanel forge-stack enc-forge-panel">
            {onPrintMonsterCards && (
              <div>
                <button type="button" className="btn" onClick={onPrintMonsterCards}>
                  Print monster cards
                </button>
              </div>
            )}
            {onOpenMonsterBuilder && (
              <div className="forge-row-between wrap gap-2">
                <span className="forge-muted text-md">Need traits, several attacks, saves or a CR check? Use the full builder.</span>
                <button type="button" className="btn" onClick={onOpenMonsterBuilder}>
                  Open Homebrew Builder
                </button>
              </div>
            )}
            <div className="forge-row wrap">
              <input
                type="text"
                className="input enc-forge-name"
                aria-label="Monster name"
                placeholder="Monster Name (e.g. Ashfang Drake)"
                value={mName}
                onChange={(e) => setMName(e.target.value)}
              />
              <input
                type="text"
                className="input enc-w-80"
                aria-label="Challenge rating"
                placeholder="CR"
                value={mCr}
                onChange={(e) => setMCr(e.target.value)}
              />
              <select
                className="select"
                aria-label="Monster size"
                value={mSize}
                onChange={(e) => setMSize(e.target.value as CreatureSize)}
              >
                <option value="tiny">Tiny</option>
                <option value="small">Small</option>
                <option value="medium">Medium</option>
                <option value="large">Large</option>
                <option value="huge">Huge</option>
                <option value="gargantuan">Gargantuan</option>
              </select>
            </div>
            <div className="forge-row wrap">
              <label className="forge-row">
                <span className="muted-label">AC</span>
                <input
                  type="number"
                  className="input input-compact enc-w-64"
                  value={mAc}
                  onChange={(e) => {
                    const parsed = Number.parseInt(e.target.value, 10);
                    setMAc(Number.isFinite(parsed) ? parsed : 0);
                  }}
                />
              </label>
              <label className="forge-row">
                <span className="muted-label">HP</span>
                <input
                  type="number"
                  className="input input-compact enc-w-74"
                  value={mHp}
                  onChange={(e) => {
                    const parsed = Number.parseInt(e.target.value, 10);
                    setMHp(Number.isFinite(parsed) ? parsed : 0);
                  }}
                />
              </label>
              <label className="forge-row">
                <span className="muted-label">DEX</span>
                <input
                  type="number"
                  className="input input-compact enc-w-60"
                  value={mDex}
                  onChange={(e) => setMDex(Number.parseInt(e.target.value, 10) || 0)}
                />
              </label>
              <input
                type="text"
                className="input enc-forge-speed"
                aria-label="Monster speeds"
                placeholder="Speeds (e.g. 40 ft, Fly 60 ft)"
                value={mSpeed}
                onChange={(e) => setMSpeed(e.target.value)}
              />
            </div>
            <div className="forge-row wrap">
              <input
                type="text"
                className="input enc-forge-atk-name"
                aria-label="Primary attack name"
                placeholder="Primary Attack Name"
                value={mAtkName}
                onChange={(e) => setMAtkName(e.target.value)}
              />
              <input
                type="text"
                className="input enc-w-70"
                aria-label="Attack bonus"
                placeholder="+Atk"
                value={mAtkBonus}
                onChange={(e) => setMAtkBonus(e.target.value)}
              />
              <input
                type="text"
                className="input enc-w-100"
                aria-label="Damage formula"
                placeholder="Damage"
                value={mDmg}
                onChange={(e) => setMDmg(e.target.value)}
              />
              <input
                type="text"
                className="input enc-w-110"
                aria-label="Damage type"
                placeholder="Type"
                value={mDmgType}
                onChange={(e) => setMDmgType(e.target.value)}
              />
            </div>
            <textarea
              className="textarea"
              rows={3}
              aria-label="Monster traits and notes"
              placeholder="Traits, resistances, or tactical notes..."
              value={mTraits}
              onChange={(e) => setMTraits(e.target.value)}
            />
            <div className="forge-row">
              <button
                type="button"
                className="btn btn-primary"
                disabled={!mName.trim()}
                onClick={() => handleCreateCustom(true)}
              >
                Save to Compendium &amp; Spawn
              </button>
              <button
                type="button"
                className="btn"
                disabled={!mName.trim()}
                onClick={() => handleCreateCustom(false)}
              >
                Save to Compendium Only
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalDialog>
  );
}
