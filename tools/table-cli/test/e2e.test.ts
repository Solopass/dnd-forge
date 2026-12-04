import { afterEach, describe, expect, test } from 'bun:test';
import { flush } from '../../../src/engine/__tests__/live-harness';
import { createFakeLlm, heuristicDecision } from '../src/fake-llm';
import { BRENNA_ID, PIP_ID, brennaSheet, dmEncounter, pipSheet, playerEncounter } from './fixtures';
import { makeTable, seatAi, until, type SeatedAi, type Table } from './harness';
import { redactEncounterForPlayers } from '../../../src/engine/live-redact';
import type { CombatantNode } from '../../../src/types/combat';

const closers: Array<() => void> = [];
afterEach(() => {
  for (const c of closers.splice(0)) c();
});

async function table(opts: { turn?: number } = {}): Promise<Table> {
  const t = makeTable(playerEncounter(opts.turn ?? 1)); // index 1 = a goblin: nobody's turn yet
  closers.push(() => t.host.session.disconnect());
  return t;
}
const keep = (s: SeatedAi) => closers.push(() => s.seat.close());
/** The DM passes the turn to the combatant with this id. */
function turnTo(t: Table, id: string) {
  const enc = playerEncounter();
  t.setEncounter({ ...enc, activeTurnIndex: enc.combatants.findIndex((c) => c.id === id) });
  t.push();
}

