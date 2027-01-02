import { useCallback, useMemo, useRef } from 'react';
import { RawCharacterState } from '../../types/character';
import { CompendiumEntity } from '../../types/compendium';
import {
  buildImportReport,
  resultFromCharacter,
  runImportPipeline,
  runImportPipelineOnEntities,
  summarizeReport,
  type ImportReport,
  type PipelineResult,
} from '../../engine/import-pipeline';
import { buildCharacterFromPdfFields, readDdbPdfFields } from '../../engine/ddb-pdf-importer';
import { combineSuggestions, suggestRulesetFromDdbFields, type ChoosableRuleset } from '../../engine/ruleset-suggestion';
import { BUILTIN_CONTENT_PACKS } from '../../engine/srd-packs';
import {
  applyDuplicateDecisions,
  dedupeCompendium,
  type DuplicateAction,
  type DuplicateDecision,
  type NearDuplicateGroup,
  normalizeEntityName,
} from '../../engine/compendium-dedupe';
import { foldMagicVariants } from '../../engine/magic-variants';
import { planEntityImport } from '../../engine/import-preview';
import { buildClassIndex, getClassDefinition, prepareImportedCharacter } from '../../engine/classes';
import { parseCharacterJson } from '../../engine/character-json';
import { buildCampaignPackExport, fetchPackFromGitHub, getStoredGithubPat, probeRepoAccess, pushFileToGitHubRepo, resolveCommitSha, toInstalledPack, tryFetchExistingManifest } from '../../engine/campaign-repo-sync';
import {
  failureMessage,
  isCurrentAt,
  migrateCampaignPacks,
  packKey,
  syncSummary,
  type TablePack,
  type TablePackResult,
} from '../../engine/campaign-packs';
import { diffPackEntities, planLegacyAdoption } from '../../engine/pack-manifest';
import type { InstalledPack } from '../../types/pack';
import { ExternalRepoConfig } from '../../types/campaign';
import {
  adoptEntityIds,
  buildSearchTokens,
  deleteDuplicateDecision,
  importBackupBundle,
  markOrphans,
  normalizeSearchQuery,
  saveCharacter,
  saveDuplicateDecision,
  savePack,
  upsertCompendiumEntities,
} from '../../storage/db';
import { noteDataChanged } from '../../storage/change-tracker';
import { createBlankCharacter } from '../../engine/rules-math';
import { perLevelHpOf, withPerLevelHpChange } from '../../engine/hp-bonus';
import type { RulesetChoice, StoreCore } from './core';
import type { useCombatActions } from './combat';

export type PackActionResult = { ok: true; pack?: InstalledPack; staged?: boolean } | { ok: false; error: string };
export type PackUpdateStatus = 'current' | 'available' | 'unknown';

export type ContentImportDeps = Pick<ReturnType<typeof useCombatActions>, 'addMonsterToEncounter'>;

/**
 * Runs the pipeline for a text that may hold characters with no ruleset. The pick (or, first time, the
 * suggestion when it is clear) is passed back into the pipeline; the answer is one for all such characters.
 */
function runWithRuleset(
  run: (characterRuleset: ChoosableRuleset) => PipelineResult,
  chosen: ChoosableRuleset | undefined
): { piped: PipelineResult; choice: RulesetChoice | undefined } {
  let piped = run(chosen ?? '2014');
  const unnamed = piped.unnamedRuleset ?? [];
  if (unnamed.length === 0 || piped.format === 'app-bundle') return { piped, choice: undefined };
  const suggestion = combineSuggestions(unnamed);
  const selected = chosen ?? suggestion.ruleset;
  if (selected && selected !== (chosen ?? '2014')) piped = run(selected);
  return { piped, choice: { suggested: suggestion.ruleset, reason: suggestion.reason, selected, characters: unnamed.length } };
}

