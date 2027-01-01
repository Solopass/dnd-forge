import { attackRangeOf, guessRangedWeapon } from './weapon-data';
import { affectsOfItem, inflictsOfItem } from './save-conditions';
import { isAutoHitItem } from './auto-hit';
import { formulaParts, type FormulaTokenInfo } from './formula-parts';
import { AbilityKey, ActionEconomy } from '../types/core';
import { displayItemName } from './magic-variants';
import type { StatBreakdown } from '../types/breakdown';
import { startBreakdown, type PartInput } from './stat-breakdown';
import type { FormulaToken } from './content-vocabulary';
import { isProficientWithWeapon } from './weapon-proficiency';
import { itemSourceText } from './item-sources';
import { Activity, CompendiumEntity } from '../types/compendium';
import { RawCharacterState, ResolvedActivity } from '../types/character';
import { appendFlatBonus, evaluateSimpleMath, resolveFormulaVariables } from './rules-math-helpers';

export interface ResolveCharacterActionsInput {
  raw: RawCharacterState;
  activeItems: CompendiumEntity[];
  abilityModifiers: Record<AbilityKey, number>;
  profFinal: number;
  effectiveLevel: number;
  primaryCastingAbility: AbilityKey | null;
  castingModForItem: (item: CompendiumEntity) => number;
  attackAllBonus: number;
  attackRangedBonus: number;
  damageMeleeBonus: number;
  spellAttackItemBonus: number;
  spellDcItemBonus: number;
  exhaustion2024Penalty: number;
  exhaustionPart: () => PartInput;
  effectiveWeaponMastery: 'enabled' | 'disabled';
  effectivePotionAction: ActionEconomy | undefined;
}

const isRangedWeaponItem = (item: CompendiumEntity, act: Activity): boolean => {
  if (item.weapon) return item.weapon.ranged;
  return guessRangedWeapon(item.name, `${act.description ?? ''} ${item.entries.join(' ')}`);
};

const isTwoHandedWeapon = (item: CompendiumEntity, act: Activity): boolean => {
  if (item.weapon) return item.weapon.properties.includes('two-handed');
  const text = `${act.description ?? ''} ${item.entries.join(' ')}`.toLowerCase();
  return text.includes('two-handed');
};

