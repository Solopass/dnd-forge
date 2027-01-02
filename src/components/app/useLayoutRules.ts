import { useCallback, useEffect, useRef, useState } from 'react';
import {
  EMPTY_LAYOUT_RULES,
  LAYOUT_RULES_EVENT,
  readLayoutRules,
  writeLayoutRules,
  type LayoutRulesConfig,
} from '../../storage/layout-rules';

export interface LayoutRulesState {
  rules: LayoutRulesConfig;
  setCombatPreset: (presetId: string | null) => void;
  setOutOfCombatPreset: (presetId: string | null) => void;
  setCharacterPreset: (characterId: string, presetId: string | null) => void;
  clearAll: () => void;
}

export function useLayoutRules(): LayoutRulesState {
  const [rules, setRules] = useState<LayoutRulesConfig>(() => readLayoutRules());
  const rulesRef = useRef<LayoutRulesConfig>(rules);
  rulesRef.current = rules;

  useEffect(() => {
    const on = () => {
      const latest = readLayoutRules();
      rulesRef.current = latest;
      setRules(latest);
    };
    window.addEventListener(LAYOUT_RULES_EVENT, on);
    return () => window.removeEventListener(LAYOUT_RULES_EVENT, on);
  }, []);

  const commit = useCallback((updater: (prev: LayoutRulesConfig) => LayoutRulesConfig) => {
    const next = updater(rulesRef.current);
    rulesRef.current = next;
    setRules(next);
    writeLayoutRules(next);
  }, []);

  const setCombatPreset = useCallback(
    (presetId: string | null) => commit((prev) => ({ ...prev, combatPresetId: presetId || null })),
    [commit]
  );

  const setOutOfCombatPreset = useCallback(
    (presetId: string | null) => commit((prev) => ({ ...prev, outOfCombatPresetId: presetId || null })),
    [commit]
  );

  const setCharacterPreset = useCallback(
    (characterId: string, presetId: string | null) =>
      commit((prev) => {
        const nextMap = { ...prev.characterPresetIds };
        if (presetId) nextMap[characterId] = presetId;
        else delete nextMap[characterId];
        return { ...prev, characterPresetIds: nextMap };
      }),
    [commit]
  );

  const clearAll = useCallback(() => {
    const next = { ...EMPTY_LAYOUT_RULES, characterPresetIds: {} };
    rulesRef.current = next;
    setRules(next);
    writeLayoutRules(next);
  }, []);

  return { rules, setCombatPreset, setOutOfCombatPreset, setCharacterPreset, clearAll };
}
