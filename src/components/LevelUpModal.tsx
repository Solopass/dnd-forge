import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  buildClassIndex,
  buildPackSpellListIndex,
  spellListClassSet,
  getClassDefinition,
  getMergedSubclassPresets,
  listClassDefinitions,
  spellOnClassList,
  subclassLevelFor,
} from '../engine/classes';
import { computeSpellLimits, countsTowardSpellLimits } from '../engine/spell-limits';
import { choiceOptionKey, choiceSlotsForLevel, ChoiceSlot, pickedCount } from '../engine/class-choices';
import { InstalledPack } from '../types/pack';
import { classFeaturesFor } from '../engine/level-up-features';
import { dedupeCompendium, normalizeEntityName, onePerName } from '../engine/compendium-dedupe';
import { featChoiceSpec, featChoicesMissing, takenSpellLists } from '../engine/feat-choices';
import { featOptions as buildFeatOptions, featSlotAt } from '../engine/feats';
import { getEditionRule } from '../engine/edition-rules';
import { perLevelHpBonus, perLevelHpOf } from '../engine/hp-bonus';
import { readStoredSourcePriority } from '../storage/source-priority';
import { evaluateDiceExpression } from '../engine/dice';
import { computeAbilityModifier, computeEffectiveCasterLevel } from '../engine/rules-math';
import { BUILTIN_CONTENT_PACKS } from '../engine/srd-packs';
import { LevelUpPlanInput } from '../state/useSheetStore';
import { FeatChoices, RawCharacterState } from '../types/character';
import { AbilityKey, SkillKey } from '../types/core';
import { ClassChoicesSection } from './ClassChoicesSection';
import { FeatChoicesSection } from './FeatChoicesSection';
import { ModalDialog } from './ModalDialog';

interface LevelUpModalProps {
  isOpen: boolean;
  character: RawCharacterState;
  compendiumEntities?: import('../types/compendium').CompendiumEntity[];
  installedPacks?: InstalledPack[];
  onClose: () => void;
  onApplyLevelUp: (input: LevelUpPlanInput) => void;
}

const ABILITIES: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

