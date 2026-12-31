import { useState } from 'react';
import {
  type GeneratedEncounter,
  generateRandomEncounter,
  generateRandomNpc,
  generateRandomTavern,
} from '../../engine/improv';
import type { CampaignEntry } from '../../types/campaign';
import type { RawCharacterState } from '../../types/character';

interface ImprovTabProps {
  characterList: RawCharacterState[];
  onUpsertEntry: (entry: Omit<CampaignEntry, 'updatedAt'>) => void;
  onSpawnImprovEncounter?: (enc: GeneratedEncounter) => void;
}

export function ImprovTab({
  characterList,
  onUpsertEntry,
  onSpawnImprovEncounter,
}: ImprovTabProps) {
  const [previewNpc, setPreviewNpc] = useState<Omit<CampaignEntry, 'id' | 'updatedAt'> | null>(null);
  const [previewTavern, setPreviewTavern] = useState<Omit<CampaignEntry, 'id' | 'updatedAt'> | null>(null);
  const [improvEnv, setImprovEnv] = useState<'Dungeon' | 'Forest' | 'Urban' | 'Underdark'>('Dungeon');
  const [previewEnc, setPreviewEnc] = useState<GeneratedEncounter | null>(null);

  return (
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
  );
}