/** Resolves every active item activity (and Wild Shape attacks) into economy buckets with breakdowns. */
export function resolveCharacterActions(input: ResolveCharacterActionsInput): Record<ActionEconomy, ResolvedActivity[]> {
  const {
    raw,
    activeItems,
    abilityModifiers,
    profFinal,
    effectiveLevel,
    primaryCastingAbility,
    castingModForItem,
    attackAllBonus,
    attackRangedBonus,
    damageMeleeBonus,
    spellAttackItemBonus,
    spellDcItemBonus,
    exhaustion2024Penalty,
    exhaustionPart,
    effectiveWeaponMastery,
    effectivePotionAction,
  } = input;

  const actionsByEconomy: Record<ActionEconomy, ResolvedActivity[]> = {
    action: [],
    bonus_action: [],
    reaction: [],
    free: [],
    special: [],
  };

  for (const item of activeItems) {
    const itemCastingMod = castingModForItem(item);
    for (const act of item.activities) {
      const isWeaponAttack = item.category === 'weapon' && act.type === 'attack';
      const isRanged = isRangedWeaponItem(item, act);
      const isMeleeOneHanded = isWeaponAttack && !isRanged && !isTwoHandedWeapon(item, act);
      // Finesse: the better of STR and DEX, and the activity records which one it used.
      const usesFinesse = isWeaponAttack && Boolean(item.weapon?.properties.includes('finesse'));
      const attackAbility: AbilityKey | undefined = usesFinesse
        ? abilityModifiers.dex > abilityModifiers.str
          ? 'dex'
          : abilityModifiers.str > abilityModifiers.dex
          ? 'str'
          : act.attackAbility === 'str' || act.attackAbility === 'dex'
          ? act.attackAbility
          : 'str'
        : act.attackAbility;

      // No proficiency bonus on attacks with a weapon the character is not proficient with.
      const notProficient = isWeaponAttack && !isProficientWithWeapon(raw, item);
      const baseAttack = act.attackBonusFormula
        ? evaluateSimpleMath(
            resolveFormulaVariables(
              act.attackBonusFormula,
              abilityModifiers,
              notProficient ? 0 : profFinal,
              attackAbility,
              itemCastingMod,
              effectiveLevel,
              {
                saveDc: raw.overrides.spellSaveDc ?? undefined,
                attackBonus: raw.overrides.spellAttackBonus ?? undefined,
              }
            )
          )
        : null;
      const magicWeaponBonus = isWeaponAttack ? item.magicBonus ?? 0 : 0;
      const weaponAttackBonus = isWeaponAttack
        ? attackAllBonus + (isRanged ? attackRangedBonus : 0) + magicWeaponBonus
        : item.category === 'spell' && act.type === 'attack'
        ? spellAttackItemBonus
        : 0;
      const resolvedAttack =
        baseAttack !== null ? baseAttack + weaponAttackBonus + exhaustion2024Penalty : null;
      const termResolver = (prof: number) => (term: string): string =>
        resolveFormulaVariables(term, abilityModifiers, prof, attackAbility, itemCastingMod, effectiveLevel, {
          saveDc: raw.overrides.spellSaveDc ?? undefined,
          attackBonus: raw.overrides.spellAttackBonus ?? undefined,
        });
      const casterLabel = item.castingAbility ? item.castingAbility.toUpperCase() : primaryCastingAbility ? primaryCastingAbility.toUpperCase() : 'Spellcasting ability';
      const describeToken = (token: FormulaToken): FormulaTokenInfo | undefined => {
        if (token === '@prof') return { label: 'Proficiency bonus' };
        if (token === '@mod') return attackAbility ? { label: attackAbility.toUpperCase() } : undefined;
        if (token === '@spell') return { label: casterLabel, detail: 'spellcasting ability' };
        if (token === '@lvl') return { label: 'Level' };
        if (token === '@spell_dc') return { label: 'Spell save DC' };
        if (token === '@spell_atk') return { label: 'Spell attack bonus' };
        if (token === '@cantrip') return { label: 'Cantrip dice' };
        return { label: token.slice(1).toUpperCase() };
      };
      const fromFormula = (title: string, formula: string, prof: number, expected: number): StatBreakdown => {
        const parts = formulaParts(formula, termResolver(prof), evaluateSimpleMath, describeToken);
        const sum = parts.reduce((n, p) => n + (p.applied ?? p.value), 0);
        if (sum !== expected) parts.push({ kind: 'base', label: 'Other', value: expected - sum });
        if (notProficient) for (const p of parts) if (p.label === 'Proficiency bonus') Object.assign(p, { applied: 0, ignored: 'Not proficient with this weapon' });
        return startBreakdown(title, parts).finish();
      };
      const attackBreakdown: StatBreakdown | undefined =
        act.attackBonusFormula && baseAttack !== null
          ? (() => {
              const base = fromFormula('Attack bonus', act.attackBonusFormula, notProficient ? 0 : profFinal, baseAttack);
              const b = startBreakdown('Attack bonus', base.parts.map((p) => ({ ...p })));
              const extra = isWeaponAttack ? attackAllBonus + (isRanged ? attackRangedBonus : 0) : 0;
              if (extra !== 0) b.add({ kind: 'add', label: 'Items & features', value: extra, source: { kind: 'item', name: 'Items & features' } });
              if (magicWeaponBonus !== 0) b.add({ kind: 'add', label: 'Magic bonus', value: magicWeaponBonus, source: { kind: 'item', name: displayItemName(item), itemId: item.id } });
              if (!isWeaponAttack && item.category === 'spell' && act.type === 'attack' && spellAttackItemBonus !== 0) b.add({ kind: 'add', label: 'Spell attack items', value: spellAttackItemBonus, source: { kind: 'item', name: 'Items & features' } });
              if (exhaustion2024Penalty !== 0) b.add(exhaustionPart());
              return b.finish();
            })()
          : undefined;

      const baseDc = act.saveDcFormula
        ? evaluateSimpleMath(
            resolveFormulaVariables(
              act.saveDcFormula,
              abilityModifiers,
              profFinal,
              attackAbility,
              itemCastingMod,
              effectiveLevel,
              {
                saveDc: raw.overrides.spellSaveDc ?? undefined,
                attackBonus: raw.overrides.spellAttackBonus ?? undefined,
              }
            )
          )
        : null;
      const resolvedDc =
        baseDc !== null
          ? baseDc + exhaustion2024Penalty + (item.category === 'spell' ? spellDcItemBonus : 0)
          : null;
      const saveDcBreakdown: StatBreakdown | undefined =
        act.saveDcFormula && baseDc !== null
          ? (() => {
              const base = fromFormula('Save DC', act.saveDcFormula, profFinal, baseDc);
              const b = startBreakdown('Save DC', base.parts.map((p) => ({ ...p })));
              if (item.category === 'spell' && spellDcItemBonus !== 0) b.add({ kind: 'add', label: 'Spell DC items', value: spellDcItemBonus, source: { kind: 'item', name: 'Items & features' } });
              if (exhaustion2024Penalty !== 0) b.add(exhaustionPart());
              return b.finish();
            })()
          : undefined;

      const rawResolvedDamage = act.damageFormula
        ? resolveFormulaVariables(
            act.damageFormula,
            abilityModifiers,
            profFinal,
            attackAbility,
            itemCastingMod,
            effectiveLevel
          )
        : null;
      const meleeDamage =
        rawResolvedDamage && isMeleeOneHanded && damageMeleeBonus !== 0
          ? appendFlatBonus(rawResolvedDamage, damageMeleeBonus)
          : rawResolvedDamage;
      const resolvedDamage =
        meleeDamage && magicWeaponBonus !== 0 ? appendFlatBonus(meleeDamage, magicWeaponBonus) : meleeDamage;
      // damage: the dice are listed, the flat part is broken down (its total is the flat number in `computedDamage`)
      const damageBreakdown: StatBreakdown | undefined =
        act.damageFormula && resolvedDamage
          ? (() => {
              const parts = formulaParts(act.damageFormula, termResolver(profFinal), evaluateSimpleMath, describeToken);
              const b = startBreakdown('Damage', parts);
              if (rawResolvedDamage && isMeleeOneHanded && damageMeleeBonus !== 0) b.add({ kind: 'add', label: 'Items & features', value: damageMeleeBonus, source: { kind: 'item', name: 'Items & features' } });
              if (magicWeaponBonus !== 0) b.add({ kind: 'add', label: 'Magic bonus', value: magicWeaponBonus, source: { kind: 'item', name: displayItemName(item), itemId: item.id } });
              return { ...b.finish(), note: resolvedDamage };
            })()
          : undefined;

      const resolvedDescription = act.description
        ? resolveFormulaVariables(
            act.description,
            abilityModifiers,
            profFinal,
            attackAbility,
            itemCastingMod,
            effectiveLevel
          )
        : undefined;
      const versatileNote =
        isWeaponAttack && item.weapon?.versatileDamage
          ? `Versatile (two hands): ${item.weapon.versatileDamage}`
          : undefined;
      const resolvedDescriptionWithVersatile = versatileNote
        ? [resolvedDescription, versatileNote].filter(Boolean).join(' ')
        : resolvedDescription;

      const spellMeta =
        item.category === 'spell' &&
        (item.castingTime || item.range || item.components || item.duration)
          ? {
              castingTime: item.castingTime,
              range: item.range,
              components: item.components,
              duration: item.duration,
            }
          : undefined;

      const isHealingPotion =
        item.name.toLowerCase().includes('potion of') && item.name.toLowerCase().includes('healing');
      const inferredSpellEconomy: ActionEconomy =
        item.category === 'spell' && act.actionEconomy === 'action' && item.castingTime
          ? item.castingTime.toLowerCase().includes('bonus')
            ? 'bonus_action'
            : item.castingTime.toLowerCase().includes('reaction')
              ? 'reaction'
              : 'action'
          : act.actionEconomy;
      const targetEconomy: ActionEconomy =
        isHealingPotion && effectivePotionAction ? effectivePotionAction : inferredSpellEconomy;

      actionsByEconomy[targetEconomy].push({
        ...act,
        ...(attackAbility ? { attackAbility } : {}),
        ...(item.weapon && isWeaponAttack ? { weaponRanged: item.weapon.ranged, weaponProperties: [...item.weapon.properties] } : {}),
        ...(notProficient ? { notProficient: true } : {}),
        ...(act.autoHit === undefined && act.damageFormula && isAutoHitItem(item) ? { autoHit: true } : {}),
        ...(item.weapon?.versatileDamage && isWeaponAttack ? { versatileDamage: item.weapon.versatileDamage } : {}),
        actionEconomy: targetEconomy,
        ...(attackRangeOf(item) ? { attackRange: attackRangeOf(item) } : {}),
        ...(inflictsOfItem(item, act) ? { inflicts: inflictsOfItem(item, act)! } : {}),
        ...(affectsOfItem(item, act) ? { affects: affectsOfItem(item, act)! } : {}),
        parentItemId: item.id,
        parentItemName: displayItemName(item),
        parentCategory: item.category,
        ...(item.imageUrl ? { parentImageUrl: item.imageUrl } : {}),
        ...(item.icon ? { parentIcon: item.icon } : {}),
        ...(itemSourceText(item, raw.items, raw.itemSources) ? { sourceNote: itemSourceText(item, raw.items, raw.itemSources) } : {}),
        ...(item.freeCast ? { freeCastPoolId: item.freeCast.poolId } : {}),
        weaponMastery: effectiveWeaponMastery === 'enabled' ? item.weaponMastery : undefined,
        concentration: Boolean(item.concentration),
        ritual: Boolean(item.ritual),
        spellLevel: item.category === 'spell' ? item.spellLevel : undefined,
        spellMeta,
        computedAttackBonus: resolvedAttack,
        computedSaveDc: resolvedDc,
        computedDamage: resolvedDamage,
        ...(attackBreakdown || saveDcBreakdown || damageBreakdown
          ? { breakdowns: { ...(attackBreakdown ? { attack: attackBreakdown } : {}), ...(saveDcBreakdown ? { saveDc: saveDcBreakdown } : {}), ...(damageBreakdown ? { damage: damageBreakdown } : {}) } }
          : {}),
        resolvedDescription: resolvedDescriptionWithVersatile,
      });
    }
  }

  if (raw.wildShapeForm) {
    const beast = raw.wildShapeForm;
    const wildActions: ResolvedActivity[] = beast.attacks.map((atk) => {
      const baseWildAtk = atk.attackBonusFormula
        ? evaluateSimpleMath(
            resolveFormulaVariables(
              atk.attackBonusFormula.replace(/^\+/, ''),
              abilityModifiers,
              profFinal,
              atk.attackAbility,
              0,
              effectiveLevel,
              {
                saveDc: raw.overrides.spellSaveDc ?? undefined,
                attackBonus: raw.overrides.spellAttackBonus ?? undefined,
              }
            )
          )
        : null;
      const baseWildDc = atk.saveDcFormula
        ? evaluateSimpleMath(
            resolveFormulaVariables(
              atk.saveDcFormula,
              abilityModifiers,
              profFinal,
              atk.attackAbility,
              0,
              effectiveLevel,
              {
                saveDc: raw.overrides.spellSaveDc ?? undefined,
                attackBonus: raw.overrides.spellAttackBonus ?? undefined,
              }
            )
          )
        : null;
      const resolvedWildDamage = atk.damageFormula
        ? resolveFormulaVariables(
            atk.damageFormula,
            abilityModifiers,
            profFinal,
            atk.attackAbility,
            0,
            effectiveLevel
          )
        : null;
      const resolvedWildDescription = atk.description
        ? resolveFormulaVariables(
            atk.description,
            abilityModifiers,
            profFinal,
            atk.attackAbility,
            0,
            effectiveLevel
          )
        : atk.description;
      return {
        ...atk,
        parentItemId: 'wild-shape',
        parentItemName: beast.name,
        concentration: false,
        ritual: false,
        computedAttackBonus:
          baseWildAtk !== null
            ? baseWildAtk + attackAllBonus + exhaustion2024Penalty
            : null,
        computedSaveDc:
          baseWildDc !== null ? baseWildDc + exhaustion2024Penalty : null,
        computedDamage: resolvedWildDamage,
        resolvedDescription: resolvedWildDescription,
      };
    });
    actionsByEconomy.action = [...wildActions, ...actionsByEconomy.action];
  }

  return actionsByEconomy;
}
