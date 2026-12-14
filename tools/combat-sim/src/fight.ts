/**
 * Plays one seeded fight through the app's real store: the store does every roll, hit, save, damage and slot; this file
 * only decides what to click, then checks what happened. Same seed = same fight and same events.
 */
import { applyDeathSave, decideMonsterTurn, rollDeathSave, sideDown, type DeathSaves } from '../../../src/engine/auto-dm';
import { scaleDiceForUpcast } from '../../../src/engine/dice';
import { createSeededRng } from '../../../src/engine/encounter-math';
import { computeCharacterSheet } from '../../../src/engine/rules-math';
import { distanceFeet } from '../../table-cli/src/movement';
import type { AbilityKey } from '../../../src/types/core';
import type { ConsoleLine } from '../../../src/state/useSheetStore';
import type { RawCharacterState, ResolvedActivity } from '../../../src/types/character';
import type { CombatEncounterState, CombatantNode } from '../../../src/types/combat';
import { checkAction, concentrationNames, damageByTarget, totalHp, type ActionInfo, type Failure, type Snapshot } from './checks';
import { mountStore, type Mounted } from './harness';
import { describeRoll, takeRolls } from './dice-tap';
import { attacksPerAction, decideHeroTurn, isWeaponAttack } from './policy';
import { RAGE_RESISTANCES } from '../../../src/engine/class-riders';
import type { SimBeat, SimScenario } from './scenarios';

export type SimEventType = 'round' | 'turn' | 'decision' | 'roll' | 'log' | 'hp' | 'resource' | 'conditions' | 'effects' | 'beat' | 'dice' | 'broken' | 'error' | 'end';

export interface SimEvent {
  round: number;
  type: SimEventType;
  actor?: string;
  text: string;
  data?: unknown;
}

export interface Finding extends Failure {
  round: number;
}

export type Outcome = 'party_wins' | 'monsters_win' | 'max_rounds' | 'error';

export interface FightResult {
  scenarioId: string;
  seed: number;
  outcome: Outcome;
  rounds: number;
  actions: number;
  events: SimEvent[];
  broken: Finding[];
  errors: string[];
  damageBy: Record<string, number>;
}

export interface FightOptions {
  maxRounds?: number;
  /** Test hook: runs after each store action and before the checks see the result (used to inject a fault). */
  afterAction?: (mounted: Mounted, info: ActionInfo) => Promise<void>;
}

/** The app stores no area shape for monster abilities: heroes this close are caught. */
const SAVE_AREA_FEET = 30;
const INCAPACITATED = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];
const out = (c: CombatantNode) => c.conditions.some((x) => INCAPACITATED.includes(x.toLowerCase()));

/** Seeded dice and a clock that only counts, so ids and timestamps cannot change a fight. Returns the undo. */
function pinRandomAndClock(seed: number): () => void {
  const random = Math.random;
  const now = Date.now;
  Math.random = createSeededRng(seed);
  let t = 1_700_000_000_000;
  Date.now = () => (t += 1);
  return () => {
    Math.random = random;
    Date.now = now;
  };
}

