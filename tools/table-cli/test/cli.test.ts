import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { replyLink, seatConfigsFromFile } from '../src/cli';
import { handleCommand, describeState } from '../src/manual';
import { createFakeLlm } from '../src/fake-llm';
import { BRENNA_ID, brennaSheet, playerEncounter } from './fixtures';
import { makeTable, seatAi, until } from './harness';

const closers: Array<() => void> = [];
afterEach(() => {
  for (const c of closers.splice(0)) c();
});

describe('cli helpers', () => {
  test('reply link points at the page given with --base', () => {
    expect(replyLink('http://127.0.0.1:5198/', 'DFA2:abc')).toBe('http://127.0.0.1:5198/#reply=DFA2:abc');
    expect(replyLink('https://solopass.github.io/dnd-forge', 'DFA2:abc')).toBe('https://solopass.github.io/dnd-forge/#reply=DFA2:abc');
  });

  test('the example table file needs real invites before it runs', () => {
    expect(() => seatConfigsFromFile(path.resolve(import.meta.dir, '../examples/two-goblin-hunters.json'))).toThrow(/invite code or link/);
  });

  test('a table file with invites loads both characters (paths relative to the file)', () => {
    const example = JSON.parse(fs.readFileSync(path.resolve(import.meta.dir, '../examples/two-goblin-hunters.json'), 'utf8'));
    example.seats[0].join = 'DFO2:one';
    example.seats[1].join = 'DFO2:two';
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'table-cli-'));
    fs.cpSync(path.resolve(import.meta.dir, '../examples/characters'), path.join(dir, 'characters'), { recursive: true });
    const file = path.join(dir, 'table.json');
    fs.writeFileSync(file, JSON.stringify(example));
    const cfg = seatConfigsFromFile(file);
    expect(cfg.seats.map((s) => s.character.name)).toEqual(['Brenna Ashford', 'Pip Quillfeather']);
    expect(cfg.seats.map((s) => s.invite)).toEqual(['DFO2:one', 'DFO2:two']);
    expect(cfg.llmUrl).toBe('http://127.0.0.1:11440/v1');
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('manual / agent mode commands', () => {
  test('state, move, act, check, say, end against a table', async () => {
    const t = makeTable();
    closers.push(() => t.host.session.disconnect());
    const s = await seatAi(t, brennaSheet(), { model: 'fake', llm: createFakeLlm() });
    closers.push(() => s.seat.close());
    await until(() => t.host.session.getSeat(s.seatId)?.claimedTokenId === BRENNA_ID, 'claim');

    const state = describeState(s.seat) as { character: { tokenId: string; x: number }; combatants: Array<{ id: string }>; actions: Array<{ id: string }> };
    expect(state.character.tokenId).toBe(BRENNA_ID);
    expect(state.combatants.map((c) => c.id)).toEqual(['char-cli-pip', 'goblin-1', 'goblin-2']);
    expect(state.actions.map((a) => a.id)).toContain('act-srd14-wpn-longsword');

    expect(await handleCommand(s.seat, { cmd: 'move', x: 20, y: 5 })).toMatchObject({ ok: false });
    expect(await handleCommand(s.seat, { cmd: 'move', x: 4, y: 5 })).toMatchObject({ ok: true, to: { x: 4, y: 5 } });
    await until(() => t.of('token_move').length === 1, 'the move');

    // the typed rejection: the message keeps the numbers, with a code, a hint and the valid options beside it
    const refused = (await handleCommand(s.seat, { cmd: 'act', activityId: 'act-srd14-wpn-longsword', target: 'goblin-1' })) as { ok: boolean; code: string; error: string; hint: string; options: { targets: Array<{ id: string; distanceFeet: number }> } };
    expect(refused).toMatchObject({ ok: false, code: 'out_of_range' });
    expect(refused.error).toContain('Goblin 1 is 30 ft away; Longsword reaches 5 ft.');
    expect(refused.hint).toContain('Move closer');
    expect(refused.options.targets[0]).toMatchObject({ id: 'goblin-1', distanceFeet: 30 });
    expect(await handleCommand(s.seat, { cmd: 'act', activityId: 'act-nope' })).toMatchObject({ ok: false, code: 'unknown_activity' });
    expect(await handleCommand(s.seat, { cmd: 'act', activityId: 'act-srd14-wpn-javelin', target: 'goblin-1' })).toMatchObject({ ok: true });
    await until(() => t.of('target_attack').length === 1, 'the throw');

    expect(await handleCommand(s.seat, { cmd: 'check', what: 'athletics' })).toMatchObject({ ok: true, total: 11 + 3 + 2 });
    expect(await handleCommand(s.seat, { cmd: 'check', what: 'karaoke' })).toMatchObject({ ok: false });
    expect(await handleCommand(s.seat, { cmd: 'say', text: 'Shields up!' })).toMatchObject({ ok: true });
    expect(await handleCommand(s.seat, { cmd: 'end' })).toMatchObject({ ok: true });
    await until(() => t.of('chat').length === 2, 'chat lines');
    expect(t.of('chat').map((c) => c.text)).toEqual(['Shields up!', '*Brenna Ashford ends their turn.*']);
    await until(() => t.of('turn_done').length === 1, 'turn_done');
    expect(t.of('turn_done')[0]).toMatchObject({ combatantId: BRENNA_ID, senderId: s.seatId });
    // out of turn: act is refused with not_your_turn
    const enc = playerEncounter();
    t.setEncounter({ ...enc, activeTurnIndex: 1 });
    t.push();
    await until(() => s.seat.state.myTurnKey() === null, 'the turn moved on');
    expect(await handleCommand(s.seat, { cmd: 'act', activityId: 'act-srd14-wpn-javelin', target: 'goblin-1' })).toMatchObject({ ok: false, code: 'not_your_turn' });
    expect(await handleCommand(s.seat, { cmd: 'dance' })).toMatchObject({ ok: false });
  });

  test('v2.31-v2.33 manual commands: mount, dismount, hold_breath, surface, shove, grapple, resolve_repeat_save, combat actions', async () => {
    const t = makeTable();
    closers.push(() => t.host.session.disconnect());
    const s = await seatAi(t, brennaSheet(), { model: 'fake', llm: createFakeLlm() });
    closers.push(() => s.seat.close());
    await until(() => t.host.session.getSeat(s.seatId)?.claimedTokenId === BRENNA_ID, 'claim');

    // mount & dismount
    expect(await handleCommand(s.seat, { cmd: 'mount', mountId: BRENNA_ID })).toMatchObject({ ok: false });
    expect(await handleCommand(s.seat, { cmd: 'mount', mountId: 'no-such-horse' })).toMatchObject({ ok: false });
    expect(await handleCommand(s.seat, { cmd: 'mount', mountId: 'char-cli-pip', mountControl: 'controlled' })).toMatchObject({
      ok: true,
      mountId: 'char-cli-pip',
      mountControl: 'controlled',
    });
    expect(await handleCommand(s.seat, { cmd: 'dismount' })).toMatchObject({ ok: true });
    await until(() => t.of('token_mount').length === 2, 'mount and dismount');
    expect(t.of('token_mount')[0]).toMatchObject({ combatantId: BRENNA_ID, mountId: 'char-cli-pip', mountControl: 'controlled' });
    expect(t.of('token_mount')[1]).toMatchObject({ combatantId: BRENNA_ID });
    expect((t.of('token_mount')[1] as Record<string, unknown>)['mountId']).toBeUndefined();

    // combat_action forwarding (dodge, dash, escape_grapple, stand_up)
    expect(await handleCommand(s.seat, { cmd: 'dodge' })).toMatchObject({ ok: true, action: 'dodge' });
    expect(await handleCommand(s.seat, { cmd: 'escape_grapple', targetId: 'goblin-1' })).toMatchObject({ ok: true, action: 'escape_grapple' });
    expect(await handleCommand(s.seat, { cmd: 'stand_up' })).toMatchObject({ ok: true, action: 'stand_up' });
    await until(() => t.of('combat_action').length === 3, 'combat actions');
    expect(t.of('combat_action').map((m) => (m as { action?: string }).action)).toEqual(['dodge', 'escape_grapple', 'stand_up']);

    // hold_breath and surface guard
    expect(await handleCommand(s.seat, { cmd: 'surface' })).toMatchObject({ ok: false });
    expect(await handleCommand(s.seat, { cmd: 'hold_breath' })).toMatchObject({ ok: true, minutes: 3, rounds: 30 });
    const enc = playerEncounter();
    t.setEncounter({
      ...enc,
      combatants: enc.combatants.map((c) => (c.id === BRENNA_ID ? { ...c, holdingBreath: true } : c)),
    });
    t.push();
    await until(() => s.seat.state.me()?.holdingBreath === true, 'holdingBreath synced');
    expect(await handleCommand(s.seat, { cmd: 'surface' })).toMatchObject({ ok: true });

    // shove & grapple
    expect(await handleCommand(s.seat, { cmd: 'shove', targetId: 'goblin-1' })).toMatchObject({ ok: true, targetId: 'goblin-1' });
    expect(await handleCommand(s.seat, { cmd: 'grapple', targetId: 'goblin-1' })).toMatchObject({ ok: true, targetId: 'goblin-1' });
    expect(await handleCommand(s.seat, { cmd: 'grapple', targetId: BRENNA_ID })).toMatchObject({ ok: false });

    // resolve_repeat_save
    expect(await handleCommand(s.seat, { cmd: 'resolve_repeat_save', promptId: '' })).toMatchObject({ ok: false });
    expect(await handleCommand(s.seat, { cmd: 'resolve_repeat_save', promptId: 'p-1', outcome: 'typo' })).toMatchObject({ ok: false });
    expect(await handleCommand(s.seat, { cmd: 'resolve_repeat_save', promptId: 'p-1', outcome: 'pass' })).toMatchObject({
      ok: true,
      promptId: 'p-1',
      outcome: 'pass',
    });
    expect(await handleCommand(s.seat, { cmd: 'resolve_repeat_save', promptId: 'p-2', outcome: 'roll', ability: 'wis' })).toMatchObject({
      ok: true,
      promptId: 'p-2',
      outcome: 'roll',
    });
  });
});