describe('AI seats at a table (host session + CLI seats on the fake network)', () => {
  test('the seat joins as an AI seat, starts on approve, shares its sheet and claims its token', async () => {
    const t = await table();
    const brenna = await seatAi(t, brennaSheet(), { model: 'fake', llm: createFakeLlm() });
    keep(brenna);
    const peer = t.host.peers.find((p) => p.seatId === brenna.seatId);
    expect(peer?.client).toBe('cli');
    expect(peer?.aiMode).toBe('approve');
    await until(() => brenna.seat.mode === 'approve' && t.host.session.getSeat(brenna.seatId)?.claimedTokenId === BRENNA_ID, 'claim');
    expect(t.of('character_share').map((m) => m.character.name)).toEqual(['Brenna Ashford']);
  });

  test('auto: two AIs move within speed and attack on their own turns; the hidden goblin is never targeted', async () => {
    const t = await table();
    const llm = createFakeLlm();
    const brenna = await seatAi(t, brennaSheet(), { model: 'fake', llm });
    const pip = await seatAi(t, pipSheet(), { model: 'fake', llm });
    keep(brenna);
    keep(pip);
    t.host.session.setAiMode(brenna.seatId, 'auto');
    t.host.session.setAiMode(pip.seatId, 'auto');
    await until(() => brenna.seat.mode === 'auto' && pip.seat.mode === 'auto' && t.host.session.getSeat(pip.seatId)?.claimedTokenId === PIP_ID, 'modes and claims');

    turnTo(t, BRENNA_ID);
    await until(() => t.of('target_attack').length === 1, 'Brenna attacks');
    const move = t.of('token_move')[0];
    expect(move?.combatantId).toBe(BRENNA_ID);
    expect(Math.max(Math.abs((move?.x ?? 0) - 2), Math.abs((move?.y ?? 0) - 5))).toBeLessThanOrEqual(6);
    const atk = t.of('target_attack')[0];
    expect(atk?.targetIds).toEqual(['goblin-1']);
    expect(atk?.attackerName).toBe('Brenna Ashford');
    expect(atk?.activity.id).toBe('act-srd14-wpn-longsword');
    expect(atk?.activity.attackBonusFormula).toBe('5');
    expect(atk?.customBonus).toBe(5);

    turnTo(t, PIP_ID);
    await until(() => t.of('target_attack').length === 2, 'Pip attacks');
    const pipAtk = t.of('target_attack')[1];
    expect(pipAtk?.activity.id).toBe('act-srd14-spl-fire-bolt');
    expect(pipAtk?.activity.description).toContain('Range 120 ft');
    expect(t.of('target_attack').flatMap((m) => m.targetIds)).not.toContain('goblin-3');
    // nobody proposed anything in auto mode
    expect(t.of('ai_proposal')).toHaveLength(0);
  });

  test('one turn is one turn: a token hidden earlier in the order (which shifts the turn index) does not give a second turn', async () => {
    const t = await table();
    const brenna = await seatAi(t, brennaSheet(), { model: 'fake', llm: createFakeLlm() });
    keep(brenna);
    t.host.session.setAiMode(brenna.seatId, 'auto');
    await until(() => brenna.seat.mode === 'auto' && t.host.session.getSeat(brenna.seatId)?.claimedTokenId === BRENNA_ID, 'auto');
    const dm = dmEncounter();
    const [pc1, g1, pc2, g2, g3] = dm.combatants as [CombatantNode, CombatantNode, CombatantNode, CombatantNode, CombatantNode];
    const order = { ...dm, combatants: [g1, g2, pc1, pc2, g3] };
    t.setEncounter(redactEncounterForPlayers({ ...order, activeTurnIndex: 2 }));
    t.push();
    await until(() => t.of('target_attack').length === 1, 'the attack');
    // the DM hides the goblin that acts before her: her index drops from 2 to 1, but it is still her one turn
    t.setEncounter(redactEncounterForPlayers({ ...order, combatants: [{ ...g1, hidden: true }, g2, pc1, pc2, g3], activeTurnIndex: 2 }));
    t.push();
    await new Promise((r) => setTimeout(r, 80));
    expect(t.of('target_attack')).toHaveLength(1);
    expect(t.of('chat').filter((c) => c.text.includes('Dodge'))).toHaveLength(0);
  });

  test('approve: it proposes, waits, and acts only after the DM approves', async () => {
    const t = await table();
    const llm = createFakeLlm();
    const brenna = await seatAi(t, brennaSheet(), { model: 'fake', llm, decisionTimeoutMs: 5000 });
    keep(brenna);
    await until(() => t.host.session.getSeat(brenna.seatId)?.claimedTokenId === BRENNA_ID, 'claim');
    turnTo(t, BRENNA_ID);
    await until(() => t.of('ai_proposal').length === 1, 'a proposal');
    const p = t.of('ai_proposal')[0];
    expect(p?.senderId).toBe(brenna.seatId);
    expect(p?.summary).toContain('Longsword on Goblin 1');
    expect(p?.action.targetId).toBe('goblin-1');
    await flush(20);
    await new Promise((r) => setTimeout(r, 30));
    expect(t.of('target_attack')).toHaveLength(0);
    expect(t.of('token_move')).toHaveLength(0);

    t.host.session.sendTo(brenna.seatId, { type: 'ai_decision', senderId: t.host.session.senderId, to: brenna.seatId, proposalId: p?.proposalId ?? '', approved: true });
    await until(() => t.of('target_attack').length === 1, 'the approved attack');
    expect(t.of('token_move')).toHaveLength(1);
  });

  test('approve: a rejection goes back to the model once; a second rejection ends in Dodge', async () => {
    const t = await table();
    const llm = createFakeLlm();
    const brenna = await seatAi(t, brennaSheet(), { model: 'fake', llm, decisionTimeoutMs: 5000 });
    keep(brenna);
    await until(() => t.host.session.getSeat(brenna.seatId)?.claimedTokenId === BRENNA_ID, 'claim');
    turnTo(t, BRENNA_ID);
    const reject = async (n: number, note?: string) => {
      await until(() => t.of('ai_proposal').length === n, `proposal ${n}`);
      const p = t.of('ai_proposal')[n - 1];
      t.host.session.sendTo(brenna.seatId, { type: 'ai_decision', senderId: t.host.session.senderId, to: brenna.seatId, proposalId: p?.proposalId ?? '', approved: false, ...(note ? { note } : {}) });
    };
    await reject(1, 'too risky');
    await reject(2);
    await until(() => t.of('chat').some((c) => c.text.includes('Dodge')), 'the Dodge line');
    expect(t.of('target_attack')).toHaveLength(0);
    expect(llm.calls).toHaveLength(2);
    expect(llm.calls[1]?.messages[1]?.content).toContain('rejected your last plan: too risky');
  });

  test('approve: no answer from the DM in time means Dodge', async () => {
    const t = await table();
    const brenna = await seatAi(t, brennaSheet(), { model: 'fake', llm: createFakeLlm(), decisionTimeoutMs: 60 });
    keep(brenna);
    await until(() => t.host.session.getSeat(brenna.seatId)?.claimedTokenId === BRENNA_ID, 'claim');
    turnTo(t, BRENNA_ID);
    await until(() => t.of('chat').some((c) => c.text.includes('Dodge')), 'the Dodge line');
    expect(t.of('target_attack')).toHaveLength(0);
  });

  test('paused does nothing, even on its turn; switching to auto then lets it act', async () => {
    const t = await table();
    const llm = createFakeLlm();
    const brenna = await seatAi(t, brennaSheet(), { model: 'fake', llm });
    keep(brenna);
    t.host.session.setAiMode(brenna.seatId, 'paused');
    await until(() => brenna.seat.mode === 'paused' && t.host.session.getSeat(brenna.seatId)?.claimedTokenId === BRENNA_ID, 'paused');
    turnTo(t, BRENNA_ID);
    await new Promise((r) => setTimeout(r, 60));
    expect(llm.calls).toHaveLength(0);
    expect(t.of('ai_proposal').length + t.of('target_attack').length + t.of('token_move').length + t.of('chat').length).toBe(0);
    t.host.session.setAiMode(brenna.seatId, 'auto');
    await until(() => t.of('target_attack').length === 1, 'acts after unpausing');
  });

  test('a DM roll request is rolled at once, with no model call (also while on approve)', async () => {
    const t = await table();
    const llm = createFakeLlm();
    const pip = await seatAi(t, pipSheet(), { model: 'fake', llm });
    keep(pip);
    t.host.session.broadcast({ type: 'roll_request', senderId: t.host.session.senderId, senderName: 'DM', id: 'rr1', label: 'Stealth', kind: 'check', abilityOrSkill: 'stealth', dc: 12 });
    await until(() => t.of('roll').length === 1, 'the roll');
    const roll = t.of('roll')[0];
    expect(roll?.card?.label).toBe('Stealth (DC 12)');
    // rng 0.5 -> d20 = 11, Pip: dex +2, not proficient
    expect(roll?.card?.total).toBe(13);
    t.host.session.broadcast({ type: 'roll_request', senderId: t.host.session.senderId, senderName: 'DM', id: 'rr2', label: 'Wisdom save', kind: 'save', abilityOrSkill: 'wis' });
    await until(() => t.of('roll').length === 2, 'the save');
    expect(t.of('roll')[1]?.card?.total).toBe(11 + 1 + 2); // wis +1, proficient +2
    expect(llm.calls).toHaveLength(0);
  });

  test('chat: an in-character reply only when named, at most one per cooldown', async () => {
    const t = await table();
    const llm = createFakeLlm((req) => (req.schemaName === 'say' ? { action: { type: 'none' }, say: 'Fire first, questions later!' } : heuristicDecision(req)));
    const pip = await seatAi(t, pipSheet(), { model: 'fake', llm, chatCooldownMs: 400 });
    keep(pip);
    const say = (text: string) => t.host.session.broadcast({ type: 'chat', senderId: t.host.session.senderId, senderName: 'DM', text, timestamp: Date.now() });
    say('The goblins snarl at each other.');
    await new Promise((r) => setTimeout(r, 40));
    expect(llm.calls).toHaveLength(0);
    say('Pip, what do you do?');
    await until(() => t.of('chat').some((c) => c.senderName === 'Pip Quillfeather'), 'a reply');
    expect(t.of('chat').find((c) => c.senderName === 'Pip Quillfeather')?.text).toBe('Fire first, questions later!');
    say('Quillfeather, answer me!');
    await new Promise((r) => setTimeout(r, 60));
    expect(llm.calls).toHaveLength(1);
  });

  test('model failures: a cut-off reply is retried once with a shorter prompt; two failures give Dodge', async () => {
    const t = await table();
    const llm = createFakeLlm((req, call) => (call === 1 ? { truncated: true } : heuristicDecision(req)));
    const brenna = await seatAi(t, brennaSheet(), { model: 'fake', llm });
    keep(brenna);
    t.host.session.setAiMode(brenna.seatId, 'auto');
    await until(() => brenna.seat.mode === 'auto' && t.host.session.getSeat(brenna.seatId)?.claimedTokenId === BRENNA_ID, 'auto');
    turnTo(t, BRENNA_ID);
    await until(() => t.of('target_attack').length === 1, 'the retry works');
    expect(llm.calls).toHaveLength(2);
    expect(llm.calls[1]?.messages[1]?.content.length).toBeLessThan(llm.calls[0]?.messages[1]?.content.length ?? 0);
    expect(llm.calls[1]?.seed).not.toBe(llm.calls[0]?.seed);
    expect(llm.calls[1]?.maxTokens).toBeLessThan(llm.calls[0]?.maxTokens ?? 0);

    const t2 = await table();
    const bad = createFakeLlm(() => 'I would like to attack the goblin, please.');
    const pip = await seatAi(t2, pipSheet(), { model: 'fake', llm: bad });
    keep(pip);
    t2.host.session.setAiMode(pip.seatId, 'auto');
    await until(() => pip.seat.mode === 'auto' && t2.host.session.getSeat(pip.seatId)?.claimedTokenId === PIP_ID, 'auto');
    turnTo(t2, PIP_ID);
    await until(() => t2.of('chat').some((c) => c.text.includes('Dodge')), 'Dodge after two bad replies');
    expect(bad.calls).toHaveLength(2);
    expect(t2.of('target_attack')).toHaveLength(0);
  });

  test('an invalid action from the model (hidden or unknown target, no such action) becomes Dodge', async () => {
    for (const reply of [
      { action: { type: 'activity', activityId: 'act-srd14-wpn-longsword', targetId: 'goblin-3' } },
      { action: { type: 'activity', activityId: 'act-fireball', targetId: 'goblin-1' } },
      { action: { type: 'activity', activityId: 'act-srd14-wpn-longsword', targetId: 'goblin-2' } },
    ] as const) {
      const t = await table();
      const brenna = await seatAi(t, brennaSheet(), { model: 'fake', llm: createFakeLlm(() => reply as never) });
      keep(brenna);
      t.host.session.setAiMode(brenna.seatId, 'auto');
      await until(() => brenna.seat.mode === 'auto' && t.host.session.getSeat(brenna.seatId)?.claimedTokenId === BRENNA_ID, 'auto');
      turnTo(t, BRENNA_ID);
      await until(() => t.of('chat').some((c) => c.text.includes('Dodge')), 'Dodge');
      expect(t.of('target_attack')).toHaveLength(0);
    }
  });

  const farAttack = { action: { type: 'activity', activityId: 'act-srd14-wpn-longsword', targetId: 'goblin-1' } } as const;

  test('a rejected action goes back into the same chat with the reason and the options; the second answer is acted on', async () => {
    const t = await table();
    const llm = createFakeLlm((_req, call) =>
      call === 1 ? (farAttack as never) : { move: { x: 7, y: 5 }, action: { type: 'activity', activityId: 'act-srd14-wpn-longsword', targetId: 'goblin-1' } }
    );
    const brenna = await seatAi(t, brennaSheet(), { model: 'fake', llm });
    keep(brenna);
    t.host.session.setAiMode(brenna.seatId, 'auto');
    await until(() => brenna.seat.mode === 'auto' && t.host.session.getSeat(brenna.seatId)?.claimedTokenId === BRENNA_ID, 'auto');
    turnTo(t, BRENNA_ID);
    await until(() => t.of('target_attack').length === 1, 'the corrected attack');
    expect(llm.calls).toHaveLength(2);
    const second = llm.calls[1]?.messages ?? [];
    expect(second.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(second[2]?.content).toContain('goblin-1');
    expect(second[3]?.content).toContain('That action was rejected: Goblin 1 is 30 ft away; Longsword reaches 5 ft.');
    expect(second[3]?.content).toContain('Valid options: Actions: act-srd14-wpn-longsword');
    expect(second[3]?.content).toEndWith('Answer again.');
    expect(t.of('chat').filter((c) => c.text.includes('Dodge'))).toHaveLength(0);
    expect(t.of('whisper')).toHaveLength(0);
  });

  test('two rejections end in Dodge that keeps the reason, and the DM is told by whisper', async () => {
    const t = await table();
    const llm = createFakeLlm(() => farAttack as never);
    const brenna = await seatAi(t, brennaSheet(), { model: 'fake', llm });
    keep(brenna);
    t.host.session.setAiMode(brenna.seatId, 'auto');
    await until(() => brenna.seat.mode === 'auto' && t.host.session.getSeat(brenna.seatId)?.claimedTokenId === BRENNA_ID, 'auto');
    turnTo(t, BRENNA_ID);
    await until(() => t.of('whisper').length === 1, 'the whisper to the DM');
    expect(llm.calls).toHaveLength(2);
    expect(t.of('whisper')[0]?.to).toBe('dm');
    expect(t.of('whisper')[0]?.text).toContain('out_of_range: Goblin 1 is 30 ft away');
    expect(t.of('chat').some((c) => c.text.includes('Dodge'))).toBe(true);
    expect(t.of('target_attack')).toHaveLength(0);
  });

  test('approve: a fallback proposal shows its reason in the summary', async () => {
    const t = await table();
    const brenna = await seatAi(t, brennaSheet(), { model: 'fake', llm: createFakeLlm(() => farAttack as never), decisionTimeoutMs: 5000 });
    keep(brenna);
    await until(() => t.host.session.getSeat(brenna.seatId)?.claimedTokenId === BRENNA_ID, 'claim');
    turnTo(t, BRENNA_ID);
    await until(() => t.of('ai_proposal').length === 1, 'a proposal');
    expect(t.of('ai_proposal')[0]?.summary).toContain('[fallback: out_of_range: Goblin 1 is 30 ft away');
    expect(t.of('ai_proposal')[0]?.action.type).toBe('dodge');
  });

  test('a bad-JSON reply is still retried once with a shorter prompt (not with the rejection message)', async () => {
    const t = await table();
    const llm = createFakeLlm((req, call) => (call === 1 ? 'attack!' : heuristicDecision(req)));
    const brenna = await seatAi(t, brennaSheet(), { model: 'fake', llm });
    keep(brenna);
    t.host.session.setAiMode(brenna.seatId, 'auto');
    await until(() => brenna.seat.mode === 'auto' && t.host.session.getSeat(brenna.seatId)?.claimedTokenId === BRENNA_ID, 'auto');
    turnTo(t, BRENNA_ID);
    await until(() => t.of('target_attack').length === 1, 'the attack');
    expect(llm.calls[1]?.messages).toHaveLength(2);
  });

  test('a refusal from the host during the turn goes back to the model once', async () => {
    const t = await table();
    const llm = createFakeLlm();
    const brenna = await seatAi(t, brennaSheet(), { model: 'fake', llm, noticeWaitMs: 300 });
    keep(brenna);
    t.host.session.setAiMode(brenna.seatId, 'auto');
    await until(() => brenna.seat.mode === 'auto' && t.host.session.getSeat(brenna.seatId)?.claimedTokenId === BRENNA_ID, 'auto');
    expect(brenna.seat.claimConfirmed).toBe(true);
    turnTo(t, BRENNA_ID);
    await until(() => t.of('target_attack').length === 1, 'the first attack');
    t.host.session.sendTo(brenna.seatId, { type: 'seat_notice', senderId: t.host.session.senderId, to: brenna.seatId, code: 'action_refused', message: 'the attack was not accepted' });
    await until(() => llm.calls.length === 2, 'a second model call');
    expect(llm.calls[1]?.messages[1]?.content).toContain('The host refused it: the attack was not accepted');
    await until(() => t.of('turn_done').length === 1, 'the turn ends');
    expect(t.of('target_attack').length).toBeGreaterThanOrEqual(2);
  });

  test('turn_done is sent after acting, once, by the seat of the active token', async () => {
    const t = await table();
    const brenna = await seatAi(t, brennaSheet(), { model: 'fake', llm: createFakeLlm() });
    keep(brenna);
    t.host.session.setAiMode(brenna.seatId, 'auto');
    await until(() => brenna.seat.mode === 'auto' && t.host.session.getSeat(brenna.seatId)?.claimedTokenId === BRENNA_ID, 'auto');
    turnTo(t, BRENNA_ID);
    await until(() => t.of('turn_done').length === 1, 'turn_done');
    expect(t.of('turn_done')[0]).toMatchObject({ senderId: brenna.seatId, combatantId: BRENNA_ID });
    expect(t.of('target_attack')).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 60));
    expect(t.of('turn_done')).toHaveLength(1);
  });

  test('a PC at 0 HP rolls a death save with no model call, then ends the turn', async () => {
    const t = await table();
    const llm = createFakeLlm();
    const brenna = await seatAi(t, brennaSheet(), { model: 'fake', llm });
    keep(brenna);
    t.host.session.setAiMode(brenna.seatId, 'auto');
    await until(() => brenna.seat.mode === 'auto' && t.host.session.getSeat(brenna.seatId)?.claimedTokenId === BRENNA_ID, 'auto');
    const enc = playerEncounter();
    t.setEncounter({ ...enc, activeTurnIndex: 0, combatants: enc.combatants.map((c) => (c.id === BRENNA_ID ? { ...c, hp: { current: 0, max: 31, temp: 0 } } : c)) });
    t.push();
    await until(() => t.of('turn_done').length === 1, 'turn_done');
    const roll = t.of('roll').find((r) => r.card?.label === 'Death Save');
    expect(roll).toBeDefined();
    expect(roll?.text).toContain('Success (1/3)'); // rng 0.5 -> d20 = 11
    expect(llm.calls).toHaveLength(0);
    expect(t.of('target_attack')).toHaveLength(0);
    expect(brenna.seat.state.character.deathSaves).toEqual({ successes: 1, failures: 0 });
  });

  test('the DM who sees the hidden goblin still never gets an attack on it (the player copy has no such token)', () => {
    const dm = dmEncounter();
    const player = redactEncounterForPlayers(dm);
    expect(dm.combatants.map((c) => c.id)).toContain('goblin-3');
    expect(player.combatants.map((c) => c.id)).not.toContain('goblin-3');
  });
});