export function LevelUpModal({
  isOpen,
  character,
  compendiumEntities = [],
  installedPacks = [],
  onClose,
  onApplyLevelUp,
}: LevelUpModalProps) {
  const defaultClass = character.classes[0]?.className ?? 'Fighter';
  const [selectedClass, setSelectedClass] = useState(defaultClass);
  const [hpMode, setHpMode] = useState<'fixed' | 'rolled'>('fixed');
  const [rolledHpDie, setRolledHpDie] = useState<number | null>(null);
  const [subclassInput, setSubclassInput] = useState('');
  const [applyGrants, setApplyGrants] = useState(true);
  const [asiMode, setAsiMode] = useState<'none' | 'plus2' | 'plus1x2' | 'feat'>('none');
  const [asiPrimary, setAsiPrimary] = useState<AbilityKey | ''>('');
  const [asiSecondary, setAsiSecondary] = useState<AbilityKey | ''>('');
  const [selectedFeatId, setSelectedFeatIdRaw] = useState('');
  /** What the player picked for the selected feat (ability points, skills, ...). */
  const [featPicks, setFeatPicks] = useState<FeatChoices>({});
  const setSelectedFeatId = (id: string) => {
    setSelectedFeatIdRaw(id);
    setFeatPicks({});
  };
  const [featFilter, setFeatFilter] = useState('');
  /** List feats whose prerequisite is not met as selectable too. */
  const [showAllFeats, setShowAllFeats] = useState(false);
  const [selectedSpellIds, setSelectedSpellIds] = useState<string[]>([]);
  const [selectedFeatureIds, setSelectedFeatureIds] = useState<string[]>([]);
  const [spellFilter, setSpellFilter] = useState('');
  const [showAllClassSpells, setShowAllClassSpells] = useState(false);
  const [matchCharRulesetOnly, setMatchCharRulesetOnly] = useState(false);
  const [showAllClassFeatures, setShowAllClassFeatures] = useState(false);
  const [choiceEntityIds, setChoiceEntityIds] = useState<string[]>([]);
  const [expertiseSkills, setExpertiseSkills] = useState<SkillKey[]>([]);
  /** The unpicked list the player has already been warned about (applying needs a second click). */
  const [confirmedUnpicked, setConfirmedUnpicked] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setSelectedClass(character.classes[0]?.className ?? 'Fighter');
    setHpMode('fixed');
    setRolledHpDie(null);
    setSubclassInput('');
    setAsiMode('none');
    setAsiPrimary('');
    setAsiSecondary('');
    setSelectedFeatId('');
    setFeatFilter('');
    setShowAllFeats(false);
    setSelectedSpellIds([]);
    setSelectedFeatureIds([]);
    setSpellFilter('');
    setShowAllClassSpells(false);
    setMatchCharRulesetOnly(false);
    setShowAllClassFeatures(false);
    setChoiceEntityIds([]);
    setExpertiseSkills([]);
    setConfirmedUnpicked('');
  }, [isOpen, character.id]);

  const classIndex = useMemo(() => buildClassIndex(installedPacks), [installedPacks]);
  const classDef = getClassDefinition(selectedClass, classIndex);
  // the sheet's own classes stay selectable even when no installed pack defines them (then Apply is off)
  const classOptions = useMemo(() => {
    const known = listClassDefinitions(classIndex).map((d) => ({ className: d.className }));
    const extra = character.classes
      .filter((c) => !classIndex.has(c.className.trim().toLowerCase()))
      .map((c) => ({ className: c.className }));
    return [...known, ...extra];
  }, [classIndex, character.classes]);
  const existingEntry = character.classes.find(
    (c) => c.className.toLowerCase() === selectedClass.toLowerCase()
  );
  const newClassLevel = (existingEntry?.level ?? 0) + 1;
  const hitDie = existingEntry?.hitDie ?? classDef?.hitDie ?? 8;
  const casterProg = existingEntry?.casterProgression ?? classDef?.casterProgression ?? 'none';
  const spellAbility = existingEntry?.spellcastingAbility ?? classDef?.spellcastingAbility;

  const featSlot = featSlotAt(selectedClass, newClassLevel, character.ruleset, classIndex);
  const showAsi = featSlot !== null;
  const allPackEntities = useMemo(() => {
    const map = new Map(BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).map((e) => [e.id, e]));
    for (const e of compendiumEntities) map.set(e.id, e);
    return dedupeCompendium(Array.from(map.values()), readStoredSourcePriority());
  }, [compendiumEntities]);
  const asiFeatEntity = useMemo(() => allPackEntities.find((e) => e.id === 'srd24-feat-ability-score-improvement' && e.feat?.abilityIncrease), [allPackEntities]);
  const ownedIds = useMemo(() => new Set(character.items.map((i) => i.id)), [character.items]);
  // a spell or feat owned under another source's id (SRD vs pack copy) must not be offered again
  const ownedSpellNames = useMemo(
    () => new Set(character.items.filter((i) => i.category === 'spell').map((i) => normalizeEntityName(i.name))),
    [character.items]
  );
  const prevTotalLevel = character.classes.reduce((sum, c) => sum + c.level, 0);
  const featChoices = useMemo(() => {
    const q = featFilter.trim().toLowerCase();
    return buildFeatOptions(allPackEntities, character, {
      totalLevel: prevTotalLevel + 1,
      slot: featSlot ?? 'asi',
      rulesetOnly: matchCharRulesetOnly,
    }).filter(({ entity: e }) => !q || e.name.toLowerCase().includes(q) || e.entries.join(' ').toLowerCase().includes(q));
  }, [allPackEntities, character, prevTotalLevel, featSlot, matchCharRulesetOnly, featFilter]);

  const selectedFeat = useMemo(
    () => featChoices.find((f) => f.entity.id === selectedFeatId)?.entity ?? null,
    [featChoices, selectedFeatId]
  );
  const selectedFeatCheck = featChoices.find((f) => f.entity.id === selectedFeatId)?.check;
  /** A feat can be taken when its prerequisite holds, or when "Show all" overrides it. */
  const selectedFeatTakeable = Boolean(selectedFeat) && (showAllFeats || selectedFeatCheck?.ok === true);

  const conScore = character.baseAbilities.con + character.bonusAbilities.con;
  const baseConMod = computeAbilityModifier(conScore);
  const pendingConDelta = (() => {
    if (!showAsi) return 0;
    const rawDelta =
      asiMode === 'plus2' && asiPrimary === 'con'
        ? 2
        : asiMode === 'plus1x2'
          ? (asiPrimary === 'con' ? 1 : 0) + (asiSecondary === 'con' ? 1 : 0)
          : 0;
    const featDelta =
      asiMode === 'feat' && selectedFeatTakeable && selectedFeat?.feat?.abilityIncrease
        ? Math.min(
            (featPicks.abilities ?? []).filter((a) => a === 'con' && selectedFeat.feat!.abilityIncrease!.from.includes(a)).length,
            selectedFeat.feat.abilityIncrease.maxPerAbility
          )
        : 0;
    const cap = asiMode === 'feat' && selectedFeat?.feat?.abilityIncrease ? selectedFeat.feat.abilityIncrease.cap : 20;
    return Math.max(0, Math.min(cap, conScore + rawDelta + featDelta) - conScore);
  })();
  const conMod = computeAbilityModifier(conScore + pendingConDelta);
  const conModDelta = conMod - baseConMod;
  const effectiveSub = existingEntry?.subclassName || subclassInput;
  const isDraconic =
    selectedClass.toLowerCase() === 'sorcerer' &&
    effectiveSub.toLowerCase().includes('draconic');
  // HP per level from items (Tough +2, Dwarven Toughness +1): the sheet's own, plus a feat picked right now
  const sheetPerLevelHp = perLevelHpBonus(character.items);
  const gainingPerLevelHp = showAsi && asiMode === 'feat' && selectedFeatTakeable && selectedFeat ? perLevelHpOf(selectedFeat) : 0;
  const retroactiveHp = prevTotalLevel * conModDelta + prevTotalLevel * gainingPerLevelHp;
  const perLevelHp = sheetPerLevelHp + gainingPerLevelHp;
  const fixedHpGain = Math.max(1, hitDie / 2 + 1 + conMod + (isDraconic ? 1 : 0) + perLevelHp) + retroactiveHp;
  const computedRolledGain =
    rolledHpDie !== null
      ? Math.max(1, rolledHpDie + conMod + (isDraconic ? 1 : 0) + perLevelHp) + retroactiveHp
      : fixedHpGain;
  const finalHpGain = hpMode === 'rolled' ? computedRolledGain : fixedHpGain;

  const subclasses = useMemo(
    () => getMergedSubclassPresets(selectedClass, installedPacks),
    [selectedClass, installedPacks]
  );
  const packSpellIndex = useMemo(
    () => buildPackSpellListIndex(installedPacks),
    [installedPacks]
  );
  const needsSubclassPrompt =
    !existingEntry?.subclassName &&
    subclasses.length > 0 &&
    newClassLevel >= subclassLevelFor(selectedClass, character.ruleset);
  const choiceSlots = useMemo(
    () => choiceSlotsForLevel(selectedClass, newClassLevel, character.ruleset),
    [selectedClass, newClassLevel, character.ruleset]
  );

  /** Class choices of this level with fewer picks than the level gives (shown as a note; applying is still allowed). */
  const unpickedChoices = useMemo(
    () =>
      choiceSlots
        .map((slot) => ({ slot, picked: pickedCount(slot, allPackEntities, { entityIds: choiceEntityIds, expertiseSkills }) }))
        .filter((x) => x.picked < x.slot.count)
        .map((x) => `${x.slot.label} (${x.picked} of ${x.slot.count})`)
        .concat(
          showAsi && asiMode === 'feat' && selectedFeatTakeable && featChoicesMissing(selectedFeat?.feat, featPicks).length > 0
            ? [`${selectedFeat?.name ?? 'Feat'} choices`]
            : []
        ),
    [choiceSlots, allPackEntities, choiceEntityIds, expertiseSkills, showAsi, asiMode, selectedFeatTakeable, selectedFeat, featPicks]
  );

  const projectedClasses = useMemo(
    () =>
      existingEntry
        ? character.classes.map((c) =>
            c.className.toLowerCase() === selectedClass.toLowerCase() ? { ...c, level: c.level + 1 } : c
          )
        : [
            ...character.classes,
            {
              className: selectedClass,
              level: 1,
              hitDie,
              casterProgression: casterProg,
              ...(spellAbility ? { spellcastingAbility: spellAbility } : {}),
            },
          ],
    [existingEntry, character.classes, selectedClass, hitDie, casterProg, spellAbility]
  );

  const maxNewSpellLevel = useMemo(() => {
    if (casterProg === 'none') return 0;
    if (casterProg === 'pact') return Math.min(5, Math.ceil(newClassLevel / 2));
    const ecl = computeEffectiveCasterLevel(projectedClasses, character.ruleset);
    return Math.min(9, Math.max(1, Math.ceil(ecl / 2)));
  }, [casterProg, newClassLevel, projectedClasses, character.ruleset]);

  const spellLimits = useMemo(() => {
    const mods = {} as Record<AbilityKey, number>;
    for (const a of ABILITIES) mods[a] = computeAbilityModifier(character.baseAbilities[a] + character.bonusAbilities[a]);
    return computeSpellLimits(projectedClasses, mods, character.ruleset);
  }, [projectedClasses, character.baseAbilities, character.bonusAbilities, character.ruleset]);

  const learnableSpells = useMemo(() => {
    if (maxNewSpellLevel <= 0) return [];
    const q = spellFilter.trim().toLowerCase();
    const classSet = spellListClassSet([selectedClass, effectiveSub], classIndex);
    const candidates = allPackEntities.filter(
      (e) =>
        e.category === 'spell' &&
        !ownedIds.has(e.id) &&
        !ownedSpellNames.has(normalizeEntityName(e.name)) &&
        (e.spellLevel ?? 0) <= maxNewSpellLevel &&
        (!matchCharRulesetOnly || e.ruleset === character.ruleset || e.ruleset === 'homebrew') &&
        (showAllClassSpells || spellOnClassList(e, classSet, packSpellIndex))
    );
    // the 2014 and 2024 copies share a name: show one, the sheet's ruleset first
    return onePerName(candidates, character.ruleset)
      .filter((e) => !q || e.name.toLowerCase().includes(q))
      .sort((a, b) => (a.spellLevel ?? 0) - (b.spellLevel ?? 0) || a.name.localeCompare(b.name));
  }, [allPackEntities, ownedIds, ownedSpellNames, maxNewSpellLevel, spellFilter, matchCharRulesetOnly, character.ruleset, showAllClassSpells, selectedClass, effectiveSub, packSpellIndex, classIndex]);

  const matchingClassFeatures = useMemo(
    () =>
      classFeaturesFor(allPackEntities, {
        selectedClass,
        subclass: effectiveSub,
        ownedIds,
        ruleset: character.ruleset,
        showAll: showAllClassFeatures,
        limit: showAllClassFeatures ? 60 : 24,
      }),
    [allPackEntities, ownedIds, selectedClass, effectiveSub, character.ruleset, showAllClassFeatures]
  );

  const spellCounts = useMemo(() => {
    const picked = new Set(selectedSpellIds);
    const owned = character.items.filter(countsTowardSpellLimits);
    const chosen = allPackEntities.filter((e) => e.category === 'spell' && picked.has(e.id));
    return {
      cantrips: owned.filter((i) => (i.spellLevel ?? 0) === 0).length + chosen.filter((e) => (e.spellLevel ?? 0) === 0).length,
      leveled: owned.filter((i) => (i.spellLevel ?? 0) > 0).length + chosen.filter((e) => (e.spellLevel ?? 0) > 0).length,
      prepared:
        owned.filter((i) => (i.spellLevel ?? 0) > 0 && i.prepared !== false).length +
        chosen.filter((e) => (e.spellLevel ?? 0) > 0).length,
    };
  }, [selectedSpellIds, character.items, allPackEntities]);

  const toggleChoiceEntity = (id: string, kind: ChoiceSlot['kind'], limit: number) => {
    setChoiceEntityIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      const sameKind = prev.filter((pid) => {
        const e = allPackEntities.find((x) => x.id === pid);
        return e ? choiceOptionKey(kind, e) !== null : false;
      });
      return sameKind.length >= limit ? prev : [...prev, id];
    });
  };

  const toggleExpertiseSkill = (skill: SkillKey, limit: number) => {
    setExpertiseSkills((prev) =>
      prev.includes(skill) ? prev.filter((x) => x !== skill) : prev.length >= limit ? prev : [...prev, skill]
    );
  };

  const toggleSpell = (id: string) => {
    setSelectedSpellIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleFeature = (id: string) => {
    setSelectedFeatureIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    // required picks left empty: the first click only points at them, a second click applies anyway
    const unpickedKey = unpickedChoices.join('|');
    if (unpickedKey && confirmedUnpicked !== unpickedKey) {
      setConfirmedUnpicked(unpickedKey);
      return;
    }
    if (!classDef) return;
    const abilityIncreases: Partial<Record<AbilityKey, number>> = {};
    const bonusEntityIds = [...selectedSpellIds, ...selectedFeatureIds];
    let featPick: LevelUpPlanInput['featPick'];
    if (showAsi) {
      const capDelta = (key: AbilityKey, delta: number): number => {
        const cur = character.baseAbilities[key] + character.bonusAbilities[key];
        return Math.max(0, Math.min(20, cur + delta) - cur);
      };
      if (asiMode === 'plus2' && asiPrimary) {
        abilityIncreases[asiPrimary] = capDelta(asiPrimary, 2);
      } else if (asiMode === 'plus1x2' && asiPrimary && asiSecondary) {
        if (asiPrimary === asiSecondary) {
          abilityIncreases[asiPrimary] = capDelta(asiPrimary, 2);
        } else {
          abilityIncreases[asiPrimary] = capDelta(asiPrimary, 1);
          abilityIncreases[asiSecondary] = capDelta(asiSecondary, 1);
        }
      } else if (asiMode === 'feat' && selectedFeatTakeable) {
        bonusEntityIds.push(selectedFeatId);
        if (featChoiceSpec(selectedFeat?.feat)) featPick = { entityId: selectedFeatId, choices: featPicks };
      }
      // 2024: +2 / +1 +1 is the Ability Score Improvement feat, recorded on the sheet so taking it back works
      if (getEditionRule('asiIsFeat', character.ruleset) && asiFeatEntity && ((asiMode === 'plus2' && asiPrimary) || (asiMode === 'plus1x2' && asiPrimary && asiSecondary))) {
        const picks: AbilityKey[] = asiMode === 'plus2' || asiPrimary === asiSecondary ? [asiPrimary as AbilityKey, asiPrimary as AbilityKey] : [asiPrimary as AbilityKey, asiSecondary as AbilityKey];
        featPick = { entityId: asiFeatEntity.id, choices: { abilities: picks } };
        bonusEntityIds.push(asiFeatEntity.id);
        for (const k of Object.keys(abilityIncreases) as AbilityKey[]) delete abilityIncreases[k];
      }
    }

    onApplyLevelUp({
      className: classDef?.className ?? selectedClass,
      hitDie,
      casterProgression: casterProg,
      spellcastingAbility: spellAbility,
      // a feat pick brings its own retroactive HP for a CON change (the store adds it), so it is not counted twice
      hpGain: featPick ? finalHpGain - prevTotalLevel * conModDelta : finalHpGain,
      featPick,
      subclassName: effectiveSub || undefined,
      applySubclassGrants: needsSubclassPrompt && Boolean(effectiveSub) && applyGrants,
      abilityIncreases,
      bonusEntityIds,
      choiceEntityIds: choiceEntityIds.length > 0 ? choiceEntityIds : undefined,
      expertiseSkills: expertiseSkills.length > 0 ? expertiseSkills : undefined,
    });
    setSelectedSpellIds([]);
    setSelectedFeatureIds([]);
    setRolledHpDie(null);
    onClose();
  };

  return (
    <ModalDialog isOpen={isOpen} onClose={onClose} title={`Level-Up Wizard — ${character.name}`}>
      <form onSubmit={handleSubmit} className="forge-stack">
        <div className="forge-row-between text-sm">
          <span className="badge">Ruleset: {character.ruleset.toUpperCase()}</span>
          <label className="forge-row gap-2 clickable">
            <input
              type="checkbox"
              checked={matchCharRulesetOnly}
              onChange={(e) => setMatchCharRulesetOnly(e.target.checked)}
            />
            <span>Filter spells &amp; feats to {character.ruleset}</span>
          </label>
        </div>
        {!classDef && (
          <div className="card" role="alert">
            Unknown class: {selectedClass}. Add it from a pack (Compendium, Packs) that defines this class, or pick another class below.
          </div>
        )}
        <div className="card forge-grid-2">
          <label className="forge-field">
            <span className="forge-label">CLASS TO ADVANCE (OR MULTICLASS)</span>
            <select
              className="forge-input"
              value={selectedClass}
              onChange={(e) => {
                setSelectedClass(e.target.value);
                setRolledHpDie(null);
                setSubclassInput('');
                setAsiMode('none');
                setAsiPrimary('');
                setAsiSecondary('');
                setSelectedFeatId('');
                setFeatPicks({});
                setSelectedSpellIds([]);
                setChoiceEntityIds([]);
                setExpertiseSkills([]);
                setConfirmedUnpicked('');
              }}
            >
              {classOptions.map((def) => {
                const cur =
                  character.classes.find(
                    (c) => c.className.toLowerCase() === def.className.toLowerCase()
                  )?.level ?? 0;
                return (
                  <option key={def.className} value={def.className}>
                    {def.className} ({cur > 0 ? `Lvl ${cur} -> ${cur + 1}` : 'Multiclass Lvl 1'})
                  </option>
                );
              })}
            </select>
          </label>

          <div className="forge-field">
            <span className="forge-label">HIT POINTS GAIN (+d{hitDie}, CON {conMod >= 0 ? `+${conMod}` : conMod})</span>
            <div className="forge-row wrap">
              <button
                type="button"
                className={`pill ${hpMode === 'fixed' ? 'active' : ''}`}
                onClick={() => setHpMode('fixed')}
              >
                Fixed (+{fixedHpGain})
              </button>
              <button
                type="button"
                className={`pill ${hpMode === 'rolled' ? 'active' : ''}`}
                onClick={() => {
                  const rolled = evaluateDiceExpression(`1d${hitDie}`, 'normal').total;
                  setRolledHpDie(rolled);
                  setHpMode('rolled');
                }}
              >
                Roll 1d{hitDie} {rolledHpDie !== null ? `(${rolledHpDie} -> +${computedRolledGain})` : ''}
              </button>
            </div>
          </div>
        </div>

        {needsSubclassPrompt && (
          <div className="card forge-stack">
            <div className="forge-section-label">CHOOSE SUBCLASS (LEVEL {newClassLevel})</div>
            <div className="pill-row">
              {subclasses.map((sc) => (
                <button
                  key={sc.name}
                  type="button"
                  className={`pill ${subclassInput === sc.name ? 'active' : ''}`}
                  onClick={() => setSubclassInput(sc.name)}
                  title={sc.summary}
                >
                  {sc.name}
                </button>
              ))}
            </div>
            <label className="forge-row">
              <input
                type="checkbox"
                checked={applyGrants}
                onChange={(e) => setApplyGrants(e.target.checked)}
              />
              <span>Auto-add matching SRD subclass features &amp; domain/oath spells</span>
            </label>
          </div>
        )}

        <ClassChoicesSection
          title={`CLASS CHOICES (${selectedClass.toUpperCase()} LEVEL ${newClassLevel})`}
          slots={choiceSlots}
          pool={allPackEntities}
          sheet={character}
          skillProficiencies={character.skillProficiencies}
          selection={{ entityIds: choiceEntityIds, expertiseSkills }}
          onToggleEntity={toggleChoiceEntity}
          onToggleSkill={toggleExpertiseSkill}
        />

        {showAsi && (
          <div className="card forge-stack">
            <div className="forge-section-label">ABILITY SCORE IMPROVEMENT OR FEAT</div>
            <div className="pill-row">
              {(
                [
                  { key: 'plus2', label: '+2 Ability' },
                  { key: 'plus1x2', label: '+1 / +1 Abilities' },
                  { key: 'feat', label: 'Take Feat' },
                  { key: 'none', label: 'Skip' },
                ] as const
              ).map((m) => (
                <button
                  key={m.key}
                  type="button"
                  className={`pill ${asiMode === m.key ? 'active' : ''}`}
                  onClick={() => setAsiMode(m.key)}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {asiMode === 'plus2' && (
              <label className="forge-field">
                <span className="forge-label">INCREASE +2</span>
                <select
                  className="forge-input"
                  value={asiPrimary}
                  onChange={(e) => setAsiPrimary(e.target.value as AbilityKey | '')}
                >
                  <option value="">Pick an ability…</option>
                  {ABILITIES.map((a) => {
                    const cur = character.baseAbilities[a] + character.bonusAbilities[a];
                    const next = Math.min(20, cur + 2);
                    return (
                      <option key={a} value={a}>
                        {a.toUpperCase()} ({cur} {'->'} {next}{cur >= 20 ? ' • max 20' : ''})
                      </option>
                    );
                  })}
                </select>
              </label>
            )}

            {asiMode === 'plus1x2' && (
              <div className="forge-stack">
                <div className="forge-grid-2">
                  <label className="forge-field">
                    <span className="forge-label">FIRST +1</span>
                    <select
                      className="forge-input"
                      value={asiPrimary}
                      onChange={(e) => setAsiPrimary(e.target.value as AbilityKey | '')}
                    >
                      <option value="">Pick an ability…</option>
                      {ABILITIES.map((a) => {
                        const cur = character.baseAbilities[a] + character.bonusAbilities[a];
                        return (
                          <option key={a} value={a}>
                            {a.toUpperCase()} ({cur} {'->'} {Math.min(20, cur + 1)})
                          </option>
                        );
                      })}
                    </select>
                  </label>
                  <label className="forge-field">
                    <span className="forge-label">SECOND +1</span>
                    <select
                      className="forge-input"
                      value={asiSecondary}
                      onChange={(e) => setAsiSecondary(e.target.value as AbilityKey | '')}
                    >
                      <option value="">Pick an ability…</option>
                      {ABILITIES.map((a) => {
                        const cur = character.baseAbilities[a] + character.bonusAbilities[a];
                        const bonus = a === asiPrimary ? 2 : 1;
                        return (
                          <option key={a} value={a}>
                            {a.toUpperCase()} ({cur} {'->'} {Math.min(20, cur + bonus)})
                          </option>
                        );
                      })}
                    </select>
                  </label>
                </div>
                {asiPrimary && asiPrimary === asiSecondary && (
                  <span className="forge-muted text-sm">
                    Same ability selected twice — applies +2 to {asiPrimary.toUpperCase()}.
                  </span>
                )}
              </div>
            )}

            {asiMode === 'feat' && (
              <div className="forge-stack">
                <div className="forge-row gap-3">
                  <input
                    aria-label="Filter SRD feats"
                    type="text"
                    className="forge-input"
                    placeholder={`Search ${featChoices.length} feats...`}
                    value={featFilter}
                    onChange={(e) => setFeatFilter(e.target.value)}
                  />
                </div>
                <label className="forge-row level-up__switch">
                  <input
                    type="checkbox"
                    aria-label="Show feats whose prerequisite is not met"
                    checked={showAllFeats}
                    onChange={(e) => setShowAllFeats(e.target.checked)}
                  />
                  <span>Show all (ignore prerequisites)</span>
                </label>
                <label className="forge-field">
                  <span className="forge-label">
                    {featSlot === 'epic_boon' ? 'EPIC BOON OR FEAT' : 'FEAT'} ({featChoices.length} LISTED)
                  </span>
                  <select
                    className="forge-input"
                    value={selectedFeatId}
                    onChange={(e) => setSelectedFeatId(e.target.value)}
                  >
                    <option value="">Select feat...</option>
                    {featChoices.map(({ entity: f, check }) => (
                      <option key={f.id} value={f.id} disabled={!check.ok && !showAllFeats}>
                        {f.name} ({f.ruleset.toUpperCase()}){f.feat?.type === 'epic_boon' ? ' · Epic Boon' : ''}
                        {!check.ok ? ` — ${check.reasons.join('; ')}` : ''}
                      </option>
                    ))}
                  </select>
                </label>
                {selectedFeat?.feat && selectedFeatTakeable && (
                  <FeatChoicesSection
                    feat={selectedFeat.feat}
                    sheet={character}
                    value={featPicks}
                    onChange={setFeatPicks}
                    spellPool={allPackEntities}
                    onList={(sp, l) => spellOnClassList(sp, new Set([l]), packSpellIndex)}
                    takenLists={takenSpellLists(character, selectedFeat.name)}
                  />
                )}
                {selectedFeat && (
                  <div className="subpanel forge-stack" style={{ padding: '8px 10px', gap: 4 }}>
                    <div className="forge-row-between">
                      <strong className="text-md">{selectedFeat.name}</strong>
                      <span className="badge">{selectedFeat.ruleset.toUpperCase()}</span>
                    </div>
                    <p className="forge-muted" style={{ fontSize: 11, margin: 0, lineHeight: 1.45 }}>
                      {selectedFeat.entries.slice(0, 2).join(' ')}
                    </p>
                    {selectedFeatCheck && !selectedFeatCheck.ok && (
                      <p className="forge-muted" role="status">
                        {showAllFeats ? 'Prerequisite not met (allowed by Show all): ' : 'Prerequisite not met: '}
                        {selectedFeatCheck.reasons.join('; ')}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {(matchingClassFeatures.length > 0 || showAllClassFeatures) && (
          <div className="card forge-stack">
            <div className="forge-row-between">
              <span className="forge-section-label mb-0">
                SRD {selectedClass.toUpperCase()} FEATURES
              </span>
              <span className="forge-muted text-sm">
                Optional — click to add to sheet
              </span>
              <label className="forge-row level-up__switch">
                <input
                  type="checkbox"
                  aria-label="Show features of all classes and rulesets"
                  checked={showAllClassFeatures}
                  onChange={(e) => setShowAllClassFeatures(e.target.checked)}
                />
                <span>All classes</span>
              </label>
            </div>
            <div className="pill-row">
              {matchingClassFeatures.map((feat) => {
                const picked = selectedFeatureIds.includes(feat.id);
                return (
                  <button
                    key={feat.id}
                    type="button"
                    className={`pill ${picked ? 'active' : ''}`}
                    title={feat.entries[0] ?? feat.name}
                    onClick={() => toggleFeature(feat.id)}
                  >
                    {picked ? '✓ ' : '+ '}{feat.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {maxNewSpellLevel > 0 && (
          <div className="card forge-stack">
            <div className="forge-row-between">
              <span className="forge-section-label mb-0">
                LEARN NEW SPELLS (UP TO LEVEL {maxNewSpellLevel})
              </span>
              <span className="forge-muted tabular">{selectedSpellIds.length} selected</span>
            </div>
            <div className="pill-row tabular" data-testid="spell-limits">
              {spellLimits.maxCantrips !== null && (
                <span className={`badge ${spellCounts.cantrips > spellLimits.maxCantrips ? 'badge--danger' : ''}`}>
                  Cantrips {spellCounts.cantrips}/{spellLimits.maxCantrips}
                  {spellCounts.cantrips > spellLimits.maxCantrips ? ' - over the class limit' : ''}
                </span>
              )}
              {spellLimits.maxKnown !== null && (
                <span className={`badge ${spellCounts.leveled > spellLimits.maxKnown ? 'badge--danger' : ''}`}>
                  Known {spellCounts.leveled}/{spellLimits.maxKnown}
                  {spellCounts.leveled > spellLimits.maxKnown ? ' - over the class limit' : ''}
                </span>
              )}
              {spellLimits.maxPrepared !== null && (
                <span className={`badge ${spellCounts.prepared > spellLimits.maxPrepared ? 'badge--danger' : ''}`}>
                  Prepared {spellCounts.prepared}/{spellLimits.maxPrepared}
                  {spellCounts.prepared > spellLimits.maxPrepared ? ' - over the class limit' : ''}
                </span>
              )}
            </div>
            <div className="forge-row gap-3">
              <input
                aria-label="Filter learnable spells"
                type="text"
                className="forge-input"
                placeholder={`Search ${selectedClass} spells...`}
                value={spellFilter}
                onChange={(e) => setSpellFilter(e.target.value)}
              />
              <label className="forge-row" style={{ gap: 4, whiteSpace: 'nowrap', fontSize: 11, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={showAllClassSpells}
                  onChange={(e) => setShowAllClassSpells(e.target.checked)}
                />
                <span>All classes</span>
              </label>
            </div>
            <div style={{ maxHeight: 180, overflowY: 'auto' }} className="pill-row">
              {learnableSpells.map((sp) => {
                const chosen = selectedSpellIds.includes(sp.id);
                return (
                  <button
                    key={sp.id}
                    type="button"
                    className={`pill ${chosen ? 'active' : ''}`}
                    onClick={() => toggleSpell(sp.id)}
                  >
                    {sp.name} (L{sp.spellLevel ?? 0}){sp.ritual ? ' [R]' : ''}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {unpickedChoices.length > 0 && (
          <div className="forge-row gap-2 text-sm" role="status" data-levelup-unpicked>
            <span className="badge badge--warn">Not picked yet</span>
            <span>
              {unpickedChoices.join(', ')}.{' '}
              {confirmedUnpicked === unpickedChoices.join('|')
                ? 'Click Apply anyway to level up without them and add them to the sheet later.'
                : 'Pick above before you apply.'}
            </span>
          </div>
        )}

        <div className="forge-row-end">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={
              !classDef ||
              (showAsi &&
                ((asiMode === 'plus2' && !asiPrimary) ||
                  (asiMode === 'plus1x2' && (!asiPrimary || !asiSecondary))))
            }
          >
            {unpickedChoices.length > 0 && confirmedUnpicked === unpickedChoices.join('|') ? 'Apply anyway: ' : 'Apply '}
            {selectedClass} Level {newClassLevel} (+{finalHpGain} HP)
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
