import {
  buildManeuverActor,
  effectiveSpeedFeet,
  resolveGrappleEscape,
  standUpBlockedReason,
} from '../../engine/combat-maneuvers';
import { applySentinelStop, hasSentinelTrait } from '../../engine/opportunity-attack';
import type { LiveTableMessage } from '../../engine/live-sync';
import type { StoreCore } from './core';

type CombatActionMessage = Extract<LiveTableMessage, { type: 'combat_action' }>;

/** Host-side handler for a player's `combat_action` message (Dash, Disengage, Dodge, Help, Ready, Hide, Escape Grapple, Utilize, Stand Up, Resolve OA). */
export function handleRemoteCombatAction(core: StoreCore, msg: CombatActionMessage): void {
  const { encounterRef, persistEncounter, appendLog, liveSessionRef, rawChar, resolvedSheet } = core;
  // the session already verified the seat owns msg.combatantId
  const actor = encounterRef.current.combatants.find((c) => c.id === msg.combatantId);
  if (!actor || actor.hp.current <= 0) return;

  const refuseAction = (refusedMsg: string): void => {
    appendLog(refusedMsg, 'warn');
    const session = liveSessionRef.current;
    if (session && msg.senderId) {
      session.sendTo(msg.senderId, {
        type: 'seat_notice',
        senderId: session.senderId,
        to: msg.senderId,
        code: 'action_refused',
        message: refusedMsg,
      });
    }
  };

  const requiresAction =
    msg.action === 'dash' ||
    msg.action === 'disengage' ||
    msg.action === 'dodge' ||
    msg.action === 'help' ||
    msg.action === 'ready' ||
    msg.action === 'hide' ||
    msg.action === 'escape_grapple' ||
    msg.action === 'utilize';
  if (requiresAction && actor.turnEconomyUsed?.action) {
    refuseAction(`${actor.name} cannot take ${msg.action}: Action already used this turn.`);
    return;
  }

  if (msg.action === 'dash') {
    const baseSpeed =
      actor.speedFeet ??
      ((actor.characterId ?? actor.id) === rawChar.id ? resolvedSheet.speed.final : 30);
    const speed = effectiveSpeedFeet(actor, baseSpeed, encounterRef.current.activeEffects);
    persistEncounter((prev) => ({
      ...prev,
      combatants: prev.combatants.map((c) =>
        c.id === actor.id ? { ...c, dashed: true, turnEconomyUsed: { ...c.turnEconomyUsed, action: true } } : c
      ),
    }));
    appendLog(`${actor.name} takes the Dash action (movement doubled to ${speed * 2} ft).`, 'info');
  } else if (msg.action === 'disengage') {
    persistEncounter((prev) => ({
      ...prev,
      combatants: prev.combatants.map((c) =>
        c.id === actor.id ? { ...c, disengaged: true, turnEconomyUsed: { ...c.turnEconomyUsed, action: true } } : c
      ),
    }));
    appendLog(`${actor.name} takes the Disengage action.`, 'info');
  } else if (msg.action === 'dodge') {
    persistEncounter((prev) => ({
      ...prev,
      combatants: prev.combatants.map((c) =>
        c.id === actor.id ? { ...c, dodging: true, turnEconomyUsed: { ...c.turnEconomyUsed, action: true } } : c
      ),
    }));
    appendLog(`${actor.name} takes the Dodge action.`, 'info');
  } else if (msg.action === 'help') {
    const target = msg.targetId ? encounterRef.current.combatants.find((c) => c.id === msg.targetId) : undefined;
    const isHostile = Boolean(target && (actor.kind === 'monster' ? target.kind === 'pc' : target.kind === 'monster'));
    persistEncounter((prev) => ({
      ...prev,
      combatants: prev.combatants.map((c) => {
        if (c.id === actor.id) return { ...c, turnEconomyUsed: { ...c.turnEconomyUsed, action: true } };
        if (isHostile && target && c.id === target.id) return { ...c, helped: true };
        return c;
      }),
    }));
    appendLog(
      isHostile && target
        ? `${actor.name} takes the Help action against ${target.name} (next attack roll has advantage).`
        : target
          ? `${actor.name} helps ${target.name} (advantage on their next ability check).`
          : `${actor.name} takes the Help action (ally gains advantage on their next ability check).`,
      'info'
    );
  } else if (msg.action === 'ready') {
    const trigger = msg.trigger ?? 'When an enemy moves or acts';
    const description = msg.description ?? 'Readied attack or spell';
    persistEncounter((prev) => ({
      ...prev,
      combatants: prev.combatants.map((c) =>
        c.id === actor.id
          ? { ...c, readiedAction: { trigger, description }, turnEconomyUsed: { ...c.turnEconomyUsed, action: true } }
          : c
      ),
    }));
    appendLog(`${actor.name} readies an action: "${description}" (Trigger: ${trigger}).`, 'info');
  } else if (msg.action === 'trigger_ready' && actor.readiedAction) {
    if (actor.turnEconomyUsed?.reaction) {
      refuseAction(`${actor.name} cannot trigger their Readied action: Reaction already used this round.`);
      return;
    }
    const { trigger, description } = actor.readiedAction;
    persistEncounter((prev) => ({
      ...prev,
      combatants: prev.combatants.map((c) =>
        c.id === actor.id
          ? { ...c, readiedAction: undefined, turnEconomyUsed: { ...c.turnEconomyUsed, reaction: true } }
          : c
      ),
    }));
    appendLog(`${actor.name} triggers their Readied action (Reaction): "${description}" (Trigger: ${trigger}).`, 'info');
  } else if (msg.action === 'hide') {
    const stealthBonus =
      (actor.characterId ?? actor.id) === rawChar.id
        ? resolvedSheet.skills.stealth.final
        : actor.dexModifier;
    const roll = Math.floor(Math.random() * 20) + 1;
    const total = roll + stealthBonus;
    const hostiles = encounterRef.current.combatants.filter(
      (c) =>
        c.id !== actor.id &&
        !c.hidden &&
        c.hp.current > 0 &&
        (actor.kind === 'monster' ? c.kind === 'pc' : c.kind === 'monster')
    );
    const maxPassive = hostiles.reduce((max, h) => {
      if ((h.characterId ?? h.id) === rawChar.id) {
        return Math.max(max, 10 + resolvedSheet.skills.perception.final);
      }
      const sensesMatch = h.monsterMeta?.senses?.match(/\bpassive\s+perception\s+(\d+)/i);
      if (sensesMatch) {
        return Math.max(max, Number(sensesMatch[1]));
      }
      const skillMatch = h.monsterMeta?.skills?.match(/\bperception\s+([+-]?\d+)/i);
      if (skillMatch) {
        return Math.max(max, 10 + Number(skillMatch[1]));
      }
      const wisScore = h.monsterMeta?.abilities?.wis;
      const wisMod = wisScore !== undefined ? Math.floor((wisScore - 10) / 2) : 0;
      return Math.max(max, 10 + wisMod);
    }, 10);
    const succeeded = total >= maxPassive;
    persistEncounter((prev) => ({
      ...prev,
      combatants: prev.combatants.map((c) =>
        c.id === actor.id
          ? { ...c, ...(succeeded ? { hidden: true } : {}), turnEconomyUsed: { ...c.turnEconomyUsed, action: true } }
          : c
      ),
    }));
    appendLog(
      `${actor.name} attempts to Hide (Stealth ${total} [${roll}${stealthBonus >= 0 ? `+${stealthBonus}` : stealthBonus}] vs Passive Perception ${maxPassive}) — ${succeeded ? 'HIDDEN' : 'SPOTTED'}.`,
      succeeded ? 'roll' : 'info'
    );
  } else if (msg.action === 'escape_grapple') {
    const curEnc = encounterRef.current;
    const grappler =
      (actor.grappledById ? curEnc.combatants.find((c) => c.id === actor.grappledById) : undefined) ??
      (msg.targetId ? curEnc.combatants.find((c) => c.id === msg.targetId) : undefined);
    if (!grappler || grappler.hp.current <= 0) {
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === actor.id
            ? {
                ...c,
                grappledById: undefined,
                conditions: c.conditions.filter((cond) => cond.trim().toLowerCase() !== 'grappled'),
                turnEconomyUsed: { ...c.turnEconomyUsed, action: true },
              }
            : c
        ),
      }));
      appendLog(`${actor.name} is released from the grapple.`, 'info');
    } else {
      const res = resolveGrappleEscape(
        rawChar.ruleset,
        buildManeuverActor(actor),
        buildManeuverActor(grappler),
        () => Math.floor(Math.random() * 20) + 1
      );
      persistEncounter((prev) => ({
        ...prev,
        combatants: prev.combatants.map((c) =>
          c.id === actor.id
            ? {
                ...c,
                ...(res.escaped
                  ? {
                      grappledById: undefined,
                      conditions: c.conditions.filter((cond) => cond.trim().toLowerCase() !== 'grappled'),
                    }
                  : {}),
                turnEconomyUsed: { ...c.turnEconomyUsed, action: true },
              }
            : c
        ),
      }));
      appendLog(res.summary, res.escaped ? 'roll' : 'info');
    }
  } else if (msg.action === 'utilize') {
    persistEncounter((prev) => ({
      ...prev,
      combatants: prev.combatants.map((c) =>
        c.id === actor.id ? { ...c, turnEconomyUsed: { ...c.turnEconomyUsed, action: true } } : c
      ),
    }));
    appendLog(`${actor.name} takes the Utilize / Use an Object action.`, 'info');
  } else if (msg.action === 'stand_up') {
    const proneConds = [...new Set(actor.conditions.filter((cond) => cond.trim().toLowerCase() === 'prone'))];
    if (proneConds.length > 0) {
      const baseSpeed =
        actor.speedFeet ??
        ((actor.characterId ?? actor.id) === rawChar.id ? resolvedSheet.speed.final : 30);
      const speed = effectiveSpeedFeet(actor, baseSpeed, encounterRef.current.activeEffects);
      const turnBudget = speed * (actor.dashed ? 2 : 1);
      const remaining = Math.max(0, turnBudget - (actor.movementUsedFeet ?? 0));
      const blocked = standUpBlockedReason(actor, speed, remaining);
      if (blocked) {
        refuseAction(blocked);
      } else {
        persistEncounter((prev) => ({
          ...prev,
          combatants: prev.combatants.map((c) =>
            c.id === actor.id
              ? {
                  ...c,
                  conditions: c.conditions.filter((cond) => cond.trim().toLowerCase() !== 'prone'),
                  movementUsedFeet: (c.movementUsedFeet ?? 0) + Math.floor(speed / 2),
                }
              : c
          ),
        }));
        appendLog(`${actor.name} stands up from Prone (uses ${Math.floor(speed / 2)} ft of movement).`, 'info');
      }
    }
  } else if (msg.action === 'resolve_oa') {
    if (actor.turnEconomyUsed?.reaction) return;
    const curEnc = encounterRef.current;
    const target = msg.targetId ? curEnc.combatants.find((c) => c.id === msg.targetId) : undefined;
    const didHit = msg.didHit ?? true;
    const sentinelHit = Boolean(didHit && target && hasSentinelTrait(actor));
    persistEncounter((prev) => ({
      ...prev,
      combatants: prev.combatants.map((c) => {
        if (c.id === actor.id) {
          return { ...c, turnEconomyUsed: { ...c.turnEconomyUsed, reaction: true } };
        }
        if (sentinelHit && target && c.id === target.id) {
          const baseSpeed =
            (c.characterId ?? c.id) === rawChar.id ? resolvedSheet.speed.final : 30;
          return applySentinelStop(actor, c, baseSpeed);
        }
        return c;
      }),
    }));
    const line = sentinelHit && target
      ? `${actor.name} hits ${target.name} with an Opportunity Attack (Sentinel: speed reduced to 0 until next turn).`
      : !didHit && target
        ? `${actor.name} misses ${target.name} with an Opportunity Attack (Reaction spent).`
        : target
          ? `${actor.name} uses their Reaction for an Opportunity Attack against ${target.name}.`
          : `${actor.name} uses their Reaction for an Opportunity Attack.`;
    appendLog(line, sentinelHit ? 'warn' : 'info');
  }
}