describe('before initiative is rolled', () => {
  test('no token counts as active until the fight has begun, then the first token takes its turn', async () => {
    const llm = createFakeLlm();
    const t = makeTable({ ...playerEncounter(0), initiativeRolled: false }); // index 0 = Brenna, but nobody rolled yet
    closers.push(() => t.host.session.disconnect());
    const brenna = await seatAi(t, brennaSheet(), { model: 'fake', llm });
    keep(brenna);
    t.host.session.setAiMode(brenna.seatId, 'auto');
    await until(() => brenna.seat.mode === 'auto' && t.host.session.getSeat(brenna.seatId)?.claimedTokenId === BRENNA_ID, 'auto and claim');
    t.push();
    await new Promise((r) => setTimeout(r, 120));
    expect(brenna.seat.state.myTurnKey()).toBeNull();
    expect(llm.calls).toHaveLength(0);
    expect(t.of('turn_done')).toHaveLength(0);
    // the DM rolls initiative: the same state, now started
    t.setEncounter({ ...playerEncounter(0), initiativeRolled: true });
    t.push();
    await until(() => t.of('turn_done').length === 1, 'Brenna plays her turn');
    expect(llm.calls.length).toBeGreaterThan(0);
  });
});

describe('area spells', () => {
  test('Burning Hands names two goblins: one target_save carries both ids; a goblin outside the cone is refused first', async () => {
    const enc = playerEncounter();
    enc.combatants = enc.combatants.map((c) => (c.id === 'goblin-1' ? { ...c, x: 4, y: 7 } : c.id === 'goblin-2' ? { ...c, x: 4, y: 8 } : c));
    const far = { ...(enc.combatants.find((c) => c.id === 'goblin-1') as CombatantNode), id: 'wolf-9', name: 'Wolf 9', x: 11, y: 7 };
    const t = makeTable({ ...enc, combatants: [...enc.combatants, far], activeTurnIndex: 0 });
    closers.push(() => t.host.session.disconnect());
    const llm = createFakeLlm((_req, call) => ({
      action: { type: 'activity', activityId: 'act-srd14-spl-burning-hands', targetId: 'goblin-1', targetIds: call === 1 ? ['goblin-1', 'goblin-2', 'wolf-9'] : ['goblin-1', 'goblin-2'] },
    }));
    const pip = await seatAi(t, pipSheet(), { model: 'fake', llm });
    keep(pip);
    t.host.session.setAiMode(pip.seatId, 'auto');
    await until(() => pip.seat.mode === 'auto' && t.host.session.getSeat(pip.seatId)?.claimedTokenId === PIP_ID, 'auto and claim');
    const e2 = { ...t.encounter(), activeTurnIndex: t.encounter().combatants.findIndex((c) => c.id === PIP_ID) };
    t.setEncounter(e2);
    t.push();
    await until(() => t.of('target_save').length === 1, 'the save');
    expect(t.of('target_save')[0]?.targetIds).toEqual(['goblin-1', 'goblin-2']);
    expect(t.of('target_save')[0]?.activity.id).toBe('act-srd14-spl-burning-hands');
    expect(t.of('target_save')[0]?.explicitDc).toBeGreaterThan(0);
    // the first answer was refused by the rules (outside_area), the retry carried the real numbers
    expect(llm.calls).toHaveLength(2);
    const feedback = llm.calls[1]?.messages.at(-1)?.content ?? '';
    expect(feedback).toContain('Wolf 9 is 45 ft from you');
  });
});
