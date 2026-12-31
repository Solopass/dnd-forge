import { useCallback } from 'react';
import { FeatChoices, RawCharacterState } from '../../types/character';
import { CompendiumEntity } from '../../types/compendium';
import { describeSpellEffect, spellEffectOf } from '../../engine/spell-effects';
import { buildPackSpellListIndex, spellOnClassList } from '../../engine/classes';
import { canHaveMagicBonus, clampMagicBonus, type MagicBonus } from '../../engine/magic-variants';
import { withPerLevelHpChange } from '../../engine/hp-bonus';
import { entityIdForSheetItem } from '../../engine/content-fixes';
import { withoutItemSources } from '../../engine/item-sources';
import { applyFeat, removeFeatChoices, type FeatSpellContext } from '../../engine/feat-choices';
import type { StoreCore } from './core';

/** How a granted spell is found and checked against a class list (pack `spellLists` included). */
export function featSpellContext(
  entities: ReadonlyMap<string, CompendiumEntity>,
  packs: Parameters<typeof buildPackSpellListIndex>[0]
): FeatSpellContext {
  const index = buildPackSpellListIndex(packs);
  return { spellById: (id) => entities.get(id), onList: (spell, list) => spellOnClassList(spell, new Set([list]), index) };
}

/** Inventory, equipment, spell toggles, feats, currency, and character profile metadata actions. */
export function useCharacterItemActions(core: StoreCore) {
  const {
    appendLog,
    effectiveCompendium,
    rawChar,
    rawCharRef,
    persistCharacter,
    pushUndoToast,
  } = core;

  const toggleItemEquipped = useCallback(
    (itemId: string) => {
      persistCharacter((prev) =>
        withPerLevelHpChange(prev, prev.items.map((it) => (it.id === itemId ? { ...it, equipped: !it.equipped } : it)))
      );
    },
    [persistCharacter]
  );

  const toggleItemPrepared = useCallback(
    (itemId: string) => {
      persistCharacter((prev) => ({
        ...prev,
        items: prev.items.map((it) =>
          it.id === itemId ? { ...it, prepared: !(it.prepared ?? true) } : it
        ),
      }));
    },
    [persistCharacter]
  );

  const toggleItemSpellLimitExempt = useCallback(
    (itemId: string) => {
      persistCharacter((prev) => ({
        ...prev,
        items: prev.items.map((it) => {
          if (it.id !== itemId || it.category !== 'spell' || it.alwaysPrepared) return it;
          if (it.excludeFromSpellLimits) {
            const { excludeFromSpellLimits: _, ...rest } = it;
            return rest;
          }
          return { ...it, excludeFromSpellLimits: true };
        }),
      }));
    },
    [persistCharacter]
  );

  /** A spell's sheet effect on or off (its modifiers / AC formula count while on); the same spell's other copies follow. */
  const toggleSpellEffect = useCallback(
    (itemId: string) => {
      const target = rawChar.items.find((i) => i.id === itemId);
      const effect = target ? spellEffectOf(target) : undefined;
      if (!target || !effect) return;
      const on = !target.effectActive;
      persistCharacter((prev) => ({
        ...prev,
        items: prev.items.map((it) =>
          it.category === 'spell' && it.name === target.name ? { ...it, effectActive: on } : it
        ),
      }));
      appendLog(`${target.name} effect ${on ? 'on' : 'off'} (${describeSpellEffect(effect)}).`, 'info');
    },
    [rawChar.items, persistCharacter, appendLog]
  );

  const toggleItemAttuned = useCallback(
    (itemId: string) => {
      let limitHit = false;
      persistCharacter((prev) => {
        const currentAttuned = prev.items.filter((i) => i.requiresAttunement && i.attuned).length;
        const target = prev.items.find((i) => i.id === itemId);
        if (target && target.requiresAttunement && !target.attuned && currentAttuned >= 3) {
          limitHit = true;
          return prev;
        }
        return {
          ...prev,
          items: prev.items.map((it) =>
            it.id === itemId ? { ...it, attuned: !it.attuned } : it
          ),
        };
      });
      if (limitHit) {
        appendLog('Attunement limit reached (3/3 items). Unattune an item first.', 'warn');
      }
    },
    [persistCharacter, appendLog]
  );

  /** Applies (or replaces) the choices for a feat on the sheet: ability points, skills, expertise, saves, tools. */
  const chooseFeat = useCallback(
    (sheetId: string, choices: FeatChoices) => {
      const item = rawCharRef.current.items.find((i) => i.id === sheetId);
      const known = new Set(effectiveCompendium.map((e) => e.id));
      const entityId = entityIdForSheetItem(sheetId, known);
      const feat = item?.feat ?? effectiveCompendium.find((e) => e.id === entityId)?.feat;
      if (!item || !feat) return;
      const before = removeFeatChoices(rawCharRef.current, sheetId).char;
      const ctx = featSpellContext(new Map(effectiveCompendium.map((e) => [e.id, e])), core.packs);
      const { lines } = applyFeat(before, feat, sheetId, choices, ctx);
      persistCharacter((prev) => applyFeat(removeFeatChoices(prev, sheetId).char, feat, sheetId, choices, ctx).char);
      appendLog(`${item.name}: ${lines.length > 0 ? lines.join('; ') : 'choices saved (nothing on the sheet changed)'}.`, 'info');
      pushUndoToast(`${item.name}: ${lines.length > 0 ? lines.join('; ') : 'choices saved'}.`);
    },
    [rawCharRef, effectiveCompendium, persistCharacter, appendLog, pushUndoToast, core.packs]
  );

  const removeSheetItem = useCallback(
    (itemId: string) => {
      const gone = rawCharRef.current.items.find((it) => it.id === itemId);
      persistCharacter((prev) => {
        // a feat's choices (ability points, skills, ...) go back with it
        const back = removeFeatChoices(prev, itemId).char;
        const left = withPerLevelHpChange(back, back.items.filter((it) => it.id !== itemId));
        return back.itemSources ? { ...left, itemSources: withoutItemSources(back.itemSources, new Set([itemId])) } : left;
      });
      appendLog(gone ? `Removed ${gone.name} from the character sheet.` : 'Removed item/spell from character sheet.', 'info');
      if (gone) pushUndoToast(`Removed ${gone.name}.`);
    },
    [persistCharacter, appendLog, pushUndoToast, rawCharRef]
  );

  const updateCurrency = useCallback(
    (coin: 'cp' | 'sp' | 'ep' | 'gp' | 'pp', value: number) => {
      const safe = Math.max(0, Math.floor(value) || 0);
      persistCharacter((prev) => ({
        ...prev,
        currency: {
          cp: prev.currency?.cp ?? 0,
          sp: prev.currency?.sp ?? 0,
          ep: prev.currency?.ep ?? 0,
          gp: prev.currency?.gp ?? 0,
          pp: prev.currency?.pp ?? 0,
          [coin]: safe,
        },
      }));
    },
    [persistCharacter]
  );

  const updateItemQuantity = useCallback(
    (itemId: string, delta: number) => {
      persistCharacter((prev) => ({
        ...prev,
        items: prev.items.map((it) =>
          it.id === itemId
            ? { ...it, quantity: Math.max(0, (it.quantity ?? 1) + delta) }
            : it
        ),
      }));
    },
    [persistCharacter]
  );

  const updateCharacterNotes = useCallback(
    (patch: Partial<NonNullable<RawCharacterState['notes']>>) => {
      persistCharacter((prev) => ({
        ...prev,
        notes: {
          bio: prev.notes?.bio ?? '',
          campaign: prev.notes?.campaign ?? '',
          proficiencies: prev.notes?.proficiencies ?? '',
          ...patch,
        },
      }));
    },
    [persistCharacter]
  );

  const updateSenses = useCallback(
    (patch: Partial<NonNullable<RawCharacterState['senses']>>) => {
      persistCharacter((prev) => ({
        ...prev,
        senses: {
          darkvision: prev.senses?.darkvision ?? 0,
          blindsight: prev.senses?.blindsight ?? 0,
          tremorsense: prev.senses?.tremorsense ?? 0,
          truesight: prev.senses?.truesight ?? 0,
          ...patch,
        },
      }));
    },
    [persistCharacter]
  );

  const updateSpeeds = useCallback(
    (patch: Partial<NonNullable<RawCharacterState['speeds']>>) => {
      persistCharacter((prev) => ({
        ...prev,
        speeds: {
          walk: prev.speeds?.walk ?? 30,
          fly: prev.speeds?.fly ?? 0,
          swim: prev.speeds?.swim ?? 0,
          climb: prev.speeds?.climb ?? 0,
          burrow: prev.speeds?.burrow ?? 0,
          ...patch,
        },
      }));
    },
    [persistCharacter]
  );

  const updateStructuredProficiencies = useCallback(
    (patch: Partial<NonNullable<RawCharacterState['structuredProficiencies']>>) => {
      persistCharacter((prev) => ({
        ...prev,
        structuredProficiencies: {
          armor: prev.structuredProficiencies?.armor ?? [],
          weapons: prev.structuredProficiencies?.weapons ?? [],
          tools: prev.structuredProficiencies?.tools ?? [],
          languages: prev.structuredProficiencies?.languages ?? [],
          ...patch,
        },
      }));
    },
    [persistCharacter]
  );

  const updateDetails = useCallback(
    (patch: Partial<NonNullable<RawCharacterState['details']>>) => {
      persistCharacter((prev) => ({
        ...prev,
        details: {
          ...(prev.details ?? {}),
          ...patch,
        },
      }));
    },
    [persistCharacter]
  );

  const updateItemContainer = useCallback(
    (itemId: string, container: string) => {
      persistCharacter((prev) => ({
        ...prev,
        items: prev.items.map((it) =>
          it.id === itemId ? { ...it, container: container || undefined } : it
        ),
      }));
    },
    [persistCharacter]
  );

  const updateItemMagic = useCallback(
    (itemId: string, patch: { magicBonus?: MagicBonus; customName?: string; acFormula?: CompendiumEntity['acFormula'] | null }) => {
      persistCharacter((prev) => ({
        ...prev,
        items: prev.items.map((it) => {
          if (it.id !== itemId || !canHaveMagicBonus(it)) return it;
          const next: CompendiumEntity = { ...it };
          if (patch.magicBonus !== undefined) {
            const b = clampMagicBonus(patch.magicBonus);
            if (b === 0) delete next.magicBonus;
            else next.magicBonus = b;
          }
          if (patch.customName !== undefined) {
            const n = patch.customName.trim();
            if (n) next.customName = n;
            else delete next.customName;
          }
          if (patch.acFormula !== undefined) {
            if (patch.acFormula === null) delete next.acFormula;
            else next.acFormula = patch.acFormula;
          }
          return next;
        }),
      }));
    },
    [persistCharacter]
  );

  const simplifyCurrency = useCallback(() => {
    persistCharacter((prev) => {
      const c = prev.currency ?? { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
      const totalCp = c.cp + c.sp * 10 + c.ep * 50 + c.gp * 100 + c.pp * 1000;
      const pp = Math.floor(totalCp / 1000);
      const remAfterPp = totalCp % 1000;
      const gp = Math.floor(remAfterPp / 100);
      const remAfterGp = remAfterPp % 100;
      const sp = Math.floor(remAfterGp / 10);
      const cp = remAfterGp % 10;
      return {
        ...prev,
        currency: { cp, sp, ep: 0, gp, pp },
      };
    });
    appendLog('Converted currency to optimal denominations (PP/GP/SP/CP).', 'info');
  }, [persistCharacter, appendLog]);

  return {
    toggleItemEquipped,
    toggleItemPrepared,
    toggleItemSpellLimitExempt,
    toggleSpellEffect,
    toggleItemAttuned,
    removeSheetItem,
    chooseFeat,
    updateCurrency,
    updateItemQuantity,
    updateCharacterNotes,
    updateSenses,
    updateSpeeds,
    updateStructuredProficiencies,
    updateDetails,
    updateItemContainer,
    updateItemMagic,
    simplifyCurrency,
  };
}
