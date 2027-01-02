import { useEffect, type Dispatch, type SetStateAction } from 'react';
import type { CampaignRecord } from '../../types/campaign';
import type { RawCharacterState } from '../../types/character';
import type { BattlemapScene, CombatEncounterState } from '../../types/combat';
import type { CompendiumEntity } from '../../types/compendium';
import type { DuplicateDecision } from '../../engine/compendium-dedupe';
import type { ContentFix } from '../../types/content-fix';
import type { InstalledPack } from '../../types/pack';
import { BUILTIN_CONTENT_PACKS, RETIRED_BUILTIN_IDS } from '../../engine/srd-packs';
import { CUSTOM_REPO_CHARACTERS, loadCustomRepoEntities } from '../../engine/custom-content-loader';
import { fetchCampaignPackFromGitHub, fetchFree5eSpellClassPatch, toInstalledPack } from '../../engine/campaign-repo-sync';
import { summarizeReport } from '../../engine/import-pipeline';
import { migrateCampaignPacks } from '../../engine/campaign-packs';
import { buildVariantBaseIndex, migrateCharacterVariants } from '../../engine/magic-variants';
import { entitiesWithCleanNames } from '../../engine/import-normalize';
import { BUILTIN_FINGERPRINT_KEY, builtinFingerprint } from '../../engine/builtin-fingerprint';
import {
  type DndForgeDatabase,
  removeFree5eIndexJunk,
  saveCampaign,
  saveCharacter,
  saveEncounter,
  savePack,
  upsertCompendiumEntities,
} from '../../storage/db';
import { APP_VERSION } from '../../version';
import type { ConsoleLine, LogOptions } from './types';

interface UseStoreHydrationInput {
  db: DndForgeDatabase;
  initialCharacter: RawCharacterState;
  initialEncounter: CombatEncounterState;
  defaultCampaign: CampaignRecord;
  readActiveCharacterId: () => string | null;
  appendLog: (text: string, tone?: ConsoleLine['tone'], opts?: LogOptions) => void;
  setRawChar: Dispatch<SetStateAction<RawCharacterState>>;
  setCharacterList: Dispatch<SetStateAction<RawCharacterState[]>>;
  setEncounter: Dispatch<SetStateAction<CombatEncounterState>>;
  setEncounterList: Dispatch<SetStateAction<CombatEncounterState[]>>;
  setCampaign: Dispatch<SetStateAction<CampaignRecord>>;
  setCampaignList: Dispatch<SetStateAction<CampaignRecord[]>>;
  setScenes: Dispatch<SetStateAction<BattlemapScene[]>>;
  setDupDecisions: Dispatch<SetStateAction<DuplicateDecision[]>>;
  setContentFixes: Dispatch<SetStateAction<ContentFix[]>>;
  setPacks: Dispatch<SetStateAction<InstalledPack[]>>;
  setCompendium: Dispatch<SetStateAction<CompendiumEntity[]>>;
  setFree5eSyncing: Dispatch<SetStateAction<boolean>>;
  setStartupDone: Dispatch<SetStateAction<boolean>>;
}