export function useContentImportActions(core: StoreCore, deps: ContentImportDeps) {
  const {
    persistCharacter,
    pushUndoToast,
    rawCharRef,
    appendLog,
    setCompendium,
    setCharacterList,
    setRawChar,
    setEncounterList,
    setEncounter,
    setCampaignList,
    setCampaign,
    setScenes,
    compendium,
    effectiveCompendium,
    characterList,
    setPendingConcDc,
    pushToast,
    campaign,
    persistCampaign,
    setFree5eSyncing,
    sourcePriority,
    dupDecisions,
    setDupDecisions,
    setPendingImport,
    pendingImport,
    packs,
    setPacks,
    setContentFixes,
    setTablePackSync,
    tablePackRequestRef,
    tablePackChainRef,
    db,
  } = core;
  const { addMonsterToEncounter } = deps;
  const packsLiveRef = useRef(packs);
  packsLiveRef.current = packs;
  const compendiumLiveRef = useRef(compendium);
  compendiumLiveRef.current = compendium;
  const characterListLiveRef = useRef(characterList);
  characterListLiveRef.current = characterList;

  /** Shows the "N new, M exact duplicates, K possible duplicates" preview; `commit` only runs on Import. */
  const stageImport = useCallback(
    (
      label: string,
      entities: CompendiumEntity[],
      characters: number,
      commit: () => Promise<void>,
      opts: {
        replacePackId?: string;
        report?: ImportReport;
        excludeIds?: ReadonlySet<string>;
        silent?: boolean;
        rulesetChoice?: RulesetChoice;
        reStage?: (ruleset: ChoosableRuleset) => void;
        /** The preview is rebuilt after a rules pick: no second log line. */
        quiet?: boolean;
      } = {}
    ): Promise<void> | void => {
      // updating a pack: its current copies are about to be replaced, so they are not "duplicates" of the new ones
      const existing = compendium.filter(
        (e) => !(opts.replacePackId && e.packId === opts.replacePackId) && !opts.excludeIds?.has(e.id)
      );
      const plan = planEntityImport(entities, existing, sourcePriority, characters);
      // a DM-linked pack synced at the Live Table is written straight away (no dialog)
      if (opts.silent) return commit();
      setPendingImport({
        label,
        plan,
        ...(opts.report ? { report: opts.report } : {}),
        commit,
        ...(opts.rulesetChoice ? { rulesetChoice: opts.rulesetChoice } : {}),
        ...(opts.reStage ? { reStage: opts.reStage } : {}),
      });
      if (opts.quiet) return;
      appendLog(`Import preview for ${label}: ${plan.summary}${opts.report ? ` (${summarizeReport(opts.report)})` : ''}.`, 'info');
    },
    [compendium, sourcePriority, appendLog]
  );

  /** One line per rejected entry and per warning, so nothing the pipeline dropped is silent. */
  const logPipelineIssues = useCallback(
    (result: PipelineResult) => {
      result.rejected.slice(0, 25).forEach((r) => appendLog(`  Not imported: "${r.source}": ${r.reason}.`, 'warn'));
      if (result.rejected.length > 25) appendLog(`  ... and ${result.rejected.length - 25} more not imported.`, 'warn');
      result.warnings.forEach((w) => appendLog(`  ${w}`, 'warn'));
    },
    [appendLog]
  );

  /** Adds already-cleaned entities (and characters) to the compendium and the open character list. */
  const commitPipelineResult = useCallback(
    async (piped: PipelineResult) => {
      if (piped.accepted.length > 0) {
        await upsertCompendiumEntities(piped.accepted, {}, db);
        const ids = new Set(piped.accepted.map((e) => e.id));
        setCompendium((prev) => [...piped.accepted, ...prev.filter((e) => !ids.has(e.id))]);
      }
      if (piped.characters.length > 0) {
        const existingIds = new Set((await db.characters.toCollection().primaryKeys()).map(String));
        for (const imported of piped.characters) {
          const collided = existingIds.has(imported.id);
          const candidate: RawCharacterState = collided
            ? {
                ...structuredClone(imported),
                id: `char-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
                name: `${imported.name} (Imported)`,
              }
            : imported;
          const ch = prepareImportedCharacter(candidate, packsLiveRef.current);
          existingIds.add(ch.id);
          await saveCharacter(ch, db);
          setCharacterList((prev) => (prev.some((p) => p.id === ch.id) ? prev : [...prev, ch]));
          setRawChar(ch);
          if (collided) {
            appendLog(`Imported "${imported.name}" as "${ch.name}" to avoid overwriting an existing character with the same ID.`, 'info');
          }
        }
      }
    },
    [appendLog]
  );

  const committingImportRef = useRef(false);
  const confirmPendingImport = useCallback(async () => {
    const pending = pendingImport;
    if (!pending || committingImportRef.current) return;
    // nothing picked yet: the preview stays open until the player chooses 2014 or 2024
    if (pending.rulesetChoice && pending.rulesetChoice.selected === null) return;
    committingImportRef.current = true;
    setPendingImport(null);
    try {
      await pending.commit();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      appendLog(`Import of ${pending.label} failed: ${msg}`, 'warn');
      pushToast(`Import failed: ${msg}`, 'warn');
    } finally {
      committingImportRef.current = false;
    }
  }, [pendingImport, appendLog, pushToast]);

  const cancelPendingImport = useCallback(() => {
    if (pendingImport) appendLog(`Import of ${pendingImport.label} cancelled; nothing was written.`, 'info');
    setPendingImport(null);
  }, [pendingImport, appendLog]);

  /** The player picked 2014 or 2024 in the import preview: the preview is built again for that choice. */
  const chooseImportRuleset = useCallback(
    (ruleset: ChoosableRuleset) => {
      pendingImport?.reStage?.(ruleset);
    },
    [pendingImport]
  );

  const addCompendiumItemToSheet = useCallback(
    (entity: CompendiumEntity): string | undefined => {
      if (entity.category === 'monster' && entity.monsterMeta) {
        addMonsterToEncounter(
          entity.name,
          entity.monsterMeta.ac,
          entity.monsterMeta.hp,
          entity.monsterMeta.dexModifier,
          entity.activities,
          entity.monsterMeta.cr,
          entity.monsterMeta,
          entity.entries.join(' '),
          entity.imageUrl
        );
        return;
      }

      const newId = `${entity.id}-${Date.now().toString(36)}`;
      persistCharacter((prev) => {
        const { alsoIn: _alsoIn, fixedBy: _fixedBy, ...plain } = entity;
        const clone: CompendiumEntity = {
          ...structuredClone(plain),
          id: newId,
          equipped: true,
          prepared: true,
        };
        return withPerLevelHpChange(prev, [clone, ...prev.items]);
      });
      appendLog(`Added "${entity.name}" (${entity.category}) to character sheet.`, 'info');
      // Tough, Dwarven Toughness: the maximum HP moved with the item
      const perLevel = perLevelHpOf(entity);
      const levels = rawCharRef.current.classes.reduce((n, c) => n + c.level, 0);
      if (perLevel !== 0 && levels > 0) {
        const gained = perLevel * levels;
        appendLog(`${entity.name}: maximum HP ${gained > 0 ? '+' : ''}${gained}.`, 'info');
        pushUndoToast(`Added ${entity.name}: max HP ${gained > 0 ? '+' : ''}${gained}.`);
      }
      return newId;
    },
    [persistCharacter, addMonsterToEncounter, appendLog, pushUndoToast, rawCharRef]
  );

  /** Built-in packs: no preview, but the same cleaning as every other import. */
  const installContentPack = useCallback(
    async (packId: string) => {
      const pack = BUILTIN_CONTENT_PACKS.find((p) => p.id === packId);
      if (!pack) return;
      try {
        const piped = runImportPipelineOnEntities(pack.entities, { name: pack.name, explicitIds: true });
        await upsertCompendiumEntities(piped.accepted, {}, db);
        const refreshed = await db.compendium.toArray();
        setCompendium(refreshed);
        logPipelineIssues(piped);
        appendLog(`Installed "${pack.name}" (${piped.accepted.length} entries added to local Compendium; ${summarizeReport(buildImportReport(piped))}).`, 'info');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        appendLog(`Failed to install "${pack.name}": ${msg}`, 'warn');
        pushToast(`Pack install failed: ${msg}`, 'warn');
      }
    },
    [appendLog, pushToast, logPipelineIssues]
  );

  /** Fields of a D&D Beyond sheet (already read from the PDF) -> import preview with the 2014 / 2024 choice. */
  const importDdbFields = useCallback(
    (fields: Record<string, string>, fileName: string) => {
      try {
        const suggestion = suggestRulesetFromDdbFields(fields);
        // Pass custom/pack content, SRD entries, and Free5e fallbacks (skipping prior ddb- character clones).
        // The importer orders them: mine > SRD > free5e.
        const importPool = compendiumLiveRef.current.filter((e) => !e.id.startsWith('ddb-'));
        const stage = (selected: ChoosableRuleset | null, quiet: boolean) => {
          const result = buildCharacterFromPdfFields(fields, fileName, selected ?? '2014', importPool);
          const piped = resultFromCharacter(result.character, result.warnings);
          const character = piped.characters[0] ?? result.character;
          if (!quiet) logPipelineIssues({ ...piped, warnings: [] });
          stageImport(`D&D Beyond PDF "${character.name}"`, character.items, 1, async () => {
            await saveCharacter(character, db);
            if (character.items.length > 0) {
              await upsertCompendiumEntities(character.items, {}, db);
              const refreshed = await db.compendium.toArray();
              setCompendium(refreshed);
            }
            setCharacterList((prev) => [...prev, character]);
            setRawChar(character);
            appendLog(
              `Imported D&D Beyond PDF "${character.name}" as ${character.ruleset} rules (${result.extractedFieldsCount} PDF form fields read, ${character.items.length} weapons/spells).`,
              result.warnings.length > 0 ? 'warn' : 'info'
            );
            result.warnings.forEach((w) => appendLog(`  PDF Warning: ${w}`, 'warn'));
          }, {
            report: buildImportReport(piped),
            rulesetChoice: { suggested: suggestion.ruleset, reason: suggestion.reason, selected, characters: 1 },
            reStage: (r) => stage(r, true),
            quiet,
          });
        };
        stage(suggestion.ruleset, false);
      } catch (err) {
        appendLog(`PDF import failed: ${String(err)}`, 'warn');
      }
    },
    [appendLog, stageImport, logPipelineIssues]
  );

  const importDdbPdfFile = useCallback(
    async (file: File) => {
      try {
        // the file is read once; picking 2014 / 2024 in the preview only rebuilds the character from these fields
        importDdbFields(await readDdbPdfFields(await file.arrayBuffer()), file.name);
      } catch (err) {
        appendLog(`PDF import failed: ${String(err)}`, 'warn');
      }
    },
    [appendLog, importDdbFields]
  );

  /** Pasted text of any kind (Markdown statblock, Free5e page, JSON, CSV): the pipeline works out what it is. */
  const importMarkdownHomebrew = useCallback(
    async (rawMarkdown: string) => {
      try {
        const byId = new Map(compendiumLiveRef.current.map((e) => [e.id, e]));
        const attempt = (chosen: ChoosableRuleset | undefined, quiet: boolean): void => {
          const { piped, choice } = runWithRuleset(
            (characterRuleset) => runImportPipeline(rawMarkdown, { name: 'pasted text', characterRuleset, resolveEntity: (id) => byId.get(id), classLookup: (className) => getClassDefinition(className, buildClassIndex(packsLiveRef.current)) }),
            chosen
          );
          if (!quiet) logPipelineIssues(piped);
          if (piped.accepted.length === 0 && piped.characters.length === 0) {
            appendLog(`Nothing was imported from the pasted text (${piped.rejected[0]?.reason ?? 'no entries found'}).`, 'warn');
            return;
          }
          const single = piped.accepted.length === 1 && piped.characters.length === 0 ? piped.accepted[0]! : null;
          const label = single ? `"${single.name}" (${piped.format === 'free5e-markdown' ? 'Free5e Markdown' : 'pasted text'})` : `${piped.accepted.length} entries (pasted text)`;
          stageImport(label, piped.accepted, piped.characters.length, async () => {
            await commitPipelineResult(piped);
            if (single && single.category === 'monster' && single.monsterMeta) {
              addMonsterToEncounter(
                single.name,
                single.monsterMeta.ac,
                single.monsterMeta.hp,
                single.monsterMeta.dexModifier,
                single.activities,
                single.monsterMeta.cr,
                single.monsterMeta,
                single.entries.join(' '),
                single.imageUrl
              );
            } else if (single) {
              const sheetItem: CompendiumEntity = {
                ...structuredClone(single),
                id: `${single.id}-${Date.now().toString(36)}`,
                equipped: true,
                prepared: true,
              };
              persistCharacter((prev) => withPerLevelHpChange(prev, [sheetItem, ...prev.items]));
            }
            appendLog(
              single
                ? `Imported "${single.name}" (${single.category}${piped.repaired.length > 0 ? `, repaired: ${piped.repaired[0]!.notes.join('; ')}` : ''}).`
                : `Imported ${piped.accepted.length} entities and ${piped.characters.length} character(s) from pasted text (${summarizeReport(buildImportReport(piped))}).`,
              piped.repaired.length > 0 ? 'warn' : 'info'
            );
          }, { report: buildImportReport(piped), ...(choice ? { rulesetChoice: choice, reStage: (r: ChoosableRuleset) => attempt(r, true), quiet } : {}) });
        };
        attempt(undefined, false);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        appendLog(`Paste import failed: ${msg}`, 'warn');
        pushToast(`Import failed: ${msg}`, 'warn');
      }
    },
    [persistCharacter, addMonsterToEncounter, appendLog, pushToast, stageImport, logPipelineIssues, commitPipelineResult]
  );

  /** A file's text (JSON, 5e.tools, backup bundle, Markdown, CSV). Pass the file name when there is one: it hints the category. */
  const importJsonFilePayload = useCallback(
    async (rawText: string, fileName?: string) => {
      try {
        const byId = new Map(compendium.map((e) => [e.id, e]));
        const attempt = (chosen: ChoosableRuleset | undefined, quiet: boolean): void => {
        const { piped, choice } = runWithRuleset(
          (characterRuleset) => runImportPipeline(rawText, { ...(fileName ? { name: fileName } : {}), characterRuleset, resolveEntity: (id) => byId.get(id), classLookup: (className) => getClassDefinition(className, buildClassIndex(packsLiveRef.current)) }),
          chosen
        );
        if (!quiet) logPipelineIssues(piped);
        const report = buildImportReport(piped);

        if (piped.format === 'app-bundle' && piped.bundle !== undefined) {
          stageImport('backup bundle', piped.accepted, piped.characters.length, async () => {
            const summary = await importBackupBundle(piped.bundle, 'merge', db);
            const [refreshedChars, refreshedCompendium, refreshedEncounters, refreshedCampaigns, refreshedScenes] = await Promise.all([
              db.characters.toArray(),
              db.compendium.toArray(),
              db.encounters.toArray(),
              db.campaigns.toArray(),
              db.scenes.toArray(),
            ]);
            if (refreshedChars.length > 0) {
              setCharacterList(refreshedChars);
              setRawChar((prev) => refreshedChars.find((c) => c.id === prev.id) ?? refreshedChars[0]!);
            }
            setCompendium(refreshedCompendium);
            if (refreshedEncounters.length > 0) {
              setEncounterList(refreshedEncounters);
              setEncounter((prev) => refreshedEncounters.find((e) => e.id === prev.id) ?? refreshedEncounters[0]!);
            }
            if (refreshedCampaigns.length > 0) {
              // an old backup has `externalRepo` and no `packs`
              const migrated = refreshedCampaigns.map(migrateCampaignPacks);
              setCampaignList(migrated);
              setCampaign((prev) => migrated.find((c) => c.id === prev.id) ?? migrated[0]!);
            }
            setScenes(refreshedScenes);
            appendLog(
              `Merged backup bundle: ${summary.importedCharacters} character(s), ${summary.importedEntities} compendium item(s), ${summary.importedEncounters} encounter(s).`,
              'info'
            );
            const refreshedDecisions = await db.dupDecisions.toArray();
            setDupDecisions(refreshedDecisions);
            setPacks(await db.packs.toArray());
          }, { report });
          return;
        }

        if (piped.accepted.length > 0 || piped.characters.length > 0) {
          const label = piped.format === 'five-tools' ? '5e.tools JSON' : piped.format === 'csv' ? 'CSV table' : piped.format === 'entity-json' ? 'custom content JSON' : 'file';
          stageImport(label, piped.accepted, piped.characters.length, async () => {
            await commitPipelineResult(piped);
            appendLog(
              `Imported ${piped.accepted.length} ${piped.format === 'five-tools' ? '5e.tools ' : 'custom '}entity(s) and ${piped.characters.length} character(s) (${summarizeReport(report)}).`,
              'info'
            );
          }, { report, ...(choice ? { rulesetChoice: choice, reStage: (r: ChoosableRuleset) => attempt(r, true), quiet } : {}) });
        } else {
          appendLog(
            piped.rejected.length === 1
              ? `Nothing imported: ${piped.rejected[0]!.reason}.`
              : piped.rejected.length > 1
              ? `Recognized as ${piped.format}, but all ${piped.rejected.length} entries were rejected (see above).`
              : `Nothing to import: ${piped.rejected[0]?.reason ?? 'no entries found'}.`,
            'warn'
          );
        }
        };
        attempt(undefined, false);
      } catch (err) {
        appendLog(`Import failed: ${String(err)}`, 'warn');
      }
    },
    [appendLog, stageImport, setDupDecisions, setPacks, compendium, logPipelineIssues, commitPipelineResult]
  );

  const createHomebrewEntity = useCallback(
    async (rawEntity: CompendiumEntity, addToSheet: boolean) => {
      const piped = runImportPipelineOnEntities([rawEntity], { name: rawEntity.name, explicitIds: true });
      const entity = piped.accepted[0];
      if (!entity) {
        const reason = piped.rejected[0]?.reason ?? 'it could not be read';
        appendLog(`Homebrew "${rawEntity.name}" was not created: ${reason}.`, 'warn');
        pushToast(`Not created: ${reason}`, 'warn');
        return;
      }
      await upsertCompendiumEntities([entity], {}, db);
      setCompendium((prev) => [entity, ...prev.filter((i) => i.id !== entity.id)]);
      if (addToSheet && entity.category !== 'monster') {
        const sheetItem: CompendiumEntity = {
          ...structuredClone(entity),
          id: `${entity.id}-${Date.now().toString(36)}`,
          equipped: true,
          prepared: true,
        };
        persistCharacter((prev) => withPerLevelHpChange(prev, [sheetItem, ...prev.items]));
      }
      appendLog(`Created homebrew "${entity.name}" (${entity.category}${piped.repaired.length > 0 ? `; repaired: ${piped.repaired[0]!.notes.join('; ')}` : ''}).`, 'info');
    },
    [persistCharacter, appendLog, pushToast]
  );

  // Search shows one entry per name (SRD copy wins over Free5e/duplicate pack copies); nothing is deleted.
  const searchableCompendium = useMemo(() => {
    const deduped = applyDuplicateDecisions(
      foldMagicVariants(dedupeCompendium(effectiveCompendium, sourcePriority)),
      dupDecisions.filter((d) => !d.orphaned)
    );
    // Hide incomplete monster stubs (missing AC/HP, or external/pack monsters missing CR) from Ctrl+K and browsing.
    // User-imported/homebrew monsters with valid AC and HP stay searchable even if CR was omitted.
    return deduped.filter((e) => {
      if (e.category !== 'monster') return true;
      const m = e.monsterMeta;
      if (!m || !Number.isFinite(m.ac) || m.ac <= 0 || !Number.isFinite(m.hp) || m.hp <= 0) return false;
      const hasCr = m.cr !== undefined && m.cr !== null && String(m.cr).trim() !== '';
      if (hasCr) return true;
      return !e.packId && /homebrew|custom/i.test(e.source);
    });
  }, [effectiveCompendium, sourcePriority, dupDecisions]);

  const resolveDuplicateGroup = useCallback(
    async (group: NearDuplicateGroup, action: DuplicateAction, keepId?: string) => {
      const decision: DuplicateDecision = {
        id: group.id,
        memberIds: group.members.map((m) => m.id),
        action,
        ...(action === 'keep-both' ? {} : { keepId: keepId ?? group.members[0]!.id }),
        decidedAt: new Date().toISOString(),
      };
      await saveDuplicateDecision(decision, db);
      setDupDecisions((prev) => [...prev.filter((d) => d.id !== decision.id), decision]);
      appendLog(`Duplicates: ${action} for ${group.members.map((m) => m.name).join(' / ')}.`, 'info');
    },
    [appendLog]
  );

  const undoDuplicateDecision = useCallback(
    async (groupId: string) => {
      await deleteDuplicateDecision(groupId, db);
      setDupDecisions((prev) => prev.filter((d) => d.id !== groupId));
    },
    []
  );
  const searchCompendium = useCallback(
    (query: string): CompendiumEntity[] => {
      const rawQ = query.trim().toLowerCase();
      if (!rawQ) return searchableCompendium;
      const normQ = normalizeSearchQuery(query);
      const baseMatches = searchableCompendium.filter((item) => {
        if (item.name.toLowerCase().includes(rawQ)) return true;
        return normQ ? buildSearchTokens(item).includes(normQ) : false;
      });
      // When the user explicitly searches for a magic bonus ("Weapon +1", "+2", "+3"),
      // also include matching folded variants so they remain discoverable in Ctrl+K,
      // still respecting duplicate decisions and incomplete-monster filtering.
      if (/\+[123]/.test(rawQ)) {
        const seen = new Set(baseMatches.map((e) => e.id));
        const unFolded = applyDuplicateDecisions(
          dedupeCompendium(effectiveCompendium, sourcePriority),
          dupDecisions.filter((d) => !d.orphaned)
        );
        const extra = unFolded.filter((item) => {
          if (seen.has(item.id) || !item.name.toLowerCase().includes(rawQ)) return false;
          if (item.category !== 'monster') return true;
          const m = item.monsterMeta;
          if (!m || !Number.isFinite(m.ac) || m.ac <= 0 || !Number.isFinite(m.hp) || m.hp <= 0) return false;
          const hasCr = m.cr !== undefined && m.cr !== null && String(m.cr).trim() !== '';
          return hasCr || (!item.packId && /homebrew|custom/i.test(item.source));
        });
        return extra.length > 0 ? [...baseMatches, ...extra] : baseMatches;
      }
      return baseMatches;
    },
    [searchableCompendium, effectiveCompendium, sourcePriority, dupDecisions]
  );

  const importSingleCharacter = useCallback(
    /**
     * `replaceSameId`: a sheet shared over Live Table replaces the earlier copy with the same id (a player
     * re-sharing their sheet), so its token keeps matching the player's character. File imports keep both.
     */
    async (incoming: RawCharacterState, opts: { replaceSameId?: boolean } = {}) => {
      const currentList = characterListLiveRef.current;
      const idCollision = currentList.some((c) => c.id === incoming.id);
      const replace = idCollision && opts.replaceSameId === true;
      const copy: RawCharacterState = idCollision && !replace
        ? {
            ...structuredClone(incoming),
            id: `char-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            name: `${incoming.name} (Imported)`,
          }
        : structuredClone(incoming);
      // spell slots, hit dice and class pools from the first moment (a re-shared sheet already has its own)
      const targetChar = replace ? copy : prepareImportedCharacter(copy, packsLiveRef.current);
      // update the live ref before awaiting so concurrent imports in the same tick see this ID
      characterListLiveRef.current = replace
        ? characterListLiveRef.current.map((c) => (c.id === targetChar.id ? targetChar : c))
        : [...characterListLiveRef.current, targetChar];
      await saveCharacter(targetChar, db);
      setCharacterList((prev) => (replace ? prev.map((c) => (c.id === targetChar.id ? targetChar : c)) : [...prev, targetChar]));
      setRawChar(targetChar);
      setPendingConcDc(null);
      appendLog(`${replace ? 'Updated' : 'Imported'} character "${targetChar.name}".`, 'info');
      pushToast(`${replace ? 'Updated' : 'Imported'} character: ${targetChar.name}`, 'info');
    },
    [appendLog, pushToast]
  );

  /**
   * Character Manager > Import JSON. Gear, features and spells a simple-shape file lists are looked up in the
   * compendium by id, then by name; what cannot be found is named in the log instead of vanishing.
   */
  const importCharacterJsonText = useCallback(
    async (text: string, fileName = 'the file'): Promise<boolean> => {
      const pool = [...BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities), ...compendiumLiveRef.current];
      const byId = new Map(pool.map((e) => [e.id, e]));
      const byName = new Map<string, CompendiumEntity[]>();
      for (const e of searchableCompendium) {
        const key = normalizeEntityName(e.name);
        byName.set(key, [...(byName.get(key) ?? []), e]);
      }
      const parse = (fallbackRuleset: ChoosableRuleset, preferEdition?: ChoosableRuleset) =>
        parseCharacterJson(text, {
          // a name that exists in both editions is matched in the edition the character uses (first in priority order otherwise)
          resolveEntity: (ref) => {
            const named = byName.get(normalizeEntityName(ref));
            return byId.get(ref) ?? (preferEdition ? named?.find((e) => e.ruleset === preferEdition) : undefined) ?? named?.[0];
          },
          classLookup: (className) => getClassDefinition(className, buildClassIndex(packsLiveRef.current)),
          fallbackRuleset,
        });
      const saveParsed = async (result: Extract<ReturnType<typeof parseCharacterJson>, { ok: true }>) => {
        await importSingleCharacter(result.character);
        if (result.warnings.length > 0) {
          for (const w of result.warnings.slice(0, 20)) appendLog(`${result.character.name}: ${w}.`, 'warn');
          pushToast(`${result.character.name}: ${result.warnings.length} thing(s) in the file were not found and were left out. See the log.`, 'warn');
        }
      };
      const first = parse('2014');
      if (!first.ok) {
        appendLog(`Could not import ${fileName}: ${first.reason}.`, 'warn');
        pushToast(`Could not import ${fileName}: ${first.reason}.`, 'warn');
        return false;
      }
      // a file that names its rules (our own exports) is imported as it always was: no question
      if (first.rulesetNamed) {
        await saveParsed(first);
        return true;
      }
      const suggestion = first.suggestion ?? { ruleset: null, reason: 'No clear sign of which rules this sheet uses.' };
      const stage = (selected: ChoosableRuleset | null, quiet: boolean) => {
        const result = parse(selected ?? '2014', selected ?? undefined);
        if (!result.ok) return;
        stageImport(`character "${result.character.name}" from ${fileName}`, result.character.items, 1, () => saveParsed(result), {
          rulesetChoice: { suggested: suggestion.ruleset, reason: suggestion.reason, selected, characters: 1 },
          reStage: (r) => stage(r, true),
          quiet,
        });
      };
      stage(suggestion.ruleset, false);
      return true;
    },
    [searchableCompendium, importSingleCharacter, stageImport, appendLog, pushToast]
  );

  /**
   * Reads a GitHub repo as a pack and stages it behind the import preview. Used by installPack, updatePack
   * and the campaign repo sync. Nothing is written until the preview is confirmed.
   */
  const stagePackFromRepo = useCallback(
    async (
      cfg: ExternalRepoConfig,
      kind: 'install' | 'update' | 'sync',
      persistAsCampaignRepo = false,
      mode: { silent?: boolean; managed?: boolean } = {}
    ): Promise<PackActionResult> => {
      const token = getStoredGithubPat();
      let installed: InstalledPack | undefined;
      try {
        const curPacks = packsLiveRef.current;
        const curCompendium = compendiumLiveRef.current;
        const compendiumById = new Map(curCompendium.map((e) => [e.id, e]));
        const fetched = await fetchPackFromGitHub(cfg, token || undefined, {
          fresh: true,
          resolveEntity: (id) => compendiumById.get(id),
          installedPackIds: new Set(curPacks.map((p) => p.id)),
        });
        const packId = fetched.manifest.id;
        const repoName = `${cfg.owner}/${cfg.repo}`;
        const existing = curPacks.find((p) => p.id === packId);
        if (existing && existing.repo.toLowerCase() !== repoName.toLowerCase()) {
          throw new Error(`A pack with the id "${packId}" is already installed from ${existing.repo}. Uninstall it first.`);
        }
        const missing = fetched.manifest.requires.filter((r) => !curPacks.some((p) => p.id === r));
        if (missing.length > 0) {
          appendLog(`Pack "${fetched.manifest.name}" builds on ${missing.join(', ')}, which ${missing.length === 1 ? 'is' : 'are'} not installed.`, 'warn');
        }
        fetched.warnings.forEach((w) => appendLog(`  ${repoName}: ${w}`, 'warn'));

        const previous = curCompendium.filter((e) => e.packId === packId);
        if (previous.length > 0 && fetched.entities.length === 0 && fetched.unreadable.length === 0) {
          throw new Error(`Refusing to replace "${fetched.manifest.name}" (${previous.length} entries) with an empty fetch.`);
        }
        const incomingIds = new Set(fetched.entities.map((e) => e.id));
        // a file that could not be read this time says nothing about its entries: they stay, marked "unreadable - kept"
        const unreadableFiles = new Set(fetched.unreadable);
        const keptUnreadable =
          unreadableFiles.size > 0
            ? previous.filter((e) => !incomingIds.has(e.id) && (e.packFile === undefined || unreadableFiles.has(e.packFile)))
            : [];
        const keptIds = new Set(keptUnreadable.map((e) => e.id));
        const diff = diffPackEntities(previous, fetched.entities);
        const removedIds = diff.removed.filter((id) => !keptIds.has(id));
        // entries an older repo sync left behind (custom-* ids, no provenance) that this pack carries again
        const adoption = planLegacyAdoption(curCompendium, fetched.entities, [fetched.manifest.name, repoName]);
        const adoptedOldIds = new Set(adoption.keys());
        const report: ImportReport = {
          ...fetched.report,
          ...(keptUnreadable.length > 0 ? { keptEntries: keptUnreadable.length } : {}),
          ...(adoption.size > 0 ? { adopted: adoption.size } : {}),
        };
        const shortRef = fetched.sha ? fetched.sha.slice(0, 7) : cfg.branch?.trim() || 'main';
        const extras = `${keptUnreadable.length > 0 ? `, ${keptUnreadable.length} unreadable — kept` : ''}${adoption.size > 0 ? `, ${adoption.size} existing adopted` : ''}`;
        const label =
          kind === 'sync'
            ? repoName
            : existing
              ? `${fetched.manifest.name} update to ${fetched.manifest.version} @ ${shortRef} (${diff.added.length} new, ${diff.changed.length} changed, ${removedIds.length} removed${extras})`
              : `${fetched.manifest.name} ${fetched.manifest.version} (${repoName} @ ${shortRef}${extras})`;

        const targetCampaignId = persistAsCampaignRepo ? campaign.id : null;
        await stageImport(
          label,
          fetched.entities,
          fetched.characters.length,
          async () => {
            const keep = new Set(fetched.entities.map((e) => e.id));
            let latestExisting: InstalledPack | undefined;
            let latestPrevious: CompendiumEntity[] = [];
            let latestKeptUnreadable: CompendiumEntity[] = [];
            let latestKeptIds = new Set<string>();
            let latestAdoption = new Map<string, string>();
            let latestAdoptedOldIds = new Set<string>();
            let stale: string[] = [];
            let toDelete: string[] = [];
            let moved: Awaited<ReturnType<typeof adoptEntityIds>> | null = null;
            let packCharacters: RawCharacterState[] = [];
            let record!: InstalledPack;
            await db.transaction(
              'rw',
              [db.compendium, db.packs, db.characters, db.contentFixes, db.dupDecisions],
              async () => {
                // Re-read current DB state inside the transaction so a background sync between preview and confirm cannot be overwritten.
                const dbPacks = await db.packs.toArray();
                const dbCompendium = await db.compendium.toArray();
                latestExisting = dbPacks.find((p) => p.id === packId);
                if (latestExisting && latestExisting.repo.toLowerCase() !== repoName.toLowerCase()) {
                  throw new Error(`A pack with the id "${packId}" is already installed from ${latestExisting.repo}. Uninstall it first.`);
                }
                latestPrevious = dbCompendium.filter((e) => e.packId === packId);
                if (latestPrevious.length > 0 && fetched.entities.length === 0 && fetched.unreadable.length === 0) {
                  throw new Error(`Refusing to replace "${fetched.manifest.name}" (${latestPrevious.length} entries) with an empty fetch.`);
                }
                latestKeptUnreadable =
                  unreadableFiles.size > 0
                    ? latestPrevious.filter((e) => !keep.has(e.id) && (e.packFile === undefined || unreadableFiles.has(e.packFile)))
                    : [];
                latestKeptIds = new Set(latestKeptUnreadable.map((e) => e.id));
                latestAdoption = planLegacyAdoption(dbCompendium, fetched.entities, [fetched.manifest.name, repoName]);
                latestAdoptedOldIds = new Set(latestAdoption.keys());
                stale = latestPrevious.filter((e) => !keep.has(e.id) && !latestKeptIds.has(e.id)).map((e) => e.id);
                toDelete = [...stale, ...latestAdoptedOldIds];

                // Upsert incoming entities first so a failed write never leaves the old pack deleted.
                if (fetched.entities.length > 0) {
                  await upsertCompendiumEntities(fetched.entities, {}, db);
                  await markOrphans(new Set([...keep, ...latestKeptIds]), false, db);
                }
                if (latestAdoption.size > 0) {
                  moved = await adoptEntityIds(latestAdoption, db);
                }
                if (toDelete.length > 0) {
                  await db.compendium.bulkDelete(toDelete);
                  if (stale.length > 0) await markOrphans(new Set(stale), true, db);
                }
                record = {
                  ...toInstalledPack(fetched, cfg),
                  ...(latestExisting ? { installedAt: latestExisting.installedAt } : {}),
                  // a personal pack the table later pins stays personal; one the table installed stays managed
                  ...((latestExisting ? latestExisting.managedByCampaign : mode.managed) ? { managedByCampaign: true } : {}),
                };
                await savePack(record, db);
                const nextPacks = [...dbPacks.filter((p) => p.id !== record.id), record];
                // spell slots and class pools, now that the pack's own classes are known
                // A character that is already saved is the player's copy now (hit points, levels, gear): an update or
                // a reinstall never writes the pack's file over it. Only characters that are new here are added.
                const savedIds = new Set((await db.characters.toCollection().primaryKeys()).map(String));
                packCharacters = fetched.characters
                  .filter((ch) => !savedIds.has(ch.id))
                  .map((ch) => prepareImportedCharacter(ch, nextPacks));
                for (const ch of packCharacters) await saveCharacter(ch, db);
              }
            );
            installed = record;
            packsLiveRef.current = [...packsLiveRef.current.filter((p) => p.id !== record.id), record];
            if (moved && latestAdoption.size > 0) {
              const m: { fixes: number; decisions: number; characterItems: number } = moved;
              appendLog(`Adopted ${latestAdoption.size} existing entries into ${fetched.manifest.name} (${m.fixes} fix(es), ${m.decisions} duplicate decision(s), ${m.characterItems} sheet item(s) re-pointed).`, 'info');
            }
            const keptCharacters = fetched.characters.length - packCharacters.length;
            if (keptCharacters > 0) appendLog(`Kept ${keptCharacters} character(s) you already have from ${fetched.manifest.name}; the pack's copy was not written over them.`, 'info');

            const staleSet = new Set(toDelete);
            const updatedCompMap = new Map(
              compendiumLiveRef.current.filter((e) => !staleSet.has(e.id)).map((e) => [e.id, e])
            );
            for (const e of fetched.entities) updatedCompMap.set(e.id, e);
            compendiumLiveRef.current = Array.from(updatedCompMap.values());
            setCompendium((prev) => {
              const map = new Map(prev.filter((e) => !staleSet.has(e.id)).map((e) => [e.id, e]));
              for (const e of fetched.entities) map.set(e.id, e);
              return Array.from(map.values());
            });
            if (packCharacters.length > 0) {
              setCharacterList((prev) => {
                const map = new Map(prev.map((c) => [c.id, c]));
                for (const ch of packCharacters) map.set(ch.id, ch);
                return Array.from(map.values());
              });
            }
            setPacks((prev) => [...prev.filter((p) => p.id !== record.id), record]);
            setContentFixes(await db.contentFixes.toArray());
            setDupDecisions(await db.dupDecisions.toArray());
            if (latestAdoption.size > 0) {
              const allChars = await db.characters.toArray();
              setCharacterList(allChars);
              setRawChar((prev) => allChars.find((ch) => ch.id === prev.id) ?? prev);
            }
            if (persistAsCampaignRepo && targetCampaignId) {
              persistCampaign((prev) => {
                if (prev.id !== targetCampaignId) return prev;
                const existingEntryIds = new Set(prev.entries.map((e) => e.id));
                const newEntries = fetched.entries.filter((e) => !existingEntryIds.has(e.id));
                return {
                  ...prev,
                  externalRepo: { ...cfg, lastSyncedAt: fetched.syncedAt },
                  entries: newEntries.length > 0 ? [...newEntries, ...prev.entries] : prev.entries,
                };
              });
            }
            if (kind === 'sync') {
              appendLog(
                `Synced ${repoName}: ${fetched.entities.length} entities, ${fetched.characters.length} characters, ${fetched.entries.length} binder entries.`,
                'info'
              );
              pushToast(`Synced ${repoName} (${fetched.entities.length} items, ${fetched.characters.length} PCs)`, 'info');
            } else {
              const verb = latestExisting ? 'Updated' : 'Installed';
              appendLog(
                `${verb} pack "${record.name}" ${record.version} from ${repoName}: ${fetched.entities.length} entities${stale.length > 0 ? `, ${stale.length} removed` : ''}${latestKeptUnreadable.length > 0 ? `, ${latestKeptUnreadable.length} unreadable — kept` : ''} (${summarizeReport(fetched.report)}).`,
                'info'
              );
              if (!mode.silent) pushToast(`${verb} pack ${record.name}`, 'info');
            }
          },
          { replacePackId: packId, report, excludeIds: adoptedOldIds, ...(mode.silent ? { silent: true } : {}) }
        );
        return installed ? { ok: true, pack: installed } : { ok: true, staged: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        appendLog(kind === 'sync' ? `Campaign repo sync failed: ${msg}` : `Pack ${kind} failed: ${msg}`, 'warn');
        pushToast(kind === 'sync' ? `Sync failed: ${msg}` : `Pack ${kind} failed: ${msg.split('\n')[0]}`, 'warn');
        return { ok: false, error: msg };
      }
    },
    [packs, compendium, campaign.id, stageImport, appendLog, pushToast, persistCampaign, setCompendium, setCharacterList, setPacks, setContentFixes, setDupDecisions]
  );

  const installPack = useCallback(
    async (spec: { owner: string; repo: string; ref?: string }): Promise<PackActionResult> => {
      const owner = spec.owner.trim();
      const repo = spec.repo.trim();
      if (!owner || !repo) return { ok: false, error: 'Enter a repo as owner/repo (optionally owner/repo@ref).' };
      return stagePackFromRepo({ owner, repo, ...(spec.ref?.trim() ? { branch: spec.ref.trim() } : {}) }, 'install');
    },
    [stagePackFromRepo]
  );

  const updatePack = useCallback(
    async (packId: string): Promise<PackActionResult> => {
      const pack = packs.find((p) => p.id === packId);
      if (!pack) return { ok: false, error: 'That pack is not installed.' };
      const [owner, repo] = pack.repo.split('/');
      if (!owner || !repo) return { ok: false, error: `Bad repo name "${pack.repo}".` };
      return stagePackFromRepo({ owner, repo, ...(pack.ref ? { branch: pack.ref } : {}) }, 'update');
    },
    [packs, stagePackFromRepo]
  );

  /** Compares the installed commit with the repo's current one. Writes nothing. */
  const checkPackUpdate = useCallback(
    async (packId: string): Promise<PackUpdateStatus> => {
      const pack = packs.find((p) => p.id === packId);
      if (!pack) return 'unknown';
      const [owner, repo] = pack.repo.split('/');
      if (!owner || !repo) return 'unknown';
      const sha = await resolveCommitSha({ owner, repo, ...(pack.ref ? { branch: pack.ref } : {}) }, getStoredGithubPat() || undefined);
      if (!sha) return 'unknown';
      return pack.sha === sha ? 'current' : 'available';
    },
    [packs]
  );

  /** Removes exactly this pack's entries. Fixes and duplicate decisions pointing at them stay, marked orphaned. */
  const uninstallPack = useCallback(
    async (
      packId: string,
      opts?: { removeFromSheets?: boolean; removeCharacters?: boolean }
    ): Promise<PackActionResult> => {
      const pack = packs.find((p) => p.id === packId);
      if (!pack) return { ok: false, error: 'That pack is not installed.' };
      try {
        const removed: string[] = [];
        const deletedIds = new Set<string>();
        let remaining: RawCharacterState[] = [];
        await db.transaction(
          'rw',
          [db.compendium, db.packs, db.contentFixes, db.dupDecisions, db.characters],
          async () => {
            const owned = await db.compendium.where('packId').equals(packId).primaryKeys();
            removed.push(...owned.map(String));
            if (owned.length > 0) await db.compendium.bulkDelete(owned);
            await db.packs.delete(packId);
            if (owned.length > 0) await markOrphans(new Set(removed), true, db);

            if (opts?.removeFromSheets || opts?.removeCharacters) {
              const removedIds = new Set(removed);
              const allChars = await db.characters.toArray();
              const isPackChar = (c: (typeof allChars)[number]) =>
                (c as (typeof allChars)[number] & { packId?: string }).packId === packId;
              for (const ch of allChars) {
                if (opts?.removeCharacters && isPackChar(ch)) {
                  await db.characters.delete(ch.id);
                  deletedIds.add(ch.id);
                  continue;
                }
                if (opts?.removeFromSheets) {
                  const filtered = ch.items.filter(
                    (it) => it.packId !== packId && !removedIds.has(it.id)
                  );
                  if (filtered.length !== ch.items.length) {
                    await db.characters.put(withPerLevelHpChange(ch, filtered));
                  }
                }
              }
              remaining = await db.characters.toArray();
              if (remaining.length === 0 && deletedIds.has(rawCharRef.current.id)) {
                const blank = createBlankCharacter(`char-${Date.now().toString(36)}`, 'New Character');
                await db.characters.put(blank);
                remaining = [blank];
              }
            }
          }
        );
        noteDataChanged();

        const removedIds = new Set(removed);
        setCompendium((prev) => prev.filter((e) => e.packId !== packId));
        setPacks((prev) => prev.filter((p) => p.id !== packId));

        if (opts?.removeFromSheets || opts?.removeCharacters) {
          core.setCharacterList(remaining);
          const activeWasDeleted = deletedIds.has(rawCharRef.current.id);
          if (activeWasDeleted) {
            if (remaining.length > 0) setRawChar(remaining[0]!);
          } else if (opts?.removeFromSheets) {
            core.persistCharacter((prev) => {
              const filtered = prev.items.filter(
                (it) => it.packId !== packId && !removedIds.has(it.id)
              );
              return filtered.length === prev.items.length ? prev : withPerLevelHpChange(prev, filtered);
            });
          }
        }

        setContentFixes(await db.contentFixes.toArray());
        setDupDecisions(await db.dupDecisions.toArray());
        appendLog(`Uninstalled pack "${pack.name}" (${removed.length} entries removed).`, 'info');
        pushToast(`Uninstalled ${pack.name}`, 'info');
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        appendLog(`Uninstall failed: ${msg}`, 'warn');
        return { ok: false, error: msg };
      }
    },
    [packs, core, rawCharRef, setRawChar, appendLog, pushToast, setCompendium, setPacks, setContentFixes, setDupDecisions]
  );

  /**
   * Live Table: installs the host's campaign packs at exactly the pinned commits, with no preview dialog, and
   * reports every pack (installed, already current, needs access, network, error). Personal packs are never touched.
   */
  const syncTablePacks = useCallback(
    (wanted: TablePack[], campaignId: string): Promise<TablePackResult[]> => {
      tablePackRequestRef.current = { wanted, campaignId };
      const run = async (): Promise<TablePackResult[]> => {
        const token = getStoredGithubPat() || undefined;
        const results: TablePackResult[] = [];
        for (const w of wanted) {
          const existing = packsLiveRef.current.find((p) => p.repo.toLowerCase() === packKey(w));
          const base = { owner: w.owner, repo: w.repo, sha: w.sha };
          if (isCurrentAt(existing, w.sha)) {
            results.push({ ...base, status: 'current', ...(existing ? { name: existing.name, version: existing.version } : {}) });
            continue;
          }
          const cfg = { owner: w.owner, repo: w.repo, branch: w.sha };
          const access = await probeRepoAccess(cfg, token);
          if (access !== 'ok') {
            results.push({ ...base, status: access === 'network' ? 'network' : 'needs-access' });
            continue;
          }
          const res = await stagePackFromRepo(cfg, existing ? 'update' : 'install', false, { silent: true, managed: true });
          if (res.ok) {
            results.push({ ...base, status: 'synced', ...(res.pack ? { name: res.pack.name, version: res.pack.version } : {}) });
          } else {
            const first = res.error.split(String.fromCharCode(10))[0] ?? res.error;
            results.push({ ...base, status: /network|failed to fetch|fetch failed/i.test(first) ? 'network' : 'error', message: first });
          }
        }
        setTablePackSync({ campaignId, at: new Date().toISOString(), results });
        for (const r of results) {
          if (r.status === 'needs-access' || r.status === 'network' || r.status === 'error') {
            appendLog(`[LIVE] ${failureMessage(r)}`, 'warn');
            pushToast(failureMessage(r), 'warn');
          }
        }
        const summary = syncSummary(results);
        if (summary) {
          appendLog(`[LIVE] ${summary}`, 'info');
          pushToast(summary, 'info');
        }
        return results;
      };
      const next = tablePackChainRef.current.then(run, run);
      tablePackChainRef.current = next.catch(() => undefined);
      return next;
    },
    [stagePackFromRepo, appendLog, pushToast]
  );

  /** Runs the last table pack list again (the Retry button after a network error or a new token). */
  const retryTablePackSync = useCallback(async (): Promise<void> => {
    const last = tablePackRequestRef.current;
    if (last) await syncTablePacks(last.wanted, last.campaignId);
  }, [syncTablePacks]);

  const syncCampaignExternalRepo = useCallback(
    async (repoConfig?: ExternalRepoConfig, persistAsCampaignRepo = true): Promise<PackActionResult> => {
      const cfg = repoConfig ?? campaign.externalRepo;
      if (!cfg?.owner || !cfg?.repo) {
        const error = 'Set an owner/repo (e.g. Solopass/my-campaign) before syncing.';
        appendLog(error, 'warn');
        return { ok: false, error };
      }
      return stagePackFromRepo(cfg, 'sync', persistAsCampaignRepo);
    },
    [campaign.externalRepo, appendLog, stagePackFromRepo]
  );

  const syncFree5ePack = useCallback(async () => {
    setFree5eSyncing(true);
    try {
      const res = await syncCampaignExternalRepo(
        { owner: 'Solopass', repo: 'free5e', branch: 'main' },
        false
      );
      if (res.ok) {
        try {
          localStorage.setItem('sidereroll-free5e-autosynced', '1');
        } catch {
          // ignore
        }
      }
    } finally {
      setFree5eSyncing(false);
    }
  }, [syncCampaignExternalRepo]);

  const pushCharacterToCampaignRepo = useCallback(
    async (character: RawCharacterState) => {
      const cfg = campaign.externalRepo;
      if (!cfg?.owner || !cfg?.repo) {
        appendLog('Link a Campaign Repo in DM Hub first before pushing.', 'warn');
        pushToast('Link a Campaign Repo in DM Hub first.', 'warn');
        return;
      }
      const token = getStoredGithubPat();
      if (!token) {
        appendLog('Add a GitHub Sync Token in Settings first to push from the browser.', 'warn');
        pushToast('Add a GitHub Sync Token in Settings first.', 'warn');
        return;
      }
      const nameSlug = character.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      const idSlug = character.id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(-8) || 'pc';
      const filePath = `characters/${nameSlug ? `${nameSlug}-${idSlug}` : idSlug}.json`;
      try {
        await pushFileToGitHubRepo(
          cfg,
          filePath,
          `${JSON.stringify(character, null, 2)}\n`,
          `feat: save character ${character.name} from Sidereroll`,
          token
        );
        appendLog(`Pushed "${character.name}" -> ${cfg.owner}/${cfg.repo}/${filePath}.`, 'info');
        pushToast(`Pushed ${character.name} to ${cfg.owner}/${cfg.repo}`, 'info');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        appendLog(`Push failed: ${msg}`, 'warn');
        pushToast(`Push failed: ${msg}`, 'warn');
      }
    },
    [campaign.externalRepo, appendLog, pushToast]
  );

  const pushCampaignToRepo = useCallback(
    async (repoConfig?: ExternalRepoConfig) => {
      const cfg = repoConfig ?? campaign.externalRepo;
      if (!cfg?.owner || !cfg?.repo) {
        appendLog('Set an owner/repo in DM Hub before pushing.', 'warn');
        pushToast('Set an owner/repo in DM Hub first.', 'warn');
        return;
      }
      const token = getStoredGithubPat();
      if (!token) {
        appendLog('Add a GitHub Sync Token in Settings first to push from the browser.', 'warn');
        pushToast('Add a GitHub Sync Token in Settings first.', 'warn');
        return;
      }
      const builtinIds = new Set(BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).map((e) => e.id));
      const customOnly = compendium.filter((e) => !builtinIds.has(e.id) && !e.packId);
      const packPath = cfg.packPath?.trim() || 'campaign-pack.json';
      try {
        const existingManifest = await tryFetchExistingManifest(cfg, token);
        const contentText = buildCampaignPackExport(campaign, customOnly, existingManifest);
        await pushFileToGitHubRepo(
          cfg,
          packPath,
          contentText,
          `feat: sync campaign pack "${campaign.name}" from Sidereroll`,
          token
        );
        const now = new Date().toISOString();
        persistCampaign((prev) => ({
          ...prev,
          externalRepo: { ...cfg, packPath, lastSyncedAt: now },
        }));
        appendLog(
          `Pushed campaign pack "${campaign.name}" (${customOnly.length} custom entities, ${campaign.entries.length} binder entries) -> ${cfg.owner}/${cfg.repo}/${packPath}.`,
          'info'
        );
        pushToast(`Pushed ${campaign.name} to ${cfg.owner}/${cfg.repo}`, 'info');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        appendLog(`Push campaign pack failed: ${msg}`, 'warn');
        pushToast(`Push failed: ${msg}`, 'warn');
      }
    },
    [campaign, compendium, persistCampaign, appendLog, pushToast]
  );

  return {
    addCompendiumItemToSheet,
    installContentPack,
    importDdbPdfFile,
    importDdbFields,
    importMarkdownHomebrew,
    importJsonFilePayload,
    confirmPendingImport,
    cancelPendingImport,
    chooseImportRuleset,
    resolveDuplicateGroup,
    undoDuplicateDecision,
    createHomebrewEntity,
    searchCompendium,
    importSingleCharacter,
    importCharacterJsonText,
    syncCampaignExternalRepo,
    installPack,
    updatePack,
    uninstallPack,
    checkPackUpdate,
    syncTablePacks,
    retryTablePackSync,
    syncFree5ePack,
    pushCharacterToCampaignRepo,
    pushCampaignToRepo,
  };
}
