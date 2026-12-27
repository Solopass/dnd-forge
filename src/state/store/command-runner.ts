import { useCallback, useEffect, useRef, useState } from 'react';
import {
  parseCommandScript,
  runCommands,
  type CommandHandlers,
  type CommandRunResult,
  type CommandStepLog,
} from '../../engine/command-api';
import { RULE_DEFINITIONS, type HouseRulesConfig } from '../../engine/ruleset-config';
import type { CombatEncounterState } from '../../types/combat';

export interface CommandRunnerDeps {
  liveRole: 'none' | 'host' | 'player';
  ownedTokenId: string;
  encounterRef: { current: CombatEncounterState };
  houseRules: HouseRulesConfig;
  updateHouseRules: (next: HouseRulesConfig) => void;
  rollInlineExpression: (label: string, expr: string) => void;
  appendLog: (text: string, level?: 'info' | 'warn' | 'crit' | 'roll') => void;
  dashCombatant: (combatantId?: string) => void;
  disengageCombatant: (combatantId?: string) => void;
  dodgeCombatant: (combatantId?: string) => void;
  helpCombatant: (combatantId?: string) => void;
  hideCombatant: (combatantId?: string) => void;
  utilizeCombatant: (combatantId?: string) => void;
  endMyTurn: () => void;
  stepCombatTurn: () => void;
  moveCombatantToken: (combatantId: string, x: number, y: number) => void;
  setCombatantElevation: (combatantId: string, feet: number) => void;
  setCombatantMount: (combatantId: string, mountId: string | undefined) => void;
  setCombatantMountControl: (combatantId: string, control: 'controlled' | 'independent') => void;
  startCombatantHoldBreath: (combatantId: string) => void;
  clearCombatantBreath: (combatantId: string) => void;
  toggleCombatantCondition: (combatantId: string, condition: string) => void;
  adjustCombatantHp: (combatantId: string, delta: number) => void;
  resolveRepeatSavePrompt: (promptId: string, outcome?: 'roll' | 'pass' | 'fail') => void;
}

export function useCommandRunner(deps: CommandRunnerDeps) {
  const [runningCommandScript, setRunningCommandScript] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const depsRef = useRef(deps);
  depsRef.current = deps;

  useEffect(() => () => {
    abortRef.current?.abort();
  }, []);

  const cancelCommandRun = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const runCommandScript = useCallback(
    async (
      raw: string,
      opts?: { stopOnError?: boolean; onStep?: (entry: CommandStepLog) => void }
    ): Promise<CommandRunResult> => {
      const parsed = parseCommandScript(raw);
      if (!parsed.ok) {
        return { ok: false, executed: 0, failedAt: parsed.line ? parsed.line - 1 : 0, error: parsed.error, log: [] };
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setRunningCommandScript(true);

      const resolveTokenId = (ref: string | undefined): string => {
        const cur = depsRef.current;
        if (!ref || ref === 'self') return cur.ownedTokenId;
        const lower = ref.toLowerCase();
        const match = cur.encounterRef.current.combatants.find(
          (c) => c.id === ref || c.characterId === ref || c.name.toLowerCase() === lower
        );
        return match ? match.id : ref;
      };

      const pendingRules: Partial<HouseRulesConfig> = {};
      const coerceHouseRuleValue = (key: keyof HouseRulesConfig, rawValue: string): HouseRulesConfig[keyof HouseRulesConfig] => {
        const def = RULE_DEFINITIONS.find((r) => r.key === key);
        const match = def?.options.find((o) => String(o.value) === rawValue);
        return (match ? match.value : rawValue) as HouseRulesConfig[keyof HouseRulesConfig];
      };

      const handlers: CommandHandlers = {
        resolveTokenId,
        roll: (expr, label) => depsRef.current.rollInlineExpression(label, expr),
        log: (message, severity) => depsRef.current.appendLog(message, severity === 'fumble' ? 'warn' : severity),
        dash: (id) => depsRef.current.dashCombatant(id),
        disengage: (id) => depsRef.current.disengageCombatant(id),
        dodge: (id) => depsRef.current.dodgeCombatant(id),
        help: (id) => depsRef.current.helpCombatant(id),
        hide: (id) => depsRef.current.hideCombatant(id),
        utilize: (id) => depsRef.current.utilizeCombatant(id),
        endTurn: () => (depsRef.current.liveRole === 'player' ? depsRef.current.endMyTurn() : depsRef.current.stepCombatTurn()),
        moveToken: (id, x, y) => depsRef.current.moveCombatantToken(id, x, y),
        setElevation: (id, feet) => depsRef.current.setCombatantElevation(id, feet),
        mount: (riderId, mountId) => depsRef.current.setCombatantMount(riderId, mountId),
        dismount: (riderId) => depsRef.current.setCombatantMount(riderId, undefined),
        setMountControl: (riderId, control) => depsRef.current.setCombatantMountControl(riderId, control),
        holdBreath: (id) => depsRef.current.startCombatantHoldBreath(id),
        surfaceBreath: (id) => depsRef.current.clearCombatantBreath(id),
        toggleCondition: (id, condition) => depsRef.current.toggleCombatantCondition(id, condition),
        adjustHp: (id, delta) => depsRef.current.adjustCombatantHp(id, delta),
        resolveRepeatSave: (promptId, outcome) => depsRef.current.resolveRepeatSavePrompt(promptId, outcome),
        setHouseRule: (key, value) => {
          (pendingRules as Record<string, HouseRulesConfig[keyof HouseRulesConfig]>)[key] = coerceHouseRuleValue(key, value);
          depsRef.current.updateHouseRules({ ...depsRef.current.houseRules, ...pendingRules });
        },
      };

      try {
        return await runCommands(
          parsed.commands,
          handlers,
          { liveRole: depsRef.current.liveRole, ownedTokenId: depsRef.current.ownedTokenId },
          { stopOnError: opts?.stopOnError, signal: controller.signal, onStep: opts?.onStep }
        );
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setRunningCommandScript(false);
        }
      }
    },
    []
  );

  return { runCommandScript, cancelCommandRun, runningCommandScript };
}