/** One-time startup hydration from Dexie, built-in SRD packs, custom content, and Free5e auto-sync. */
export function useStoreHydration({
  db,
  initialCharacter,
  initialEncounter,
  defaultCampaign,
  readActiveCharacterId,
  appendLog,
  setRawChar,
  setCharacterList,
  setEncounter,
  setEncounterList,
  setCampaign,
  setCampaignList,
  setScenes,
  setDupDecisions,
  setContentFixes,
  setPacks,
  setCompendium,
  setFree5eSyncing,
  setStartupDone,
}: UseStoreHydrationInput): void {
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [allSaved, savedEncounters, savedCampaigns, savedScenes] = await Promise.all([
          db.characters.toArray(),
          db.encounters.toArray(),
          db.campaigns.toArray(),
          db.scenes.toArray(),
        ]);
        if (!active) return;
        if (allSaved.length > 0) {
          const existingIds = new Set(allSaved.map((c) => c.id));
          const missingRepoChars = CUSTOM_REPO_CHARACTERS.filter((c) => !existingIds.has(c.id));
          for (const rc of missingRepoChars) {
            await saveCharacter(rc, db);
          }
          // Old saves hold "+1 Longsword" as its own item: turn it into the base item + magic bonus.
          const variantIdx = buildVariantBaseIndex(BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities));
          const combined: RawCharacterState[] = [];
          for (const ch of [...allSaved, ...missingRepoChars]) {
            const m = migrateCharacterVariants(ch, variantIdx);
            if (m.changed) await saveCharacter(m.character, db);
            combined.push(m.character);
          }
          setCharacterList(combined);
          // open the sheet that was open before the reload
          const lastId = readActiveCharacterId();
          setRawChar(combined.find((c) => c.id === lastId) ?? combined[0]!);
        } else {
          await saveCharacter(initialCharacter, db);
          await upsertCompendiumEntities(initialCharacter.items, { trackChange: false }, db);
          for (const rc of CUSTOM_REPO_CHARACTERS) {
            await saveCharacter(rc, db);
          }
          if (active && CUSTOM_REPO_CHARACTERS.length > 0) {
            setCharacterList([initialCharacter, ...CUSTOM_REPO_CHARACTERS]);
          }
        }
        if (savedEncounters.length > 0) {
          setEncounterList(savedEncounters);
          const primary =
            savedEncounters.find((e) => e.id === initialEncounter.id) ?? savedEncounters[0]!;
          setEncounter(primary);
        } else {
          await saveEncounter(initialEncounter, db);
          if (active) setEncounterList([initialEncounter]);
        }
        if (savedCampaigns.length > 0) {
          // older saves have one `externalRepo` and no `packs`: it becomes packs[0]
          const campaigns: CampaignRecord[] = [];
          for (const c of savedCampaigns) {
            const m = migrateCampaignPacks(c);
            if (m !== c) await saveCampaign(m, db);
            campaigns.push(m);
          }
          if (active) {
            setCampaignList(campaigns);
            setCampaign(campaigns[0]!);
          }
        } else {
          await saveCampaign(defaultCampaign, db);
          if (active) setCampaignList([defaultCampaign]);
        }
        if (active && savedScenes.length > 0) {
          setScenes(savedScenes);
        }
        const savedDecisions = await db.dupDecisions.toArray();
        if (active) setDupDecisions(savedDecisions);
        const savedFixes = await db.contentFixes.toArray();
        if (active) setContentFixes(savedFixes);
        const savedPacks = await db.packs.toArray();
        if (active) setPacks(savedPacks);
        const basePackEntities = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities);
        const customRepoEntities = await loadCustomRepoEntities();
        const combinedEntities = [...basePackEntities, ...customRepoEntities];
        // built-in rows only change with a new app version: skip re-writing them when the fingerprint
        // matches and every row is still there (always write in dev, where content files change live)
        const builtinIds = combinedEntities.map((e) => e.id);
        const fingerprint = builtinFingerprint(APP_VERSION, builtinIds);
        let canSkipBuiltins = false;
        if (!import.meta.env.DEV) {
          try {
            if (localStorage.getItem(BUILTIN_FINGERPRINT_KEY) === fingerprint) {
              const have = await db.compendium.where(':id').anyOf(builtinIds).primaryKeys();
              canSkipBuiltins = have.length === new Set(builtinIds).size;
            }
          } catch {
            // no storage or a read error: just upsert
          }
        }
        if (!canSkipBuiltins) {
          await upsertCompendiumEntities(combinedEntities, { trackChange: false }, db);
          try {
            localStorage.setItem(BUILTIN_FINGERPRINT_KEY, fingerprint);
          } catch {
            // ignore
          }
        }
        await removeFree5eIndexJunk(db);
        // rebuildable built-in rows that were retired (sheet copies are untouched)
        await db.compendium.bulkDelete([...RETIRED_BUILTIN_IDS]);
        let refreshed = await db.compendium.toArray();
        // old Free5e syncs stored names like "&#160;&#160;Dulcimer": clean them in place (same ids)
        const renamed = entitiesWithCleanNames(refreshed);
        if (renamed.length > 0) {
          await upsertCompendiumEntities(renamed, { trackChange: false }, db);
          const renamedById = new Map(renamed.map((e) => [e.id, e]));
          refreshed = refreshed.map((e) => renamedById.get(e.id) ?? e);
        }
        if (active && refreshed.length > 0) {
          setCompendium(refreshed);
        } else if (active && customRepoEntities.length > 0) {
          setCompendium(combinedEntities);
        }

        const hasFree5e = refreshed.some((e) => e.id.startsWith('free5e-'));
        let alreadyAutoSynced = false;
        try {
          alreadyAutoSynced =
            typeof localStorage !== 'undefined' &&
            localStorage.getItem('sidereroll-free5e-autosynced') === '1';
        } catch {
          // no storage or blocked: treat as not synced
        }
        // installs from before class spell lists were read: fetch just those pages once, quietly
        const CLASSES_FLAG = 'sidereroll-free5e-classes-v1';
        let classesDone = true;
        try {
          classesDone = typeof localStorage === 'undefined' || localStorage.getItem(CLASSES_FLAG) === '1';
        } catch {
          // no storage: skip the catch-up
        }
        if (active && hasFree5e && !classesDone) {
          void fetchFree5eSpellClassPatch(refreshed.filter((e) => e.id.startsWith('free5e-') && e.category === 'spell'))
            .then(async (changed) => {
              if (!active || changed === null) return;
              if (changed.length > 0) {
                await upsertCompendiumEntities(changed, { trackChange: false }, db);
                setCompendium((prev) => {
                  const map = new Map(changed.map((e) => [e.id, e]));
                  return prev.map((e) => map.get(e.id) ?? e);
                });
                appendLog(`Free5e: added class spell lists to ${changed.length} spells.`, 'info');
              }
              try {
                localStorage.setItem(CLASSES_FLAG, '1');
              } catch {
                // ignore
              }
            })
            .catch(() => {
              // offline: try again next start
            });
        }
        if (active && !hasFree5e && !alreadyAutoSynced) {
          setFree5eSyncing(true);
          void fetchCampaignPackFromGitHub({ owner: 'Solopass', repo: 'free5e', branch: 'main' })
            .then(async (res) => {
              if (!active || res.entities.length === 0) return;
              await upsertCompendiumEntities(res.entities, { trackChange: false }, db);
              const packRecord = toInstalledPack(res, { owner: 'Solopass', repo: 'free5e', branch: 'main' });
              await savePack(packRecord, db);
              setPacks((prev) => [...prev.filter((p) => p.id !== packRecord.id), packRecord]);
              setCompendium((prev) => {
                const map = new Map(prev.map((e) => [e.id, e]));
                for (const e of res.entities) map.set(e.id, e);
                return Array.from(map.values());
              });
              try {
                localStorage.setItem('sidereroll-free5e-autosynced', '1');
              } catch {
                // ignore
              }
              appendLog(`Auto-synced ${res.entities.length} Free5e items from Solopass/free5e (${summarizeReport(res.report)}).`, 'info');
            })
            .catch(() => {
              // manual sync button remains available in Packs / DM Hub
            })
            .finally(() => {
              if (active) setFree5eSyncing(false);
            });
        }
      } catch (err) {
        appendLog(`Storage hydration warning: ${String(err)}`, 'warn');
      } finally {
        if (active) setStartupDone(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [db, initialCharacter, initialEncounter, defaultCampaign, appendLog]);
}
