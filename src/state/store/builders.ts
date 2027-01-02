import { useCallback } from 'react';
import type { CompendiumEntity } from '../../types/compendium';
import { entityToDraft, type BuilderDraft } from '../../engine/entity-builder';
import { sanitizeEntity } from '../../engine/import-normalize';
import { upsertCompendiumEntities } from '../../storage/db';
import type { StoreCore } from './core';
import type { useContentImportActions } from './content-import';

export type SaveBuiltResult = { ok: true; entity: CompendiumEntity } | { ok: false; error: string };

export interface SaveBuiltOptions {
  /** Spell or item: also put a copy on the active character's sheet. */
  addToSheet?: boolean;
  /** Monster: also add it to the current encounter. */
  addToEncounter?: boolean;
}

export type BuilderDeps = Pick<ReturnType<typeof useContentImportActions>, 'addCompendiumItemToSheet'>;

/** Homebrew builder: save a built monster / spell / item to the compendium, and open any entry as a draft to copy. */
export function useBuilderActions(core: StoreCore, deps: BuilderDeps) {
  const { db, effectiveCompendium, setCompendium, appendLog, pushToast } = core;
  const { addCompendiumItemToSheet } = deps;

  const saveBuiltEntity = useCallback(
    async (built: CompendiumEntity, options: SaveBuiltOptions = {}): Promise<SaveBuiltResult> => {
      // The builder already cleaned it; run it again so nothing but clean data can reach the database.
      const res = sanitizeEntity(built, { defaultRuleset: 'homebrew', sourceLabel: 'Homebrew' });
      if (!res.ok) {
        appendLog(`Homebrew "${built.name}" was not saved: ${res.reason}.`, 'warn');
        pushToast(`Not saved: ${res.reason}`, 'warn');
        return { ok: false, error: res.reason };
      }
      const entity = res.entity;
      try {
        await upsertCompendiumEntities([entity], {}, db);
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        appendLog(`Homebrew "${entity.name}" was not saved: ${error}.`, 'warn');
        return { ok: false, error };
      }
      setCompendium((prev) => [entity, ...prev.filter((e) => e.id !== entity.id)]);
      if (entity.category === 'monster' ? options.addToEncounter : options.addToSheet) addCompendiumItemToSheet(entity);
      appendLog(`Saved homebrew "${entity.name}" (${entity.category}).`, 'info');
      pushToast(`Saved "${entity.name}" to the compendium`, 'info');
      return { ok: true, entity };
    },
    [setCompendium, appendLog, pushToast, addCompendiumItemToSheet]
  );

  /** A draft of an existing compendium entry with a new identity: edit it, then save to make a homebrew copy. Null when the builders do not cover that kind of entry. */
  const duplicateAsHomebrew = useCallback(
    (id: string): BuilderDraft | null => {
      const found = effectiveCompendium.find((e) => e.id === id);
      return found ? entityToDraft(found, { copy: true }) : null;
    },
    [effectiveCompendium]
  );

  return { saveBuiltEntity, duplicateAsHomebrew };
}