export async function runFight(scenario: SimScenario, seed: number, party: RawCharacterState[], options: FightOptions = {}): Promise<FightResult> {
  const result: FightResult = { scenarioId: scenario.id, seed, outcome: 'error', rounds: 1, actions: 0, events: [], broken: [], errors: [], damageBy: {} };
  const maxRounds = options.maxRounds ?? scenario.maxRounds;
  const policy = createSeededRng(seed * 7919 + 17);
  const tallies: Record<string, DeathSaves> = {};
  const restore = pinRandomAndClock(seed);
  const consoleError = console.error;
  console.error = (...args: unknown[]) => {
    const text = args.map((x) => (x instanceof Error ? x.message : String(x))).join(' ');
    // timers of the store (the game-log flush) update state outside `act`; that is how this harness works, not a fault
    if (!/not wrapped in act|testing environment is not configured/i.test(text)) result.errors.push(text.slice(0, 500));
  };

  let mounted: Mounted | null = null;
  try {
    const empty: CombatEncounterState = { id: 'sim-enc', name: `Sim ${scenario.id}`, round: 1, activeTurnIndex: 0, combatants: [], activeEffects: [], log: [], map: { cols: scenario.map.cols, rows: scenario.map.rows, gridFeet: scenario.map.gridFeet, templates: [] } };
    const m = await mountStore(party, empty);
    mounted = m;
    // seeded again: how many random ids the startup load draws depends on what the process has already done
    Math.random = createSeededRng(seed);
    const enc = () => m.get().encounter;
    const node = (id: string) => enc().combatants.find((c) => c.id === id);
    let round = 1;
    const emit = (type: SimEventType, text: string, actor?: string, data?: unknown) => result.events.push({ round, type, text, ...(actor ? { actor } : {}), ...(data !== undefined ? { data } : {}) });

    const snapshot = (): Snapshot => {
      const s = m.get();
      const sheets: Record<string, RawCharacterState> = {};
      for (const p of party) {
        const sheet = s.rawChar.id === p.id ? s.rawChar : s.characterList.find((c) => c.id === p.id);
        if (sheet) sheets[p.id] = sheet;
      }
      return { encounter: s.encounter, sheets };
    };

    let lastLine: string | undefined;
    const newLines = (): ConsoleLine[] => {
      const lines = m.get().consoleLines;
      const at = lines.findIndex((l) => l.id === lastLine);
      const fresh = (at < 0 ? [...lines] : lines.slice(0, at)).reverse();
      lastLine = lines[0]?.id;
      return fresh;
    };

    const found = (f: Failure) => {
      // the same thing seen again after every later action says nothing new
      if (result.broken.some((x) => x.rule === f.rule && x.message === f.message)) return;
      result.broken.push({ ...f, round });
      emit('broken', `${f.rule}: ${f.message}`);
    };

    const describeChanges = (before: Snapshot, after: Snapshot) => {
      for (const b of before.encounter.combatants) {
        const a = after.encounter.combatants.find((c) => c.id === b.id);
        if (!a) continue;
        if (totalHp(a) !== totalHp(b)) emit('hp', `${b.name}: ${b.hp.current} -> ${a.hp.current} hp${a.hp.temp || b.hp.temp ? ` (temp ${b.hp.temp} -> ${a.hp.temp})` : ''}`, b.name);
        if (a.conditions.join() !== b.conditions.join()) emit('conditions', `${b.name}: [${a.conditions.join(', ')}]`, b.name);
        const held = concentrationNames(after.encounter, b.id).join(', ');
        if (held !== concentrationNames(before.encounter, b.id).join(', ')) emit('effects', `${b.name} concentrates on ${held || 'nothing'}`, b.name);
      }
      for (const [id, s0] of Object.entries(before.sheets)) {
        for (const r of s0.resources) {
          const now = after.sheets[id]?.resources.find((x) => x.id === r.id)?.current;
          if (now !== undefined && now !== r.current) emit('resource', `${s0.name}: ${r.id} ${r.current} -> ${now}`, s0.name);
        }
      }
    };

    /** One store action, its log lines, its checks. */
    const act = async (info: Omit<ActionInfo, 'lines'>, action: Parameters<Mounted['run']>[0]): Promise<{ before: Snapshot; after: Snapshot; lines: ConsoleLine[] }> => {
      const before = snapshot();
      takeRolls();
      await m.run(action);
      result.actions += 1;
      const rolls = takeRolls();
      const full: ActionInfo = { ...info, lines: [], rolls };
      for (const r of rolls) emit('dice', `dice ${describeRoll(r)}`, undefined, { expression: r.expression, mode: r.mode, terms: r.terms, modifier: r.flatModifier, total: r.total });
      await options.afterAction?.(m, full);
      const lines = newLines();
      full.lines = lines;
      const after = snapshot();
      round = after.encounter.round;
      for (const l of lines) {
        const notes = l.card?.notes?.length ? ` (${l.card.notes.join('; ')})` : '';
        const d20 = l.card?.d20 ? ` d20 ${l.card.d20.kept.join(',')}${l.card.d20.dropped.length ? `, dropped ${l.card.d20.dropped.join(',')}` : ''}` : '';
        const mode = l.card && l.card.mode !== 'normal' ? ` [${l.card.mode}]` : '';
        emit(l.card ? 'roll' : 'log', `${l.text}${mode}${d20}${notes}`, undefined, l.card ? { mode: l.card.mode, total: l.card.total, notes: l.card.notes ?? [] } : undefined);
      }
      describeChanges(before, after);
      for (const f of checkAction(before, after, full)) found(f);
      const actorName = before.encounter.combatants.find((c) => c.id === info.actorId)?.name;
      if (actorName && (info.kind === 'attack' || info.kind === 'save' || info.kind === 'auto')) {
        for (const b of before.encounter.combatants) {
          const a = after.encounter.combatants.find((c) => c.id === b.id);
          const dealt = a ? totalHp(b) - totalHp(a) : 0;
          if (dealt > 0) result.damageBy[actorName] = (result.damageBy[actorName] ?? 0) + dealt;
        }
      }
      return { before, after, lines };
    };

    /** What each character target should save and defend with, from their sheet as it is before the action. */
    const sheetFacts = (targetIds: string[], ability?: AbilityKey): Pick<ActionInfo, 'defenses' | 'saveBonus'> => {
      const defenses: NonNullable<ActionInfo['defenses']> = {};
      const saveBonus: Record<string, number> = {};
      const sheets = snapshot().sheets;
      for (const id of targetIds) {
        const sheet = sheets[id];
        if (!sheet) continue;
        const resolved = computeCharacterSheet(sheet);
        const raging = node(id)?.raging === true;
        defenses[id] = raging ? { ...resolved.defenses, resistances: [...resolved.defenses.resistances, ...RAGE_RESISTANCES] } : resolved.defenses;
        if (ability) saveBonus[id] = resolved.abilities[ability].save.final;
      }
      return { defenses, saveBonus };
    };

    /** Damage to a creature that concentrates: the check the app must ask for, and the save the player would then make. */
    const afterHarm = async (before: Snapshot, lines: ConsoleLine[], targetIds: string[]) => {
      const said = damageByTarget(lines);
      for (const id of targetIds) {
        const t = node(id);
        if (!t || t.kind !== 'pc') continue;
        const damage = said.get(t.name) ?? 0;
        if (damage <= 0 || concentrationNames(before.encounter, id).length === 0) continue;
        // at 0 hp it simply ends (checked after every action)
        if (t.hp.current === 0) continue;
        const dc = Math.max(10, Math.floor(damage / 2));
        const asked = lines.some((l) => l.text.startsWith('Concentration Check') && l.text.includes(`DC ${dc}`));
        if (!asked) found({ rule: 'concentration_prompt', message: `${t.name} took ${damage} while concentrating: no DC ${dc} check was asked for` });
        if (m.get().rawChar.id !== id) await act({ kind: 'concentration', actorId: id }, (s) => s.switchCharacter(id));
        if (m.get().pendingConcDc !== dc) found({ rule: 'concentration_prompt', message: `${t.name}'s sheet shows a check of DC ${m.get().pendingConcDc}, expected ${dc}` });
        const held = concentrationNames(enc(), id);
        const save = await act({ kind: 'concentration', actorId: id }, (s) => s.rollConcentrationSave(dc));
        const failed = save.lines.some((l) => l.text.includes('FAILED'));
        const now = concentrationNames(enc(), id);
        if (failed ? now.length > 0 : now.join() !== held.join()) found({ rule: 'concentration_save', message: `${t.name} ${failed ? 'failed' : 'passed'} the save and holds [${now.join(', ')}], before it [${held.join(', ')}]` });
      }
    };

    // --- set up the table the way a DM does
    await m.run((s) => s.updateEncounterMapSettings({ cols: scenario.map.cols, rows: scenario.map.rows, gridFeet: scenario.map.gridFeet, ambientLight: scenario.map.ambient }));
    for (const t of scenario.map.terrain) await m.run((s) => s.setTerrainCell(t.x, t.y, t.kind));
    for (const l of scenario.map.lights) await m.run((s) => s.toggleMapLightAt(l.x, l.y, l.brightFeet, l.dimFeet));
    const monsterIds = new Map<string, string[]>();
    for (const spec of scenario.monsters) {
      const ids = await m.run((s) => s.spawnMonsterFromCompendium(spec.name, spec.count, spec.at));
      if (ids.length < spec.count) throw new Error(`could not spawn ${spec.name}`);
      monsterIds.set(spec.key ?? spec.name, ids);
      if (spec.hidden) for (const id of ids) await m.run((s) => s.toggleCombatantHidden(id));
    }
    await m.run((s) => s.addPartyToEncounter(party.map((p) => p.id)));
    for (const sl of scenario.seatLights) {
      const id = party[sl.seat]?.id;
      if (id) await m.run((s) => s.setCombatantLight(id, sl.brightFeet, sl.dimFeet));
    }
    newLines();
    await act({ kind: 'beat' }, (s) => s.rollAllInitiative());
    emit('round', `Round ${round}: ${enc().combatants.map((c) => `${c.name} (${c.initiative}, ${c.hp.current} hp, AC ${c.ac}${defences(c)})`).join(', ')}`);

    const runBeat = async (beat: SimBeat) => {
      emit('beat', `${beat.kind}${'monster' in beat ? ` ${beat.monster}` : ''}${beat.kind === 'condition' ? ` ${beat.condition} on ${beat.on}` : ''}`);
      if (beat.kind === 'condition') {
        const target = enc().combatants.find((c) => c.name === beat.on);
        if (!target) return;
        // the sheet's own toggle is the one that knows the active character
        await act({ kind: 'beat' }, (s) => s.toggleCombatantCondition(target.id, beat.condition));
      } else if (beat.kind === 'door') {
        const cell = enc().map?.terrainCells?.find((t) => t.x === beat.x && t.y === beat.y && t.kind === 'door');
        if (cell && Boolean(cell.doorOpen) !== beat.open) await act({ kind: 'beat' }, (s) => s.toggleMapDoor(beat.x, beat.y));
      } else if (beat.kind === 'reveal' || beat.kind === 'hide') {
        for (const id of monsterIds.get(beat.monster) ?? []) {
          if (Boolean(node(id)?.hidden) !== (beat.kind === 'hide')) await act({ kind: 'beat' }, (s) => s.toggleCombatantHidden(id));
        }
      } else if (beat.kind === 'light') {
        await act({ kind: 'beat' }, (s) => s.toggleMapLightAt(beat.x, beat.y, beat.brightFeet, beat.dimFeet));
      } else if (beat.kind === 'ambient') {
        await act({ kind: 'beat' }, (s) => s.updateEncounterMapSettings({ ambientLight: beat.ambient }));
      } else emit('beat', `${beat.kind}: skipped, it needs a live seat`);
    };

    const heroTurn = async (me: CombatantNode) => {
      for (let i = 0; i < attacksPerAction(m.get().characterList.find((c) => c.id === me.id) ?? m.get().rawChar); i++) {
        // another attack of the same Attack action, only while there is someone left to hit
        if (i > 0 && (sideDown(enc(), tallies) || (node(me.id)?.hp.current ?? 0) === 0)) return;
        if (!(await heroAction(node(me.id) ?? me, i > 0))) return;
      }
    };

    /** One thing the hero does; true when it was a weapon attack (Extra Attack may follow). */
    const heroAction = async (me: CombatantNode, followUp: boolean): Promise<boolean> => {
      const id = me.id;
      if (m.get().rawChar.id !== id) await act({ kind: 'beat' }, (s) => s.switchCharacter(id));
      const sheet = m.get().rawChar;
      if (!followUp && sheet.classes.some((c) => c.className === 'Barbarian') && !m.get().activeBuffs.rage) {
        emit('decision', `${me.name}: Rage on`, me.name);
        await act({ kind: 'beat' }, (s) => s.toggleRider('rage'));
        if (!node(id)?.raging) found({ rule: 'rage_on_token', message: `${me.name} switched Rage on and the token does not say so` });
      }
      const resolved = m.get().resolvedSheet;
      const all: ResolvedActivity[] = Object.values(resolved.actionsByEconomy).flat();
      const activities = followUp ? all.filter(isWeaponAttack) : all;
      const dying = enc().combatants.filter((c) => c.kind === 'pc' && c.id !== id && c.hp.current === 0 && !tallies[c.id]?.dead);
      const decision = decideHeroTurn(
        {
          me: node(id) ?? me,
          sheet,
          activities,
          enc: enc(),
          speedFeet: resolved.speed.final,
          dying,
          concentratingOn: concentrationNames(enc(), id)[0] ?? null,
          ...(scenario.concentrationCycle ? { concentrationCycle: scenario.concentrationCycle } : {}),
          ...(scenario.upcastHigh ? { upcastHigh: true } : {}),
          ...(scenario.mixActions ? { mixActions: true } : {}),
        },
        policy
      );
      emit('decision', `${me.name}: ${decision.kind === 'use' && decision.slotLevel ? `${decision.note} (level ${decision.slotLevel} slot)` : decision.note}`, me.name);
      // a follow-up attack does not walk again (the movement of the turn is one budget)
      if (decision.kind !== 'dodge' && decision.move && !followUp) {
        const to = decision.move;
        await act({ kind: 'move', actorId: id }, (s) => s.moveCombatantToken(id, to.x, to.y));
      }
      if (decision.kind !== 'use' || (followUp && decision.move)) return false;
      const a = m.get().resolvedSheet.actionsByEconomy[decision.activity.actionEconomy].find((x) => x.id === decision.activity.id && x.parentItemId === decision.activity.parentItemId) ?? decision.activity;
      const kind: ActionInfo['kind'] = a.type === 'heal' ? 'heal' : a.autoHit && decision.targetIds[0] !== id ? 'auto' : a.computedAttackBonus !== null && decision.targetIds[0] !== id ? 'attack' : a.computedSaveDc !== null && a.damageFormula ? 'save' : 'cast';
      const slot = /^spell_slot_(\d)$/.exec(a.resourceCost?.poolId ?? '');
      const spend = a.resourceCost ? { poolId: slot && decision.slotLevel ? `spell_slot_${decision.slotLevel}` : a.resourceCost.poolId, amount: a.resourceCost.amount ?? 1 } : null;
      const done = await act(
        {
          kind,
          actorId: id,
          targetIds: decision.targetIds,
          spend,
          activity: { ...a, damageFormula: upcastFormula(a, decision.slotLevel) },
          ...(a.concentration ? { concentration: a.parentItemName || a.name } : {}),
        },
        (s) => s.triggerActivity(a, decision.slotLevel, false, decision.targetIds)
      );
      if (kind === 'attack' || kind === 'save' || kind === 'auto') await afterHarm(done.before, done.lines, decision.targetIds);
      // a healed ally starts their death saves over
      if (kind === 'heal') for (const t of decision.targetIds) if ((node(t)?.hp.current ?? 0) > 0) delete tallies[t];
      return kind === 'attack' && isWeaponAttack(a);
    };

    /** A breath weapon or other save ability, when it is ready: `decideMonsterTurn` only ever picks the first attack. */
    const monsterSave = async (me: CombatantNode): Promise<boolean> => {
      const a = (me.actions ?? []).find((x) => x.type === 'save' && x.saveAbility && x.damageFormula);
      if (!a?.saveAbility) return false;
      const recharge = me.rechargeStates?.find((r) => r.name === a.name);
      if (recharge ? !recharge.available : enc().round % 3 !== 1) return false;
      const targets = enc().combatants.filter((c) => c.kind === 'pc' && c.hp.current > 0 && (distanceFeet(me, c, enc()) ?? 999) <= SAVE_AREA_FEET);
      if (targets.length === 0) return false;
      const ids = targets.map((c) => c.id);
      emit('decision', `${me.name}: ${a.name} on ${targets.map((c) => c.name).join(', ')}`, me.name);
      if (recharge) await act({ kind: 'cast', actorId: me.id }, (s) => s.toggleOrRollRecharge(me.id, a.name, true));
      const done = await act({ kind: 'save', actorId: me.id, targetIds: ids, activity: a, ...sheetFacts(ids, a.saveAbility) }, (s) => s.triggerCombatantActivity(me.id, a, ids));
      await afterHarm(done.before, done.lines, ids);
      return true;
    };

    const monsterTurn = async (me: CombatantNode) => {
      if (await monsterSave(me)) return;
      const decision = decideMonsterTurn({ me, enc: enc() }, policy);
      emit('decision', `${me.name}: ${decision.note}`, me.name);
      if (decision.kind !== 'dodge' && decision.move) {
        const to = decision.move;
        await act({ kind: 'move', actorId: me.id }, (s) => s.moveCombatantToken(me.id, to.x, to.y));
      }
      if (decision.kind !== 'attack') return;
      const a = decision.activity;
      const kind = !a.attackBonusFormula && a.saveAbility ? 'save' : 'attack';
      const done = await act({ kind, actorId: me.id, targetIds: [decision.targetId], activity: a, ...sheetFacts([decision.targetId], kind === 'save' ? a.saveAbility : undefined) }, (s) => s.triggerCombatantActivity(me.id, a, [decision.targetId]));
      if (done.lines.some((l) => l.text.includes('Out of range'))) found({ rule: 'attack_refused', message: `${me.name}'s ${a.name} was refused as out of range after the reach check allowed it` });
      await afterHarm(done.before, done.lines, [decision.targetId]);
    };

    const deathSave = async (me: CombatantNode) => {
      const tally = tallies[me.id];
      if (tally?.dead || tally?.stable) return;
      const roll = rollDeathSave(tally, policy);
      tallies[me.id] = applyDeathSave(tally, roll.d20).saves;
      emit('roll', `${me.name} death save: ${roll.text}`, me.name, { d20: roll.d20 });
      if (roll.revived) {
        await act({ kind: 'death_save', actorId: me.id }, (s) => s.adjustCombatantHp(me.id, 1));
        delete tallies[me.id];
      }
    };

    // --- the fight
    let beatRound = 0;
    let guard = 0;
    while (enc().round <= maxRounds && !sideDown(enc(), tallies)) {
      if ((guard += 1) > (maxRounds + 2) * enc().combatants.length) throw new Error('the turn order stopped moving');
      if (enc().round !== beatRound) {
        beatRound = enc().round;
        round = beatRound;
        if (beatRound > 1) emit('round', `Round ${beatRound}`);
        for (const b of scenario.beats) if (b.round === beatRound) await runBeat(b.beat);
      }
      const active = enc().combatants[enc().activeTurnIndex];
      if (!active) throw new Error('no active combatant');
      // a healed hero is no longer dying
      if (active.hp.current > 0) delete tallies[active.id];
      emit('turn', `-- ${active.name} (${active.hp.current}/${active.hp.max} hp${active.conditions.length ? `, ${active.conditions.join(', ')}` : ''})`, active.name);
      if (active.kind === 'pc') {
        if (active.hp.current === 0) await deathSave(active);
        else if (out(active)) emit('decision', `${active.name} cannot act`, active.name);
        else await heroTurn(active);
      } else if (active.hp.current > 0 && !active.hidden) {
        if (out(active)) emit('decision', `${active.name} cannot act`, active.name);
        else await monsterTurn(active);
      }
      if (sideDown(enc(), tallies)) break;
      await act({ kind: 'advance' }, (s) => s.stepCombatTurn());
    }
    const down = sideDown(enc(), tallies);
    result.outcome = down === 'monsters' ? 'party_wins' : down === 'party' ? 'monsters_win' : 'max_rounds';
    result.rounds = Math.min(enc().round, maxRounds);
    round = result.rounds;
    emit('end', `${result.outcome} after ${result.rounds} round(s)`);
  } catch (e) {
    result.errors.push(e instanceof Error ? (e.stack ?? e.message) : String(e));
    result.events.push({ round: result.rounds, type: 'error', text: e instanceof Error ? e.message : String(e) });
  } finally {
    await mounted?.unmount().catch(() => {});
    console.error = consoleError;
    restore();
  }
  return result;
}

const defences = (c: CombatantNode): string => {
  const m = c.monsterMeta;
  const parts = [
    m?.vulnerabilities?.length ? `vulnerable ${m.vulnerabilities.join('/')}` : '',
    m?.resistances?.length ? `resists ${m.resistances.join('/')}` : '',
    m?.immunities?.length ? `immune ${m.immunities.join('/')}` : '',
  ].filter(Boolean);
  return parts.length ? `, ${parts.join(', ')}` : '';
};

/** The damage dice the app will roll when a higher slot is spent (for the possible-damage bounds only). */
function upcastFormula(a: ResolvedActivity, slot: number | undefined): string {
  return scaleDiceForUpcast(a.computedDamage ?? a.damageFormula ?? '', a.upcastDicePerLevel, slot && a.spellLevel ? Math.max(0, slot - a.spellLevel) : 0);
}
